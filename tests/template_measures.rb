# Tests for the Greenhouse Lab Preset and Geometry measures.
# Run: openstudio tests/template_measures.rb   (works on OpenStudio SDK 3.10 and 3.11)
require 'json'
require_relative '../measures/greenhouse_preset/measure'
require_relative '../measures/greenhouse_geometry/measure'
require_relative 'support/measure_outputs'

PREFIX = GreenhouseLabPresets::PREFIX
DATA = JSON.parse(File.read(File.expand_path('../measures/greenhouse_preset/resources/greenhouse_data.json', __dir__)))
PE = DATA['covers']['single_pe']
PE_LAYER = PE['layers'].first
DOUBLE_PE = DATA['covers']['double_pe']
GLASS_LAYER = DATA['covers']['single_glass']['layers'].first
POOR_ACH = DATA['infiltration']['old_glass_poor']['ach']
GOOD_ACH = DATA['infiltration']['new_double_film']['ach']
TOMATO = DATA['crops']['tomato']
LETTUCE = DATA['crops']['lettuce']
POINSETTIA = DATA['crops']['poinsettia']
SCREEN = DATA['screens']['energy_screen']
PRESET_DIR = File.expand_path('../measures/greenhouse_preset', __dir__)
GEOMETRY_DIR = File.expand_path('../measures/greenhouse_geometry', __dir__)

def check(condition, message)
  raise "FAIL: #{message}" unless condition
end

def close?(a, b, rel = 1e-6)
  (a - b).abs <= rel * [a.abs, b.abs, 1.0].max
end

# A measure run makes its OSRunner capture std::cout and std::cerr, saving the stream
# buffer in use, which may belong to the previous runner. Only incrementStep, reset or the
# destructor restore them, and a test runner has no workflow step to increment. Runners freed
# out of order by Ruby then write into a buffer that is already gone: heap corruption, seen
# as a segfault in OSRunner::restoreStreams or an abort when OpenStudio exits (Linux).
# So every run is closed here: keep a copy of the result, then reset the runner, which
# restores the streams in order. OSRunner#result returns a copy that survives the reset.
Finished = Struct.new(:result)

def finish(runner)
  result = runner.result
  runner.reset
  Finished.new(result)
end

def run_measure(measure, model, values)
  runner = OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new)
  args = OpenStudio::Measure.convertOSArgumentVectorToMap(measure.arguments(model))
  values.each do |id, v|
    x = args[id].clone
    raise "Cannot set #{id}=#{v}" unless x.setValue(v)
    args[id] = x
  end
  ok = measure.run(model, runner, args)
  runner = finish(runner)
  check_registered_outputs(measure, runner.result) if ok
  warn "ERR: #{runner.result.errors.map(&:logMessage)}" if !ok && ENV['DEBUG_T']
  [ok, runner]
end

def build_greenhouse(values = {})
  model = OpenStudio::Model::Model.new
  ok, runner = run_measure(GreenhouseLabGeometry.new, model, values)
  check(ok, "geometry build failed for #{values}: #{runner.result.errors.map(&:logMessage)}")
  model
end

def centroid_of(points)
  n = points.length.to_f
  [points.sum(&:x) / n, points.sum(&:y) / n, points.sum(&:z) / n]
end

# ------------------------------------------------------------------ 1. descriptions and resources
[GreenhouseLabPreset.new, GreenhouseLabGeometry.new].each do |measure|
  empty = OpenStudio::Model::Model.new
  args = measure.arguments(empty)
  check(args.size > 8, "#{measure.name}: argument list too short")
  args.each { |a| check(!a.description.to_s.strip.empty?, "#{measure.name}: argument #{a.name} has no description") }
  check(args.all? { |a| !a.displayName.to_s.empty? }, "#{measure.name}: argument without display name")
end
puts 'PASS: every argument of both measures has a display name and a description'

%w[greenhouse_presets.rb greenhouse_data.json].each do |f|
  check(File.binread(File.join(PRESET_DIR, 'resources', f)) == File.binread(File.join(GEOMETRY_DIR, 'resources', f)), "resources/#{f} differs between the two measures")
end
puts 'PASS: shared library and data file are byte-identical in both measures'

