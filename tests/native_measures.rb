require_relative '../measures/greenhouse_window_control/measure'
require_relative '../measures/greenhouse_performance_report/measure'
require_relative '../measures/persian_sunspace_retrofit/measure'
require_relative 'support/measure_outputs'

def apply_measure(measure, model, values)
  runner=OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new)
  args=OpenStudio::Measure.convertOSArgumentVectorToMap(measure.arguments(model))
  values.each do |id,v|
    x=args[id].clone
    raise "Cannot set #{id}" unless x.setValue(v)
    args[id]=x
  end
  ok=measure.run(model,runner,args); warn "ERR: #{runner.result.errors.map(&:logMessage)}" if !ok && ENV["DEBUG_T"]
  check_registered_outputs(measure,runner.result) if ok
  runner.reset # restore std::cout/std::cerr captured by the run, in order (see tests/template_measures.rb)
  ok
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
# Automatic controls (EMS), all-year seasons and the room-heat guard. Defaults must stay as they were.
def arg_default(measure,model,name)
  a=measure.arguments(model).find{|x|x.name==name}
  a.hasDefaultValue ? (a.type.valueName=='Double' ? a.defaultValueAsDouble : a.type.valueName=='Boolean' ? a.defaultValueAsBool : a.defaultValueAsString) : nil
end
raise 'Automatic defaults changed' unless arg_default(retrofit,xm,'shade_control')=='schedule' && arg_default(retrofit,xm,'exchange_season')=='dates' && arg_default(retrofit,xm,'room_heat_need_c')==22.0 && arg_default(retrofit,xm,'shade_hard_limit_c')==32.0
raise 'Vent defaults changed' unless arg_default(vent,xm,'season_mode')=='dates' && arg_default(vent,xm,'keep_heat_for_room')==false && arg_default(vent,xm,'keep_heat_below_c')==22.0
ems_count=lambda{|mm|[mm.getEnergyManagementSystemSensors,mm.getEnergyManagementSystemActuators,mm.getEnergyManagementSystemPrograms,mm.getEnergyManagementSystemProgramCallingManagers].map(&:size)}
shade_opts={'sunspace_zone'=>sun_z.nameString,'mass_type'=>'none','seasonal_shade'=>true}
raise 'Default shade added EMS' unless apply_measure(retrofit,xm,shade_opts) && ems_count.call(xm)==[0,0,0,0] && xm.getShadingControls.first.shadingControlType=='OnIfScheduleAllows'
raise 'Default shade IDF has EMS' if OpenStudio::EnergyPlus::ForwardTranslator.new.translateModel(xm).getObjectsByType('EnergyManagementSystem:Program'.to_IddObjectType).any?
raise 'Automatic shade failed' unless apply_measure(retrofit,xm,shade_opts.merge('shade_control'=>'automatic','shade_setpoint_c'=>26.0,'room_heat_need_c'=>21.5,'shade_hard_limit_c'=>33.0,'summer_start'=>'02-30','summer_end'=>'x','shade_start_hour'=>9,'shade_end_hour'=>9))
shaded=xm.getShadingControls.first.subSurfaces
raise 'No shaded windows' if shaded.empty?
ab=PersianRetrofit.auto_base(sun_z)
sensors=xm.getEnergyManagementSystemSensors
raise 'Sensors wrong' unless sensors.map{|q|[q.nameString,q.keyName,q.outputVariableOrMeterName]}.sort==[[(ab+'_Troom'),room_z.nameString,'Zone Mean Air Temperature'],[(ab+'_Tsun'),sun_z.nameString,'Zone Mean Air Temperature']]
acts=xm.getEnergyManagementSystemActuators
raise 'Actuators wrong' unless acts.size==shaded.size && acts.all?{|q|q.actuatedComponentType=='Window Shading Control' && q.actuatedComponentControlType=='Control Status'} && acts.map{|q|q.actuatedComponent.get.handle.to_s}.sort==shaded.map{|q|q.handle.to_s}.sort
prog=xm.getEnergyManagementSystemPrograms
raise 'Two programs expected' unless prog.size==2
text=prog.find{|q|q.nameString==(ab+'_Program')}.lines.join("\n")
raise "Program text wrong: #{text}" unless text.include?((ab+'_Tsun > 26.0')) && text.include?((ab+'_Troom >= 21.5')) && text.include?((ab+'_Tsun > 33.0')) && text.scan(/Window[0-9]+ = 3$/).size==shaded.size && text.scan(/Window[0-9]+ = 0$/).size==shaded.size
raise "Deadband logic missing: #{text}" unless text.include?((ab+'_Tsun < 25.0')) && text.include?((ab+'_Troom < 20.5')) && text.include?('ELSEIF') && text.include?((ab+'_Hold >= 30.0')) && text.include?((ab+'_State == 1')) && xm.getEnergyManagementSystemGlobalVariables.map(&:nameString).sort==[(ab+'_Hold'),(ab+'_State')]
mgr=xm.getEnergyManagementSystemProgramCallingManagers
raise 'Calling manager wrong' unless mgr.size==2 && mgr.find{|q|q.nameString==(ab+'_Manager')}.callingPoint=='BeginZoneTimestepBeforeInitHeatBalance' && mgr.find{|q|q.nameString==(ab+'_InitManager')}.callingPoint=='BeginNewEnvironment'
sc=xm.getShadingControls.first
raise 'Automatic shade control wrong' unless sc.shadingControlType=='OnIfScheduleAllows' && sc.shadingType=='ExteriorShade'
sched=sc.schedule.get.to_ScheduleRuleset.get
raise 'Automatic shade is not year-round' unless sched.scheduleRules.empty? && sched.defaultDaySchedule.values.to_a==[1] && sched.defaultDaySchedule.times.map(&:totalHours)==[24]
idf=OpenStudio::EnergyPlus::ForwardTranslator.new.translateModel(xm)
raise 'IDF actuators missing' unless idf.getObjectsByType('EnergyManagementSystem:Actuator'.to_IddObjectType).size==shaded.size && idf.getObjectsByType('EnergyManagementSystem:Program'.to_IddObjectType).size==2
raise 'IDF actuator target wrong' unless idf.getObjectsByType('EnergyManagementSystem:Actuator'.to_IddObjectType).map{|q|q.getString(1).get}.sort==shaded.map(&:nameString).sort && idf.getObjectsByType('EnergyManagementSystem:Actuator'.to_IddObjectType).all?{|q|q.getString(2).get=='Window Shading Control' && q.getString(3).get=='Control Status'}
raise 'Automatic shade twice' unless apply_measure(retrofit,xm,shade_opts.merge('shade_control'=>'automatic')) && ems_count.call(xm)==[2,shaded.size,2,2]
raise 'Shade not switched back' unless apply_measure(retrofit,xm,shade_opts) && ems_count.call(xm)==[0,0,0,0] && xm.getEnergyManagementSystemGlobalVariables.empty?
raise 'Shade removed with keep' unless apply_measure(retrofit,xm,shade_opts.merge('shade_control'=>'automatic')) && apply_measure(retrofit,xm,shade_opts.merge('seasonal_shade'=>false)) && ems_count.call(xm)[2]==2
[{'shade_deadband_c'=>-1.0},{'shade_deadband_c'=>6.0},{'shade_min_minutes'=>-5.0},{'shade_min_minutes'=>300.0},{'shade_hard_limit_c'=>26.0},{'shade_hard_limit_c'=>60.0},{'room_heat_need_c'=>5.0},{'room_heat_need_c'=>35.0},{'shade_setpoint_c'=>50.0}].each do |bad|
  raise "Bad automatic input accepted: #{bad}" if apply_measure(retrofit,xm,shade_opts.merge('shade_control'=>'automatic','shade_setpoint_c'=>26.0).merge(bad))
