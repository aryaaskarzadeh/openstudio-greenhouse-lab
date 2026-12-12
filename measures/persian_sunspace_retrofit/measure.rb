require_relative 'resources/retrofit'
class PersianSunspaceRetrofit < OpenStudio::Measure::ModelMeasure
  def name; 'Greenhouse Lab - Thermal Mass and Shade'; end
  def description; 'Compare water barrels, concrete, brick or stone and optional seasonal exterior shading in a greenhouse zone.'; end
  def modeler_description; 'Preserves HVAC and thermostat setpoints. Water is equivalent InternalMass, not a stratified tank. With water_mixing=solid (default) water is a still solid layer with k=0.6 W/mK. With water_mixing=mixed the layer uses an effective k=6 W/mK: a 200 L barrel heated through its wall by a few kelvin has Rayleigh number near 1e10 and Nusselt number in the hundreds, so a still layer under-represents internal mixing; the factor of 10 is deliberately conservative (slab Biot number about 0.1 instead of about 1) and is an approximation, not a convection model. The seasonal shade can follow its season and hours only (default) or, with shade_control=temperature, also deploy only while the sunspace zone air is above shade_setpoint_c (EnergyPlus OnIfHighZoneAirTemperature, with the season and hours schedule as its availability). Fixed exterior glazing only; operable windows remain uncovered. Optional winter exchange adds two balanced ZoneMixing objects between the sunspace and the adjoining zone: a fixed-flow lumped stand-in for buoyant flow through high and low openings, active only in the winter window and only while the sunspace is warmer than the room by the set difference and the room is below the set maximum.'; end
  def arguments(model)
    a=OpenStudio::Measure::OSArgumentVector.new
    zones=OpenStudio::StringVector.new;model.getThermalZones.each{|z|zones<<z.nameString};zones<<'Select a thermal zone' if zones.empty?
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('sunspace_zone',zones,true,true);x.setDisplayName('Sunspace thermal zone');a<<x
    types=OpenStudio::StringVector.new;%w[none water concrete brick stone].each{|t|types<<t}
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('mass_type',types,true);x.setDisplayName('Thermal mass preset');x.setDefaultValue('water');a<<x
    mixing=OpenStudio::StringVector.new;%w[solid mixed].each{|t|mixing<<t}
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('water_mixing',mixing,true);x.setDisplayName('Water mixing (water only)');x.setDefaultValue('solid');a<<x
    x=OpenStudio::Measure::OSArgument.makeIntegerArgument('count',true);x.setDefaultValue(4);x.setDisplayName('Number of equivalent units');a<<x
    [['liters_each',200.0,'Volume per unit (liters)'],['diameter_m',0.58,'Equivalent diameter (m)'],['solar_transmittance',0.1,'Summer shade solar transmittance'],['solar_reflectance',0.5,'Summer shade solar reflectance']].each{|key,value,label|x=OpenStudio::Measure::OSArgument.makeDoubleArgument(key,true);x.setDisplayName(label);x.setDefaultValue(value);a<<x}
    [['seasonal_shade',false,'Add seasonal exterior shade'],['replace_existing',false,'Replace existing fixed-window shading controls']].each{|key,value,label|x=OpenStudio::Measure::OSArgument.makeBoolArgument(key,true);x.setDisplayName(label);x.setDefaultValue(value);a<<x}
    [['summer_start','03-23'],['summer_end','10-31']].each{|key,value|x=OpenStudio::Measure::OSArgument.makeStringArgument(key,true);x.setDefaultValue(value);x.setDisplayName(key=='summer_start' ? 'Shade start date (MM-DD)' : 'Shade end date (MM-DD)');a<<x}
    [['shade_start_hour','Shade from hour (0-23)',0],['shade_end_hour','Shade until hour (1-24)',24]].each do |id,label,default|
      x=OpenStudio::Measure::OSArgument.makeIntegerArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(default); a << x
    end
    controls=OpenStudio::StringVector.new;%w[schedule temperature].each{|t|controls<<t}
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('shade_control',controls,true);x.setDisplayName('Shade control');x.setDefaultValue('schedule');a<<x
    x=OpenStudio::Measure::OSArgument.makeDoubleArgument('shade_setpoint_c',true);x.setDisplayName('Shade deploys above zone air temperature (C)');x.setDefaultValue(27.0);a<<x
    x=OpenStudio::Measure::OSArgument.makeBoolArgument('winter_exchange',true);x.setDisplayName('Exchange air with the adjoining zone in winter');x.setDefaultValue(false);a<<x
    x=OpenStudio::Measure::OSArgument.makeStringArgument('exchange_zone',false);x.setDisplayName('Receiving zone (blank = automatic)');x.setDefaultValue('');a<<x
    [['exchange_flow_m3s',0.15,'Exchange air flow each way (m3/s)'],['exchange_delta_c',2.0,'Exchange only when sunspace is warmer by (C)'],['exchange_max_c',24.0,'Stop sending warm air above room temperature (C)']].each{|key,value,label|x=OpenStudio::Measure::OSArgument.makeDoubleArgument(key,true);x.setDisplayName(label);x.setDefaultValue(value);a<<x}
    [['winter_start','11-01','Winter exchange start date (MM-DD)'],['winter_end','03-15','Winter exchange end date (MM-DD)']].each{|key,value,label|x=OpenStudio::Measure::OSArgument.makeStringArgument(key,true);x.setDefaultValue(value);x.setDisplayName(label);a<<x}
    help = {
      'sunspace_zone' => 'Choose the greenhouse zone. Its spaces must have usable floor area.',
      'mass_type' => 'Choose water, concrete, brick or stone. Select none to omit toolkit thermal mass.',
      'water_mixing' => 'Only for water. solid keeps still-water conductivity (0.6 W/mK, the original behaviour). mixed uses 6 W/mK to represent natural convection in a barrel, which buffers the daily swing faster.',
      'count' => '1 to 100 equivalent units. Combined footprint is limited to 40 percent of zone floor area.',
      'liters_each' => 'Volume per unit in litres, 1 to 2000. Four 200 L units represent 800 L.',
      'diameter_m' => 'Equivalent cylinder diameter, 0.1 to 3 m. Calculated height must be 0.1 to 2.5 m.',
      'solar_transmittance' => 'Solar fraction passing through the shade, 0 to 1. Sum with reflectance must not exceed 1.',
      'solar_reflectance' => 'Reflected solar fraction, 0 to 1. Use tested material data.',
      'seasonal_shade' => 'Schedule an exterior shade for fixed exterior windows, glass doors and skylights. Operable windows stay clear.',
      'replace_existing' => 'Off preserves unrelated controls. Enable only to replace existing controls on eligible glazing.',
      'summer_start' => 'First shade date, MM-DD. May be later than the end date for a cross-year season.',
      'summer_end' => 'Last shade date, MM-DD. Use non-leap dates.',
      'shade_start_hour' => 'Local simulation hour from 0 to 23, inclusive. Example: 9.',
      'shade_end_hour' => 'Local hour from 1 to 24, exclusive. Use 0 to 24 for all day. Different start and end required.',
      'shade_control' => 'schedule (default) keeps the shade down on every hour of the season and hours set above. temperature lowers it only while the sunspace zone air is above the setpoint, and only inside that season and those hours.',
      'shade_setpoint_c' => 'Used only when shade control is temperature. The shade deploys while the sunspace zone air temperature is above this value, 15 to 45 C.',
      'winter_exchange' => 'Off by default. On winter days, warm sunspace air flows to the adjoining zone through high openings and cooler room air returns through low openings. Modelled as two balanced ZoneMixing objects with a fixed flow.',
      'exchange_zone' => 'Name of the receiving thermal zone. Leave blank to use the conditioned zone that shares the most interior wall area with the sunspace.',
      'exchange_flow_m3s' => 'Air volume moved each way, above 0 and up to 5 m3/s. Fixed value, not computed from opening size.',
      'exchange_delta_c' => 'Exchange only while the sunspace is at least this many degrees C warmer than the room, 0 to 10. A value of 0 exchanges whenever the room is below the maximum.',
      'exchange_max_c' => 'Stop sending warm air when the room is at or above this temperature, 15 to 35 C.',
      'winter_start' => 'First day of winter exchange, MM-DD. May be later than the end date for a cross-year season.',
      'winter_end' => 'Last day of winter exchange, MM-DD. Use non-leap dates. The openings are closed outside this window.'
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
    raise 'Daily hours: use 0..23 for start and 1..24 for end. Choose distinct hours.' unless (0..23).cover?(start_h) && (1..24).cover?(stop_h) && start_h != stop_h
    day.clearValues
    points = start_h < stop_h ? [[start_h,0],[stop_h,1],[24,0]] : [[stop_h,1],[start_h,0],[24,1]]
    points.uniq(&:first).each do |hour,value|
      next if hour.zero?
      raise 'Cannot build daily profile.' unless day.addValue(OpenStudio::Time.new(0,hour,0,0),value)
    end
  end
  def apply_design(model,cfg,first,last)
    result=PersianRetrofit.apply(model,cfg)
    if result[:shade]
      zone=PersianRetrofit.zone(model,cfg['sunspace_zone'])
      controls=zone.spaces.flat_map{|s|s.surfaces.flat_map{|f|f.subSurfaces.to_a}}.flat_map{|w|w.shadingControls.to_a}
      control=controls.find{|c|c.nameString.start_with?(PersianRetrofit::PREFIX+'Seasonal Exterior Shade')}
      raise 'Seasonal shade was not assigned.' unless control && control.schedule.is_initialized
      control.schedule.get.to_ScheduleRuleset.get.scheduleRules.each{|r|daily_hours(r.daySchedule,first,last)}
      result[:shade][:hours]=[first,last]
    end
    result
  end
  def run(model,runner,args)
    super(model,runner,args);return false unless runner.validateUserArguments(arguments(model),args)
    cfg={'sunspace_zone'=>runner.getStringArgumentValue('sunspace_zone',args),'mass'=>{'type'=>runner.getStringArgumentValue('mass_type',args),'count'=>runner.getIntegerArgumentValue('count',args),'liters_each'=>runner.getDoubleArgumentValue('liters_each',args),'diameter_m'=>runner.getDoubleArgumentValue('diameter_m',args),'water_mixing'=>runner.getStringArgumentValue('water_mixing',args)},'shade'=>{'mode'=>runner.getBoolArgumentValue('seasonal_shade',args) ? 'seasonal' : 'keep','replace_existing'=>runner.getBoolArgumentValue('replace_existing',args),'start'=>runner.getStringArgumentValue('summer_start',args),'end'=>runner.getStringArgumentValue('summer_end',args),'solar_transmittance'=>runner.getDoubleArgumentValue('solar_transmittance',args),'solar_reflectance'=>runner.getDoubleArgumentValue('solar_reflectance',args),'control'=>runner.getStringArgumentValue('shade_control',args),'setpoint_c'=>runner.getDoubleArgumentValue('shade_setpoint_c',args)},'exchange'=>{'enabled'=>runner.getBoolArgumentValue('winter_exchange',args),'zone'=>runner.getStringArgumentValue('exchange_zone',args),'flow_m3s'=>runner.getDoubleArgumentValue('exchange_flow_m3s',args),'delta_c'=>runner.getDoubleArgumentValue('exchange_delta_c',args),'max_c'=>runner.getDoubleArgumentValue('exchange_max_c',args),'start'=>runner.getStringArgumentValue('winter_start',args),'end'=>runner.getStringArgumentValue('winter_end',args)}}
    begin
      first,last=%w[shade_start_hour shade_end_hour].map{|k|runner.getIntegerArgumentValue(k,args)}
      if cfg['shade']['mode']=='seasonal'
        raise 'Shade setpoint must be 15..45 C.' unless cfg['shade']['setpoint_c'].between?(15,45)
        require 'date'
        %w[start end].each do |key|
          value=cfg['shade'][key]
          raise 'Use MM-DD shade dates.' unless value.match?(/\A\d{2}-\d{2}\z/)
          Date.strptime('2001-'+value,'%Y-%m-%d')
        end
      end
      apply_design(model.clone.to_Model,cfg,first,last)
      result=apply_design(model,cfg,first,last);PersianRetrofit.outputs(model)
      runner.registerValue('storage_kwh_per_k',result[:mass][:capacity_kWh_per_K]) if result[:mass]
      runner.registerFinalCondition(JSON.generate(result));true
    rescue StandardError=>e
      runner.registerError(e.message);false
    end
  end
end
PersianSunspaceRetrofit.new.registerWithApplication
