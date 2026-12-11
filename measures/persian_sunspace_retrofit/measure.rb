require_relative 'resources/retrofit'
class PersianSunspaceRetrofit < OpenStudio::Measure::ModelMeasure
  def name; 'Greenhouse Lab - Thermal Mass and Shade'; end
  def description; 'Compare water barrels, concrete, brick or stone and optional seasonal exterior shading in a greenhouse zone.'; end
  def modeler_description; 'Preserves HVAC and thermostat setpoints. Water is equivalent InternalMass, not a stratified tank. With water_mixing=solid (default) water is a still solid layer with k=0.6 W/mK. With water_mixing=mixed the layer uses an effective k=6 W/mK: a 200 L barrel heated through its wall by a few kelvin has Rayleigh number near 1e10 and Nusselt number in the hundreds, so a still layer under-represents internal mixing; the factor of 10 is deliberately conservative (slab Biot number about 0.1 instead of about 1) and is an approximation, not a convection model. Fixed exterior glazing only; operable windows remain uncovered.'; end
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
      'shade_end_hour' => 'Local hour from 1 to 24, exclusive. Use 0 to 24 for all day. Different start and end required.'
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
    cfg={'sunspace_zone'=>runner.getStringArgumentValue('sunspace_zone',args),'mass'=>{'type'=>runner.getStringArgumentValue('mass_type',args),'count'=>runner.getIntegerArgumentValue('count',args),'liters_each'=>runner.getDoubleArgumentValue('liters_each',args),'diameter_m'=>runner.getDoubleArgumentValue('diameter_m',args),'water_mixing'=>runner.getStringArgumentValue('water_mixing',args)},'shade'=>{'mode'=>runner.getBoolArgumentValue('seasonal_shade',args) ? 'seasonal' : 'keep','replace_existing'=>runner.getBoolArgumentValue('replace_existing',args),'start'=>runner.getStringArgumentValue('summer_start',args),'end'=>runner.getStringArgumentValue('summer_end',args),'solar_transmittance'=>runner.getDoubleArgumentValue('solar_transmittance',args),'solar_reflectance'=>runner.getDoubleArgumentValue('solar_reflectance',args)}}
    begin
      first,last=%w[shade_start_hour shade_end_hour].map{|k|runner.getIntegerArgumentValue(k,args)}
      if cfg['shade']['mode']=='seasonal'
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