end
raise 'Automatic shade without a room failed' unless apply_measure(retrofit,m,{'sunspace_zone'=>z.nameString,'mass_type'=>'none','seasonal_shade'=>true,'shade_control'=>'automatic'})
lonely=m.getEnergyManagementSystemPrograms.first.lines.join("\n")
raise 'Room term without a room' if lonely.include?('Troom') || m.getEnergyManagementSystemSensors.map(&:nameString)!=[PersianRetrofit.auto_base(z)+'_Tsun']
# Exchange all year.
xa=base.merge('winter_exchange'=>true,'exchange_season'=>'all_year','winter_start'=>'02-30','winter_end'=>'x','exchange_max_c'=>23.0)
raise 'All-year exchange failed' unless apply_measure(retrofit,xm,xa) && xm.getZoneMixings.size==2
raise 'All-year exchange follows dates' unless xm.getZoneMixings.all?{|q|[[1,15],[3,20],[7,15],[11,2]].all?{|mo,d|mixing_day(xm,q,mo,d)==1}}
raise 'All-year exchange cap wrong' unless xm.getScheduleConstants.any?{|q|q.nameString.start_with?('Persian Toolkit') && q.value==23.0}
raise 'Date mode still validates dates' if apply_measure(retrofit,xm,base.merge('winter_exchange'=>true,'winter_start'=>'02-30'))
raise 'Bad exchange season accepted' if (apply_measure(retrofit,xm,base.merge('winter_exchange'=>true,'exchange_season'=>'always')) rescue false)
raise 'Dates exchange restored' unless apply_measure(retrofit,xm,base.merge('winter_exchange'=>true)) && xm.getZoneMixings.all?{|q|mixing_day(xm,q,7,15)==0 && mixing_day(xm,q,1,15)==1} && xm.getScheduleRulesets.count{|q|q.nameString.include?('Winter Exchange')}==1
# Summer window: all year and the room-heat guard.
guard_count=lambda{|mm|[mm.getEnergyManagementSystemSensors,mm.getEnergyManagementSystemActuators,mm.getEnergyManagementSystemPrograms,mm.getEnergyManagementSystemProgramCallingManagers].map{|l|l.count{|q|q.nameString.start_with?('PTK_VentGuard')}}}
xm.getSubSurfaces.select{|q|q.subSurfaceType=='FixedWindow' && q.space.get.thermalZone.get.handle==sun_z.handle}.first.setSubSurfaceType('OperableWindow')
vw=xm.getSubSurfaces.find{|q|q.subSurfaceType=='OperableWindow'}
vopts={'window'=>vw.nameString,'fraction'=>0.3,'start_date'=>'02-30','end_date'=>'x','season_mode'=>'all_year'}
raise 'Vent all-year failed' unless apply_measure(vent,xm,vopts)
sun_vent=sun_z.equipment.find{|q|q.to_ZoneVentilationWindandStackOpenArea.is_initialized}.to_ZoneVentilationWindandStackOpenArea.get
vs=sun_vent.openingAreaFractionSchedule.to_ScheduleRuleset.get
raise 'Vent all-year follows dates' unless vs.scheduleRules.empty? && [[1,15],[4,10],[7,15],[11,2]].all?{|mo,d|dd=OpenStudio::Date.new(OpenStudio::MonthOfYear.new(mo),d,xm.getYearDescription.assumedYear);vs.getDaySchedules(dd,dd).first.values.first==1}
raise 'Vent all-year hours ignored' unless apply_measure(vent,xm,vopts.merge('vent_start_hour'=>20,'vent_end_hour'=>6)) && sun_vent.openingAreaFractionSchedule.to_ScheduleRuleset.get.defaultDaySchedule.values.to_a==[1,0,1]
raise 'Vent dates not validated' if apply_measure(vent,xm,vopts.merge('season_mode'=>'dates'))
raise 'Bad season mode accepted' if (apply_measure(vent,xm,vopts.merge('season_mode'=>'sometimes')) rescue false)
raise 'Vent guard added by default' unless apply_measure(vent,xm,vopts) && guard_count.call(xm).first==0 && !sun_vent.minimumIndoorTemperatureSchedule.is_initialized
raise 'Exchange off failed' unless apply_measure(retrofit,xm,base) && xm.getZoneMixings.empty?
raise 'Guard without exchange changed model' unless apply_measure(vent,xm,vopts.merge('keep_heat_for_room'=>true)) && guard_count.call(xm).first==0 && !sun_vent.minimumIndoorTemperatureSchedule.is_initialized
raise 'Exchange for guard failed' unless apply_measure(retrofit,xm,base.merge('winter_exchange'=>true))
raise 'Vent guard failed' unless apply_measure(vent,xm,vopts.merge('keep_heat_for_room'=>true,'keep_heat_below_c'=>21.0,'threshold'=>27.0))
gb=vent.guard_base(sun_z)
guard=lambda{|list|list.select{|q|q.nameString.start_with?('PTK_VentGuard')}}
raise 'Vent guard objects wrong' unless guard.call(xm.getEnergyManagementSystemSensors).map{|q|[q.nameString,q.keyName]}.sort==[[gb+'_Troom',room_z.nameString],[gb+'_Tsun',sun_z.nameString]] && guard.call(xm.getEnergyManagementSystemActuators).size==1
ga=guard.call(xm.getEnergyManagementSystemActuators).first
raise 'Vent guard actuator wrong' unless ga.actuatedComponentType=='Schedule:Constant' && ga.actuatedComponentControlType=='Schedule Value' && ga.actuatedComponent.get.handle==sun_vent.minimumIndoorTemperatureSchedule.get.handle
gtext=guard.call(xm.getEnergyManagementSystemPrograms).first.lines.join("\n")
raise "Vent guard program wrong: #{gtext}" unless gtext.include?(gb+'_Troom < 21.0') && gtext.include?(gb+'_Tsun <= 32.0') && gtext.include?('= 99.0') && gtext.include?('= 27.0')
raise 'Vent guard twice' unless apply_measure(vent,xm,vopts.merge('keep_heat_for_room'=>true)) && guard_count.call(xm)==[2,1,1,1] && xm.getScheduleConstants.count{|q|q.nameString.end_with?('Minimum Indoor Temperature')}==1
raise 'Vent guard not removed' unless apply_measure(vent,xm,vopts) && guard_count.call(xm)==[0,0,0,0] && !sun_vent.minimumIndoorTemperatureSchedule.is_initialized && xm.getScheduleConstants.none?{|q|q.nameString.end_with?('Minimum Indoor Temperature')}
raise 'Bad room need accepted' if apply_measure(vent,xm,vopts.merge('keep_heat_for_room'=>true,'keep_heat_below_c'=>40.0))
raise 'Argument count changed' unless retrofit.arguments(xm).size==28 && vent.arguments(xm).size==16
# Automatic shade data in the report: hourly mean of the shade-on fraction, and the output request.
shade_report=GreenhousePerformanceReport.new
FakeSeries=Struct.new(:vals){def empty?; false; end; def get; self; end; def values; vals; end}
class FakeSql
  def initialize(series) @series=series end
  def availableKeyValues(env,freq,name) name=='Surface Shading Device Is On Time Fraction' && freq=='Hourly' ? @series.keys : [] end
  def timeSeries(env,freq,name,key) @series.key?(key) ? FakeSeries.new(@series[key]) : Struct.new(:x){def empty?; true; end}.new end