# ------------------------------------------------------------------ 2. geometry
cases = [
  ['lean_to', { 'form' => 'lean_to', 'span_m' => 5.0, 'length_m' => 12.0, 'gutter_height_m' => 2.2, 'ridge_height_m' => 3.6 }, 1],
  ['lean_to from ground', { 'form' => 'lean_to', 'span_m' => 9.0, 'length_m' => 60.0, 'gutter_height_m' => 0.0, 'ridge_height_m' => 4.5 }, 1],
  ['lean_to adiabatic', { 'form' => 'lean_to', 'span_m' => 5.0, 'length_m' => 12.0, 'back_wall' => 'adiabatic', 'vent' => 'side' }, 1],
  ['gable', { 'form' => 'gable' }, 1],
  ['quonset', { 'form' => 'quonset' }, 1],
  ['quonset from ground (ellipse)', { 'form' => 'quonset', 'gutter_height_m' => 0.0, 'ridge_height_m' => 6.0, 'arch_facets' => 10, 'vent' => 'side' }, 1],
  ['gothic', { 'form' => 'gothic', 'ridge_height_m' => 7.5, 'arch_facets' => 9 }, 1],
  ['venlo', { 'form' => 'venlo', 'span_m' => 6.4, 'ridge_height_m' => 5.0 }, 1],
  ['gable 3 spans', { 'form' => 'gable', 'spans' => 3 }, 3],
  ['gable 3 spans side vent', { 'form' => 'gable', 'spans' => 3, 'vent' => 'side', 'azimuth_deg' => 135.0 }, 3],
  ['gothic low rise A', { 'form' => 'gothic', 'span_m' => 8.2, 'gutter_height_m' => 3.05, 'ridge_height_m' => 5.1 }, 1],
  ['gothic low rise B', { 'form' => 'gothic', 'span_m' => 9.14, 'gutter_height_m' => 1.22, 'ridge_height_m' => 3.76, 'length_m' => 30.0 }, 1],
  ['gothic low rise C', { 'form' => 'gothic', 'span_m' => 9.6, 'gutter_height_m' => 4.0, 'ridge_height_m' => 6.0 }, 1],
  ['gothic low rise 2 spans', { 'form' => 'gothic', 'span_m' => 8.2, 'gutter_height_m' => 3.05, 'ridge_height_m' => 5.1, 'spans' => 2 }, 2],
  ['gothic 2 spans', { 'form' => 'gothic', 'spans' => 2, 'ridge_height_m' => 7.5 }, 2]
]
cases.each do |label, values, nspans|
  model = build_greenhouse(values.merge('infiltration' => 'old_glass_poor'))
  zones = model.getThermalZones
  check(zones.size == nspans, "#{label}: expected #{nspans} zones, got #{zones.size}")
  span = values['span_m'] || 9.1
  length = values['length_m'] || 30.5
  check(close?(model.getSpaces.sum(&:floorArea), span * length * nspans), "#{label}: floor area #{model.getSpaces.sum(&:floorArea)}")
  zones.each do |zone|
    check(GreenhouseLabPresets.convex_zone?(zone), "#{label}: zone #{zone.nameString} is not convex")
    check(zone.spaces.all? { |s| s.volume > 0 }, "#{label}: zero volume")
    # every surface faces away from the zone centroid
    pts = zone.spaces.flat_map { |s| s.surfaces.flat_map { |f| f.vertices.to_a } }
    c = centroid_of(pts)
    zone.spaces.flat_map { |s| s.surfaces.to_a }.each do |f|
      fc = centroid_of(f.vertices.to_a)
      n = f.outwardNormal
      check(n.x * (fc[0] - c[0]) + n.y * (fc[1] - c[1]) + n.z * (fc[2] - c[2]) > 0, "#{label}: #{f.nameString} normal points inward")
    end
    ops = zone.spaces.flat_map { |s| s.surfaces.flat_map { |f| f.subSurfaces.select { |w| w.subSurfaceType == 'OperableWindow' } } }
    check(ops.size == 1, "#{label}: #{zone.nameString} has #{ops.size} operable windows")
    check(ops.first.nameString == "#{zone.nameString} Vent", "#{label}: vent name #{ops.first.nameString}")
  end
  model.getSubSurfaces.each do |w|
    check([3, 4].include?(w.vertices.size), "#{label}: #{w.nameString} has #{w.vertices.size} vertices")
    base = w.surface.get
    check(w.grossArea > 0 && w.grossArea < base.grossArea, "#{label}: #{w.nameString} not inside its surface")
    check(w.subSurfaceType != 'Skylight', "#{label}: skylight created")
    check(w.construction.is_initialized && w.construction.get.nameString.start_with?(PREFIX), "#{label}: window without cover")
  end
  glazed = model.getSubSurfaces.sum(&:grossArea)
  check(glazed > 0, "#{label}: no glazing")
  want = nspans == 1 ? 'FullInteriorAndExterior' : 'FullExterior'
  check(model.getSimulationControl.solarDistribution == want, "#{label}: solar distribution #{model.getSimulationControl.solarDistribution}")
  check(model.getSpaceInfiltrationDesignFlowRates.size == nspans && model.getSpaceInfiltrationDesignFlowRates.all? { |i| close?(i.airChangesperHour.get, POOR_ACH) }, "#{label}: infiltration")
  if nspans > 1
    check(model.getSurfaces.count { |s| s.outsideBoundaryCondition == 'Surface' } == 2 * (nspans - 1), "#{label}: interior walls not matched")
  end
