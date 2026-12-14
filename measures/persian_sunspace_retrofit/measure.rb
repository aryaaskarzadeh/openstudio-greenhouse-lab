require 'date'
require_relative 'resources/retrofit'
class PersianSunspaceRetrofit < OpenStudio::Measure::ModelMeasure
  def name; 'Greenhouse Lab - Thermal Mass and Shade'; end
  def description; 'Compare water barrels, concrete, brick or stone and optional seasonal exterior shading in a greenhouse zone.'; end
  def modeler_description; 'Preserves HVAC and thermostat setpoints. Water is equivalent InternalMass, not a stratified tank. With water_mixing=solid (default) water is a still solid layer with k=0.6 W/mK. With water_mixing=mixed the layer uses an effective k=6 W/mK: a 200 L barrel heated through its wall by a few kelvin has Rayleigh number near 1e10 and Nusselt number in the hundreds, so a still layer under-represents internal mixing; the factor of 10 is deliberately conservative (slab Biot number about 0.1 instead of about 1) and is an approximation, not a convection model. The seasonal shade can follow its season and hours only (default) or, with shade_control=temperature, also deploy only while the sunspace zone air is above shade_setpoint_c (EnergyPlus OnIfHighZoneAirTemperature, with the season and hours schedule as its availability). Fixed exterior glazing only; operable windows remain uncovered. With shade_control=automatic the shade works all year without dates: an EnergyPlus EMS program, run every zone timestep, sets the Window Shading Control status of each shaded window to exterior shade on when the sunspace zone mean air temperature is above shade_setpoint_c and (the adjoining conditioned zone is at or above room_heat_need_c, or the sunspace is above shade_hard_limit_c, or there is no adjoining zone), and to off otherwise. Optional winter exchange adds two balanced ZoneMixing objects between the sunspace and the adjoining zone: a fixed-flow lumped stand-in for buoyant flow through high and low openings, active in the winter window (or all year with exchange_season=all_year) and only while the sunspace is warmer than the room by the set difference and the room is below the set maximum.'; end
  OUTPUTS = [
    ['storage_kwh_per_k', :double, 'Heat storage of the mass', 'kWh/K',
     'Heat capacity of the added thermal mass. Only when a mass material is chosen.']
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
    a=OpenStudio::Measure::OSArgumentVector.new
    zones=OpenStudio::StringVector.new;model.getThermalZones.each{|z|zones<<z.nameString};zones<<'Select a thermal zone' if zones.empty?
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('sunspace_zone',zones,true,true);x.setDisplayName('Sunspace: Thermal zone');a<<x
    types=OpenStudio::StringVector.new;%w[none water concrete brick stone].each{|t|types<<t}
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('mass_type',types,true);x.setDisplayName('Mass: Material');x.setDefaultValue('water');a<<x
    x=OpenStudio::Measure::OSArgument.makeIntegerArgument('count',true);x.setDefaultValue(4);x.setDisplayName('Mass: Number of units');a<<x
    [['liters_each',200.0,'Mass: Volume per unit (L)'],['diameter_m',0.58,'Mass: Unit diameter (m)']].each{|key,value,label|x=OpenStudio::Measure::OSArgument.makeDoubleArgument(key,true);x.setDisplayName(label);x.setDefaultValue(value);a<<x}
    mixing=OpenStudio::StringVector.new;%w[solid mixed].each{|t|mixing<<t}
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('water_mixing',mixing,true);x.setDisplayName('Mass: Water mixing (water only)');x.setDefaultValue('solid');a<<x
    x=OpenStudio::Measure::OSArgument.makeBoolArgument('seasonal_shade',true);x.setDisplayName('Shade: Add exterior shade');x.setDefaultValue(false);a<<x
    controls=OpenStudio::StringVector.new;%w[schedule temperature automatic].each{|t|controls<<t}
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('shade_control',controls,true);x.setDisplayName('Shade: Control mode');x.setDefaultValue('schedule');a<<x
    [['solar_transmittance',0.1,'Shade: Solar transmittance (0–1)'],['solar_reflectance',0.5,'Shade: Solar reflectance (0–1)']].each{|key,value,label|x=OpenStudio::Measure::OSArgument.makeDoubleArgument(key,true);x.setDisplayName(label);x.setDefaultValue(value);a<<x}
    [['summer_start','03-23','Shade: Season start (MM-DD)'],['summer_end','10-31','Shade: Season end (MM-DD)']].each{|key,value,label|x=OpenStudio::Measure::OSArgument.makeStringArgument(key,true);x.setDefaultValue(value);x.setDisplayName(label);a<<x}
    [['shade_start_hour','Shade: Daily start hour (0–23)',0],['shade_end_hour','Shade: Daily end hour (1–24)',24]].each do |id,label,default|
      x=OpenStudio::Measure::OSArgument.makeIntegerArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(default); a << x
    end
    x=OpenStudio::Measure::OSArgument.makeDoubleArgument('shade_setpoint_c',true);x.setDisplayName('Shade: Close above sunspace air (°C)');x.setDefaultValue(27.0);a<<x
    [['room_heat_need_c',22.0,'Automatic shade: Room wants sun below (°C)'],['shade_hard_limit_c',32.0,'Automatic shade: Always close above (°C)'],['shade_deadband_c',1.0,'Automatic shade: Reopen deadband (°C)'],['shade_min_minutes',30.0,'Automatic shade: Minimum time between changes (min)']].each{|key,value,label|x=OpenStudio::Measure::OSArgument.makeDoubleArgument(key,true);x.setDisplayName(label);x.setDefaultValue(value);a<<x}
    x=OpenStudio::Measure::OSArgument.makeBoolArgument('replace_existing',true);x.setDisplayName('Shade: Replace existing shading controls');x.setDefaultValue(false);a<<x
    x=OpenStudio::Measure::OSArgument.makeBoolArgument('winter_exchange',true);x.setDisplayName('Exchange: Add warm-air exchange with the room');x.setDefaultValue(false);a<<x
    seasons=OpenStudio::StringVector.new;%w[dates all_year].each{|t|seasons<<t}
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('exchange_season',seasons,true);x.setDisplayName('Exchange: Season mode');x.setDefaultValue('dates');a<<x
    x=OpenStudio::Measure::OSArgument.makeStringArgument('exchange_zone',false);x.setDisplayName('Exchange: Receiving zone (blank = automatic)');x.setDefaultValue('');a<<x
    [['exchange_flow_m3s',0.15,'Exchange: Air flow each way (m³/s)'],['exchange_delta_c',2.0,'Exchange: Only when sunspace warmer by (°C)'],['exchange_max_c',24.0,'Exchange: Stop when room reaches (°C)']].each{|key,value,label|x=OpenStudio::Measure::OSArgument.makeDoubleArgument(key,true);x.setDisplayName(label);x.setDefaultValue(value);a<<x}
    [['winter_start','11-01','Exchange: Season start (MM-DD)'],['winter_end','03-15','Exchange: Season end (MM-DD)']].each{|key,value,label|x=OpenStudio::Measure::OSArgument.makeStringArgument(key,true);x.setDefaultValue(value);x.setDisplayName(label);a<<x}
    help = {
      'sunspace_zone' => 'Thermal zone to modify, normally the greenhouse. It must contain a space with floor area. Required, no default.',
      'mass_type' => 'Thermal mass added to the zone: none, water, concrete, brick or stone. none adds no mass and removes mass this measure added earlier. Default water.',
      'count' => 'Number of equivalent mass units, 1 to 100. Their combined footprint may cover at most 40 percent of the zone floor area. Default 4. Ignored when Mass: Material is none.',
      'liters_each' => 'Volume of one unit in litres, 1 to 2000. Four 200 L units hold 800 L. Default 200. Ignored when Mass: Material is none.',
      'diameter_m' => 'Equivalent cylinder diameter of one unit in metres, 0.1 to 3. With the volume it sets the height, which must be 0.1 to 2.5 m. Default 0.58. Ignored when Mass: Material is none.',
      'water_mixing' => 'Water only. solid treats the water as still (conductivity 0.6 W/m·K, the original behaviour). mixed uses 6 W/m·K to stand in for convection in a barrel, so the daily swing is buffered faster. Default solid.',
      'seasonal_shade' => 'Adds a retractable exterior shade to the fixed exterior windows, glass doors and skylights of the zone. Operable windows stay uncovered. Default off; the other Shade and Automatic shade inputs are ignored while it is off.',
      'shade_control' => 'schedule (default) keeps the shade down in every hour of the season and daily hours. temperature lowers it only while the sunspace air is above the close setpoint, inside that season and those hours. automatic works all year from the weather and the room: season and daily hours are ignored, and the shade is down while the sunspace is above the setpoint and the adjoining room does not need the sun.',
      'solar_transmittance' => 'Share of solar radiation the shade lets through, 0 to 1. Transmittance plus reflectance must add up to less than 1. Default 0.1. Ignored when Shade: Add exterior shade is off.',
      'solar_reflectance' => 'Share of solar radiation the shade reflects, 0 to 1. Use tested material data. Default 0.5. Ignored when Shade: Add exterior shade is off.',
      'summer_start' => 'First shade day as MM-DD. It may be later than the end for a season that crosses New Year. Default 03-23. Ignored when Control mode is automatic or the shade is off.',
      'summer_end' => 'Last shade day as MM-DD. Use non-leap dates. Default 10-31. Ignored when Control mode is automatic or the shade is off.',
      'shade_start_hour' => 'First hour of the day the shade may be down, 0 to 23, inclusive. Default 0. A start later than the end means overnight. Ignored when Control mode is automatic or the shade is off.',
      'shade_end_hour' => 'Hour the shade may no longer be down, 1 to 24, exclusive. Default 24 (all day). It must differ from the start hour. Ignored when Control mode is automatic or the shade is off.',
      'shade_setpoint_c' => 'Sunspace air temperature above which the shade comes down, 15 to 45 °C. Default 27. Used when Control mode is temperature or automatic, but the range is checked whenever the shade is added.',
      'room_heat_need_c' => 'Only for automatic control, 10 to 30 °C. While the adjoining room is below this temperature the sun heat is wanted and the shade stays up, unless the sunspace is above the hard limit. Default 22.',
      'shade_hard_limit_c' => 'Only for automatic control, 20 to 50 °C and above the close setpoint. Above this sunspace temperature the shade closes anyway, to protect the plants. Default 32.',
      'shade_deadband_c' => 'Only for automatic control, 0 to 5 °C. Once closed, the shade reopens only when the sunspace falls this far below the close setpoint, or the room falls this far below its heat need. Stops the shade moving every few minutes. Default 1.',
      'shade_min_minutes' => 'Only for automatic control, 0 to 240 minutes. After the shade changes state it is not reopened until this time has passed; closing above the hard limit never waits. Default 30.',
      'replace_existing' => 'Off keeps unrelated shading controls and stops with an error if a window has one. On replaces the existing controls on the windows that get the shade. Default off. Ignored when Shade: Add exterior shade is off.',
      'winter_exchange' => 'Adds two balanced fixed-flow mixing objects: warm sunspace air moves to the adjoining room through high openings and cooler room air returns through low openings. Default off; the other Exchange inputs are ignored while it is off.',
      'exchange_season' => 'dates (default) uses the exchange season start and end. all_year ignores the dates, so set the room stop temperature near its heating need (23 to 24 °C) to avoid heating the room in summer. Ignored when the exchange is off.',
      'exchange_zone' => 'Name of the thermal zone that receives the warm air. Blank (default) picks the conditioned zone sharing the most interior wall with the sunspace. Automatic shade also reads this room.',
      'exchange_flow_m3s' => 'Air volume moved each way, above 0 and up to 5 m³/s. Fixed value, not computed from opening size. Default 0.15. Ignored when the exchange is off.',
      'exchange_delta_c' => 'Exchange only while the sunspace is at least this much warmer than the room, 0 to 10 °C. 0 exchanges whenever the room is below the stop temperature. Default 2. Ignored when the exchange is off.',
      'exchange_max_c' => 'Stop sending warm air when the room is at or above this temperature, 15 to 35 °C. Default 24. Ignored when the exchange is off.',
      'winter_start' => 'First exchange day as MM-DD. It may be later than the end for a season that crosses New Year. Default 11-01. Ignored when Season mode is all_year or the exchange is off.',
      'winter_end' => 'Last exchange day as MM-DD. Use non-leap dates. The openings are closed outside this season. Default 03-15. Ignored when Season mode is all_year or the exchange is off.'
    }
    described=OpenStudio::Measure::OSArgumentVector.new
    a.each do |arg|
      arg.setDescription(help.fetch(arg.name))
      described << arg
    end
    described
  end
  # Start is inclusive and end is exclusive. A later start means overnight.
  def daily_hours(day, start_h, stop_h)
    raise "Shade: Daily start hour (0–23) must be from 0 to 23 (got #{start_h})." unless (0..23).cover?(start_h)
    raise "Shade: Daily end hour (1–24) must be from 1 to 24 (got #{stop_h})." unless (1..24).cover?(stop_h)
    raise "Shade: Daily start hour and end hour must differ (both are #{start_h})." unless start_h != stop_h
    day.clearValues
    points = start_h < stop_h ? [[start_h,0],[stop_h,1],[24,0]] : [[stop_h,1],[start_h,0],[24,1]]
    points.uniq(&:first).each do |hour,value|
      next if hour.zero?
      raise 'Shade: could not build the daily hours profile.' unless day.addValue(OpenStudio::Time.new(0,hour,0,0),value)
    end
  end
  def apply_design(model,cfg,first,last)
    result=PersianRetrofit.apply(model,cfg)
    if result[:shade]
      zone=PersianRetrofit.zone(model,cfg['sunspace_zone'])
      controls=zone.spaces.flat_map{|s|s.surfaces.flat_map{|f|f.subSurfaces.to_a}}.flat_map{|w|w.shadingControls.to_a}
      control=controls.find{|c|c.nameString.start_with?(PersianRetrofit::PREFIX+'Seasonal Exterior Shade')}
      raise 'Shade: the seasonal shade control was not assigned to any window.' unless control && control.schedule.is_initialized
      unless result[:shade][:control]=='automatic' # automatic works all year, all day: dates and hours are ignored
        control.schedule.get.to_ScheduleRuleset.get.scheduleRules.each{|r|daily_hours(r.daySchedule,first,last)}
        result[:shade][:hours]=[first,last]
      end
    end
    result
  end
  # The measure arguments as the configuration hash PersianRetrofit.apply takes.
  def read_config(runner,args)
    str=->(id){runner.getStringArgumentValue(id,args)}
    dbl=->(id){runner.getDoubleArgumentValue(id,args)}
    bool=->(id){runner.getBoolArgumentValue(id,args)}
    {
      'sunspace_zone'=>str.call('sunspace_zone'),
      'mass'=>{
        'type'=>str.call('mass_type'),
        'count'=>runner.getIntegerArgumentValue('count',args),
        'liters_each'=>dbl.call('liters_each'),
        'diameter_m'=>dbl.call('diameter_m'),
        'water_mixing'=>str.call('water_mixing')
      },
      'shade'=>{
        'mode'=>bool.call('seasonal_shade') ? 'seasonal' : 'keep',
        'replace_existing'=>bool.call('replace_existing'),
        'start'=>str.call('summer_start'),
        'end'=>str.call('summer_end'),
        'solar_transmittance'=>dbl.call('solar_transmittance'),
        'solar_reflectance'=>dbl.call('solar_reflectance'),
        'control'=>str.call('shade_control'),
        'setpoint_c'=>dbl.call('shade_setpoint_c'),
        'room_heat_need_c'=>dbl.call('room_heat_need_c'),
        'deadband_c'=>dbl.call('shade_deadband_c'),
        'min_minutes'=>dbl.call('shade_min_minutes'),
        'hard_limit_c'=>dbl.call('shade_hard_limit_c'),
        'room_zone'=>str.call('exchange_zone') # automatic shade reads the same room as the exchange
      },
      'exchange'=>{
        'enabled'=>bool.call('winter_exchange'),
        'zone'=>str.call('exchange_zone'),
        'season'=>str.call('exchange_season'),
        'flow_m3s'=>dbl.call('exchange_flow_m3s'),
        'delta_c'=>dbl.call('exchange_delta_c'),
        'max_c'=>dbl.call('exchange_max_c'),
        'start'=>str.call('winter_start'),
        'end'=>str.call('winter_end')
      }
    }
  end

  # Checks the shade inputs that PersianRetrofit.apply does not check itself.
  def check_shade(shade)
    return unless shade['mode']=='seasonal'
    raise "Shade: Close above sunspace air (°C) must be from 15 to 45 (got #{shade['setpoint_c']})." unless shade['setpoint_c'].between?(15,45)
    return if shade['control']=='automatic' # dates are ignored in automatic mode
    {'start'=>'Shade: Season start (MM-DD)','end'=>'Shade: Season end (MM-DD)'}.each do |key,label|
      value=shade[key]
      raise "#{label} must be MM-DD on a non-leap year, for example 03-23 (got '#{value}')." unless value.match?(/\A\d{2}-\d{2}\z/)
      begin
        Date.strptime('2001-'+value,'%Y-%m-%d')
      rescue ArgumentError
        raise "#{label} must be MM-DD on a non-leap year, for example 03-23 (got '#{value}')."
      end
    end
  end

  def run(model,runner,args)
    super(model,runner,args)
    return false unless runner.validateUserArguments(arguments(model),args)
    cfg=read_config(runner,args)
    first,last=%w[shade_start_hour shade_end_hour].map{|k|runner.getIntegerArgumentValue(k,args)}
    check_shade(cfg['shade'])
    apply_design(model.clone.to_Model,cfg,first,last) # dry run: any error leaves the real model untouched
    result=apply_design(model,cfg,first,last)
    PersianRetrofit.outputs(model)
    runner.registerValue('storage_kwh_per_k',result[:mass][:capacity_kWh_per_K]) if result[:mass]
    (result.delete(:warnings)||[]).each{|w|runner.registerWarning(w)}
    runner.registerFinalCondition(JSON.generate(result))
    true
  rescue StandardError=>e
    runner.registerError(e.message)
    false
  end
end
PersianSunspaceRetrofit.new.registerWithApplication