end
nan=Float::NAN
fake=FakeSql.new('WIN A'=>[0.0,1.0,0.5,nan],'WIN B'=>[1.0,1.0,nan,nan],'WIN SHORT'=>[1.0,1.0])
got=shade_report.shade_on(fake,'RUN',['win a','Win B'],4)
raise "Shade average wrong: #{got}" unless got==[0.5,1.0,0.5,nil]
raise 'Shade key match not case-insensitive' unless shade_report.shade_on(fake,'RUN',['WIN a'],4)==[0.0,1.0,0.5,nil]
raise 'Wrong-length shade series used' unless shade_report.shade_on(fake,'RUN',['win short','win a'],4)==[0.0,1.0,0.5,nil] && shade_report.shade_on(fake,'RUN',['win short'],4).nil?
raise 'Missing shade keys not nil' unless shade_report.shade_on(fake,'RUN',['nowhere'],4).nil? && shade_report.shade_on(fake,'RUN',[],4).nil? && shade_report.shade_on(FakeSql.new({}),'RUN',['win a'],4).nil?
raise 'setLastOpenStudioModel missing' unless OpenStudio::Measure::OSRunner.instance_methods.include?(:setLastOpenStudioModel)
shade_requests=lambda do |mm|
  rr=OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new)
  rr.setLastOpenStudioModel(mm)
  v=shade_report.energyPlusOutputRequests(rr,OpenStudio::Measure.convertOSArgumentVectorToMap(shade_report.arguments)).to_a
  rr.reset # restore the captured streams in order, as apply_measure does
  v.select{|o|o.to_s.include?('Surface Shading Device Is On Time Fraction')}
end
sm,_,s_sun,_=pair_model
raise 'Shade output requested without the automatic shade' unless shade_requests.call(sm).empty?
raise 'Schedule shade requested shade output' unless apply_measure(retrofit,sm,{'sunspace_zone'=>s_sun.nameString,'mass_type'=>'none','seasonal_shade'=>true,'shade_control'=>'schedule'}) && shade_requests.call(sm).empty?
raise 'Automatic shade failed for report' unless apply_measure(retrofit,sm,{'sunspace_zone'=>s_sun.nameString,'mass_type'=>'none','seasonal_shade'=>true,'shade_control'=>'automatic'})
shade_out=shade_requests.call(sm)
raise "Shade output request wrong: #{shade_out.size}" unless shade_out.size==1 && shade_out.first.iddObject.name=='Output:Variable' && shade_out.first.to_s.include?('Hourly')
puts 'PASS: automatic EMS shade and vent guard, all-year seasons, winter exchange, dynamic window, seasonal controls, duplicate prevention, rollback and report arguments'
# Report limits: only finite and in order are required (saved workflows used 100 C to switch
# the overheating count off); a value outside -50..80 C only warns. No SQL here, so the run
# stops later with the missing-results error, after the limits were checked.
def report_messages(values)
  report=GreenhousePerformanceReport.new
  runner=OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new)
  args=OpenStudio::Measure.convertOSArgumentVectorToMap(report.arguments)
  values.each{|id,v| x=args[id].clone; raise "Cannot set #{id}" unless x.setValue(v); args[id]=x}
  report.run(runner,args)
  out=[runner.result.errors.map(&:logMessage),runner.result.warnings.map(&:logMessage)]
  runner.reset # restore the captured streams in order, as apply_measure does
  out