end
puts 'PASS: all forms build convex, closed, correctly oriented zones with 3-4 vertex windows, one vent per zone and the right solar distribution'

# Roof/side vent placement
gable = build_greenhouse('form' => 'gable')
vent = gable.getSubSurfaces.find { |w| w.subSurfaceType == 'OperableWindow' }
check(vent.surface.get.surfaceType == 'RoofCeiling' && vent.outwardNormal.y > 0, 'gable roof vent is not the leeward (back) roof slope')
side = build_greenhouse('form' => 'gable', 'vent' => 'side').getSubSurfaces.find { |w| w.subSurfaceType == 'OperableWindow' }
check(side.surface.get.surfaceType == 'Wall' && side.outwardNormal.y > 0.99, 'gable side vent is not the back side wall')
nov = build_greenhouse('form' => 'gable', 'vent' => 'none')
check(nov.getSubSurfaces.none? { |w| w.subSurfaceType == 'OperableWindow' }, 'vent none still has an operable window')
puts 'PASS: vent placement (leeward roof, back side wall, none)'

# lean_to starting on the ground: triangular end walls, roof vent, no front wall
lg = build_greenhouse('form' => 'lean_to', 'span_m' => 9.0, 'length_m' => 60.0, 'gutter_height_m' => 0.0, 'ridge_height_m' => 4.5)
ends = lg.getSurfaces.select { |x| x.nameString.include?(' End ') }
check(ends.size == 2 && ends.all? { |x| x.vertices.size == 3 }, 'lean_to from ground: end walls should be triangles')
check(lg.getSurfaces.none? { |x| x.surfaceType == 'Wall' && !x.nameString.include?(' End ') && x.outwardNormal.y < -0.99 }, 'lean_to from ground has a front wall')
lv = lg.getSubSurfaces.find { |x| x.subSurfaceType == 'OperableWindow' }
check(lv.surface.get.surfaceType == 'RoofCeiling', 'lean_to from ground: vent should be the roof window')
check(!GreenhouseLabGeometry.new.arguments(lg).map(&:name).include?('cover_scope'), 'geometry measure must not have cover_scope')
puts 'PASS: lean_to with gutter 0 (triangular end walls, roof vent) and no cover_scope in the geometry measure'

# Rotation: front faces the azimuth
{ 180.0 => [0.0, -1.0], 90.0 => [1.0, 0.0], 270.0 => [-1.0, 0.0], 0.0 => [0.0, 1.0] }.each do |az, (nx, ny)|
  m = build_greenhouse('form' => 'gable', 'azimuth_deg' => az)
  front = m.getSurfaces.find { |s| s.nameString == 'Greenhouse Wall 1' }
  n = front.subSurfaces.first.outwardNormal
  check((n.x - nx).abs < 1e-6 && (n.y - ny).abs < 1e-6, "azimuth #{az}: front window normal #{n.x.round(3)},#{n.y.round(3)}")
end
puts 'PASS: azimuth rotation (front window normal: 180 south, 90 east, 270 west, 0 north)'

# Kiva
k3 = build_greenhouse('form' => 'gable', 'spans' => 3)
check(k3.getFoundationKivas.size == 3, 'one Kiva per floor expected')
perims = k3.getSpaces.sort_by(&:nameString).map { |s| s.surfaces.find { |f| f.surfaceType == 'Floor' }.surfacePropertyExposedFoundationPerimeter.get.totalExposedPerimeter.get }
check(close?(perims[0], 30.5 + 2 * 9.1) && close?(perims[1], 2 * 9.1) && close?(perims[2], 30.5 + 2 * 9.1), "Kiva perimeters #{perims}")
check(k3.getSurfaces.select { |s| s.surfaceType == 'Floor' }.all? { |s| s.outsideBoundaryCondition == 'Foundation' }, 'floors should be Foundation')
k1 = build_greenhouse('form' => 'gable', 'floor' => 'kiva_concrete')
check(close?(k1.getSurfaces.find { |s| s.surfaceType == 'Floor' }.surfacePropertyExposedFoundationPerimeter.get.totalExposedPerimeter.get, 2 * 30.5 + 2 * 9.1), 'single span perimeter')
check(k1.getSurfaces.find { |s| s.surfaceType == 'Floor' }.construction.get.nameString.include?('Floor Concrete'), 'concrete floor construction')
gr = build_greenhouse('form' => 'gable', 'floor' => 'ground')
check(gr.getFoundationKivas.empty? && gr.getSurfaces.select { |s| s.surfaceType == 'Floor' }.all? { |s| s.outsideBoundaryCondition == 'Ground' }, 'ground floor')
puts 'PASS: Kiva floors (count, exposed perimeters, concrete variant) and ground floor option'

