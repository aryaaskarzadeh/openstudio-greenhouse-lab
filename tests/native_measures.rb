require_relative '../measures/greenhouse_window_control/measure'
require_relative '../measures/greenhouse_performance_report/measure'
require_relative '../measures/persian_sunspace_retrofit/measure'

def apply_measure(measure, model, values)
  runner=OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new)
  args=OpenStudio::Measure.convertOSArgumentVectorToMap(measure.arguments(model))
  values.each do |id,v|
    x=args[id].clone
    raise "Cannot set #{id}" unless x.setValue(v)
    args[id]=x
  end
  ok=measure.run(model,runner,args); puts "ERR: #{runner.result.errors.map(&:logMessage)}" if !ok && ENV["DEBUG_T"]; ok
end
m=OpenStudio::Model::Model.new
points=OpenStudio::Point3dVector.new
[[0,0,0],[0,6,0],[4,6,0],[4,0,0]].each{|p|points << OpenStudio::Point3d.new(*p)}
s=OpenStudio::Model::Space.fromFloorPrint(points,3,m).get
z=OpenStudio::Model::ThermalZone.new(m)
z.setName('Custom Zone 23')
s.setThermalZone(z)
s.surfaces.select{|w|w.surfaceType=='Wall'}.each{|w|w.setWindowToWallRatio(0.45)}
w=m.getSubSurfaces.first
w.setSubSurfaceType('OperableWindow')
w.setName('Pavilion west')
vent=GreenhouseWindowControl.new
initial={'window'=>w.nameString,'fraction'=>0.3,'start_date'=>'11-01','end_date'=>'02-28'}
raise 'Invalid opening accepted' if apply_measure(vent,m,initial.merge('fraction'=>1.2))
raise 'Invalid date accepted' if apply_measure(vent,m,initial.merge('end_date'=>'02-30'))
raise 'Invalid input changed model' unless z.equipment.empty?
2.times { raise 'Window failed' unless apply_measure(vent,m,initial) }
raise 'Duplicate vent' unless z.equipment.size==1
v=z.equipment.first.to_ZoneVentilationWindandStackOpenArea.get
raise 'Wrong free area' unless (v.openingArea-0.3*w.grossArea).abs<0.00001
raise 'Missing delta' unless v.deltaTemperature>0
rules=v.openingAreaFractionSchedule.to_ScheduleRuleset.get
[[1,1],[7,0]].each do |month,expected|
  d=OpenStudio::Date.new(OpenStudio::MonthOfYear.new(month),12,m.getYearDescription.assumedYear)
  raise 'Season reversed' unless rules.getDaySchedules(d,d).first.values.first==expected
end
raise 'Equal outdoor limits accepted' if apply_measure(vent,m,initial.merge('min_outdoor_c'=>10.0,'max_outdoor_c'=>10.0))
raise 'Reversed outdoor limits accepted' if apply_measure(vent,m,initial.merge('min_outdoor_c'=>30.0,'max_outdoor_c'=>10.0))
raise 'Out of range outdoor limit accepted' if apply_measure(vent,m,initial.merge('min_outdoor_c'=>-150.0))
raise 'Default outdoor limits changed' unless v.minimumOutdoorTemperature==-100.0 && v.maximumOutdoorTemperature==100.0
raise 'Outdoor limits failed' unless apply_measure(vent,m,initial.merge('min_outdoor_c'=>10.0,'max_outdoor_c'=>38.0))
raise 'Outdoor limits not applied' unless v.minimumOutdoorTemperature==10.0 && v.maximumOutdoorTemperature==38.0
raise 'Outdoor limits not reset' unless apply_measure(vent,m,initial) && v.minimumOutdoorTemperature==-100.0 && v.maximumOutdoorTemperature==100.0
raise 'Oversized opening accepted' if apply_measure(vent,m,initial.merge('clear_area_m2'=>w.grossArea+1))
raise 'Invalid hours accepted' if apply_measure(vent,m,initial.merge('vent_start_hour'=>7,'vent_end_hour'=>7))
raise 'Overnight failed' unless apply_measure(vent,m,initial.merge('vent_start_hour'=>20,'vent_end_hour'=>6,'clear_area_m2'=>0.72))
raise 'Measured area ignored' unless (v.openingArea-0.72).abs<1e-6
profile=v.openingAreaFractionSchedule.to_ScheduleRuleset.get.scheduleRules.first.daySchedule
raise 'Night hours incorrect' unless profile.values.to_a==[1,0,1] && profile.times.map(&:totalHours)==[6,20,24]
v.setName('Existing ventilation')
raise 'Existing flow overwritten' if apply_measure(vent,m,initial)
retrofit=PersianSunspaceRetrofit.new
raise 'Invalid shade accepted' if apply_measure(retrofit,m,{'sunspace_zone'=>z.nameString,'seasonal_shade'=>true,'solar_transmittance'=>0.9,'solar_reflectance'=>0.5})
raise 'Partial mass left after invalid input' unless m.getInternalMasss.empty?
raise 'Valid design rejected' unless apply_measure(retrofit,m,{'sunspace_zone'=>z.nameString,'seasonal_shade'=>true})
raise 'Invalid water mixing accepted' if (apply_measure(retrofit,m,{'sunspace_zone'=>z.nameString,'water_mixing'=>'stirred'}) rescue false)
def mass_k(model)
  model.getInternalMasss.first.internalMassDefinition.construction.get.to_Construction.get.layers.first.to_StandardOpaqueMaterial.get.conductivity
end
raise 'Default water is not solid' unless apply_measure(retrofit,m,{'sunspace_zone'=>z.nameString}) && (mass_k(m)-0.6).abs<1e-9
raise 'Mixed water failed' unless apply_measure(retrofit,m,{'sunspace_zone'=>z.nameString,'water_mixing'=>'mixed'}) && (mass_k(m)-6.0).abs<1e-9
raise 'Mixing leaked to concrete' unless apply_measure(retrofit,m,{'sunspace_zone'=>z.nameString,'mass_type'=>'concrete','water_mixing'=>'mixed'}) && mass_k(m)==1.4
raise 'Valid design rejected' unless apply_measure(retrofit,m,{'sunspace_zone'=>z.nameString,'seasonal_shade'=>true})
raise 'Operable glazing shaded' unless w.shadingControls.empty?
report=GreenhousePerformanceReport.new
raise 'Missing report controls' unless report.arguments.map(&:name).sort==%w[focus_zone maximum_c minimum_c plant_maximum_c plant_minimum_c report_language room_maximum_c room_minimum_c room_zone]
[report.arguments,vent.arguments(m),retrofit.arguments(m)].each{|v| raise 'Input lacks help' if v.any?{|arg|arg.description.to_s.empty?}}
opts={'sunspace_zone'=>z.nameString,'seasonal_shade'=>true,'shade_start_hour'=>9,'shade_end_hour'=>17}
raise 'Invalid shading hours accepted' if apply_measure(retrofit,m,opts.merge('shade_start_hour'=>17))
raise 'Invalid shading date accepted' if apply_measure(retrofit,m,opts.merge('summer_start'=>'02-30'))
raise 'Day shade failed' unless apply_measure(retrofit,m,opts)
profile=m.getShadingControls.first.schedule.get.to_ScheduleRuleset.get.scheduleRules.first.daySchedule
raise 'Day shade profile incorrect' unless profile.values.to_a==[0,1,0] && profile.times.map(&:totalHours)==[9,17,24]
puts 'PASS: dynamic window, seasonal controls, duplicate prevention, rollback and report arguments'