end
errors,warnings=report_messages('maximum_c'=>100.0)
raise "High upper limit rejected: #{errors}" if errors.any?{|e|e.include?('Greenhouse limits')}
raise "No range warning: #{warnings}" unless warnings.any?{|w|w.include?('outside the usual -50 to 80')}
raise "Missing-results error expected: #{errors}" unless errors.any?{|e|e.include?('SQL results not found')}
errors,=report_messages('minimum_c'=>40.0,'maximum_c'=>35.0)
raise "Reversed limits accepted: #{errors}" unless errors.any?{|e|e.include?('Greenhouse limits: the lower limit (40.0 °C)')}
errors,warnings=report_messages({})
raise "Default limits warned: #{warnings}" if warnings.any?{|w|w.include?('outside the usual')}
puts 'PASS: report limits keep the old rule (finite, in order) and only warn outside -50 to 80 C'

# Two sunspaces in one model: every EMS object is per zone, so a second zone never breaks the first.
def subs_of(zone) zone.spaces.flat_map{|sp|sp.surfaces.flat_map{|f|f.subSurfaces.to_a}} end
tm,t_room,t_a,t_b=pair_model
t_b.spaces.flatten.each{|sp|sp.surfaces.select{|f|f.surfaceType=='Wall' && f.outsideBoundaryCondition=='Outdoors'}.each{|f|f.setWindowToWallRatio(0.5)}}
a_opts={'sunspace_zone'=>t_a.nameString,'mass_type'=>'none','seasonal_shade'=>true,'shade_control'=>'automatic','replace_existing'=>true}
b_opts=a_opts.merge('sunspace_zone'=>t_b.nameString)
raise 'Zone A automatic shade failed' unless apply_measure(retrofit,tm,a_opts)
raise 'Zone B automatic shade failed' unless apply_measure(retrofit,tm,b_opts)
ab_a=PersianRetrofit.auto_base(t_a);ab_b=PersianRetrofit.auto_base(t_b)
raise 'Per-zone EMS names are not distinct or not valid' unless ab_a!=ab_b && ab_a=~/\A[A-Za-z0-9_]+\z/ && ab_b=~/\A[A-Za-z0-9_]+\z/ && ab_a.start_with?('PTK_AutoShade_Sun_zone_')
raise 'Zone A lost its shade EMS' unless tm.getEnergyManagementSystemPrograms.map(&:nameString).sort==[ab_a+'_Init',ab_a+'_Program',ab_b+'_Init',ab_b+'_Program'].sort
[[t_a,ab_a],[t_b,ab_b]].each do |zz,ab|
  mine=tm.getEnergyManagementSystemActuators.select{|q|q.nameString.start_with?(ab+'_Window')}
  shaded_here=subs_of(zz).select{|w|w.shadingControls.any?}
  raise "Actuators of #{zz.nameString} wrong" unless !shaded_here.empty? && mine.map{|q|q.actuatedComponent.get.handle.to_s}.sort==shaded_here.map{|w|w.handle.to_s}.sort
  raise "Sensors of #{zz.nameString} wrong" unless tm.getEnergyManagementSystemSensors.find{|q|q.nameString==ab+'_Tsun'}.keyName==zz.nameString
end
# The report badge for the automatic shade follows the zone whose Tsun sensor has a program, like the vent guard.
shade_report=GreenhousePerformanceReport.new
shade_badge=lambda do |mm|
  rr=OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new);rr.setLastOpenStudioModel(mm)
  info=shade_report.inventory(rr);rr.reset;info
