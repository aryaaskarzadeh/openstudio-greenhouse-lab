# Writes a copy of Studio-01.osm for one city by replacing the ground
# temperatures with the EPW's 12 monthly values.
#
# The teaching model already ships with the realistic assumptions of the world
# comparison (see web/content/docs/world-comparison.mdx): outdoor-air infiltration for both
# zones ("Studio floor infiltration", "Sunspace floor infiltration"), a 100 mm
# concrete topping in the Slab construction, and a constant 16 C ground
# temperature placeholder because the model ships without a weather file. The
# world runs replace that placeholder with the EPW's monthly values. The
# infiltration and concrete are not added here (they would be doubled); the
# script only checks that the seed carries them as expected.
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
  infiltration = model.getSpaceInfiltrationDesignFlowRateByName("#{name} infiltration")
  raise "Seed lacks #{name} infiltration" if infiltration.empty?
  actual = infiltration.get.airChangesperHour
  unless actual.is_initialized && (actual.get - ach).abs < 1e-9
    raise "#{name} infiltration is #{actual.is_initialized ? actual.get : 'unset'} ACH in the seed, expected #{ach}"
  end
end

slab = model.getConstructionByName('Slab')
raise 'Missing Slab construction' if slab.empty?
unless slab.get.layers.any? { |l| l.nameString == 'Concrete topping 100 mm' }
  raise 'Slab lacks the Concrete topping 100 mm layer'
end

model.save(OpenStudio::Path.new(out), true)
puts "Wrote #{out}"