# Invalid input rejected, model unchanged
bad_cases = {
  'ridge below gutter' => { 'ridge_height_m' => 2.0 },
  'ridge equals gutter' => { 'ridge_height_m' => 2.4 },
  'lean_to two spans' => { 'form' => 'lean_to', 'spans' => 2 },
  'zero span' => { 'span_m' => 0.0 },
  'huge length' => { 'length_m' => 250.0 },
  'too many spans' => { 'spans' => 21 },
  'arch facets low' => { 'form' => 'quonset', 'arch_facets' => 3 },
  'glazed fraction high' => { 'glazed_fraction' => 0.99 },
  'glazed fraction low' => { 'glazed_fraction' => 0.4 },
  'multi-span arch from ground' => { 'form' => 'quonset', 'gutter_height_m' => 0.0, 'spans' => 2 },
  'steep gable' => { 'span_m' => 4.0, 'ridge_height_m' => 9.0 },
  'ideal heating without crop' => { 'hvac' => 'ideal_heating', 'crop' => 'none' },
  'bad hours' => { 'day_start_hour' => 18, 'day_end_hour' => 6 }
}
bad_cases.each do |label, values|
  m = OpenStudio::Model::Model.new
  ok, runner = run_measure(GreenhouseLabGeometry.new, m, values)
  check(!ok, "#{label}: accepted")
  check(!runner.result.errors.empty?, "#{label}: no error message")
  check(m.getSpaces.empty? && m.getConstructions.empty? && m.getThermalZones.empty? && m.getSubSurfaces.empty?, "#{label}: model changed")
end
existing = build_greenhouse('form' => 'gable')
before = existing.getSpaces.size
ok, runner = run_measure(GreenhouseLabGeometry.new, existing, {})
check(!ok && existing.getSpaces.size == before && runner.result.errors.any? { |e| e.logMessage.include?('empty model') }, 'existing spaces must be refused')
puts 'PASS: invalid dimensions and existing geometry are rejected and leave the model unchanged'

# Crop, screen and cover through the geometry measure
full = build_greenhouse('form' => 'gable', 'spans' => 2, 'crop' => 'tomato', 'hvac' => 'ideal_heating', 'screen' => 'energy_screen', 'cover' => 'single_glass')
check(full.getZoneHVACIdealLoadsAirSystems.size == 2 && full.getThermostatSetpointDualSetpoints.size == 2, 'geometry: ideal loads and thermostats')
check(full.getShadingControls.size == 2, 'geometry: one shading control per zone')
puts 'PASS: geometry measure applies crop, hvac, screen and cover through the shared library'

# ------------------------------------------------------------------ 3. preset on a simple box
def box_model
  m = OpenStudio::Model::Model.new
  pts = OpenStudio::Point3dVector.new
  [[0, 0, 0], [0, 6, 0], [4, 6, 0], [4, 0, 0]].each { |p| pts << OpenStudio::Point3d.new(*p) }
  space = OpenStudio::Model::Space.fromFloorPrint(pts, 3, m).get
  zone = OpenStudio::Model::ThermalZone.new(m)
  zone.setName('Box Zone')
  space.setThermalZone(zone)
  space.surfaces.select { |s| s.surfaceType == 'Wall' }.each { |s| s.setWindowToWallRatio(0.4) }
  roof = space.surfaces.find { |s| s.surfaceType == 'RoofCeiling' }
  [[1, 1], [2.5, 1]].each_with_index do |(x, y), i|
    v = OpenStudio::Point3dVector.new
    [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]].each { |px, py| v << OpenStudio::Point3d.new(px, py, 3.0) }
    w = OpenStudio::Model::SubSurface.new(v, m)
    w.setSurface(roof)
    w.setName("Roof window #{i}")
    w.setSubSurfaceType(i.zero? ? 'FixedWindow' : 'OperableWindow')
  end
  m
end

preset = GreenhouseLabPreset.new
box = box_model
zone = box.getThermalZones.first
windows = box.getSubSurfaces.to_a
walls = windows.select { |w| w.surface.get.surfaceType == 'Wall' }
roofs = windows.select { |w| w.surface.get.surfaceType == 'RoofCeiling' }
check(walls.size == 4 && roofs.size == 2, 'box model setup')