end
sinv=shade_badge.call(tm)
raise "Both zones should show the automatic shade: #{sinv.transform_values{|v|v[:autoShade]}}" unless sinv[t_a.nameString.upcase][:autoShade] && sinv[t_b.nameString.upcase][:autoShade]
hm,_,h_a,h_b=pair_model
[h_a,h_b].each{|zz|zz.spaces.each{|sp|sp.surfaces.select{|f|f.surfaceType=='Wall' && f.outsideBoundaryCondition=='Outdoors'}.each{|f|f.setWindowToWallRatio(0.5)}}}
raise 'Zone A shade failed' unless apply_measure(retrofit,hm,{'sunspace_zone'=>h_a.nameString,'mass_type'=>'none','seasonal_shade'=>true,'shade_control'=>'automatic','replace_existing'=>true})
raise 'Zone B shade failed' unless apply_measure(retrofit,hm,{'sunspace_zone'=>h_b.nameString,'mass_type'=>'none','seasonal_shade'=>true,'shade_control'=>'schedule','replace_existing'=>true})
sinv=shade_badge.call(hm)
raise "Shade badge not per zone: #{sinv.transform_values{|v|[v[:labShade],v[:autoShade]]}}" unless sinv[h_a.nameString.upcase][:autoShade] && sinv[h_b.nameString.upcase][:labShade] && !sinv[h_b.nameString.upcase][:autoShade]
raise 'Automatic shade re-run duplicated' unless apply_measure(retrofit,tm,a_opts) && tm.getEnergyManagementSystemPrograms.size==4 && tm.getEnergyManagementSystemActuators.size==subs_of(t_a).count{|w|w.shadingControls.any?}+subs_of(t_b).count{|w|w.shadingControls.any?}
raise 'Zone B shade damaged by a re-run of A' unless tm.getEnergyManagementSystemPrograms.any?{|q|q.nameString==ab_b+'_Program'} && tm.getEnergyManagementSystemActuators.count{|q|q.nameString.start_with?(ab_b+'_Window')}==subs_of(t_b).count{|w|w.shadingControls.any?}
# Re-runs do not pile up shade materials, schedules or limits; the other zone keeps its own.
counts=lambda{|mm|[mm.getShades.size,mm.getScheduleRulesets.count{|q|q.nameString.include?('Shade')},mm.getScheduleTypeLimitss.count{|q|q.nameString.include?('Shade')}]}
before=counts.call(tm)
3.times{raise 'Shade re-run failed' unless apply_measure(retrofit,tm,a_opts)}
raise "Shade leftovers piled up: #{before} -> #{counts.call(tm)}" unless counts.call(tm)==before && before[0]==2
raise 'Zone B lost its shade material' unless subs_of(t_b).select{|w|w.shadingControls.any?}.all?{|w|w.shadingControls.first.shadingMaterial.is_initialized}
mass_a=a_opts.merge('mass_type'=>'water','shade_control'=>'schedule')
raise 'Mass failed' unless apply_measure(retrofit,tm,mass_a)
raise 'Zone A schedule shade left EMS behind or removed zone B' unless tm.getEnergyManagementSystemPrograms.map(&:nameString).sort==[ab_b+'_Init',ab_b+'_Program'].sort
2.times{|i|raise 'Mass re-run failed' unless apply_measure(retrofit,tm,mass_a.merge('mass_type'=>i==0 ? 'concrete' : 'brick'))}
raise 'Old mass materials or constructions left behind' unless tm.getStandardOpaqueMaterials.count{|q|q.nameString.include?('equivalent mass material')}==1 && tm.getConstructions.count{|q|q.nameString.include?('equivalent mass construction')}==1
raise 'Mass of zone B (if any) must stay' unless apply_measure(retrofit,tm,b_opts.merge('mass_type'=>'water','count'=>1)) && apply_measure(retrofit,tm,mass_a) && tm.getStandardOpaqueMaterials.count{|q|q.nameString.include?('equivalent mass material')}==2
# Fixed names of earlier versions: removed only with the zone they belong to, with a warning otherwise.
lm,_,l_a,l_b=pair_model
l_b.spaces.each{|sp|sp.surfaces.select{|f|f.surfaceType=='Wall' && f.outsideBoundaryCondition=='Outdoors'}.each{|f|f.setWindowToWallRatio(0.5)}}
legacy=lambda do |mm,zone|
  x=OpenStudio::Model::EnergyManagementSystemSensor.new(mm,'Zone Mean Air Temperature');x.setName('PTK_AutoShade_Tsun');x.setKeyName(zone.nameString)
  OpenStudio::Model::EnergyManagementSystemProgram.new(mm).setName('PTK_AutoShade_Program')
end
legacy.call(lm,l_b)
res=PersianRetrofit.apply(lm,{'sunspace_zone'=>l_a.nameString,'mass'=>{'type'=>'none'},'shade'=>{'mode'=>'seasonal','control'=>'automatic','replace_existing'=>true}})
raise "No warning for another zone's legacy shade: #{res[:warnings].inspect}" unless res[:warnings] && res[:warnings].any?{|w|w.include?(l_b.nameString) && w.include?('earlier version')}
raise 'Legacy shade of another zone was deleted' unless lm.getEnergyManagementSystemPrograms.any?{|q|q.nameString=='PTK_AutoShade_Program'} && lm.getEnergyManagementSystemSensors.any?{|q|q.nameString=='PTK_AutoShade_Tsun'}
res=PersianRetrofit.apply(lm,{'sunspace_zone'=>l_b.nameString,'mass'=>{'type'=>'none'},'shade'=>{'mode'=>'seasonal','control'=>'automatic','replace_existing'=>true}})
raise 'Legacy shade of this zone not replaced' if lm.getEnergyManagementSystemPrograms.any?{|q|q.nameString=='PTK_AutoShade_Program'} || lm.getEnergyManagementSystemSensors.any?{|q|q.nameString=='PTK_AutoShade_Tsun'} || res[:warnings]
# EnergyPlus needs transmittance + reflectance strictly below 1.
[[0.1,0.9],[0.5,0.5],[0.0,1.0]].each do |t,r|
  msg=begin
    PersianRetrofit.apply(tm.clone.to_Model,{'sunspace_zone'=>t_a.nameString,'shade'=>{'mode'=>'seasonal','solar_transmittance'=>t,'solar_reflectance'=>r}});nil
  rescue StandardError=>e
    e.message
  end
  raise "Transmittance #{t} + reflectance #{r} accepted" unless msg && msg.include?('must be below 1')
  raise "Transmittance #{t} + reflectance #{r} accepted by the measure" if apply_measure(retrofit,tm,a_opts.merge('shade_control'=>'schedule','solar_transmittance'=>t,'solar_reflectance'=>r))
end
raise '0.1 + 0.8 rejected' unless apply_measure(retrofit,tm,a_opts.merge('shade_control'=>'schedule','solar_transmittance'=>0.1,'solar_reflectance'=>0.8))
# The same for the Summer Window guard, and the report badge belongs to the guarded zone only.
gm,g_room,g_a,g_b=pair_model
g_b.spaces.each{|sp|sp.surfaces.select{|f|f.surfaceType=='Wall' && f.outsideBoundaryCondition=='Outdoors'}.each{|f|f.setWindowToWallRatio(0.5)}}
wins=[g_a,g_b].map{|zz|w=subs_of(zz).find{|q|q.surface.get.outsideBoundaryCondition=='Outdoors'};w.setSubSurfaceType('OperableWindow');w}
[g_a,g_b].each{|zz|raise 'Exchange failed' unless apply_measure(retrofit,gm,{'sunspace_zone'=>zz.nameString,'mass_type'=>'none','winter_exchange'=>true,'exchange_zone'=>g_room.nameString})}
gopts=lambda{|w,keep=true|{'window'=>w.nameString,'fraction'=>0.3,'keep_heat_for_room'=>keep,'keep_heat_below_c'=>21.0}}
wins.each{|w|raise 'Guard failed' unless apply_measure(vent,gm,gopts.call(w))}
gcount=lambda{|mm|[mm.getEnergyManagementSystemSensors,mm.getEnergyManagementSystemActuators,mm.getEnergyManagementSystemPrograms,mm.getEnergyManagementSystemProgramCallingManagers].map{|l|l.count{|q|q.nameString.start_with?('PTK_VentGuard')}}}
gb_a=vent.guard_base(g_a);gb_b=vent.guard_base(g_b)
raise "Two guards expected: #{gcount.call(gm)}" unless gb_a!=gb_b && gcount.call(gm)==[4,2,2,2]
[[g_a,gb_a],[g_b,gb_b]].each do |zz,gb|
  act=gm.getEnergyManagementSystemActuators.find{|q|q.nameString==gb+'_MinIndoor'}
  eq=zz.equipment.find{|q|q.to_ZoneVentilationWindandStackOpenArea.is_initialized}.to_ZoneVentilationWindandStackOpenArea.get
  raise "Guard of #{zz.nameString} not on its own vent" unless act && act.actuatedComponent.get.handle==eq.minimumIndoorTemperatureSchedule.get.handle
  raise "Guard sensor of #{zz.nameString} wrong" unless gm.getEnergyManagementSystemSensors.find{|q|q.nameString==gb+'_Tsun'}.keyName==zz.nameString
