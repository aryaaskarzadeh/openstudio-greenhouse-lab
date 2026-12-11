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
  measure.run(model,runner,args)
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
v.setName('Existing ventilation')
raise 'Existing flow overwritten' if apply_measure(vent,m,initial)
retrofit=PersianSunspaceRetrofit.new
raise 'Invalid shade accepted' if apply_measure(retrofit,m,{'sunspace_zone'=>z.nameString,'seasonal_shade'=>true,'solar_transmittance'=>0.9,'solar_reflectance'=>0.5})
raise 'Partial mass left after invalid input' unless m.getInternalMasss.empty?
raise 'Valid design rejected' unless apply_measure(retrofit,m,{'sunspace_zone'=>z.nameString,'seasonal_shade'=>true})
raise 'Operable glazing shaded' unless w.shadingControls.empty?
report=GreenhousePerformanceReport.new
raise 'Missing limits' unless report.arguments.size==2
puts 'PASS: dynamic window, seasonal controls, duplicate prevention, rollback and report arguments'