ok, = run_measure(preset, box, 'cover' => 'single_pe', 'cover_scope' => 'roof_only')
check(ok, 'preset roof_only cover')
check(roofs.all? { |w| w.construction.get.nameString == PREFIX + PE['name'] } && walls.none? { |w| w.construction.is_initialized && w.construction.get.nameString.start_with?(PREFIX) }, 'roof_only cover scope')
ok, = run_measure(preset, box, 'cover' => 'single_pe')
check(ok, 'preset single_pe')
cons = box.getSubSurfaces.map { |w| w.construction.get.to_Construction.get }.uniq
check(cons.size == 1 && cons.first.layers.size == 1, 'single_pe: one construction, one layer')
pe = cons.first.layers.first.to_StandardGlazing.get
check(close?(pe.infraredTransmittanceatNormalIncidence, PE_LAYER['ir_transmittance']) && close?(pe.thickness, PE_LAYER['thickness_m']) && close?(pe.solarTransmittanceatNormalIncidence.get, PE_LAYER['solar_transmittance']) && pe.opticalDataType == 'SpectralAverage', 'PE film IR transmittance, thickness and optical type')
ok, = run_measure(preset, box, 'cover' => 'double_pe')
cons = box.getSubSurfaces.map { |w| w.construction.get.to_Construction.get }.uniq
check(ok && cons.size == 1 && cons.first.layers.size == DOUBLE_PE['layers'].size && cons.first.layers[1].to_Gas.is_initialized, 'double_pe: glazing-gas-glazing')
check(close?(cons.first.layers[0].to_StandardGlazing.get.infraredTransmittanceatNormalIncidence, DOUBLE_PE['layers'][0]['ir_transmittance']), 'double_pe IR transmittance')
2.times { run_measure(preset, box, 'cover' => 'double_pe') }
check(box.getConstructions.count { |c| c.nameString == PREFIX + DOUBLE_PE['name'] } == 1, 'cover construction duplicated on re-run')
ok, runner = run_measure(preset, box, 'cover' => 'single_glass')
check(ok && box.getSubSurfaces.all? { |w| w.construction.get.to_Construction.get.layers.first.to_StandardGlazing.get.infraredTransmittanceatNormalIncidence == GLASS_LAYER['ir_transmittance'] }, 'single_glass replaces PE')
puts 'PASS: preset covers (scope, layers, IR transmittance, idempotent constructions)'

# Infiltration
before = box.getSpaceInfiltrationDesignFlowRates.size
2.times do
  ok, = run_measure(preset, box, 'infiltration' => 'old_glass_poor')
  check(ok, 'infiltration run')
end
inf = box.getSpaceInfiltrationDesignFlowRates
check(inf.size == box.getSpaces.size && close?(inf.first.airChangesperHour.get, POOR_ACH), 'infiltration replaced and idempotent')
ok, = run_measure(preset, box, 'infiltration' => 'new_double_film')
check(ok && box.getSpaceInfiltrationDesignFlowRates.size == 1 && close?(box.getSpaceInfiltrationDesignFlowRates.first.airChangesperHour.get, GOOD_ACH), 'infiltration class change')
puts 'PASS: preset infiltration replaced, one object per space'

# Crop and HVAC
def heating_value(zone, hour)
  s = zone.thermostatSetpointDualSetpoint.get.heatingSetpointTemperatureSchedule.get.to_ScheduleRuleset.get
  d = OpenStudio::Date.new(OpenStudio::MonthOfYear.new(7), 15, 2009)
  s.getDaySchedules(d, d).first.getValue(OpenStudio::Time.new(0, hour, 30, 0))
end
2.times do
  ok, = run_measure(preset, box, 'crop' => 'tomato', 'hvac' => 'ideal_heating')
  check(ok, 'ideal_heating run')
end
check(zone.equipment.count { |e| e.to_ZoneHVACIdealLoadsAirSystem.is_initialized } == 1 && box.getZoneHVACIdealLoadsAirSystems.size == 1, 'one ideal loads per zone')
check(close?(heating_value(zone, 3), TOMATO['heating_night_c']) && close?(heating_value(zone, 12), TOMATO['heating_day_c']) && close?(heating_value(zone, 20), TOMATO['heating_night_c']), 'tomato day/night heating setpoints')
cool = zone.thermostatSetpointDualSetpoint.get.coolingSetpointTemperatureSchedule.get.to_ScheduleRuleset.get.defaultDaySchedule.values.first
check(close?(cool, 60.0), 'ideal_heating cooling setpoint should be 60 C')
ideal = box.getZoneHVACIdealLoadsAirSystems.first
check(ideal.coolingLimit == 'LimitCapacity' && ideal.maximumTotalCoolingCapacity.get == 0.0, 'ideal_heating has zero cooling capacity')
check(ideal.dehumidificationControlType == 'None' && ideal.humidificationControlType == 'None', 'ideal loads humidity control')
ok, = run_measure(preset, box, 'crop' => 'lettuce', 'hvac' => 'ideal_heating_cooling', 'day_start_hour' => 8, 'day_end_hour' => 20)
check(ok && close?(heating_value(zone, 3), LETTUCE['heating_night_c']) && close?(heating_value(zone, 6), LETTUCE['heating_night_c']) && close?(heating_value(zone, 12), LETTUCE['heating_day_c']), 'lettuce hours 8-20')
cool = zone.thermostatSetpointDualSetpoint.get.coolingSetpointTemperatureSchedule.get.to_ScheduleRuleset.get.defaultDaySchedule.values.first
check(close?(cool, LETTUCE['cooling_c']) && box.getZoneHVACIdealLoadsAirSystems.first.coolingLimit == 'NoLimit', 'ideal_heating_cooling uses crop cooling setpoint and no limit')
check(box.getScheduleRulesets.count { |s| s.nameString.start_with?(PREFIX) && s.nameString.include?('Heating') } == 1, 'old heating schedules should be replaced')
ok, = run_measure(preset, box, 'crop' => 'none', 'hvac' => 'free_running')
check(ok && box.getZoneHVACIdealLoadsAirSystems.empty? && box.getThermostatSetpointDualSetpoints.empty? && !zone.thermostatSetpointDualSetpoint.is_initialized, 'free_running removes ideal loads and thermostat')
check(zone.equipment.none? { |e| e.to_ZoneHVACIdealLoadsAirSystem.is_initialized }, 'zone still has ideal loads')