end
raise 'Guard re-run of A broke the set' unless apply_measure(vent,gm,gopts.call(wins[0])) && gcount.call(gm)==[4,2,2,2]
guard_report=GreenhousePerformanceReport.new
badge=lambda do |mm|
  rr=OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new);rr.setLastOpenStudioModel(mm)
  info=guard_report.inventory(rr);rr.reset;info
end
inv=badge.call(gm)
raise "Both zones should show a guard: #{inv.transform_values{|v|v[:ventGuard]}}" unless inv[g_a.nameString.upcase][:ventGuard] && inv[g_b.nameString.upcase][:ventGuard]
raise 'Guard off for A failed' unless apply_measure(vent,gm,gopts.call(wins[0],false)) && gcount.call(gm)==[2,1,1,1]
inv=badge.call(gm)
raise "Guard badge not per zone: #{inv.transform_values{|v|v[:ventGuard]}}" unless !inv[g_a.nameString.upcase][:ventGuard] && inv[g_b.nameString.upcase][:ventGuard] && inv[g_a.nameString.upcase][:labWindow]
raise 'Guard of B damaged by A' unless gm.getEnergyManagementSystemPrograms.any?{|q|q.nameString==gb_b+'_Program'}
# A guard of an earlier version (fixed names) is removed with its own zone and reported for another one.
gl=OpenStudio::Model::EnergyManagementSystemSensor.new(gm,'Zone Mean Air Temperature');gl.setName('PTK_VentGuard_Tsun');gl.setKeyName(g_b.nameString)
gp=OpenStudio::Model::EnergyManagementSystemProgram.new(gm);gp.setName('PTK_VentGuard_Program')
raise 'Legacy guard of another zone deleted' unless apply_measure(vent,gm,gopts.call(wins[0],false)) && gm.getEnergyManagementSystemPrograms.any?{|q|q.nameString=='PTK_VentGuard_Program'}
raise 'Legacy guard of this zone kept' unless apply_measure(vent,gm,gopts.call(wins[1],false)) && gcount.call(gm)==[0,0,0,0]
puts 'PASS: two sunspaces keep separate automatic shade and vent guard EMS objects, legacy names, shade sum below 1 and re-run cleanup'

# Summer Window is first applied to a clone: an error late in the change (after the vent object exists)
# leaves the real model exactly as it was, and the same measure then works on it.
rb=OpenStudio::Model::Model.new
rpts=OpenStudio::Point3dVector.new
[[0,0,0],[0,6,0],[4,6,0],[4,0,0]].each{|p|rpts<<OpenStudio::Point3d.new(*p)}
rsp=OpenStudio::Model::Space.fromFloorPrint(rpts,3,rb).get
rz=OpenStudio::Model::ThermalZone.new(rb);rz.setName('Rollback Zone');rsp.setThermalZone(rz)
rsp.surfaces.select{|q|q.surfaceType=='Wall'}.each{|q|q.setWindowToWallRatio(0.4)}
rw=rb.getSubSurfaces.first;rw.setSubSurfaceType('OperableWindow')
late=GreenhouseWindowControl.new
def late.remove_guard(*) = raise('simulated late failure')
before=rb.to_s;nobj=rb.getModelObjects.size
raise 'Late failure was not reported' if apply_measure(late,rb,{'window'=>rw.nameString})
raise "Failed Summer Window run changed the model (#{nobj} -> #{rb.getModelObjects.size} objects)" unless rb.to_s==before
raise 'Summer Window after a failed run' unless apply_measure(GreenhouseWindowControl.new,rb,{'window'=>rw.nameString}) && rb.getZoneVentilationWindandStackOpenAreas.size==1
puts 'PASS: a Summer Window error late in the change leaves the model untouched'

# Performance Report results path. run() reads a fake EnergyPlus SQL holding the shared fixture and must
# register exactly the fixture's expected values; tests/report_review.js checks that the report's JS
# summary gives the same numbers from the same fixture, so the two cannot drift apart.
require 'tmpdir'
FX=JSON.parse(File.read(File.join(__dir__,'fixtures','report_summary.json'),encoding:'UTF-8'))
FX['rounding'].each{|x,y|raise "Ruby round(2) of #{x} is #{x.round(2)}, fixture says #{y}" unless x.round(2)==y}
class FakeRunSql
  Series=Struct.new(:vals,:stamps){def empty?; false; end; def get; self; end; def values; vals; end; def dateTimes; stamps; end}
  Missing=Struct.new(:x){def empty?; true; end}
  EnvType=Struct.new(:name){def is_initialized; true; end; def get; self; end; def valueName; name; end}
  ENV_NAME='RUN PERIOD 1'
  def initialize(fx)
    names=GreenhousePerformanceReport::NAMES
    # EnergyPlus stamps the end of each hour; the report labels its start.
    @stamps=fx['dates'].map do |d|
      m,dd,h=d.scan(/\d+/).map(&:to_i)
      OpenStudio::DateTime.new(OpenStudio::Date.new(OpenStudio::MonthOfYear.new(m),dd,2009),OpenStudio::Time.new(0,h+1,0,0))
    end
    @series={[names[0],'Environment']=>fx['outside']}
    fx['zones'].each do |z|
      @series[[names[1],z['name']]]=z['temp']
      @series[[names[2],z['name']]]=z['heat'].map{|k|k*3600000.0} # J
      @series[[names[3],z['name']]]=z['cool'].map{|k|k*3600000.0}
    end
  end
  def availableEnvPeriods; [ENV_NAME]; end
  def environmentType(_env); EnvType.new('WeatherRunPeriod'); end
  def availableKeyValues(_env,freq,name); freq=='Hourly' ? @series.keys.select{|n,_|n==name}.map(&:last) : []; end
  def timeSeries(_env,_freq,name,key); (v=@series[[name,key]]) ? Series.new(v,@stamps) : Missing.new(nil); end
