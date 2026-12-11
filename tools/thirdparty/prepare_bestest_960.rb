# Turns the BESTEST-GSR geometry of ASHRAE 140 Case 960 (an attached sunspace)
# into a runnable model to test Greenhouse Lab on someone else's building:
#   https://github.com/NatLabRockies/BESTEST-GSR/blob/main/shared_resources/Bestest_Geo_Sunspace.osm
# (BSD-style licence, Alliance for Energy Innovation). Constructions follow
# Case 960 in spirit: a lightweight back zone and a heavyweight sunspace with
# a concrete common wall and floor. The south window of the sunspace becomes
# operable so Summer Window can use it.
#
#   openstudio prepare_bestest_960.rb Bestest_Geo_Sunspace.osm OUT.osm
seed, out = ARGV
translator = OpenStudio::OSVersion::VersionTranslator.new
model = translator.loadModel(OpenStudio::Path.new(seed))
raise "Cannot load #{seed}" if model.empty?
model = model.get

def opaque(model, name, layers)
  c = OpenStudio::Model::Construction.new(model)
  c.setName(name)
  layers.each_with_index do |(n, t, k, rho, cp), i|
    m = OpenStudio::Model::StandardOpaqueMaterial.new(model, 'MediumRough', t, k, rho, cp)
    m.setName("#{name} #{n}")
    c.insertLayer(i, m)
  end
  c
end

light_wall = opaque(model, 'Lightweight wall', [['siding', 0.009, 0.14, 530, 900], ['insulation', 0.066, 0.04, 12, 840], ['plaster', 0.012, 0.16, 950, 840]])
light_roof = opaque(model, 'Lightweight roof', [['deck', 0.019, 0.14, 530, 900], ['insulation', 0.1118, 0.04, 12, 840], ['plaster', 0.010, 0.16, 950, 840]])
heavy_wall = opaque(model, 'Concrete wall', [['concrete', 0.20, 0.51, 1400, 1000]])
floor = opaque(model, 'Floor', [['insulation', 1.003, 0.04, 12, 840], ['concrete', 0.08, 1.13, 1400, 1000]])
glass = OpenStudio::Model::SimpleGlazing.new(model, 3.0, 0.76)
glazing = OpenStudio::Model::Construction.new(model)
glazing.setName('Double clear')
glazing.insertLayer(0, glass)

sun = model.getThermalZones.find { |z| z.nameString =~ /SUN/i }
back = model.getThermalZones.find { |z| z.nameString =~ /BACK/i }
raise 'Expected SUN ZONE and BACK ZONE' unless sun && back
sun.setName('Sunspace')
back.setName('Back zone')

model.getSurfaces.each do |s|
  zone = s.space.get.thermalZone.get
  in_sun = zone == sun
  case s.surfaceType
  when 'Floor' then s.setConstruction(floor)
  when 'RoofCeiling' then s.setConstruction(in_sun ? heavy_wall : light_roof)
  else
    s.setConstruction(s.outsideBoundaryCondition == 'Surface' || in_sun ? heavy_wall : light_wall)
  end
  s.subSurfaces.each { |w| w.setConstruction(glazing) }
end

# One sunspace window opens; the other stays fixed glass for the shade.
windows = sun.spaces.flat_map { |sp| sp.surfaces.flat_map { |s| s.subSurfaces.to_a } }
raise 'Expected two sunspace windows' unless windows.size >= 2
vent = windows.min_by { |w| w.nameString }
vent.setSubSurfaceType('OperableWindow')
vent.setName('Sunspace vent')

heat = OpenStudio::Model::ScheduleConstant.new(model)
heat.setValue(20)
cool = OpenStudio::Model::ScheduleConstant.new(model)
cool.setValue(27)
stat = OpenStudio::Model::ThermostatSetpointDualSetpoint.new(model)
stat.setHeatingSetpointTemperatureSchedule(heat)
stat.setCoolingSetpointTemperatureSchedule(cool)
back.setThermostatSetpointDualSetpoint(stat)
back.setUseIdealAirLoads(true)

[back, sun].zip([0.5, 1.0]).each do |zone, ach|
  i = OpenStudio::Model::SpaceInfiltrationDesignFlowRate.new(model)
  i.setAirChangesperHour(ach)
  i.setSpace(zone.spaces.first)
end

run = model.getRunPeriod
run.setBeginMonth(1); run.setBeginDayOfMonth(1); run.setEndMonth(12); run.setEndDayOfMonth(31)
sc = model.getSimulationControl
sc.setRunSimulationforSizingPeriods(false)
sc.setRunSimulationforWeatherFileRunPeriods(true)
model.getTimestep.setNumberOfTimestepsPerHour(6)

model.save(OpenStudio::Path.new(out), true)
puts "Wrote #{out}: zones #{model.getThermalZones.map(&:nameString).join(', ')}, vent #{vent.nameString}"
