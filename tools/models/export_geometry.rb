# Exports the surfaces of an OSM in building coordinates for the site's 3D
# view: one polygon per surface and sub-surface, with its zone and kind.
#
#   openstudio export_geometry.rb MODEL.osm OUT.json
require 'json'
path, out = ARGV
model = OpenStudio::OSVersion::VersionTranslator.new.loadModel(OpenStudio::Path.new(path))
raise "Cannot load #{path}" if model.empty?
model = model.get

def points(vertices, transform)
  (transform * vertices).map { |p| [p.x, p.y, p.z] }
end

# Display only: zones that the model joins by a matched interior Surface pair are translated so that
# the two walls coincide. Some sources (the BESTEST-GSR sunspace geometry of ASHRAE 140 Case 960)
# draw the zones apart: that does not change the simulation, which uses the areas and constructions
# of the matched surfaces, but the 3D view would show two separate boxes. A zone is moved only when
# the two matched polygons are parallel (opposite normals) and their outlines coincide after the
# translation. The first space (by name) stays where it is; the others follow along the pairs.
def centroid(pts)
  pts.transpose.map { |c| c.sum / pts.size }
end

def normal(pts)
  n = [0.0, 0.0, 0.0]
  pts.each_with_index do |a, i|
    b = pts[(i + 1) % pts.size]
    n[0] += (a[1] - b[1]) * (a[2] + b[2])
    n[1] += (a[2] - b[2]) * (a[0] + b[0])
    n[2] += (a[0] - b[0]) * (a[1] + b[1])
  end
  l = Math.sqrt(n.sum { |c| c * c })
  l.zero? ? n : n.map { |c| c / l }
end

def same_outline?(a, b, tol = 1e-3)
  a.size == b.size && a.all? { |p| b.any? { |q| p.zip(q).all? { |u, v| (u - v).abs < tol } } }
end

spaces = model.getSpaces.sort_by(&:nameString)
world = {} # surface handle string => vertices in building coordinates
spaces.each do |space|
  space.surfaces.each { |s| world[s.handle.to_s] = points(s.vertices, space.buildingTransformation) }
end
shift = {} # space name => [dx, dy, dz]
shift[spaces.first.nameString] = [0.0, 0.0, 0.0] if spaces.any?
pairs = []
spaces.each do |space|
  space.surfaces.each do |s|
    next unless s.outsideBoundaryCondition == 'Surface' && s.adjacentSurface.is_initialized
    other = s.adjacentSurface.get
    next if other.space.empty? || other.space.get == space
    pairs << [space, s, other.space.get, other]
  end
end
moved = true
while moved
  moved = false
  pairs.each do |space, s, ospace, other|
    next unless shift.key?(space.nameString) && !shift.key?(ospace.nameString)
    mine = world[s.handle.to_s].map { |p| p.zip(shift[space.nameString]).map { |u, d| u + d } }
    theirs = world[other.handle.to_s]
    next unless normal(mine).zip(normal(theirs)).sum { |u, v| u * v } < -0.999
    d = centroid(mine).zip(centroid(theirs)).map { |u, v| u - v }
    next unless same_outline?(mine, theirs.map { |p| p.zip(d).map { |u, v| u + v } })
    shift[ospace.nameString] = d
    moved = true
    next if d.all? { |c| c.abs < 1e-6 }
    puts "Joined '#{ospace.nameString}' to '#{space.nameString}' for display: moved by (#{d.map { |c| c.round(3) }.join(', ')}) m"
  end
end

surfaces = []
spaces.each do |space|
  d = shift[space.nameString] || [0.0, 0.0, 0.0]
  t = space.buildingTransformation
  place = lambda do |vertices|
    points(vertices, t).map { |p| p.zip(d).map { |u, v| (u + v).round(3) } }
  end
  zone = space.thermalZone.empty? ? space.nameString : space.thermalZone.get.nameString
  space.surfaces.sort_by(&:nameString).each do |s|
    surfaces << { name: s.nameString, zone: zone, kind: s.surfaceType, boundary: s.outsideBoundaryCondition,
                  points: place.call(s.vertices) }
    s.subSurfaces.sort_by(&:nameString).each do |w|
      surfaces << { name: w.nameString, zone: zone, kind: w.subSurfaceType, boundary: 'Outdoors',
                    points: place.call(w.vertices) }
    end
  end
end
zones = model.getThermalZones.map do |z|
  { name: z.nameString, floor_area_m2: z.floorArea.round(2), conditioned: z.thermostatSetpointDualSetpoint.is_initialized || z.useIdealAirLoads }
end
north = model.getBuilding.northAxis
File.write(out, JSON.generate({ north_axis_deg: north.round(2), zones: zones, surfaces: surfaces }))
puts "Wrote #{out}: #{surfaces.size} surfaces, zones #{zones.map { |z| z[:name] }.join(', ')}"