# keep: updates an existing thermostat only
keep_model = box_model
kz = keep_model.getThermalZones.first
tstat = OpenStudio::Model::ThermostatSetpointDualSetpoint.new(keep_model)
kz.setThermostatSetpointDualSetpoint(tstat)
ok, = run_measure(preset, keep_model, 'crop' => 'tomato', 'hvac' => 'keep')
check(ok && keep_model.getZoneHVACIdealLoadsAirSystems.empty? && close?(heating_value(kz, 12), TOMATO['heating_day_c']), 'hvac keep updates the thermostat only')
no_tstat = box_model
ok, = run_measure(preset, no_tstat, 'crop' => 'tomato', 'hvac' => 'keep')
check(ok && no_tstat.getThermostatSetpointDualSetpoints.empty?, 'hvac keep without thermostat changes nothing')

# A crop without a cooling setpoint (cooling_c null in the data)
check(POINSETTIA['cooling_c'].nil?, 'data: poinsettia is expected to have no cooling setpoint')
pm = box_model
ok, runner = run_measure(preset, pm, 'crop' => 'poinsettia', 'hvac' => 'ideal_heating_cooling')
check(!ok && runner.result.errors.any? { |e| e.logMessage.include?('no cooling setpoint') }, 'null cooling crop must be rejected with heating and cooling')
check(pm.getZoneHVACIdealLoadsAirSystems.empty? && pm.getScheduleRulesets.empty?, 'rejected null-cooling run changed the model')
ok, = run_measure(preset, pm, 'crop' => 'poinsettia', 'hvac' => 'ideal_heating')
check(ok && pm.getZoneHVACIdealLoadsAirSystems.size == 1 && close?(heating_value(pm.getThermalZones.first, 12), POINSETTIA['heating_day_c']), 'null cooling crop with ideal_heating')

# Every schedule made by the library has type limits (EnergyPlus then validates it)
lm = box_model
run_measure(preset, lm, 'crop' => 'tomato', 'hvac' => 'ideal_heating_cooling', 'screen' => 'energy_screen')
made = lm.getScheduleRulesets.select { |x| x.nameString.start_with?(PREFIX) }
check(made.size >= 3 && made.all? { |x| x.scheduleTypeLimits.is_initialized }, 'library schedules lack ScheduleTypeLimits')
check(lm.getScheduleTypeLimitss.count { |x| x.nameString.start_with?(PREFIX) } == 2, 'type limits should be reused by name')
puts 'PASS: crop with null cooling setpoint (rejected with cooling, accepted with ideal_heating) and schedule type limits'

# Invalid combinations
inv = box_model
[{ 'crop' => 'keep', 'hvac' => 'ideal_heating' }, { 'crop' => 'keep', 'hvac' => 'ideal_heating_cooling', 'cover' => 'single_pe' }, { 'crop' => 'none', 'hvac' => 'ideal_heating' },
 { 'crop' => 'tomato', 'hvac' => 'ideal_heating', 'day_start_hour' => 18, 'day_end_hour' => 6, 'cover' => 'single_pe' }].each do |values|
  ok, runner = run_measure(preset, inv, values)
  check(!ok && !runner.result.errors.empty?, "invalid preset accepted: #{values}")
  check(inv.getZoneHVACIdealLoadsAirSystems.empty? && inv.getConstructions.empty? && inv.getSpaceInfiltrationDesignFlowRates.empty? && inv.getScheduleRulesets.empty?, "invalid preset changed the model: #{values}")
