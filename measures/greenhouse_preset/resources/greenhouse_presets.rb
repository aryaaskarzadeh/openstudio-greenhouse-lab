# Shared library for the Greenhouse Lab preset and geometry measures.
# This file and greenhouse_data.json are kept byte-identical in both measure folders.
require 'json'

module GreenhouseLabPresets
  PREFIX ||= 'Greenhouse Lab '
  HVAC_MODES ||= %w[keep free_running ideal_heating ideal_heating_cooling].freeze
  COVER_SCOPES ||= %w[all_glazing roof_only].freeze
  GLAZING_TYPES ||= %w[FixedWindow OperableWindow Skylight GlassDoor].freeze
  CONVEX_TOLERANCE ||= 1e-6

  # DATA is loaded lazily on first use (GreenhouseLabPresets::DATA or .data).
  def self.data
    @data ||= JSON.parse(File.read(File.join(__dir__, 'greenhouse_data.json')))
  end

  def self.const_missing(name)
    return data if name == :DATA
    super
  end

  def self.ids(section)
    data.fetch(section).keys
  end

  def self.lookup(section, id)
    data.fetch(section)[id] || raise(ArgumentError, "Unknown #{section} id '#{id}'. Choose one of: #{ids(section).join(', ')}.")
  end

  def self.check_hours(day_start, day_end)
    ok = day_start.is_a?(Integer) && day_end.is_a?(Integer) && (0..23).cover?(day_start) && (1..24).cover?(day_end) && day_start < day_end
    raise ArgumentError, 'Day hours: start must be 0..23, end must be 1..24, and start must be before end.' unless ok
  end

  # ---------------------------------------------------------------- helpers
  def self.zone_spaces(zone)
    zone.spaces.to_a
  end

  def self.zone_surfaces(zone)
    zone_spaces(zone).flat_map { |s| s.surfaces.to_a }
  end

  def self.zone_subsurfaces(zone)
    zone_surfaces(zone).flat_map { |s| s.subSurfaces.to_a }
  end

  def self.base_surface(sub)
    sub.surface.is_initialized ? sub.surface.get : nil
  end

  def self.title(key)
    key.split('_').map(&:capitalize).join(' ')
  end

  # Day schedule with value `day_value` between day_start and day_end and `night_value` otherwise.
  def self.write_day(day, day_start, day_end, day_value, night_value)
    day.clearValues
    points = if day_start.zero? && day_end == 24 then [[24, day_value]]
             elsif day_start.zero? then [[day_end, day_value], [24, night_value]]
             elsif day_end == 24 then [[day_start, night_value], [24, day_value]]
             else [[day_start, night_value], [day_end, day_value], [24, night_value]]
             end
    points.each { |hour, value| day.addValue(OpenStudio::Time.new(0, hour, 0, 0), value) }
  end

  # ScheduleTypeLimits reused by name: :temperature (degrees C) or :fractional (0..1, also used for 0/1 on-off schedules).
  def self.type_limits(model, kind)
    name = PREFIX + (kind == :temperature ? 'Temperature Limits' : 'Fractional Limits')
    found = model.getScheduleTypeLimitsByName(name)
    return found.get if found.is_initialized
    l = OpenStudio::Model::ScheduleTypeLimits.new(model)
    l.setName(name)
    l.setNumericType('Continuous')
    if kind == :temperature
      l.setLowerLimitValue(-100.0)
      l.setUpperLimitValue(200.0)
      l.setUnitType('Temperature')
    else
      l.setLowerLimitValue(0.0)
      l.setUpperLimitValue(1.0)
      l.setUnitType('Dimensionless')
    end
    l
  end

  def self.ruleset(model, name, kind)
    existing = model.getScheduleRulesetByName(name)
    s = existing.is_initialized ? existing.get : OpenStudio::Model::ScheduleRuleset.new(model)
    s.setName(name)
    s.setScheduleTypeLimits(type_limits(model, kind))
    s
  end

  def self.day_night_schedule(model, name, day_start, day_end, day_value, night_value, kind = :temperature)
    s = ruleset(model, name, kind)
    write_day(s.defaultDaySchedule, day_start, day_end, day_value, night_value)
    s
  end

  def self.constant_schedule(model, name, value, kind = :temperature)
    s = ruleset(model, name, kind)
    day = s.defaultDaySchedule
    day.clearValues
    day.addValue(OpenStudio::Time.new(0, 24, 0, 0), value)
    s
  end

  # ------------------------------------------------------------- constructions
  def self.opaque_construction(model, key)
    layers = data.fetch('opaque').fetch(key) { raise ArgumentError, "Unknown opaque construction '#{key}'." }
    name = PREFIX + title(key)
    existing = model.getConstructionByName(name)
    return existing.get if existing.is_initialized
    vector = OpenStudio::Model::MaterialVector.new
    layers.each do |l|
      mname = PREFIX + l['name']
      found = model.getStandardOpaqueMaterialByName(mname)
      mat = found.is_initialized ? found.get : OpenStudio::Model::StandardOpaqueMaterial.new(model)
      mat.setName(mname)
      mat.setRoughness(l['roughness'])
      mat.setThickness(l['thickness_m'])
      mat.setConductivity(l['conductivity_w_mk'])
      mat.setDensity(l['density_kg_m3'])
      mat.setSpecificHeat(l['specific_heat_j_kgk'])
      vector << mat
    end
    c = OpenStudio::Model::Construction.new(model)
    c.setName(name)
    c.setLayers(vector)
    c
  end

  def self.glazing_material(model, l)
    name = PREFIX + l['name']
    found = model.getStandardGlazingByName(name)
    g = found.is_initialized ? found.get : OpenStudio::Model::StandardGlazing.new(model)
    g.setName(name)
    g.setOpticalDataType('SpectralAverage')
    g.setThickness(l['thickness_m'])
    g.setSolarTransmittanceatNormalIncidence(l['solar_transmittance'])
    g.setFrontSideSolarReflectanceatNormalIncidence(l['solar_reflectance_front'])
    g.setBackSideSolarReflectanceatNormalIncidence(l['solar_reflectance_back'])
    g.setVisibleTransmittanceatNormalIncidence(l['visible_transmittance'])
    g.setFrontSideVisibleReflectanceatNormalIncidence(l['visible_reflectance_front'])
    g.setBackSideVisibleReflectanceatNormalIncidence(l['visible_reflectance_back'])
    g.setInfraredTransmittanceatNormalIncidence(l['ir_transmittance'])
    g.setFrontSideInfraredHemisphericalEmissivity(l['emissivity_front'])
    g.setBackSideInfraredHemisphericalEmissivity(l['emissivity_back'])
    g.setConductivity(l['conductivity_w_mk'])
    g
  end

  def self.gas_material(model, l)
    name = PREFIX + l['name']
    found = model.getGasByName(name)
    return found.get if found.is_initialized
    g = OpenStudio::Model::Gas.new(model, l['gas'] || 'Air', l['thickness_m'])
    g.setName(name)
    g
  end

  # A rigid sheet that is opaque to long-wave radiation (polycarbonate, acrylic) from its
  # published whole-sheet U-value, solar heat gain coefficient and light transmittance.
  # SimpleGlazingSystem has no infrared transmittance field, so films never use it.
  def self.simple_material(model, l)
    name = PREFIX + l['name']
    found = model.getSimpleGlazingByName(name)
    g = found.is_initialized ? found.get : OpenStudio::Model::SimpleGlazing.new(model)
    g.setName(name)
    g.setUFactor(l['u_w_m2k'])
    g.setSolarHeatGainCoefficient(l['shgc'])
    g.setVisibleTransmittance(l['visible_transmittance'])
    g
  end

  def self.cover_construction(model, id)
    cover = lookup('covers', id)
    name = PREFIX + cover['name']
    existing = model.getConstructionByName(name)
    return existing.get if existing.is_initialized
    vector = OpenStudio::Model::MaterialVector.new
    cover['layers'].each do |l|
      case l['type']
      when 'glazing' then vector << glazing_material(model, l)
      when 'gas' then vector << gas_material(model, l)
      when 'simple' then vector << simple_material(model, l)
      else raise ArgumentError, "Unknown cover layer type '#{l['type']}'."
      end
    end
    c = OpenStudio::Model::Construction.new(model)
    c.setName(name)
    c.setLayers(vector)
    c
  end

  # ------------------------------------------------------------------- cover
  # Returns the number of subsurfaces changed.
  def self.apply_cover(model, zones, id, scope)
    raise ArgumentError, "Unknown cover scope '#{scope}'. Choose one of: #{COVER_SCOPES.join(', ')}." unless COVER_SCOPES.include?(scope)
    construction = cover_construction(model, id)
    count = 0
    zones.each do |zone|
      zone_subsurfaces(zone).each do |sub|
        next unless GLAZING_TYPES.include?(sub.subSurfaceType)
        base = base_surface(sub)
        next unless base && base.outsideBoundaryCondition == 'Outdoors'
        next if scope == 'roof_only' && base.surfaceType != 'RoofCeiling'
        sub.setConstruction(construction)
        count += 1
      end
    end
    count
  end

  # ----------------------------------------------------------- infiltration
  # Returns {count:, ach:, warnings: [...]}.
  def self.apply_infiltration(model, zones, id)
    ach = lookup('infiltration', id)['ach']
    warnings = []
    count = 0
    zones.each do |zone|
      zone_spaces(zone).each do |space|
        space.spaceInfiltrationDesignFlowRates.each(&:remove)
        # Other infiltration objects on the space would add to the new rate: remove them too.
        others = space.spaceInfiltrationEffectiveLeakageAreas.to_a + space.spaceInfiltrationFlowCoefficients.to_a
        unless others.empty?
          warnings << "Removed #{others.size} other infiltration object(s) (effective leakage area or flow coefficient) from '#{space.nameString}' so infiltration is not counted twice."
          others.each(&:remove)
        end
        if space.spaceType.is_initialized
          st = space.spaceType.get
          n = st.spaceInfiltrationDesignFlowRates.size + st.spaceInfiltrationEffectiveLeakageAreas.size + st.spaceInfiltrationFlowCoefficients.size
          warnings << "Space type '#{st.nameString}' of '#{space.nameString}' carries #{n} infiltration object(s); they were not changed and add to the new rate." if n > 0
        end
        inf = OpenStudio::Model::SpaceInfiltrationDesignFlowRate.new(model)
        inf.setName("#{PREFIX}Infiltration #{space.nameString}")
        inf.setSpace(space)
        inf.setAirChangesperHour(ach)
        inf.setConstantTermCoefficient(1.0)
        inf.setTemperatureTermCoefficient(0.0)
        inf.setVelocityTermCoefficient(0.0)
        inf.setVelocitySquaredTermCoefficient(0.0)
        inf.setSchedule(model.alwaysOnDiscreteSchedule)
        count += 1
      end
    end
    { count: count, ach: ach, warnings: warnings }
  end

  # -------------------------------------------------------------------- crop
  def self.ideal_loads(zone)
    zone.equipment.map(&:to_ZoneHVACIdealLoadsAirSystem).select(&:is_initialized).map(&:get)
  end

  def self.remove_old_setpoint_schedules(model, zone, keep)
    keep_handles = keep.map { |s| s.handle.to_s }
    model.getScheduleRulesets.each do |s|
      n = s.nameString
      next unless n.start_with?(PREFIX) && (n.end_with?(" Heating #{zone.nameString}") || n.end_with?(" Cooling #{zone.nameString}"))
      s.remove unless keep_handles.include?(s.handle.to_s)
    end
  end

  # Returns {thermostats:, ideal_loads:}.
  def self.apply_crop(model, zones, id, hvac, day_start, day_end)
    raise ArgumentError, "Unknown hvac mode '#{hvac}'. Choose one of: #{HVAC_MODES.join(', ')}." unless HVAC_MODES.include?(hvac)
    check_hours(day_start, day_end)
    crop = id == 'none' ? nil : lookup('crops', id)
    raise ArgumentError, 'Choose a crop to set heating (crop none works only with hvac free_running or keep).' if crop.nil? && hvac.start_with?('ideal')
    if crop && hvac == 'ideal_heating_cooling' && crop['cooling_c'].nil?
      raise ArgumentError, "Crop '#{id}' has no cooling setpoint in the data (it is not cooled). Use hvac ideal_heating or choose another crop."
    end
    if crop && crop['cooling_c'] && [crop['heating_day_c'], crop['heating_night_c']].max > crop['cooling_c']
      raise ArgumentError, "Crop '#{id}' heats above its cooling setpoint (#{crop['heating_day_c']} > #{crop['cooling_c']} C); fix the crop data."
    end
    result = { thermostats: 0, ideal_loads: 0, warnings: [] }
    zones.each do |zone|
      zname = zone.nameString
      if hvac == 'free_running'
        ideal_loads(zone).each(&:remove)
        other = zone.equipment.reject { |e| e.to_ZoneHVACIdealLoadsAirSystem.is_initialized }
        if !other.empty? || !zone.airLoopHVACs.empty?
          # Real HVAC needs its thermostat: leave the zone conditioned rather than break the system.
          result[:warnings] << "Zone '#{zname}' has other HVAC equipment; its thermostat was kept and it is not free-running."
          next
        end
        t = zone.thermostatSetpointDualSetpoint
        t.get.remove if t.is_initialized
        next
      end
      thermostat = zone.thermostatSetpointDualSetpoint
      next if hvac == 'keep' && (crop.nil? || !thermostat.is_initialized)
      heating = day_night_schedule(model, "#{PREFIX}#{crop['name']} Heating #{zname}", day_start, day_end, crop['heating_day_c'], crop['heating_night_c'])
      cooling_c = hvac == 'ideal_heating' || crop['cooling_c'].nil? ? 60.0 : crop['cooling_c'] # 60 C = effectively no cooling
      cooling = constant_schedule(model, "#{PREFIX}#{crop['name']} Cooling #{zname}", cooling_c)
      tstat = thermostat.is_initialized ? thermostat.get : OpenStudio::Model::ThermostatSetpointDualSetpoint.new(model)
      tstat.setName("#{PREFIX}Thermostat #{zname}") unless thermostat.is_initialized
      tstat.setHeatingSetpointTemperatureSchedule(heating)
      tstat.setCoolingSetpointTemperatureSchedule(cooling)
      zone.setThermostatSetpointDualSetpoint(tstat)
      remove_old_setpoint_schedules(model, zone, [heating, cooling])
      result[:thermostats] += 1
      next if hvac == 'keep'
      loads = ideal_loads(zone)
      ideal = loads.first || OpenStudio::Model::ZoneHVACIdealLoadsAirSystem.new(model)
      loads.drop(1).each(&:remove)
      ideal.setName("#{PREFIX}Ideal Loads #{zname}")
      ideal.addToThermalZone(zone) unless ideal.thermalZone.is_initialized
      ideal.setHeatingLimit('NoLimit')
      if hvac == 'ideal_heating'
        ideal.setCoolingLimit('LimitCapacity')
        ideal.setMaximumTotalCoolingCapacity(0.0)
      else
        ideal.setCoolingLimit('NoLimit')
      end
      ideal.setDehumidificationControlType('None')
      ideal.setHumidificationControlType('None')
      result[:ideal_loads] += 1
    end
    result
  end

  # ------------------------------------------------------------------ screen
  def self.remove_screens(model, zones)
    controls = {}
    zones.each do |zone|
      zone_subsurfaces(zone).each do |sub|
        sub.shadingControls.each { |c| controls[c.handle.to_s] = c if c.nameString.start_with?(PREFIX + 'Screen ') }
      end
    end
    controls.each_value(&:remove)
    model.getShades.each { |m| m.remove if m.nameString.start_with?(PREFIX) && m.directUseCount.zero? }
  end

  # Night energy screen on the roof windows (never operable windows). Returns the number of windows covered.
  def self.apply_screen(model, zones, id, day_start, day_end)
    check_hours(day_start, day_end)
    screen = id == 'none' ? nil : lookup('screens', id)
    remove_screens(model, zones)
    return 0 unless screen
    mname = PREFIX + screen['name']
    found = model.getShadeByName(mname)
    material = found.is_initialized ? found.get : OpenStudio::Model::Shade.new(model)
    material.setName(mname)
    material.setSolarTransmittance(screen['solar_transmittance'])
    material.setSolarReflectance(screen['solar_reflectance'])
    material.setVisibleTransmittance(screen['visible_transmittance'])
    material.setVisibleReflectance(screen['visible_reflectance'])
    material.setThermalHemisphericalEmissivity(screen['emissivity'])
    material.setThermalTransmittance(screen['ir_transmittance'])
    material.setThickness(screen['thickness_m'])
    material.setConductivity(screen['conductivity_w_mk'])
    material.setShadetoGlassDistance(screen['shade_to_glass_m'])
    count = 0
    zones.each do |zone|
      windows = zone_subsurfaces(zone).select do |sub|
        base = base_surface(sub)
        %w[FixedWindow Skylight].include?(sub.subSurfaceType) && base && base.surfaceType == 'RoofCeiling'
      end
      next if windows.empty?
      # 1 = screen allowed (night), 0 = screen open (day)
      schedule = day_night_schedule(model, "#{PREFIX}Screen Night #{zone.nameString}", day_start, day_end, 0.0, 1.0, :fractional)
      control = OpenStudio::Model::ShadingControl.new(material)
      control.setName("#{PREFIX}Screen #{zone.nameString}")
      control.setShadingType('InteriorShade')
      control.setShadingControlType('OnIfScheduleAllows')
      control.setSchedule(schedule)
      windows.each { |w| w.addShadingControl(control) }
      count += windows.length
    end
    count
  end

  # ------------------------------------------------------------------ solar
  def self.world_polygons(zone)
    zone.spaces.flat_map do |space|
      t = space.transformation
      space.surfaces.map { |s| OpenStudio::Point3dVector.new(s.vertices.map { |p| t * p }) }
    end
  end

  # Zones with more surface planes than this are not tested (the test is planes x vertices); they count as
  # not convex, which selects the safe FullExterior distribution.
  CONVEX_MAX_PLANES ||= 400

  # True if every vertex of the zone lies on or behind the plane of every surface of the zone.
  # Vertices are de-duplicated and the arithmetic is done on plain Ruby floats, not on SWIG vectors.
  def self.convex_zone?(zone)
    polys = world_polygons(zone)
    return false if polys.size > CONVEX_MAX_PLANES
    seen = {}
    polys.each do |poly|
      poly.each { |p| seen[[p.x.round(6), p.y.round(6), p.z.round(6)]] ||= [p.x, p.y, p.z] }
    end
    points = seen.values
    polys.all? do |poly|
      n = OpenStudio.getOutwardNormal(poly)
      next false unless n.is_initialized
      n = n.get
      nx, ny, nz = n.x, n.y, n.z
      o = poly.first
      ox, oy, oz = o.x, o.y, o.z
      points.all? { |x, y, z| nx * (x - ox) + ny * (y - oy) + nz * (z - oz) <= CONVEX_TOLERANCE }
    end
  end

  # FullInteriorAndExterior needs convex zones and no zones merged by air boundaries; otherwise FullExterior.
  def self.set_solar_distribution(model)
    zones = model.getThermalZones.reject { |z| z.spaces.empty? }
    air_boundary = model.getSurfaces.any? { |s| s.construction.is_initialized && s.construction.get.to_ConstructionAirBoundary.is_initialized }
    value = !air_boundary && zones.all? { |z| convex_zone?(z) } ? 'FullInteriorAndExterior' : 'FullExterior'
    model.getSimulationControl.setSolarDistribution(value)
    value
  end
end
