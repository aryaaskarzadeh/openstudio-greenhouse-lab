require 'date'
class GreenhouseWindowControl < OpenStudio::Measure::ModelMeasure
  def name; 'Greenhouse Lab - Summer Window'; end
  def description; 'Select an exterior operable window and vent the greenhouse only when it is warmer than outdoors. Optional minimum and maximum outdoor temperatures stop cold drafts or hot-air intake.'; end
  def modeler_description; 'One wind and stack equivalent opening per zone. Use a free area fraction and an effective stack height. Does not create geometry. With season_mode=all_year the date window is ignored and the temperature, wind and hour limits decide every hour of the year. With keep_heat_for_room=true and a Winter Exchange in the model, an EnergyPlus EMS program raises the opening minimum indoor temperature schedule above any possible temperature while the exchange room is below keep_heat_below_c, unless the greenhouse is above 32 C, so the vent stays shut and the room keeps the sun heat.'; end

  GUARD = 'PTK_VentGuard'
  GUARD_HARD_LIMIT_C = 32.0
  SEASON_MODES = %w[dates all_year]
  EXCHANGE_PREFIX = 'Persian Toolkit Winter Exchange '

  # The room the toolkit Winter Exchange sends the warm air to, or nil when the zone has no exchange.
  def exchange_room(model,zone)
    x = model.getZoneMixings.find do |m|
      m.nameString.start_with?(EXCHANGE_PREFIX) && m.nameString.end_with?('Warm Air To Room') &&
        m.sourceZone.is_initialized && m.sourceZone.get.handle == zone.handle && m.zone.is_initialized
    end
    x ? x.zone.get : nil
  end

  def remove_guard(model)
    [model.getEnergyManagementSystemProgramCallingManagers,model.getEnergyManagementSystemPrograms,
     model.getEnergyManagementSystemActuators,model.getEnergyManagementSystemSensors].each do |list|
      list.select { |o| o.nameString.start_with?(GUARD) }.each(&:remove)
    end
  end

  # The vent minimum indoor temperature is a constant schedule that an EMS program overrides: the
  # usual threshold, or 99 C (never reached) while the room needs the heat and the greenhouse is not above the hard limit.
  def add_guard(model,vent,zone,room,threshold,need)
    sched = OpenStudio::Model::ScheduleConstant.new(model)
    sched.setName(vent.nameString + ' Minimum Indoor Temperature')
    sched.setValue(threshold)
    raise 'Cannot attach the vent guard schedule.' unless vent.setMinimumIndoorTemperatureSchedule(sched)
    sun = OpenStudio::Model::EnergyManagementSystemSensor.new(model,'Zone Mean Air Temperature')
    sun.setName(GUARD + '_Tsun'); sun.setKeyName(zone.nameString)
    rm = OpenStudio::Model::EnergyManagementSystemSensor.new(model,'Zone Mean Air Temperature')
    rm.setName(GUARD + '_Troom'); rm.setKeyName(room.nameString)
    act = OpenStudio::Model::EnergyManagementSystemActuator.new(sched,'Schedule:Constant','Schedule Value')
    act.setName(GUARD + '_MinIndoor')
    prog = OpenStudio::Model::EnergyManagementSystemProgram.new(model)
    prog.setName(GUARD + '_Program')
    prog.addLine("IF #{GUARD}_Troom < #{need} && #{GUARD}_Tsun <= #{GUARD_HARD_LIMIT_C}")
    prog.addLine("  SET #{GUARD}_MinIndoor = 99.0")
    prog.addLine('ELSE')
    prog.addLine("  SET #{GUARD}_MinIndoor = #{threshold}")
    prog.addLine('ENDIF')
    mgr = OpenStudio::Model::EnergyManagementSystemProgramCallingManager.new(model)
    mgr.setName(GUARD + '_Manager')
    raise 'EMS calling point failed.' unless mgr.setCallingPoint('BeginZoneTimestepBeforeInitHeatBalance')
    mgr.addProgram(prog)
  end

  def windows(model)
    model.getSubSurfaces.select do |s|
      s.subSurfaceType == 'OperableWindow' && s.surface.is_initialized &&
        s.surface.get.outsideBoundaryCondition == 'Outdoors' && s.space.is_initialized &&
        s.space.get.thermalZone.is_initialized
    end.sort_by(&:nameString)
  end

  def arguments(model)
    args = OpenStudio::Measure::OSArgumentVector.new
    choices = OpenStudio::StringVector.new
    windows(model).each { |w| choices << w.nameString }
    choices << 'No eligible operable window' if choices.empty?
    x = OpenStudio::Measure::OSArgument.makeChoiceArgument('window', choices, true, true)
    x.setDisplayName('Exterior operable window')
    args << x
    [['fraction','Free area fraction (0 to 1)',0.5],['threshold','Open above greenhouse temperature (C)',26.0],
     ['delta','Minimum indoor minus outdoor temperature (C)',1.0],['height','Effective stack height (m)',1.0],
     ['wind_limit','Maximum wind speed (m/s)',12.0],
     ['min_outdoor_c','Minimum outdoor temperature (C)',-100.0],['max_outdoor_c','Maximum outdoor temperature (C)',100.0]].each do |id,label,default|
      x=OpenStudio::Measure::OSArgument.makeDoubleArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(default); args << x
    end
    [['start_date','Start (MM-DD)','06-01'],['end_date','End (MM-DD)','09-30']].each do |id,label,default|
      x=OpenStudio::Measure::OSArgument.makeStringArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(default); args << x
    end
    x=OpenStudio::Measure::OSArgument.makeDoubleArgument('clear_area_m2',true)
    x.setDisplayName('Measured clear area (m2, 0 uses fraction)'); x.setDefaultValue(0.0); args << x
    [['vent_start_hour','Ventilate from hour (0-23)',0],['vent_end_hour','Ventilate until hour (1-24)',24]].each do |id,label,default|
      x=OpenStudio::Measure::OSArgument.makeIntegerArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(default); args << x
    end
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('season_mode',(modes=OpenStudio::StringVector.new; SEASON_MODES.each { |m| modes << m }; modes),true)
    x.setDisplayName('Season'); x.setDefaultValue('dates'); args << x
    x=OpenStudio::Measure::OSArgument.makeBoolArgument('keep_heat_for_room',true)
    x.setDisplayName('Keep the vent shut while the room needs heat'); x.setDefaultValue(false); args << x
    x=OpenStudio::Measure::OSArgument.makeDoubleArgument('keep_heat_below_c',true)
    x.setDisplayName('Room needs heat below (C)'); x.setDefaultValue(22.0); args << x
    help = {
      'window' => 'Select a window on an exterior wall in a thermal zone. Assign its glazing construction first.',
      'fraction' => 'Clear area divided by gross window area, greater than 0 and at most 1. Ignored for a measured area.',
      'threshold' => 'Minimum indoor temperature in C, from -30 to 60. Other constraints also apply.',
      'delta' => 'Required indoor minus outdoor temperature in C, greater than 0 and at most 30.',
      'height' => 'Effective opening height difference in metres, above 0 and up to 100. Use the actual geometry.',
      'wind_limit' => 'Ventilation stops above this outdoor wind speed in m/s, greater than 0 and at most 40.',
      'min_outdoor_c' => 'Do not ventilate when outdoor air is colder than this, in C (-100 to 100). Default -100 means no limit. Use about 10 to avoid cold drafts on plants in spring and autumn.',
      'max_outdoor_c' => 'Do not ventilate when outdoor air is warmer than this, in C (-100 to 100). Default 100 means no limit. Must be above the minimum.',
      'season_mode' => 'dates (default) opens the vent only between the start and end dates. all_year ignores the dates: the temperature limits, wind limit and hours decide every hour of the year.',
      'keep_heat_for_room' => 'Off by default. On, and with a Winter Exchange in the model, the vent stays shut while the room that receives the exchange air is below the room heat need, unless the greenhouse is above 32 C. Needs the Winter Exchange step to run first.',
      'keep_heat_below_c' => 'Used only with keep_heat_for_room, 10 to 30 C. The vent stays shut while the room is below this temperature. Default 22.',
      'start_date' => 'First permitted day, MM-DD. A season may span New Year. Ignored when the season is all_year.',
      'end_date' => 'Last permitted day, MM-DD. Use non-leap dates. Ignored when the season is all_year.',
      'clear_area_m2' => 'Set 0 to use the fraction, or enter measured unobstructed area up to the gross window area.',
      'vent_start_hour' => 'Local simulation hour, inclusive. For night ventilation try 20 to 6.',
      'vent_end_hour' => 'Exclusive hour. Use 0 to 24 for all day. Start and end must differ.'
    }
    described=OpenStudio::Measure::OSArgumentVector.new
    args.each do |arg|
      arg.setDescription(help.fetch(arg.name))
      described << arg
    end
    described
  end

  # Start is inclusive and end is exclusive. A later start means overnight.
  def daily_hours(day, start_h, stop_h)
    raise 'Daily hours: use 0..23 for start and 1..24 for end. Choose distinct hours.' unless (0..23).cover?(start_h) && (1..24).cover?(stop_h) && start_h != stop_h
    day.clearValues
    points = start_h < stop_h ? [[start_h,0],[stop_h,1],[24,0]] : [[stop_h,1],[start_h,0],[24,1]]
    points.uniq(&:first).each do |hour,value|
      next if hour.zero?
      raise 'Cannot build daily profile.' unless day.addValue(OpenStudio::Time.new(0,hour,0,0),value)
    end
  end

  def run(model,runner,args)
    super(model,runner,args)
    return false unless runner.validateUserArguments(arguments(model),args)
    window = windows(model).find { |w| w.nameString == runner.getStringArgumentValue('window',args) }
    raise 'Choose an exterior OperableWindow in a thermal zone.' unless window
    space=window.space.get
    zone=space.thermalZone.get
    name='Greenhouse Lab Natural Ventilation ' + zone.nameString
    if model.getModelObjects.any? { |o| o.iddObjectType.valueName.start_with?('OS_AirflowNetwork') }
      raise 'AirflowNetwork detected. Review openings in AirflowNetwork instead of adding simple ventilation.'
    end
    existing=zone.equipment.select { |o| o.to_ZoneVentilationWindandStackOpenArea.is_initialized || o.to_ZoneVentilationDesignFlowRate.is_initialized }
    if existing.any? { |o| o.nameString != name || !o.to_ZoneVentilationWindandStackOpenArea.is_initialized }
      raise 'This zone already has a ventilation object. Review that object before adding another airflow path.'
    end
    fraction,threshold,delta,height,wind=%w[fraction threshold delta height wind_limit].map { |id| runner.getDoubleArgumentValue(id,args) }
    area=runner.getDoubleArgumentValue('clear_area_m2',args)
    out_min,out_max=%w[min_outdoor_c max_outdoor_c].map { |id| runner.getDoubleArgumentValue(id,args) }
    raise 'Outdoor temperature limits must be between -100 and 100 C, with the minimum below the maximum.' unless out_min.finite? && out_max.finite? && out_min.between?(-100,100) && out_max.between?(-100,100) && out_min<out_max
    first,last=%w[vent_start_hour vent_end_hour].map{|k|runner.getIntegerArgumentValue(k,args)}
    raise 'Measured clear area must be between zero and the gross window area.' unless area.finite? && area>=0 && area<=window.grossArea+1e-8
    raise 'Use a free area fraction above 0 and up to 1.' if area.zero? && !(fraction>0 && fraction<=1)
    raise 'Ventilation needs distinct hours. Use 0..23 and 1..24.' unless first.between?(0,23) && last.between?(1,24) && first!=last
    raise 'Check temperature, stack height and wind limits.' unless threshold.between?(-30,60) && delta>0 && delta<=30 && height>0 && height<=100 && wind>0 && wind<=40
    mode=runner.getStringArgumentValue('season_mode',args)
    raise 'Season must be dates or all_year.' unless SEASON_MODES.include?(mode)
    keep=runner.getBoolArgumentValue('keep_heat_for_room',args)
    need=runner.getDoubleArgumentValue('keep_heat_below_c',args)
    raise 'Room heat need must be 10..30 C.' unless need.finite? && need.between?(10,30)
    from,to=%w[start_date end_date].map do |id|
      str=runner.getStringArgumentValue(id,args)
      next if mode=='all_year'
      raise 'Use a valid MM-DD for a non-leap year.' unless str.match?(/\A\d{2}-\d{2}\z/)
      d=Date.strptime('2001-'+str,'%Y-%m-%d')
      OpenStudio::Date.new(OpenStudio::MonthOfYear.new(d.month),d.day)
    end
    opening=area.zero? ? window.grossArea*fraction : [area,window.grossArea].min
    raise 'The selected window has no area.' unless opening>0
    schedule=OpenStudio::Model::ScheduleRuleset.new(model)
    schedule.setName(name+' Season')
    day=OpenStudio::Time.new(0,24,0,0)
    schedule.defaultDaySchedule.addValue(day,0)
    if mode=='all_year'
      daily_hours(schedule.defaultDaySchedule,first,last)
      spans=[]
    else
      spans=from<=to ? [[from,to]] : [[from,OpenStudio::Date.new(OpenStudio::MonthOfYear.new(12),31)],[OpenStudio::Date.new(OpenStudio::MonthOfYear.new(1),1),to]]
    end
    spans.each do |a,b|
      rule=OpenStudio::Model::ScheduleRule.new(schedule)
      rule.setStartDate(a); rule.setEndDate(b)
      %w[Sunday Monday Tuesday Wednesday Thursday Friday Saturday].each { |d| rule.send("setApply#{d}",true) }
      daily_hours(rule.daySchedule,first,last)
    end
    v=existing.empty? ? OpenStudio::Model::ZoneVentilationWindandStackOpenArea.new(model) : existing.first.to_ZoneVentilationWindandStackOpenArea.get
    previous=v.openingAreaFractionSchedule
    v.setName(name)
    angle=(window.azimuth*180.0/Math::PI+space.directionofRelativeNorth+model.getBuilding.northAxis)%360
    ok=[v.setOpeningArea(opening),v.setOpeningAreaFractionSchedule(schedule),v.setEffectiveAngle(angle),
        v.setHeightDifference(height),v.setMinimumIndoorTemperature(threshold),v.setDeltaTemperature(delta),v.setMaximumWindSpeed(wind),
        v.setMinimumOutdoorTemperature(out_min),v.setMaximumOutdoorTemperature(out_max)]
    raise 'Failed to set opening parameters.' if ok.include?(false)
    raise 'Cannot attach ventilation to this zone.' if existing.empty? && !v.addToThermalZone(zone)
    remove_guard(model)
    v.resetMinimumIndoorTemperatureSchedule
    model.getScheduleConstants.select { |o| o.nameString == v.nameString + ' Minimum Indoor Temperature' }.each(&:remove)
    if keep
      room=exchange_room(model,zone)
      if room
        add_guard(model,v,zone,room,threshold,need)
        runner.registerInfo("Vent guard: shut while #{room.nameString} is below #{need} C unless #{zone.nameString} is above #{GUARD_HARD_LIMIT_C} C.")
      else
        runner.registerWarning('keep_heat_for_room is on but this zone has no Winter Exchange room, so the vent is not guarded.')
      end
    end
    previous.remove if previous.respond_to?(:directUseCount) && previous.directUseCount==0 && previous.nameString.start_with?(name+' Season')
    runner.registerValue('clear_area_m2',opening)
    runner.registerValue('min_outdoor_c',out_min)
    runner.registerValue('max_outdoor_c',out_max)
    runner.registerInfo("Allowed local hours #{first} to #{last}. Temperature and wind limits still apply.")
    runner.registerFinalCondition(format('%s / %s: %.3f m2 free area. Check wind exposure, rain protection and actuator safety separately.',zone.nameString,window.nameString,opening))
    true
  rescue StandardError => e
    runner.registerError(e.message)
    false
  end
end
GreenhouseWindowControl.new.registerWithApplication
