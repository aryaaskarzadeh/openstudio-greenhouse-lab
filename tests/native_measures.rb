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
# Temperature-controlled shade.
raise 'Default shade control changed' unless m.getShadingControls.first.shadingControlType=='OnIfScheduleAllows' && !m.getShadingControls.first.setpoint.is_initialized
raise 'Temperature shade failed' unless apply_measure(retrofit,m,opts.merge('shade_control'=>'temperature','shade_setpoint_c'=>28.0))
tc=m.getShadingControls.first
raise 'Temperature shade type wrong' unless tc.shadingControlType=='OnIfHighZoneAirTemperature'
raise 'Temperature shade setpoint wrong' unless tc.setpoint.is_initialized && (tc.setpoint.get-28.0).abs<1e-9
raise 'Temperature shade schedule missing' unless tc.schedule.is_initialized && tc.schedule.get.to_ScheduleRuleset.get.scheduleRules.first.daySchedule.values.to_a==[0,1,0]
idf=OpenStudio::EnergyPlus::ForwardTranslator.new.translateModel(m)
wsc=idf.getObjectsByType('WindowShadingControl'.to_IddObjectType).first
raise 'IDF shading type wrong' unless wsc.getString(5).get=='OnIfHighZoneAirTemperature' && wsc.getString(8).get=='Yes' && (wsc.getString(7).get.to_f-28.0).abs<1e-9
raise 'IDF shade schedule wrong' unless wsc.getString(6).get==tc.schedule.get.nameString
raise 'Shade control reset failed' unless apply_measure(retrofit,m,opts) && m.getShadingControls.first.shadingControlType=='OnIfScheduleAllows' && !m.getShadingControls.first.setpoint.is_initialized
raise 'Bad shade setpoint accepted' if apply_measure(retrofit,m,opts.merge('shade_control'=>'temperature','shade_setpoint_c'=>50.0))
raise 'Low shade setpoint accepted' if apply_measure(retrofit,m,opts.merge('shade_control'=>'temperature','shade_setpoint_c'=>10.0))
raise 'Bad shade control accepted' if (apply_measure(retrofit,m,opts.merge('shade_control'=>'sensor')) rescue false)
# Winter air exchange between the sunspace and its adjoining zone.
def pair_model
  mm=OpenStudio::Model::Model.new
  mm.getYearDescription.setCalendarYear(2006)
  make=lambda do |x1,x2,name,depth=5|
    pts=OpenStudio::Point3dVector.new
    [[x1,0,0],[x1,depth,0],[x2,depth,0],[x2,0,0]].each{|q|pts<<OpenStudio::Point3d.new(*q)}
    sp=OpenStudio::Model::Space.fromFloorPrint(pts,3,mm).get;sp.setName(name)
    zz=OpenStudio::Model::ThermalZone.new(mm);zz.setName(name+' zone');sp.setThermalZone(zz);[sp,zz]
  end
  room_s,room_z=make.call(0,4,'Room');sun_s,sun_z=make.call(4,6,'Sun')
  other_s,other_z=make.call(6,7,'Closet',2)
  OpenStudio::Model.matchSurfaces(mm.getSpaces.to_a.each_with_object(OpenStudio::Model::SpaceVector.new){|q,v|v<<q}) rescue room_s.matchSurfaces(sun_s)
  room_s.matchSurfaces(sun_s);sun_s.matchSurfaces(other_s)
  [room_z,other_z].each{|q|q.setThermostatSetpointDualSetpoint(OpenStudio::Model::ThermostatSetpointDualSetpoint.new(mm))}
  sun_s.surfaces.select{|f|f.surfaceType=='Wall' && f.outsideBoundaryCondition=='Outdoors'}.each{|f|f.setWindowToWallRatio(0.5)}
  [mm,room_z,sun_z,other_z]
end
def un(x) x.respond_to?(:get) ? x.get : x end
def mixing_day(model,mix,month,day)
  sched=un(mix.schedule).to_ScheduleRuleset.get
  d=OpenStudio::Date.new(OpenStudio::MonthOfYear.new(month),day,model.getYearDescription.assumedYear)
  sched.getDaySchedules(d,d).first.values.first