end
ok, runner = run_measure(preset, inv, 'crop' => 'keep', 'hvac' => 'ideal_heating')
check(runner.result.errors.any? { |e| e.logMessage.include?('Choose a crop to set heating') }, 'crop-required message')
puts 'PASS: preset crop setpoints (day/night, ideal heating and cooling, free running, keep) and rejection of invalid input'

# Screen
sm = box_model
ok, = run_measure(preset, sm, 'screen' => 'energy_screen')
check(ok && sm.getShadingControls.size == 1, 'one screen control per zone')
control = sm.getShadingControls.first
subs = control.subSurfaces
check(subs.size == 1 && subs.all? { |s| s.subSurfaceType == 'FixedWindow' && s.surface.get.surfaceType == 'RoofCeiling' }, 'screen only on non-operable roof windows')
check(control.shadingType == 'InteriorShade' && control.shadingControlType == 'OnIfScheduleAllows', 'screen control type')
sched = control.schedule.get.to_ScheduleRuleset.get
d = OpenStudio::Date.new(OpenStudio::MonthOfYear.new(1), 10, 2009)
day = sched.getDaySchedules(d, d).first
check(day.getValue(OpenStudio::Time.new(0, 3, 0, 0)) == 1.0 && day.getValue(OpenStudio::Time.new(0, 12, 0, 0)) == 0.0 && day.getValue(OpenStudio::Time.new(0, 21, 0, 0)) == 1.0, 'screen closed at night, open by day')
shade = control.shadingMaterial.get.to_Shade.get
check(close?(shade.solarTransmittance, SCREEN['solar_transmittance']) && close?(shade.solarReflectance, SCREEN['solar_reflectance']) && close?(shade.shadetoGlassDistance, SCREEN['shade_to_glass_m']), 'screen material values')
2.times { run_measure(preset, sm, 'screen' => 'energy_screen') }
check(sm.getShadingControls.size == 1 && sm.getShades.size == 1, 'screen idempotent')
ok, = run_measure(preset, sm, 'screen' => 'none')
check(ok && sm.getShadingControls.empty? && sm.getShades.empty?, 'screen none removes the controls')
check(sm.getSubSurfaces.select { |w| w.subSurfaceType == 'OperableWindow' }.all? { |w| w.shadingControls.empty? }, 'operable window has a control')
puts 'PASS: preset night screen (one control per zone, non-operable roof windows only, idempotent, removable)'

# Zone selection and solar distribution
zm = box_model
ok = begin
  run_measure(preset, zm, 'zone' => 'Missing zone', 'cover' => 'single_pe').first
rescue RuntimeError
  false # the choice argument refuses a zone that is not in the model
end
check(!ok && zm.getConstructions.empty?, 'unknown zone accepted')
ok, = run_measure(preset, zm, 'zone' => 'Box Zone', 'solar_distribution' => 'auto')
check(ok && zm.getSimulationControl.solarDistribution == 'FullInteriorAndExterior', 'preset solar distribution on a convex box')
puts 'PASS: preset zone selection and solar distribution'

# ------------------------------------------------------------------ 4. forward translation
fm = build_greenhouse('form' => 'gable', 'spans' => 2, 'crop' => 'tomato', 'hvac' => 'ideal_heating', 'screen' => 'energy_screen')
translator = OpenStudio::EnergyPlus::ForwardTranslator.new
workspace = translator.translateModel(fm)
check(translator.errors.empty?, "forward translation errors: #{translator.errors.map(&:logMessage)}")
%w[Foundation:Kiva Construction:AirBoundary WindowMaterial:Glazing WindowMaterial:Shade WindowShadingControl].each do |t|
  check(!workspace.getObjectsByType(OpenStudio::IddObjectType.new(t)).empty?, "forward translation lacks #{t}")
end
check(workspace.getObjectsByType(OpenStudio::IddObjectType.new('Foundation:Kiva')).size == 2, 'two Foundation:Kiva objects')
puts 'PASS: forward translation of a 2-span gable has no errors and contains Foundation:Kiva and Construction:AirBoundary'

# ------------------------------------------------------------------ review fixes
# Warnings reach the runner: ground floor, other infiltration objects, HVAC kept for free_running.
model = OpenStudio::Model::Model.new
ok, runner = run_measure(GreenhouseLabGeometry.new, model, 'floor' => 'ground')
check(ok && runner.result.warnings.any? { |w| w.logMessage.include?('Site:GroundTemperature:BuildingSurface') }, 'ground floor warns about ground temperatures')

