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
  (transform * vertices).map { |p| [p.x.round(3), p.y.round(3), p.z.round(3)] }
end

surfaces = []
model.getSpaces.sort_by(&:nameString).each do |space|
  t = space.buildingTransformation
  zone = space.thermalZone.empty? ? space.nameString : space.thermalZone.get.nameString
  space.surfaces.sort_by(&:nameString).each do |s|
    surfaces << { name: s.nameString, zone: zone, kind: s.surfaceType, boundary: s.outsideBoundaryCondition,
                  points: points(s.vertices, t) }
    s.subSurfaces.sort_by(&:nameString).each do |w|
      surfaces << { name: w.nameString, zone: zone, kind: w.subSurfaceType, boundary: 'Outdoors',
                    points: points(w.vertices, t) }
    end
  end
end
zones = model.getThermalZones.map do |z|
  { name: z.nameString, floor_area_m2: z.floorArea.round(2), conditioned: z.thermostatSetpointDualSetpoint.is_initialized || z.useIdealAirLoads }
end
north = model.getBuilding.northAxis
File.write(out, JSON.generate({ north_axis_deg: north.round(2), zones: zones, surfaces: surfaces }))
puts "Wrote #{out}: #{surfaces.size} surfaces, zones #{zones.map { |z| z[:name] }.join(', ')}"
