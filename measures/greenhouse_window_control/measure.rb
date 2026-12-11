require 'date'
class GreenhouseWindowControl < OpenStudio::Measure::ModelMeasure
  def name; 'Greenhouse Lab - Summer Window'; end
  def description; 'Select an exterior operable window and vent the greenhouse only when it is warmer than outdoors.'; end
  def modeler_description; 'One wind and stack equivalent opening per zone. Use a free area fraction and an effective stack height. Does not create geometry.'; end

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
     ['wind_limit','Maximum wind speed (m/s)',12.0]].each do |id,label,default|
      x=OpenStudio::Measure::OSArgument.makeDoubleArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(default); args << x
    end
    [['start_date','Start (MM-DD)','06-01'],['end_date','End (MM-DD)','09-30']].each do |id,label,default|
      x=OpenStudio::Measure::OSArgument.makeStringArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(default); args << x
    end
    args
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
    raise 'Check free area, temperatures, stack height and wind limit.' unless fraction>0 && fraction<=1 && threshold.between?(-30,60) && delta>0 && delta<=30 && height>0 && height<=100 && wind>0 && wind<=40
    from,to=%w[start_date end_date].map do |id|
      str=runner.getStringArgumentValue(id,args)
      raise 'Use a valid MM-DD for a non-leap year.' unless str.match?(/\A\d{2}-\d{2}\z/)
      d=Date.strptime('2001-'+str,'%Y-%m-%d')
      OpenStudio::Date.new(OpenStudio::MonthOfYear.new(d.month),d.day)
    end
    opening=window.grossArea*fraction
    raise 'The selected window has no area.' unless opening>0
    schedule=OpenStudio::Model::ScheduleRuleset.new(model)
    schedule.setName(name+' Season')
    day=OpenStudio::Time.new(0,24,0,0)
    schedule.defaultDaySchedule.addValue(day,0)
    spans=from<=to ? [[from,to]] : [[from,OpenStudio::Date.new(OpenStudio::MonthOfYear.new(12),31)],[OpenStudio::Date.new(OpenStudio::MonthOfYear.new(1),1),to]]
    spans.each do |a,b|
      rule=OpenStudio::Model::ScheduleRule.new(schedule)
      rule.setStartDate(a); rule.setEndDate(b)
      %w[Sunday Monday Tuesday Wednesday Thursday Friday Saturday].each { |d| rule.send("setApply#{d}",true) }
      rule.daySchedule.addValue(day,1)
    end
    v=existing.empty? ? OpenStudio::Model::ZoneVentilationWindandStackOpenArea.new(model) : existing.first.to_ZoneVentilationWindandStackOpenArea.get
    previous=v.openingAreaFractionSchedule
    v.setName(name)
    angle=(window.azimuth*180.0/Math::PI+space.directionofRelativeNorth+model.getBuilding.northAxis)%360
    ok=[v.setOpeningArea(opening),v.setOpeningAreaFractionSchedule(schedule),v.setEffectiveAngle(angle),
        v.setHeightDifference(height),v.setMinimumIndoorTemperature(threshold),v.setDeltaTemperature(delta),v.setMaximumWindSpeed(wind)]
    raise 'Failed to set opening parameters.' if ok.include?(false)
    raise 'Cannot attach ventilation to this zone.' if existing.empty? && !v.addToThermalZone(zone)
    previous.remove if previous.respond_to?(:directUseCount) && previous.directUseCount==0 && previous.nameString.start_with?(name+' Season')
    runner.registerFinalCondition(format('%s / %s: %.3f m2 free area. Check wind exposure, rain protection and actuator safety separately.',zone.nameString,window.nameString,opening))
    true
  rescue StandardError => e
    runner.registerError(e.message)
    false
  end
end
GreenhouseWindowControl.new.registerWithApplication
