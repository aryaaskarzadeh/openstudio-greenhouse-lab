require 'date'
require 'zlib'
class GreenhouseWindowControl < OpenStudio::Measure::ModelMeasure
  def name; 'Greenhouse Lab - Summer Window'; end
  def description; 'Ventilate a greenhouse through an exterior window (operable or fixed), or all windows of a zone, only when the greenhouse is warmer than outdoors and wind, outdoor temperature, season and daily hours allow it. Optional outdoor limits stop cold drafts and hot-air intake, and an optional guard keeps the vent shut while the adjoining room needs the sun heat.'; end
  def modeler_description; 'One wind and stack equivalent opening per zone, on one exterior window, glass door or skylight of any type or on all exterior windows of a zone (no sub-surface type is changed; several windows give their summed area and their area-weighted mean horizontal direction as the effective angle). Use a free area fraction and an effective stack height. Does not create geometry. With season_mode=all_year the date window is ignored and the temperature, wind and hour limits decide every hour of the year. With keep_heat_for_room=true and a Winter Exchange in the model, an EnergyPlus EMS program raises the opening minimum indoor temperature schedule above any possible temperature while the exchange room is below keep_heat_below_c, unless the greenhouse is above 32 C, so the vent stays shut and the room keeps the sun heat.'; end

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

  # EMS names may hold only letters, digits and underscores. A zone name that needs changing gets a short
  # checksum so that two different zone names can never share one set of EMS objects.
  def ems_id(zone)
    name = zone.nameString
    id = name.gsub(/[^A-Za-z0-9_]/, '_')
    id = id[0, 40] + '_' + format('%08x', Zlib.crc32(name)) if id != name || id.length > 40
    id
  end

  def guard_base(zone)
    "#{GUARD}_#{ems_id(zone)}"
  end

  GUARD_PARTS = /\A(.+?)_(Tsun|Troom|MinIndoor|Program|Manager)\z/

  # Removes this zone's guard objects (PTK_VentGuard_<zone>_*), and the guard objects with the fixed names of
  # earlier versions when they belong to this zone. The guard of another zone is never touched; an old-style
  # guard that belongs to another zone is reported with a warning.
  def remove_guard(model, zone, runner = nil)
    base = guard_base(zone)
    lists = [model.getEnergyManagementSystemProgramCallingManagers, model.getEnergyManagementSystemPrograms,
             model.getEnergyManagementSystemActuators, model.getEnergyManagementSystemSensors]
    groups = lists.flat_map(&:to_a).select { |o| o.nameString.start_with?(GUARD) }
                  .group_by { |o| (m = GUARD_PARTS.match(o.nameString)) ? m[1] : o.nameString }
    zone_schedules = zone.equipment.map { |e| e.to_ZoneVentilationWindandStackOpenArea }.select(&:is_initialized)
                         .map { |e| e.get.minimumIndoorTemperatureSchedule }.select(&:is_initialized).map { |x| x.get.handle.to_s }
    groups.each do |group, objs|
      tsun = objs.find { |o| o.respond_to?(:keyName) && o.nameString == group + '_Tsun' }
      act = objs.find { |o| o.respond_to?(:actuatedComponent) }
      mine = group == base || (tsun && tsun.keyName.to_s.strip.casecmp?(zone.nameString)) ||
             (act && act.actuatedComponent.is_initialized && zone_schedules.include?(act.actuatedComponent.get.handle.to_s))
      unless mine
        if group == GUARD && runner
          runner.registerWarning("Room guard: the model has a vent guard from an earlier version (#{GUARD}_*) that belongs to zone '#{tsun ? tsun.keyName : 'unknown'}', not '#{zone.nameString}'. It was left in place; run Summer Window again on that zone to give it zone-specific names.")
        end
        next
      end
      objs.sort_by { |o| o.respond_to?(:callingPoint) ? 0 : o.respond_to?(:lines) ? 1 : o.respond_to?(:actuatedComponent) ? 2 : 3 }.each(&:remove)
    end
  end

  # The vent minimum indoor temperature is a constant schedule that an EMS program overrides: the
  # usual threshold, or 99 C (never reached) while the room needs the heat and the greenhouse is not above the hard limit.
  def add_guard(model,vent,zone,room,threshold,need)
    base = guard_base(zone)
    sched = OpenStudio::Model::ScheduleConstant.new(model)
    sched.setName(vent.nameString + ' Minimum Indoor Temperature')
    sched.setValue(threshold)
    raise 'Room guard: could not attach the minimum indoor temperature schedule to the vent.' unless vent.setMinimumIndoorTemperatureSchedule(sched)
    sun = OpenStudio::Model::EnergyManagementSystemSensor.new(model,'Zone Mean Air Temperature')
    sun.setName(base + '_Tsun'); sun.setKeyName(zone.nameString)
    rm = OpenStudio::Model::EnergyManagementSystemSensor.new(model,'Zone Mean Air Temperature')
    rm.setName(base + '_Troom'); rm.setKeyName(room.nameString)
    act = OpenStudio::Model::EnergyManagementSystemActuator.new(sched,'Schedule:Constant','Schedule Value')
    act.setName(base + '_MinIndoor')
    prog = OpenStudio::Model::EnergyManagementSystemProgram.new(model)
    prog.setName(base + '_Program')
    prog.addLine("IF #{base}_Troom < #{need} && #{base}_Tsun <= #{GUARD_HARD_LIMIT_C}")
    prog.addLine("  SET #{base}_MinIndoor = 99.0")
    prog.addLine('ELSE')
    prog.addLine("  SET #{base}_MinIndoor = #{threshold}")
    prog.addLine('ENDIF')
    mgr = OpenStudio::Model::EnergyManagementSystemProgramCallingManager.new(model)
    mgr.setName(base + '_Manager')
    raise 'Room guard: the EMS calling point BeginZoneTimestepBeforeInitHeatBalance could not be set.' unless mgr.setCallingPoint('BeginZoneTimestepBeforeInitHeatBalance')
    mgr.addProgram(prog)
  end

  # Sub-surface types that can be the vent opening. ZoneVentilation:WindandStackOpenArea is an equivalent
  # opening, not a sub-surface, so a fixed window, glass door or skylight works as well as an operable one.
  VENT_TYPES = %w[OperableWindow FixedWindow GlassDoor Skylight].freeze
  TYPE_WORDS = { 'OperableWindow' => 'operable', 'FixedWindow' => 'fixed', 'GlassDoor' => 'glass door', 'Skylight' => 'skylight' }.freeze
  # Value of the one choice per zone that uses all its exterior windows together.
  ZONE_CHOICE = 'All windows in '
  NO_WINDOW = 'No exterior window in the model'

  def zone_of(sub)
    sub.space.get.thermalZone.get
  end

  # Every exterior window, glass door or skylight of a thermal zone, by zone, type and name.
  def windows(model)
    model.getSubSurfaces.select do |s|
      VENT_TYPES.include?(s.subSurfaceType) && s.surface.is_initialized &&
        s.surface.get.outsideBoundaryCondition == 'Outdoors' && s.space.is_initialized &&
        s.space.get.thermalZone.is_initialized
    end.sort_by { |s| [zone_of(s).nameString, VENT_TYPES.index(s.subSurfaceType), s.nameString] }
  end

  def area_text(m2)
    format('%.2f', m2).sub(/\.?0+\z/, '')
  end

  # [value, label] of every choice: the operable windows first (as before), then one whole-zone choice per
  # zone, then the other exterior windows. The value of a window is its plain name, so workflows that
  # already name a window keep working; the label adds the zone, the type and the area.
  def window_choices(model)
    all = windows(model)
    label = ->(w) { "#{zone_of(w).nameString} · #{w.nameString} (#{TYPE_WORDS[w.subSurfaceType]}, #{area_text(w.grossArea)} m²)" }
    operable, other = all.partition { |w| w.subSurfaceType == 'OperableWindow' }
    zones = all.group_by { |w| zone_of(w).nameString }.sort_by(&:first).map do |zone, list|
      [ZONE_CHOICE + zone, "#{zone} · all windows (#{list.size}, #{area_text(list.sum(&:grossArea))} m²)"]
    end
    operable.map { |w| [w.nameString, label.call(w)] } + zones + other.map { |w| [w.nameString, label.call(w)] }
  end

  # The zone and the windows a `window` argument value stands for: a window name (checked first, so a
  # window that happens to be named like a zone choice still wins) or a whole-zone choice.
  def resolve_vent(model, value)
    all = windows(model)
    raise "#{NO_WINDOW}: Summer Window needs an exterior window, glass door or skylight on an outdoor surface of a thermal zone. Add one in the Geometry tab first." if all.empty?
    window = all.find { |w| w.nameString == value }
    return { zone: zone_of(window), windows: [window], label: window.nameString } if window
    if value.start_with?(ZONE_CHOICE)
      zone_name = value.delete_prefix(ZONE_CHOICE)
      list = all.select { |w| zone_of(w).nameString == zone_name }
      return { zone: zone_of(list.first), windows: list, label: "all #{list.size} exterior windows of #{zone_name}" } unless list.empty?
    end
    raise "Window: '#{value}' is not an exterior window or a zone of this model. Choose one from the list."
  end

  # Outward direction of the opening, clockwise from true north, for EnergyPlus Effective Angle. Several
  # windows: the area-weighted mean of their horizontal outward directions (a skylight adds none). With no
  # dominant direction (only skylights, or windows facing opposite ways) the largest window's is used.
  def effective_angle(model, list)
    north = model.getBuilding.northAxis
    true_azimuth = ->(w) { (w.azimuth * 180.0 / Math::PI + w.space.get.directionofRelativeNorth + north) % 360 }
    x = y = 0.0
    list.each do |w|
      weight = w.grossArea * Math.sqrt([1.0 - w.outwardNormal.z**2, 0.0].max)
      a = true_azimuth.call(w) * Math::PI / 180.0
      x += weight * Math.sin(a)
      y += weight * Math.cos(a)
    end
    return (Math.atan2(x, y) * 180.0 / Math::PI) % 360 if Math.hypot(x, y) > 1e-6 * [list.sum(&:grossArea), 1e-9].max
    true_azimuth.call(list.max_by(&:grossArea))
  end

  # OpenStudio stores a registered name in snake_case with digits split off (m2 -> m_2), so these
  # are the names that appear in the results.
  OUTPUTS = [
    ['clear_area_m_2', :double, 'Free opening area', 'm^2',
     'Clear opening area of the vent used by the simulation.'],
    ['min_outdoor_c', :double, 'Outdoor air at least', 'C',
     'Lowest outdoor temperature at which the vent may open.'],
    ['max_outdoor_c', :double, 'Outdoor air at most', 'C',
     'Highest outdoor temperature at which the vent may open.']
  ].freeze

  # Values this measure registers with runner.registerValue. OpenStudio copies them into the
  # <outputs> of measure.xml (openstudio measure -u), so PAT and analysis tools can find them.
  def outputs
    result = OpenStudio::Measure::OSOutputVector.new
    OUTPUTS.each do |id, type, label, units, text|
      o = case type
          when :integer then OpenStudio::Measure::OSOutput.makeIntegerOutput(id)
          when :string then OpenStudio::Measure::OSOutput.makeStringOutput(id)
          else OpenStudio::Measure::OSOutput.makeDoubleOutput(id)
          end
      o.setDisplayName(label)
      o.setShortName(id)
      o.setDescription(text)
      o.setUnits(units) if units
      result << o
    end
    result
  end

  def arguments(model)
    args = OpenStudio::Measure::OSArgumentVector.new
    choices = OpenStudio::StringVector.new
    labels = OpenStudio::StringVector.new
    list = window_choices(model)
    list = [[NO_WINDOW, NO_WINDOW]] if list.empty?
    list.each { |value, label| choices << value; labels << label }
    x = OpenStudio::Measure::OSArgument.makeChoiceArgument('window', choices, labels, true, true)
    x.setDisplayName('Window: Vent opening')
    args << x
    x=OpenStudio::Measure::OSArgument.makeDoubleArgument('clear_area_m2',true)
    x.setDisplayName('Opening: Measured clear area (m², 0 = use fraction)'); x.setDefaultValue(0.0); args << x
    [['fraction','Opening: Free area fraction (0–1)',0.5],['height','Opening: Effective stack height (m)',1.0],
     ['threshold','Control: Open above greenhouse air (°C)',26.0],['delta','Control: Indoor warmer than outdoor by (°C)',1.0],
     ['min_outdoor_c','Control: Outdoor air at least (°C)',-100.0],['max_outdoor_c','Control: Outdoor air at most (°C)',100.0],
     ['wind_limit','Control: Close above wind speed (m/s)',12.0]].each do |id,label,default|
      x=OpenStudio::Measure::OSArgument.makeDoubleArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(default); args << x
    end
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('season_mode',(modes=OpenStudio::StringVector.new; SEASON_MODES.each { |m| modes << m }; modes),true)
    x.setDisplayName('Season: Mode'); x.setDefaultValue('dates'); args << x
    [['start_date','Season: Start (MM-DD)','06-01'],['end_date','Season: End (MM-DD)','09-30']].each do |id,label,default|
      x=OpenStudio::Measure::OSArgument.makeStringArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(default); args << x
    end
    [['vent_start_hour','Hours: Daily start (0–23)',0],['vent_end_hour','Hours: Daily end (1–24)',24]].each do |id,label,default|
      x=OpenStudio::Measure::OSArgument.makeIntegerArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(default); args << x
    end
    x=OpenStudio::Measure::OSArgument.makeBoolArgument('keep_heat_for_room',true)
    x.setDisplayName('Room guard: Keep shut while the room needs heat'); x.setDefaultValue(false); args << x
    x=OpenStudio::Measure::OSArgument.makeDoubleArgument('keep_heat_below_c',true)
    x.setDisplayName('Room guard: Room needs heat below (°C)'); x.setDefaultValue(22.0); args << x
    help = {
      'window' => 'Where the vent opens: one exterior window, glass door or skylight of a thermal zone (operable or fixed: the measure adds an equivalent opening and does not change the window), or all exterior windows of a zone together. Operable windows are listed first. Required, no default.',
      'clear_area_m2' => 'Measured unobstructed opening in m², from above 0 up to the gross area of the chosen window (or of all windows of the zone). 0 (default) uses Free area fraction instead.',
      'fraction' => 'Clear opening area divided by the gross area of the chosen window (or of all windows of the zone), above 0 and at most 1. Default 0.5. Ignored when a measured clear area is entered.',
      'height' => 'Effective height difference between the openings for stack (buoyancy) flow, above 0 and up to 100 m. Default 1. Use the actual geometry.',
      'threshold' => 'The vent opens only while greenhouse air is above this temperature, -30 to 60 °C. Default 26. The other Control limits also apply.',
      'delta' => 'The vent opens only while greenhouse air is warmer than outdoor air by at least this many °C, above 0 and up to 30. Default 1.',
      'min_outdoor_c' => 'No ventilation while outdoor air is colder than this, -100 to 100 °C, and below the outdoor upper limit. Default -100 (no limit). About 10 avoids cold drafts on plants in spring and autumn.',
      'max_outdoor_c' => 'No ventilation while outdoor air is warmer than this, -100 to 100 °C, and above the outdoor lower limit. Default 100 (no limit).',
      'wind_limit' => 'Ventilation stops while the outdoor wind speed is above this, above 0 and up to 40 m/s. Default 12.',
      'season_mode' => 'dates (default) lets the vent open only between the season start and end. all_year ignores the dates, so the temperature, wind and daily-hours limits decide every hour of the year.',
      'start_date' => 'First day the vent may open, as MM-DD. The season may cross New Year. Default 06-01. Ignored when Season: Mode is all_year.',
      'end_date' => 'Last day the vent may open, as MM-DD. Use non-leap dates. Default 09-30. Ignored when Season: Mode is all_year.',
      'vent_start_hour' => 'First local hour of the day the vent may open, 0 to 23, inclusive. Default 0. For night ventilation try 20 to 6.',
      'vent_end_hour' => 'Local hour the vent may no longer open, 1 to 24, exclusive. Default 24 (all day). It must differ from the start hour.',
      'keep_heat_for_room' => 'Off by default. On, and with an Exchange in the model (Thermal Mass and Shade), the vent stays shut while the room receiving the exchange air is below the room heat limit, unless the greenhouse is above 32 °C. Run Thermal Mass and Shade first.',
      'keep_heat_below_c' => 'Room temperature below which the guard keeps the vent shut, 10 to 30 °C. Default 22. Ignored when Room guard: Keep shut while the room needs heat is off, but the range is always checked.'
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
    raise "Hours: Daily start (0–23) must be from 0 to 23 (got #{start_h})." unless (0..23).cover?(start_h)
    raise "Hours: Daily end (1–24) must be from 1 to 24 (got #{stop_h})." unless (1..24).cover?(stop_h)
    raise "Hours: Daily start and end must differ (both are #{start_h})." unless start_h != stop_h
    day.clearValues
    points = start_h < stop_h ? [[start_h,0],[stop_h,1],[24,0]] : [[stop_h,1],[start_h,0],[24,1]]
    points.uniq(&:first).each do |hour,value|
      next if hour.zero?
      raise 'Hours: could not build the daily hours profile.' unless day.addValue(OpenStudio::Time.new(0,hour,0,0),value)
    end
  end

  # Reads and checks the arguments that do not depend on the window; returns the options hash.
  def read_options(runner,args)
    o={'window'=>runner.getStringArgumentValue('window',args)}
    %w[fraction threshold delta height wind_limit clear_area_m2 min_outdoor_c max_outdoor_c keep_heat_below_c].each { |id| o[id]=runner.getDoubleArgumentValue(id,args) }
    %w[vent_start_hour vent_end_hour].each { |id| o[id]=runner.getIntegerArgumentValue(id,args) }
    o['season_mode']=runner.getStringArgumentValue('season_mode',args)
    o['keep_heat_for_room']=runner.getBoolArgumentValue('keep_heat_for_room',args)
    out_min,out_max=o['min_outdoor_c'],o['max_outdoor_c']
    raise "Control: Outdoor air at least (°C) must be a number from -100 to 100 (got #{out_min})." unless out_min.finite? && out_min.between?(-100,100)
    raise "Control: Outdoor air at most (°C) must be a number from -100 to 100 (got #{out_max})." unless out_max.finite? && out_max.between?(-100,100)
    raise "Control: Outdoor air at least (#{out_min} °C) must be below Outdoor air at most (#{out_max} °C)." unless out_min<out_max
    first,last=o['vent_start_hour'],o['vent_end_hour']
    raise "Hours: Daily start (0–23) must be from 0 to 23 (got #{first})." unless first.between?(0,23)
    raise "Hours: Daily end (1–24) must be from 1 to 24 (got #{last})." unless last.between?(1,24)
    raise "Hours: Daily start and end must differ (both are #{first})." unless first!=last
    raise "Control: Open above greenhouse air (°C) must be from -30 to 60 (got #{o['threshold']})." unless o['threshold'].between?(-30,60)
    raise "Control: Indoor warmer than outdoor by (°C) must be above 0 and at most 30 (got #{o['delta']})." unless o['delta']>0 && o['delta']<=30
    raise "Opening: Effective stack height (m) must be above 0 and at most 100 (got #{o['height']})." unless o['height']>0 && o['height']<=100
    raise "Control: Close above wind speed (m/s) must be above 0 and at most 40 (got #{o['wind_limit']})." unless o['wind_limit']>0 && o['wind_limit']<=40
    raise "Season: Mode must be dates or all_year (got '#{o['season_mode']}')." unless SEASON_MODES.include?(o['season_mode'])
    need=o['keep_heat_below_c']
    raise "Room guard: Room needs heat below (°C) must be from 10 to 30 (got #{need})." unless need.finite? && need.between?(10,30)
    o['dates']=[['start_date','Season: Start (MM-DD)'],['end_date','Season: End (MM-DD)']].map do |id,label|
      str=runner.getStringArgumentValue(id,args)
      next if o['season_mode']=='all_year'
      raise "#{label} must be MM-DD on a non-leap year, for example 06-01 (got '#{str}')." unless str.match?(/\A\d{2}-\d{2}\z/)
      d=begin
        Date.strptime('2001-'+str,'%Y-%m-%d')
      rescue ArgumentError
        raise "#{label} must be MM-DD on a non-leap year, for example 06-01 (got '#{str}')."
      end
      [d.month,d.day]
    end
    o
  end

  # Adds or updates the vent in `model`. Raises on input the model cannot take. Messages go to `runner`
  # when one is given (nil for the dry run on a clone).
  def apply(model,o,runner=nil)
    vent=resolve_vent(model,o['window'])
    zone=vent[:zone]
    gross=vent[:windows].sum(&:grossArea)
    name='Greenhouse Lab Natural Ventilation ' + zone.nameString
    if model.getModelObjects.any? { |x| x.iddObjectType.valueName.start_with?('OS_AirflowNetwork') }
      raise 'This model has AirflowNetwork objects. Review the openings in AirflowNetwork instead of adding this simple ventilation.'
    end
    existing=zone.equipment.select { |x| x.to_ZoneVentilationWindandStackOpenArea.is_initialized || x.to_ZoneVentilationDesignFlowRate.is_initialized }
    if existing.any? { |x| x.nameString != name || !x.to_ZoneVentilationWindandStackOpenArea.is_initialized }
      raise "Zone '#{zone.nameString}' already has a ventilation object that this measure did not create. Review or remove it before adding another airflow path."
    end
    area=o['clear_area_m2']
    fraction=o['fraction']
    first,last=o['vent_start_hour'],o['vent_end_hour']
    threshold=o['threshold']
    need=o['keep_heat_below_c']
    raise "Opening: Measured clear area (m², 0 = use fraction) must be from 0 to the gross area of #{vent[:label]}, #{gross.round(3)} m² (got #{area})." unless area.finite? && area>=0 && area<=gross+1e-8
    raise "Opening: Free area fraction (0–1) must be above 0 and at most 1 when no measured area is given (got #{fraction})." if area.zero? && !(fraction>0 && fraction<=1)
    opening=area.zero? ? gross*fraction : [area,gross].min
    raise "Window: #{vent[:label]} has no usable opening area (#{opening.round(4)} m²). Check the window size and the Opening inputs." unless opening>0
    schedule=OpenStudio::Model::ScheduleRuleset.new(model)
    schedule.setName(name+' Season')
    schedule.defaultDaySchedule.addValue(OpenStudio::Time.new(0,24,0,0),0)
    if o['season_mode']=='all_year'
      daily_hours(schedule.defaultDaySchedule,first,last)
      spans=[]
    else
      from,to=o['dates'].map { |m,d| OpenStudio::Date.new(OpenStudio::MonthOfYear.new(m),d) }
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
    angle=effective_angle(model,vent[:windows])
    ok=[v.setOpeningArea(opening),v.setOpeningAreaFractionSchedule(schedule),v.setEffectiveAngle(angle),
        v.setHeightDifference(o['height']),v.setMinimumIndoorTemperature(threshold),v.setDeltaTemperature(o['delta']),v.setMaximumWindSpeed(o['wind_limit']),
        v.setMinimumOutdoorTemperature(o['min_outdoor_c']),v.setMaximumOutdoorTemperature(o['max_outdoor_c'])]
    raise 'The ventilation object rejected one of the opening or control values. Check the Opening and Control inputs.' if ok.include?(false)
    raise "Could not attach the ventilation object to zone '#{zone.nameString}'." if existing.empty? && !v.addToThermalZone(zone)
    remove_guard(model,zone,runner)
    v.resetMinimumIndoorTemperatureSchedule
    model.getScheduleConstants.select { |x| x.nameString == v.nameString + ' Minimum Indoor Temperature' }.each(&:remove)
    if o['keep_heat_for_room']
      room=exchange_room(model,zone)
      if room
        add_guard(model,v,zone,room,threshold,need)
        runner&.registerInfo("Room guard: vent shut while #{room.nameString} is below #{need} C unless #{zone.nameString} is above #{GUARD_HARD_LIMIT_C} C.")
      else
        runner&.registerWarning("Room guard: Keep shut while the room needs heat is on, but zone '#{zone.nameString}' has no Exchange room (add one with Thermal Mass and Shade first), so the vent is not guarded.")
      end
    end
    previous.remove if previous.respond_to?(:directUseCount) && previous.directUseCount(true)==0 && previous.nameString.start_with?(name+' Season')
    if runner
      names=vent[:windows].map(&:nameString)
      runner.registerInfo("Vent opening: #{vent[:label]} (#{names.first(10).join(', ')}#{names.size>10 ? ', ...' : ''}), gross #{gross.round(3)} m², free #{opening.round(3)} m², facing #{angle.round} degrees.")
      kinds=vent[:windows].map(&:subSurfaceType).uniq-['OperableWindow']
      runner.registerInfo("The vent is an equivalent opening on #{kinds.map { |k| TYPE_WORDS[k] }.join(' and ')} glazing; the window itself is not changed.") unless kinds.empty?
    end
    { zone: zone.nameString, window: vent[:label], opening: opening }
  end

  def run(model,runner,args)
    super(model,runner,args)
    return false unless runner.validateUserArguments(arguments(model),args)
    o=read_options(runner,args)
    apply(model.clone(true).to_Model,o) # dry run: any error leaves the real model untouched
    r=apply(model,o,runner)
    runner.registerValue('clear_area_m_2',r[:opening])
    runner.registerValue('min_outdoor_c',o['min_outdoor_c'])
    runner.registerValue('max_outdoor_c',o['max_outdoor_c'])
    runner.registerInfo("Allowed local hours #{o['vent_start_hour']} to #{o['vent_end_hour']}. Temperature and wind limits still apply.")
    runner.registerFinalCondition(format('%s / %s: %.3f m2 free area. Check wind exposure, rain protection and actuator safety separately.',r[:zone],r[:window],r[:opening]))
    true
  rescue StandardError => e
    runner.registerError(e.message)
    false
  end
end
GreenhouseWindowControl.new.registerWithApplication