end
xm,room_z,sun_z,other_z=pair_model
base={'sunspace_zone'=>sun_z.nameString,'mass_type'=>'none'}
raise 'Baseline failed' unless apply_measure(retrofit,xm,base)
raise 'Exchange added by default' unless xm.getZoneMixings.empty? && xm.getScheduleConstants.none?{|q|q.nameString.start_with?('Persian Toolkit')}
raise 'Exchange added when off' unless apply_measure(retrofit,xm,base.merge('winter_exchange'=>false)) && xm.getZoneMixings.empty?
raise 'Exchange failed' unless apply_measure(retrofit,xm,base.merge('winter_exchange'=>true))
raise 'Need exactly two mixings' unless xm.getZoneMixings.size==2
up=xm.getZoneMixings.find{|q|un(q.zone).handle==room_z.handle};down=xm.getZoneMixings.find{|q|un(q.zone).handle==sun_z.handle}
raise 'Auto zone wrong (shared wall is longest with Room)' unless up && down
raise 'Source zones wrong' unless un(up.sourceZone).handle==sun_z.handle && un(down.sourceZone).handle==room_z.handle
raise 'Flow wrong' unless (up.designFlowRate.get-0.15).abs<1e-9 && (down.designFlowRate.get-0.15).abs<1e-9
raise 'Delta signs wrong' unless (up.deltaTemperature.get-2.0).abs<1e-9 && (down.deltaTemperature.get+2.0).abs<1e-9
raise 'Max temperatures missing' unless un(un(up.maximumReceivingTemperatureSchedule).to_ScheduleConstant).value==24.0 && un(un(down.maximumSourceTemperatureSchedule).to_ScheduleConstant).value==24.0
raise 'Winter schedule wrong' unless xm.getZoneMixings.all?{|q|mixing_day(xm,q,1,15)==1 && mixing_day(xm,q,7,15)==0 && mixing_day(xm,q,3,20)==0 && mixing_day(xm,q,11,2)==1}
raise 'Exchange duplicated on re-run' unless apply_measure(retrofit,xm,base.merge('winter_exchange'=>true,'exchange_flow_m3s'=>0.3)) && xm.getZoneMixings.size==2 && xm.getScheduleRulesets.size==1 && xm.getScheduleConstants.count{|q|q.nameString.start_with?('Persian Toolkit')}==1 && xm.getZoneMixings.all?{|q|(q.designFlowRate.get-0.3).abs<1e-9}
raise 'Named zone ignored' unless apply_measure(retrofit,xm,base.merge('winter_exchange'=>true,'exchange_zone'=>other_z.nameString)) && xm.getZoneMixings.size==2 && xm.getZoneMixings.any?{|q|un(q.zone).handle==other_z.handle}
raise 'Exchange not removed when switched off' unless apply_measure(retrofit,xm,base) && xm.getZoneMixings.empty? && xm.getScheduleRulesets.empty? && xm.getScheduleConstants.none?{|q|q.nameString.start_with?('Persian Toolkit')}
raise 'Missing zone accepted' if apply_measure(retrofit,xm,base.merge('winter_exchange'=>true,'exchange_zone'=>'No such zone'))
raise 'Same zone accepted' if apply_measure(retrofit,xm,base.merge('winter_exchange'=>true,'exchange_zone'=>sun_z.nameString))
[{'exchange_flow_m3s'=>0.0},{'exchange_flow_m3s'=>5.5},{'exchange_delta_c'=>-1.0},{'exchange_delta_c'=>11.0},{'exchange_max_c'=>10.0},{'exchange_max_c'=>40.0},{'winter_start'=>'02-30'},{'winter_end'=>'x'}].each do |bad|
  raise "Bad exchange input accepted: #{bad}" if apply_measure(retrofit,xm,base.merge('winter_exchange'=>true).merge(bad))
end
raise 'Invalid input left objects' unless xm.getZoneMixings.empty?
solo=OpenStudio::Model::Model.new
sp=OpenStudio::Model::Space.fromFloorPrint(OpenStudio::Point3dVector.new.tap{|v|[[0,0,0],[0,3,0],[3,3,0],[3,0,0]].each{|q|v<<OpenStudio::Point3d.new(*q)}},3,solo).get
sz=OpenStudio::Model::ThermalZone.new(solo);sz.setName('Lonely');sp.setThermalZone(sz)
raise 'Auto zone with no neighbour accepted' if apply_measure(retrofit,solo,{'sunspace_zone'=>'Lonely','mass_type'=>'none','winter_exchange'=>true})
raise 'Argument count changed' unless retrofit.arguments(xm).size==23
puts 'PASS: winter exchange, dynamic window, seasonal controls, duplicate prevention, rollback and report arguments'
