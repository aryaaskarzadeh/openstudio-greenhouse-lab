require 'json'
require_relative 'resources/greenhouse_presets'

# Builds convex greenhouse zones from a few dimensions (no SketchUp needed), then applies the shared
# cover, floor, crop, infiltration and screen presets.
class GreenhouseLabGeometry < OpenStudio::Measure::ModelMeasure
  FORMS = %w[lean_to gable quonset gothic venlo].freeze
  FLOORS = %w[kiva_soil kiva_concrete ground].freeze
  VENTS = %w[roof side none].freeze
  BACK_WALLS = %w[insulated adiabatic].freeze
  EPS = 1e-9

  def name
    'Greenhouse Lab - Greenhouse Geometry'
  end

  def description
    'Generates a greenhouse (lean-to, gable, quonset, gothic or Venlo, one or more spans) from its dimensions, with cover, floor, crop setpoints, infiltration and an optional night screen.'
  end

  def modeler_description
    'Each span is one convex Space and ThermalZone. The ridge runs along x, spans are stacked along y, and the whole model is rotated about the origin so the front faces the chosen azimuth (Building North Axis is not used). Every exterior face except the floor and the lean-to back wall is an opaque frame surface holding one window scaled about the face centroid to the glazed fraction; this is a modelling choice, not measured data. Roof windows stay FixedWindow (not Skylight) so the Thermal Mass and Shade measure can shade them. End walls are split into vertical strips so that every window has 3 or 4 vertices. Walls between spans are matched ConstructionAirBoundary surfaces with simple mixing. The floor is a Kiva foundation (soil or concrete, with the exposed perimeter not shared with another span) or an EnergyPlus ground-contact surface. The measure refuses to run on a model that already has spaces. The solar distribution is FullInteriorAndExterior for convex zones without air boundaries and FullExterior otherwise.'
  end

  # OpenStudio stores a registered name in snake_case with digits split off (m2 -> m_2), so these
  # are the names that appear in the results.
  OUTPUTS = [
    ['zones', :double, 'Zones', nil,
     'Number of thermal zones built (one per span).'],
    ['floor_area_m_2', :double, 'Floor area', 'm^2',
     'Total floor area of the greenhouse.'],
    ['glazed_area_m_2', :double, 'Glazed area', 'm^2',
     'Total gross area of all windows.'],
    ['volume_m_3', :double, 'Air volume', 'm^3',
     'Total air volume of the greenhouse.'],
    ['solar_distribution', :string, 'Solar distribution', nil,
     'EnergyPlus solar distribution set for the building.']
  ].freeze

  # Values this measure registers with runner.registerValue. OpenStudio copies them into the
  # <outputs> of measure.xml (openstudio measure -u), so PAT and analysis tools can find them.
  def outputs
    result = OpenStudio::Measure::OSOutputVector.new
    OUTPUTS.each do |id, type, label, units, text|
      o = case type
          when :integer then OpenStudio::Measure::OSOutput.makeIntegerOutput(id)
          when :string then OpenStudio::Measure::OSOutput.makeStringOutput(id)
          else OpenStudio::Measure::OSOutput.makeDoubleOutput(id)
          end
      o.setDisplayName(label)
      o.setShortName(id)
      o.setDescription(text)
      o.setUnits(units) if units
      result << o
    end
    result
  end

  def arguments(model)
    lib = GreenhouseLabPresets
    args = OpenStudio::Measure::OSArgumentVector.new
    help = {}

    add_choice = lambda do |id, label, choices, default, text|
      vector = OpenStudio::StringVector.new
      choices.each { |c| vector << c }
      arg = OpenStudio::Measure::OSArgument.makeChoiceArgument(id, vector, true)
      arg.setDisplayName(label)
      arg.setDefaultValue(default)
      help[id] = text
      args << arg
    end
    add_double = lambda do |id, label, default, text|
      arg = OpenStudio::Measure::OSArgument.makeDoubleArgument(id, true)
      arg.setDisplayName(label)
      arg.setDefaultValue(default)
      help[id] = text
      args << arg
    end
    add_integer = lambda do |id, label, default, text|
      arg = OpenStudio::Measure::OSArgument.makeIntegerArgument(id, true)
      arg.setDisplayName(label)
      arg.setDefaultValue(default)
      help[id] = text
      args << arg
    end

    add_choice.call('form', 'Greenhouse form', FORMS, 'gable', 'Cross-section: lean_to (glazed front and roof, solid back wall), gable, quonset (round arch), gothic (pointed arch) or venlo (gable-shaped spans, repeated).')
    add_double.call('span_m', 'Span width (m)', 9.1, 'Width of one span across the ridge, up to 200 m. For lean_to: depth from the glazed front to the back wall.')
    add_double.call('length_m', 'Length (m)', 30.5, 'Length along the ridge, up to 200 m.')
    add_integer.call('spans', 'Number of spans', 1, 'Number of side-by-side spans, 1 to 20. lean_to must have 1 span. Spans are separated by air-boundary walls and each span is its own thermal zone.')
    add_double.call('gutter_height_m', 'Gutter height (m)', 2.4, 'Sidewall (eave, gutter) height. May be 0 for quonset and gothic arches that start on the ground, but not for several spans. For lean_to: height of the front wall; 0 makes the roof start at the ground (triangular end walls).')
    add_double.call('ridge_height_m', 'Ridge height (m)', 4.0, 'Height at the ridge; must exceed the gutter height. For lean_to: height at the back wall. For gothic, a rise (ridge minus gutter) below half the span gives a flatter pointed arch whose arcs are centred on the opposite side wall line.')
    add_double.call('azimuth_deg', 'Front azimuth (deg)', 180.0, 'Compass direction the long front side faces, clockwise from north. 180 means the front faces south and the ridge runs east-west. For lean_to: direction of the glazed front.')
    add_integer.call('arch_facets', 'Arch facets', 8, 'Quonset and gothic only: number of flat facets of the arch, 4 to 24. Rounded up to an even number.')
    add_choice.call('back_wall', 'Lean-to back wall', BACK_WALLS, 'insulated', 'Lean-to only. insulated is an exterior insulated wall; adiabatic has no heat exchange with the outside (shared wall with a heated building).')
    add_double.call('glazed_fraction', 'Glazed fraction', 0.9, 'Each exterior face holds an opaque frame surface and one window scaled to this fraction of the face area, 0.5 to 0.98. This is a modelling choice, not measured data.')
    add_choice.call('vent', 'Vent position', VENTS, 'roof', 'Marks one window per zone as the operable vent. roof: the leeward roof window (highest back facet of an arch). side: the back side wall window (lowest back facet for arches that start on the ground); spans without an exterior side wall use the roof vent. none: no operable window.')
    add_choice.call('floor', 'Floor', FLOORS, 'kiva_soil', 'kiva_soil and kiva_concrete use an EnergyPlus Kiva ground model with the exposed perimeter of each span. ground uses the EnergyPlus ground-contact floor (Site:GroundTemperature:BuildingSurface values) with a concrete floor.')
    covers = lib.ids('covers')
    add_choice.call('cover', 'Glazing cover', covers, covers.include?('double_pe') ? 'double_pe' : covers.first, 'Glazing material applied to all windows.')
    add_choice.call('crop', 'Crop', ['none'] + lib.ids('crops'), 'none', 'Crop whose temperature setpoints are used. none is allowed only with hvac free_running.')
    add_choice.call('hvac', 'Heating and cooling', %w[free_running ideal_heating ideal_heating_cooling], 'free_running', 'free_running has no heating or cooling. ideal_heating adds ideal-loads heating only. ideal_heating_cooling adds ideal-loads heating and cooling. The ideal modes need a crop.')
    add_integer.call('day_start_hour', 'Day starts at hour (0-23)', 6, 'First hour of the day setpoint and of the open screen, 0 to 23.')
    add_integer.call('day_end_hour', 'Day ends at hour (1-24)', 18, 'Hour at which the day ends, 1 to 24. It must be later than the start hour.')
    add_choice.call('infiltration', 'Infiltration class', lib.ids('infiltration'), lib.ids('infiltration').first, 'Constant air-change rate for the building condition.')
    add_choice.call('screen', 'Night energy screen', ['none'] + lib.ids('screens'), 'none', 'Interior screen closed outside the day hours on the roof windows. none adds no screen.')
    arg = OpenStudio::Measure::OSArgument.makeStringArgument('name_prefix', false)
    arg.setDisplayName('Name prefix')
    arg.setDefaultValue('')
    help['name_prefix'] = 'Text put in front of the space and zone names. Default names are Greenhouse for one span, Span 1 to Span n for several spans and Sunspace for lean_to.'
    args << arg

    described = OpenStudio::Measure::OSArgumentVector.new
    args.each do |a|
      a.setDescription(help.fetch(a.name))
      described << a
    end
    described
  end

  # ---------------------------------------------------------------- input
  def read_options(runner, args)
    o = {}
    %w[form back_wall vent floor cover crop hvac infiltration screen].each { |k| o[k] = runner.getStringArgumentValue(k, args) }
    %w[span_m length_m gutter_height_m ridge_height_m azimuth_deg glazed_fraction].each { |k| o[k] = runner.getDoubleArgumentValue(k, args) }
    %w[spans arch_facets day_start_hour day_end_hour].each { |k| o[k] = runner.getIntegerArgumentValue(k, args) }
    o['name_prefix'] = runner.getStringArgumentValue('name_prefix', args).to_s
    o
  end

  def validate(o)
    bad = lambda { |msg| raise ArgumentError, msg }
    %w[span_m length_m ridge_height_m].each { |k| bad.call("#{k} must be greater than 0 and at most 200 m.") unless o[k] > 0 && o[k] <= 200 }
    bad.call('gutter_height_m must be between 0 and 200 m.') unless o['gutter_height_m'] >= 0 && o['gutter_height_m'] <= 200
    bad.call('The ridge height must be greater than the gutter height.') unless o['ridge_height_m'] > o['gutter_height_m']
    bad.call('Spans must be 1 to 20.') unless (1..20).cover?(o['spans'])
    bad.call('A lean_to has exactly 1 span.') if o['form'] == 'lean_to' && o['spans'] != 1
    bad.call('Arch facets must be 4 to 24.') unless (4..24).cover?(o['arch_facets'])
    bad.call('Glazed fraction must be 0.5 to 0.98.') unless o['glazed_fraction'] >= 0.5 && o['glazed_fraction'] <= 0.98
    bad.call('Several spans need gutter_height_m greater than 0 (multi-span arches need a wall between spans).') if o['spans'] > 1 && o['gutter_height_m'] <= 0
    bad.call('azimuth_deg must be a finite number.') unless o['azimuth_deg'].finite?
    if %w[gable venlo].include?(o['form'])
      pitch = Math.atan2(o['ridge_height_m'] - o['gutter_height_m'], o['span_m'] / 2.0) * 180.0 / Math::PI
      bad.call(format('Roof pitch %.1f degrees is too steep; the limit is 70 degrees. Lower the ridge or widen the span.', pitch)) if pitch > 70.0
    end
    GreenhouseLabPresets.check_hours(o['day_start_hour'], o['day_end_hour'])
  end

  # ------------------------------------------------------------- geometry
  # Cross-section polygon (y, z) from the ground at the front over the roof to the ground at the back.
  def profile(form, w, g, r, facets)
    h = r - g
    pts =
      case form
      when 'gable', 'venlo' then [[0, 0], [0, g], [w / 2.0, r], [w, g], [w, 0]]
      when 'lean_to' then [[0, 0], [0, g], [w, r], [w, 0]]
      when 'quonset' then [[0, 0]] + quonset_arch(w, g, h, facets + facets % 2) + [[w, 0]]
      when 'gothic' then [[0, 0]] + gothic_arch(w, g, h, (facets + 1) / 2) + [[w, 0]]
      end
    pts = pts.map { |y, z| [y.to_f, z.to_f] }
    pts.each_with_index.select { |p, i| i.zero? || (p[0] - pts[i - 1][0]).abs > EPS || (p[1] - pts[i - 1][1]).abs > EPS }.map(&:first)
  end

  # Circular arc through the gutter points and the ridge, or an ellipse when the rise exceeds half the span.
  def quonset_arch(w, g, h, n)
    a = w / 2.0
    pts = []
    if h <= a + EPS
      d = (a**2 - h**2) / (2.0 * h) # centre lies d below the gutter line
      zc = g - d
      radius = h + d
      phi_l = Math.atan2(g - zc, -a)
      phi_r = Math.atan2(g - zc, a)
      (0..n).each { |i| phi = phi_l + (phi_r - phi_l) * i / n; pts << [a + radius * Math.cos(phi), zc + radius * Math.sin(phi)] }
    else
      (0..n).each { |i| t = Math::PI * i / n; pts << [a - a * Math.cos(t), g + h * Math.sin(t)] }
    end
    pts[0] = [0.0, g]
    pts[n] = [w.to_f, g]
    pts[n / 2] = [a, g + h]
    pts
  end

  # Two circular arcs, centred on the gutter line, meeting at a point on the ridge.
  def gothic_arch(w, g, h, per_side)
    a = w / 2.0
    if h >= a - EPS
      # Rise of at least half a span: arc centred on the gutter line, tangent to the side wall.
      c = (a**2 + h**2) / w # radius = distance of the arc centre from the nearer wall
      cy = c
      cz = g
      radius = c
    else
      # Low rise: centre the left arc on the opposite sidewall line (y = w), below the gutter line,
      # so the arc still rises monotonically and meets its mirror in a point at the ridge.
      r = g + h
      cy = w
      cz = (0.75 * w**2 + g**2 - r**2) / (2.0 * (g - r))
      radius = Math.hypot(w, g - cz)
    end
    phi_0 = Math.atan2(g - cz, 0.0 - cy)
    phi_a = Math.atan2(g + h - cz, a - cy)
    left = (0..per_side).map { |i| phi = phi_0 + (phi_a - phi_0) * i / per_side; [cy + radius * Math.cos(phi), cz + radius * Math.sin(phi)] }
    left[0] = [0.0, g]
    left[per_side] = [a, g + h]
    right = left[0...per_side].reverse.map { |y, z| [w - y, z] }
    left + right
  end

  def assert_convex_profile(pts)
    n = pts.length
    signs = (0...n).map do |i|
      p0, p1, p2 = pts[i], pts[(i + 1) % n], pts[(i + 2) % n]
      (p1[0] - p0[0]) * (p2[1] - p1[1]) - (p1[1] - p0[1]) * (p2[0] - p1[0])
    end
    raise ArgumentError, 'The cross-section is not convex; adjust the dimensions.' unless signs.all? { |s| s <= 1e-9 } || signs.all? { |s| s >= -1e-9 }
  end

  def cross(a, b)
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  end

  def newell_normal(pts)
    n = [0.0, 0.0, 0.0]
    pts.each_with_index do |p, i|
      q = pts[(i + 1) % pts.length]
      n[0] += (p[1] - q[1]) * (p[2] + q[2])
      n[1] += (p[2] - q[2]) * (p[0] + q[0])
      n[2] += (p[0] - q[0]) * (p[1] + q[1])
    end
    n
  end

  # Order vertices counter-clockwise seen from the side the outward vector points to.
  def orient(pts, outward)
    n = newell_normal(pts)
    n.zip(outward).sum { |a, b| a * b } < 0 ? pts.reverse : pts
  end

  def polygon_centroid(pts)
    total = 0.0
    c = [0.0, 0.0, 0.0]
    (1...pts.length - 1).each do |i|
      area = Math.sqrt(cross(pts[i].zip(pts[0]).map { |a, b| a - b }, pts[i + 1].zip(pts[0]).map { |a, b| a - b }).sum { |v| v * v }) / 2.0
      3.times { |k| c[k] += area * (pts[0][k] + pts[i][k] + pts[i + 1][k]) / 3.0 }
      total += area
    end
    c.map { |v| v / total }
  end

  def scale_about_centroid(pts, factor)
    c = polygon_centroid(pts)
    pts.map { |p| (0..2).map { |k| c[k] + (p[k] - c[k]) * factor } }
  end

  def point_vector(pts, theta)
    cos = Math.cos(theta)
    sin = Math.sin(theta)
    v = OpenStudio::Point3dVector.new
    pts.each { |x, y, z| v << OpenStudio::Point3d.new(x * cos + y * sin, -x * sin + y * cos, z) }
    v
  end

  # Builds the zones. Returns the list of thermal zones.
  def build(model, o)
    lib = GreenhouseLabPresets
    w = o['span_m']
    len = o['length_m']
    g = o['gutter_height_m']
    r = o['ridge_height_m']
    form = o['form']
    theta = (o['azimuth_deg'] - 180.0) * Math::PI / 180.0
    prof = profile(form, w, g, r, o['arch_facets'])
    assert_convex_profile(prof)
    nspans = o['spans']
    frame = lib.opaque_construction(model, 'frame')
    wall = lib.opaque_construction(model, 'insulated_wall')
    floor_construction = lib.opaque_construction(model, o['floor'] == 'kiva_soil' ? 'floor_soil' : 'floor_concrete')
    air = OpenStudio::Model::ConstructionAirBoundary.new(model)
    air.setName(lib::PREFIX + 'Span Air Boundary')
    air.setAirExchangeMethod('SimpleMixing')
    air.setSimpleMixingAirChangesPerHour(0.5)
    zones = []
    back_interior = nil

    nspans.times do |i|
      zname = o['name_prefix'] + (form == 'lean_to' ? 'Sunspace' : (nspans == 1 ? 'Greenhouse' : "Span #{i + 1}"))
      oy = i * w
      zone = OpenStudio::Model::ThermalZone.new(model)
      zone.setName(zname) # OpenStudio keeps space and zone names unique together, so the zone gets the clean name
      space = OpenStudio::Model::Space.new(model)
      space.setName("#{zname} Space")
      space.setThermalZone(zone)
      zones << zone
      candidates = [] # windowed edges, for the vent choice
      counts = Hash.new(0)

      add_surface = lambda do |label, pts, outward, type|
        counts[label] += 1
        s = OpenStudio::Model::Surface.new(point_vector(orient(pts, outward), theta), model)
        s.setName("#{zname} #{label} #{counts[label]}")
        s.setSpace(space)
        s.setSurfaceType(type)
        s
      end

      # Floor
      floor = add_surface.call('Floor', [[0, oy, 0], [len, oy, 0], [len, oy + w, 0], [0, oy + w, 0]], [0, 0, -1], 'Floor')
      floor.setConstruction(floor_construction)
      if o['floor'] == 'ground'
        floor.setOutsideBoundaryCondition('Ground')
      else
        kiva = OpenStudio::Model::FoundationKiva.new(model)
        kiva.setName("#{lib::PREFIX}Kiva #{zname}")
        floor.setOutsideBoundaryCondition('Foundation')
        floor.setAdjacentFoundation(kiva)
        perimeter = 2.0 * w + (i.zero? ? len : 0.0) + (i == nspans - 1 ? len : 0.0)
        floor.createSurfacePropertyExposedFoundationPerimeter('TotalExposedPerimeter', perimeter)
      end

      # Long faces along the ridge, one per profile edge
      (0...prof.length - 1).each do |k|
        y1, z1 = prof[k]
        y2, z2 = prof[k + 1]
        dy = y2 - y1
        dz = z2 - z1
        edge_len = Math.hypot(dy, dz)
        next if edge_len < EPS
        ny = -dz / edge_len
        nz = dy / edge_len
        type = nz > 0.5 ? 'RoofCeiling' : 'Wall'
        vertical = dy.abs < EPS
        quad = [[0, oy + y1, z1], [len, oy + y1, z1], [len, oy + y2, z2], [0, oy + y2, z2]]
        s = add_surface.call(type == 'Wall' ? 'Wall' : 'Roof', quad, [0, ny, nz], type)
        interior = vertical && ((y1 >= w - EPS && i < nspans - 1) || (y1 <= EPS && i > 0))
        if interior
          s.setConstruction(air)
          if y1 <= EPS
            s.setAdjacentSurface(back_interior) # front wall of this span meets the back wall of the previous one
          else
            back_interior = s
          end
          next
        end
        lean_back = form == 'lean_to' && vertical && y1 >= w - EPS
        if lean_back
          s.setConstruction(wall)
          s.setOutsideBoundaryCondition('Adiabatic') if o['back_wall'] == 'adiabatic'
          next
        end
        s.setConstruction(frame)
        win = OpenStudio::Model::SubSurface.new(point_vector(scale_about_centroid(orient(quad, [0, ny, nz]), Math.sqrt(o['glazed_fraction'])), theta), model)
        win.setName("#{s.nameString} Window")
        win.setSurface(s)
        win.setSubSurfaceType('FixedWindow')
        candidates << { sub: win, mid_y: (y1 + y2) / 2.0, mid_z: (z1 + z2) / 2.0, vertical: vertical }
      end

      # End walls: vertical strips under each sloped profile edge
      [[0.0, [-1, 0, 0], 'End Start'], [len, [1, 0, 0], 'End Finish']].each do |x, outward, label|
        (0...prof.length - 1).each do |k|
          y1, z1 = prof[k]
          y2, z2 = prof[k + 1]
          next if (y2 - y1).abs < EPS
          pts = [[x, oy + y1, 0.0], [x, oy + y2, 0.0], [x, oy + y2, z2], [x, oy + y1, z1]]
          pts = pts.each_with_index.reject { |p, j| p == pts[j - 1] }.map(&:first) # drop repeated corners (triangle strips)
          next if pts.length < 3
          s = add_surface.call(label, pts, outward, 'Wall')
          s.setConstruction(frame)
          win = OpenStudio::Model::SubSurface.new(point_vector(scale_about_centroid(orient(pts, outward), Math.sqrt(o['glazed_fraction'])), theta), model)
          win.setName("#{s.nameString} Window")
          win.setSurface(s)
          win.setSubSurfaceType('FixedWindow')
        end
      end

      choose_vent(candidates, o, form, w, g)&.tap do |c|
        c[:sub].setSubSurfaceType('OperableWindow')
        c[:sub].setName("#{zname} Vent")
      end
    end
    zones
  end

  # Picks the one window of a zone that becomes the vent.
  def choose_vent(candidates, o, form, w, g)
    return nil if o['vent'] == 'none' || candidates.empty?
    back = candidates.select { |c| c[:mid_y] > w / 2.0 + EPS }
    roof_vent = lambda do
      if form == 'lean_to'
        candidates.find { |c| !c[:vertical] }
      else
        back.reject { |c| c[:vertical] && g > 0 }.max_by { |c| c[:mid_z] } || back.max_by { |c| c[:mid_z] }
      end
    end
    return roof_vent.call if o['vent'] == 'roof'
    side =
      if form == 'lean_to'
        candidates.find { |c| c[:vertical] } # the glazed front wall
      elsif g > 0
        back.find { |c| c[:vertical] }
      else
        back.min_by { |c| c[:mid_z] } # arch from the ground: lowest back facet
      end
    side || roof_vent.call
  end

  def apply(model, o, log = nil)
    lib = GreenhouseLabPresets
    raise ArgumentError, 'The model already has spaces. Apply this measure to an empty model, or use the Greenhouse Preset measure on existing geometry.' unless model.getSpaces.empty?
    zones = build(model, o)
    summary = { 'form' => o['form'], 'zones' => zones.map(&:nameString) }
    summary['cover_windows'] = lib.apply_cover(model, zones, o['cover'], 'all_glazing')
    inf = lib.apply_infiltration(model, zones, o['infiltration'])
    summary['infiltration_ach'] = inf[:ach]
    crop = lib.apply_crop(model, zones, o['crop'], o['hvac'], o['day_start_hour'], o['day_end_hour'])
    summary['ideal_loads'] = crop[:ideal_loads]
    summary['warnings'] = inf[:warnings] + crop[:warnings]
    if o['floor'] == 'ground'
      summary['warnings'] << 'The floor uses the Ground boundary: set Site:GroundTemperature:BuildingSurface for your site, otherwise EnergyPlus uses 18 C in every month.'
    end
    summary['screen_windows'] = lib.apply_screen(model, zones, o['screen'], o['day_start_hour'], o['day_end_hour'])
    summary['solar_distribution'] = lib.set_solar_distribution(model)
    spaces = zones.flat_map { |z| z.spaces.to_a }
    summary['floor_area_m2'] = spaces.sum(&:floorArea).round(3)
    summary['glazed_area_m2'] = model.getSubSurfaces.sum(&:grossArea).round(3)
    summary['volume_m3'] = spaces.sum(&:volume).round(3)
    log&.call("Built #{zones.length} zone(s): floor #{summary['floor_area_m2']} m2, glazing #{summary['glazed_area_m2']} m2, volume #{summary['volume_m3']} m3.")
    log&.call("Solar distribution #{summary['solar_distribution']}.")
    summary
  end

  def run(model, runner, user_arguments)
    super(model, runner, user_arguments)
    return false unless runner.validateUserArguments(arguments(model), user_arguments)
    begin
      o = read_options(runner, user_arguments)
      unless model.getSpaces.empty?
        runner.registerError('The model already has spaces. Apply this measure to an empty model, or use the Greenhouse Preset measure on existing geometry.')
        return false
      end
      validate(o)
      apply(model.clone.to_Model, o) # dry run: any error leaves the real model untouched
      summary = apply(model, o, ->(msg) { runner.registerInfo(msg) })
      summary['warnings'].each { |w| runner.registerWarning(w) }
      runner.registerValue('zones', summary['zones'].length.to_f)
      runner.registerValue('floor_area_m_2', summary['floor_area_m2'])
      runner.registerValue('glazed_area_m_2', summary['glazed_area_m2'])
      runner.registerValue('volume_m_3', summary['volume_m3'])
      runner.registerValue('solar_distribution', summary['solar_distribution'])
      runner.registerFinalCondition(JSON.generate(summary))
      true
    rescue ArgumentError => e
      runner.registerError(e.message)
      false
    rescue StandardError => e
      runner.registerError("#{e.class}: #{e.message}")
      false
    end
  end
end

GreenhouseLabGeometry.new.registerWithApplication