leaky = box_model
space = leaky.getSpaces.first
ela = OpenStudio::Model::SpaceInfiltrationEffectiveLeakageArea.new(leaky)
ela.setSpace(space)
fc = OpenStudio::Model::SpaceInfiltrationFlowCoefficient.new(leaky)
fc.setSpace(space)
ok, runner = run_measure(GreenhouseLabPreset.new, leaky, 'infiltration' => 'new_glass')
check(ok && leaky.getSpaceInfiltrationEffectiveLeakageAreas.empty? && leaky.getSpaceInfiltrationFlowCoefficients.empty?, 'other infiltration objects removed')
check(runner.result.warnings.any? { |w| w.logMessage.include?('counted twice') }, 'removal of other infiltration objects is a runner warning')
check(leaky.getSpaceInfiltrationDesignFlowRates.size == 1, 'one design flow rate left')

hvac = box_model
zone = hvac.getThermalZones.first
ok, = run_measure(GreenhouseLabPreset.new, hvac, 'crop' => 'tomato', 'hvac' => 'ideal_heating')
check(ok, 'ideal heating before the HVAC test')
heater = OpenStudio::Model::ZoneHVACUnitHeater.new(hvac, hvac.alwaysOnDiscreteSchedule,
  OpenStudio::Model::FanConstantVolume.new(hvac, hvac.alwaysOnDiscreteSchedule),
  OpenStudio::Model::CoilHeatingElectric.new(hvac, hvac.alwaysOnDiscreteSchedule))
heater.addToThermalZone(zone)
ok, runner = run_measure(GreenhouseLabPreset.new, hvac, 'crop' => 'none', 'hvac' => 'free_running')
check(ok && zone.thermostatSetpointDualSetpoint.is_initialized, 'free_running keeps the thermostat of a zone with real HVAC')
check(GreenhouseLabPresets.ideal_loads(zone).empty?, 'free_running still removes ideal loads')
check(runner.result.warnings.any? { |w| w.logMessage.include?('other HVAC equipment') }, 'free_running warns when HVAC is kept')

# Heating above cooling in the data is refused.
data = GreenhouseLabPresets.data
data['crops']['inverted_test'] = { 'name' => 'Inverted', 'heating_day_c' => 24.0, 'heating_night_c' => 19.0, 'vent_c' => 24.0, 'cooling_c' => 23.9 }
begin
  GreenhouseLabPresets.apply_crop(box_model, box_model.getThermalZones, 'inverted_test', 'ideal_heating', 6, 18)
  check(false, 'inverted setpoints accepted')
rescue ArgumentError => e
  check(e.message.include?('heats above its cooling setpoint'), 'inverted setpoints message')
ensure
  data['crops'].delete('inverted_test')
end
data['crops'].each do |id, c|
  next if c['cooling_c'].nil?
  check([c['heating_day_c'], c['heating_night_c']].max <= c['cooling_c'], "crop #{id} heats above its cooling setpoint")
end
puts 'PASS: runner warnings (ground floor, other infiltration, kept HVAC), free_running with real HVAC, and heating never above cooling'
# convex_zone?: boxes are convex, an L is not, and a zone with more than 400 planes is "not convex" without being tested
cx = OpenStudio::Model::Model.new
box_pts = OpenStudio::Point3dVector.new
[[0, 0], [0, 4], [4, 4], [4, 0]].each { |a, b| box_pts << OpenStudio::Point3d.new(a, b, 0) }
box_zone = OpenStudio::Model::ThermalZone.new(cx)
OpenStudio::Model::Space.fromFloorPrint(box_pts, 3, cx).get.setThermalZone(box_zone)
l_pts = OpenStudio::Point3dVector.new
[[10, 0], [10, 6], [12, 6], [12, 2], [16, 2], [16, 0]].each { |a, b| l_pts << OpenStudio::Point3d.new(a, b, 0) }
l_zone = OpenStudio::Model::ThermalZone.new(cx)
OpenStudio::Model::Space.fromFloorPrint(l_pts, 3, cx).get.setThermalZone(l_zone)
big_pts = OpenStudio::Point3dVector.new
410.times { |i| a = -2 * Math::PI * i / 410; big_pts << OpenStudio::Point3d.new(40 + 20 * Math.cos(a), 20 * Math.sin(a), 0) }
big_zone = OpenStudio::Model::ThermalZone.new(cx)
OpenStudio::Model::Space.fromFloorPrint(big_pts, 3, cx).get.setThermalZone(big_zone)
check(GreenhouseLabPresets.convex_zone?(box_zone), 'convex_zone?: a box must be convex')
check(!GreenhouseLabPresets.convex_zone?(l_zone), 'convex_zone?: an L must not be convex')
t0 = Process.clock_gettime(Process::CLOCK_MONOTONIC)
check(!GreenhouseLabPresets.convex_zone?(big_zone), 'convex_zone?: a zone with more than 400 planes must count as not convex')
check(Process.clock_gettime(Process::CLOCK_MONOTONIC) - t0 < 2.0, 'convex_zone?: the plane cap must make a big zone cheap')
puts 'PASS: convex_zone? on a box, an L and an over-cap zone'
puts 'ALL PASS: template measures'