end
fake_report=GreenhousePerformanceReport.new
fake_sql=FakeRunSql.new(FX)
fake_report.define_singleton_method(:sql_file){|_runner| fake_sql}
fr=OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new)
fargs=OpenStudio::Measure.convertOSArgumentVectorToMap(fake_report.arguments)
{'minimum_c'=>FX['low'],'maximum_c'=>FX['high'],'plant_minimum_c'=>FX['plant_low'],'plant_maximum_c'=>FX['plant_high'],
 'focus_zone'=>'Sunspace','room_zone'=>'Studio','room_minimum_c'=>FX['room_band'][0],'room_maximum_c'=>FX['room_band'][1]}.each do |id,v|
  x=fargs[id].clone;raise "Cannot set #{id}" unless x.setValue(v);fargs[id]=x
end
fdir=Dir.mktmpdir('report')
fok=Dir.chdir(fdir){fake_report.run(fr,fargs)}
fres=fr.result;fr.reset
check_registered_outputs(fake_report,fres) if fok
raise "Report run on fake SQL failed: #{fres.errors.map(&:logMessage)}" unless fok
got=fres.stepValues.map do |v|
  [v.name,case v.variantType.valueName when 'Double' then v.valueAsDouble when 'Integer' then v.valueAsInteger else v.valueAsString end]
end.to_h.reject{|k,_|fake_report.arguments.map(&:name).include?(k)} # the runner also lists the argument values
raise "Registered values differ from the fixture:\n got  #{got}\n want #{FX['expected']}" unless got.keys.sort==FX['expected'].keys.sort && FX['expected'].all?{|k,want|got[k]==want}
raise 'Focus or room warnings for names that only differ in case' if fres.warnings.any?{|w|w.logMessage.include?('not in the hourly results')}
fhtml=File.read(File.join(fdir,'report.html'),encoding:'UTF-8')
raise 'report.html lacks the zones or the hour labels' unless fhtml.include?('"name":"SUNSPACE"') && fhtml.include?('"01-01 00:00"') && !fhtml.include?('__GREENHOUSE_DATA__')
# A run with no SQL still stops with the clear message, and a failing output request only warns.
broken=GreenhousePerformanceReport.new
broken.define_singleton_method(:inventory){|_runner| raise 'simulated inventory failure'}
br=OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new);br.setLastOpenStudioModel(OpenStudio::Model::Model.new)
breq=broken.energyPlusOutputRequests(br,OpenStudio::Measure.convertOSArgumentVectorToMap(broken.arguments)).to_a
bwarn=br.result.warnings.map(&:logMessage);br.reset
raise "Output requests lost after an inventory failure (#{breq.size})" unless breq.size==GreenhousePerformanceReport::NAMES.size-1
raise "No warning for the failed control requests: #{bwarn}" unless bwarn.any?{|w|w.include?('simulated inventory failure')}
puts 'PASS: report results path on a fake SQL registers the shared fixture values; output requests survive a model error'

# Summer Window on any model: every exterior window, glass door or skylight can be the vent (no sub-surface
# type is changed), plus one whole-zone choice per zone; workflows naming a window keep working.
def sw_box(model,x0,name,size=5.0)
  pts=OpenStudio::Point3dVector.new
  [[x0,0,0],[x0,size,0],[x0+size,size,0],[x0+size,0,0]].each{|p|pts<<OpenStudio::Point3d.new(*p)}
  sp=OpenStudio::Model::Space.fromFloorPrint(pts,3,model).get;sp.setName(name+' Space')
  z=OpenStudio::Model::ThermalZone.new(model);z.setName(name);sp.setThermalZone(z);z
end
def sw_walls(zone,facing) # outdoor walls whose outward normal points to the given axis direction
  zone.spaces.first.surfaces.select{|f|f.surfaceType=='Wall' && f.outsideBoundaryCondition=='Outdoors' && (f.outwardNormal.x.round*1==facing[0]) && (f.outwardNormal.y.round*1==facing[1])}
end
def sw_run(model,values)
  m=GreenhouseWindowControl.new
  r=OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new)
  args=OpenStudio::Measure.convertOSArgumentVectorToMap(m.arguments(model))
  values.each{|id,v|x=args[id].clone;raise "Cannot set #{id}=#{v}" unless x.setValue(v);args[id]=x}
  ok=m.run(model,r,args);res=r.result;r.reset
  check_registered_outputs(m,res) if ok
  [ok,res]
