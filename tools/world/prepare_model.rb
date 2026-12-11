# Writes a copy of Studio-01.osm for one city: the EPW's monthly ground
# temperatures, outdoor-air infiltration for both zones and a concrete floor.
# The teaching model itself is airtight, massless and uses an 18 °C ground
# fallback; the world comparison uses these less optimistic assumptions
# (see tools/world/README.md).
#
#   openstudio prepare_model.rb SEED.osm OUT.osm "t1,t2,...,t12" ROOM_ACH SUN_ACH
seed, out, ground, room_ach, sun_ach = ARGV
model = OpenStudio::Model::Model.load(OpenStudio::Path.new(seed))
raise "Cannot load #{seed}" if model.empty?
model = model.get

temps = ground.split(',').map(&:to_f)
raise 'Need 12 monthly ground temperatures' unless temps.size == 12
site = model.getSiteGroundTemperatureBuildingSurface
temps.each_with_index { |t, i| site.setTemperatureByMonth(i + 1, t) }

{ 'Studio floor' => room_ach.to_f, 'Sunspace floor' => sun_ach.to_f }.each do |name, ach|
  space = model.getSpaceByName(name)
  raise "Missing space #{name}" if space.empty?
  infiltration = OpenStudio::Model::SpaceInfiltrationDesignFlowRate.new(model)
  infiltration.setName("#{name} infiltration")
  infiltration.setAirChangesperHour(ach)
  infiltration.setSpace(space.get)
end

# The teaching slab is a massless resistance. A real floor stores heat, so the
# comparison gives both zones a 100 mm concrete topping over that resistance.
slab = model.getConstructionByName('Slab')
raise 'Missing Slab construction' if slab.empty?
slab = slab.get
concrete = OpenStudio::Model::StandardOpaqueMaterial.new(model, 'MediumRough', 0.1, 1.4, 2100, 900)
concrete.setName('Concrete topping 100 mm')
slab.insertLayer(slab.numLayers, concrete)

model.save(OpenStudio::Path.new(out), true)
puts "Wrote #{out}"