end
sw=GreenhouseWindowControl.new
vent_of=lambda{|mm,z|z.equipment.map{|e|e.to_ZoneVentilationWindandStackOpenArea}.find(&:is_initialized)&.get}
# 1. only fixed windows (what SketchUp and most tools make)
fm=OpenStudio::Model::Model.new;fz=sw_box(fm,0,'Glasshouse')
sw_walls(fz,[0,-1]).each{|w|w.setWindowToWallRatio(0.5)}
fwin=fm.getSubSurfaces.first
raise "Expected a fixed window, got #{fwin.subSurfaceType}" unless fwin.subSurfaceType=='FixedWindow'
farg=sw.arguments(fm).find{|a|a.name=='window'}
fvals=farg.choiceValues.to_a;flabels=farg.choiceValueDisplayNames.to_a
raise "Fixed-only choices wrong: #{fvals}" unless fvals==['All windows in Glasshouse',fwin.nameString]
raise "Fixed window label wrong: #{flabels}" unless flabels[1]=="Glasshouse · #{fwin.nameString} (fixed, #{format('%.2f',fwin.grossArea).sub(/\.?0+\z/,'')} m²)" && flabels[0].start_with?('Glasshouse · all windows (1, ')
ok,res=sw_run(fm,{'window'=>fwin.nameString,'fraction'=>0.4})
raise "Fixed window run failed: #{res.errors.map(&:logMessage)}" unless ok
fv=vent_of.call(fm,fz)
raise 'Fixed window: wrong opening area' unless (fv.openingArea-0.4*fwin.grossArea).abs<1e-9
raise 'Fixed window: sub-surface type changed' unless fwin.subSurfaceType=='FixedWindow'
raise "Fixed window: south wall should face 180, got #{fv.effectiveAngle}" unless (fv.effectiveAngle-180).abs<1e-6
raise "Fixed window: no equivalent-opening note: #{res.info.map(&:logMessage)}" unless res.info.any?{|i|i.logMessage.include?('equivalent opening on fixed glazing')}
# the label works too (OpenStudio maps a display name to its value)
lx=sw.arguments(fm).find{|a|a.name=='window'}.clone
raise 'Choice label not accepted' unless lx.setValue(flabels[1]) && lx.valueAsString==fwin.nameString
# 2. skylight only: horizontal, so no dominant direction; the largest window's azimuth is used
km=OpenStudio::Model::Model.new;kz=sw_box(km,0,'Roof House')
roof=kz.spaces.first.surfaces.find{|f|f.surfaceType=='RoofCeiling'}
sk=OpenStudio::Model::SubSurface.new(OpenStudio::Point3dVector.new([[1,1,3],[1,3,3],[3,3,3],[3,1,3]].map{|p|OpenStudio::Point3d.new(*p)}),km)
sk.setSurface(roof);sk.setSubSurfaceType('Skylight')
sk.setVertices(OpenStudio.reverse(sk.vertices)) unless sk.outwardNormal.z>0
raise "Skylight not listed: #{sw.arguments(km).find{|a|a.name=='window'}.choiceValues.to_a}" unless sw.arguments(km).find{|a|a.name=='window'}.choiceValues.to_a.include?(sk.nameString)
ok,res=sw_run(km,{'window'=>sk.nameString,'clear_area_m2'=>1.5})
raise "Skylight run failed: #{res.errors.map(&:logMessage)}" unless ok && (vent_of.call(km,kz).openingArea-1.5).abs<1e-9
# 3. no exterior window: one placeholder choice and a clear error
nm=OpenStudio::Model::Model.new;sw_box(nm,0,'Blind Box')
narg=sw.arguments(nm).find{|a|a.name=='window'}
raise "No-window choices wrong: #{narg.choiceValues.to_a}" unless narg.choiceValues.to_a==['No exterior window in the model']
ok,res=sw_run(nm,{'window'=>'No exterior window in the model'})
raise "No-window run: #{ok} #{res.errors.map(&:logMessage)}" unless !ok && res.errors.any?{|e|e.logMessage.include?('needs an exterior window, glass door or skylight')}
raise 'No-window run changed the model' unless nm.getZoneVentilationWindandStackOpenAreas.empty? && nm.getScheduleRulesets.empty?
# 4. whole-zone choice in a two-zone model: summed area, area-weighted direction, only that zone changed
zm=OpenStudio::Model::Model.new;za=sw_box(zm,0,'Bay A');zb=sw_box(zm,20,'Bay B')
sw_walls(zb,[0,-1]).each{|w|w.setWindowToWallRatio(0.5)} # south
sw_walls(zb,[1,0]).each{|w|w.setWindowToWallRatio(0.5)}  # east, same size
sw_walls(za,[0,-1]).each{|w|w.setWindowToWallRatio(0.3)}
ops=zm.getSubSurfaces.find{|q|q.space.get.thermalZone.get.handle==za.handle};ops.setSubSurfaceType('OperableWindow');ops.setName('A Vent')
zvals=sw.arguments(zm).find{|a|a.name=='window'}.choiceValues.to_a
raise "Two-zone choice order wrong: #{zvals}" unless zvals.first=='A Vent' && zvals[1,2]==['All windows in Bay A','All windows in Bay B']
bwins=zm.getSubSurfaces.select{|q|q.space.get.thermalZone.get.handle==zb.handle}
raise 'Bay B should have two windows' unless bwins.size==2
ok,res=sw_run(zm,{'window'=>'All windows in Bay B','fraction'=>0.25})
raise "Zone choice run failed: #{res.errors.map(&:logMessage)}" unless ok
bv=vent_of.call(zm,zb)
raise 'Zone choice: wrong summed area' unless (bv.openingArea-0.25*bwins.sum(&:grossArea)).abs<1e-9
raise "Zone choice: south and east give 135 degrees, got #{bv.effectiveAngle}" unless (bv.effectiveAngle-135).abs<1e-6
raise 'Zone choice: Bay A got a vent' if vent_of.call(zm,za)
ok,res=sw_run(zm,{'window'=>'All windows in Bay B','clear_area_m2'=>bwins.sum(&:grossArea)+1})
raise 'Zone choice: clear area above the summed area accepted' if ok
raise "Zone choice: area message: #{res.errors.map(&:logMessage)}" unless res.errors.any?{|e|e.logMessage.include?('gross area of all 2 exterior windows of Bay B')}
# 5. an existing workflow naming the operable window still runs unchanged
ok,=sw_run(zm,{'window'=>'A Vent','fraction'=>0.3})
raise 'Operable window by name failed' unless ok && (vent_of.call(zm,za).openingArea-0.3*ops.grossArea).abs<1e-9
puts 'PASS: Summer Window on any model: fixed windows, skylights, no window, whole-zone choice, labels and old window names'
