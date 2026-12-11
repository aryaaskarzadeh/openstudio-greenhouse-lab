require_relative 'resources/retrofit'
class PersianSunspaceRetrofit < OpenStudio::Measure::ModelMeasure
  def name; 'Greenhouse Lab - Thermal Mass and Shade'; end
  def description; 'Compare water barrels, concrete, brick or stone and optional seasonal exterior shading in a greenhouse zone.'; end
  def modeler_description; 'Preserves HVAC and thermostat setpoints. Water is equivalent InternalMass, not a stratified tank. Fixed exterior glazing only; operable windows remain uncovered.'; end
  def arguments(model)
    a=OpenStudio::Measure::OSArgumentVector.new
    zones=OpenStudio::StringVector.new;model.getThermalZones.each{|z|zones<<z.nameString};zones<<'Select a thermal zone' if zones.empty?
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('sunspace_zone',zones,true,true);x.setDisplayName('Sunspace thermal zone');a<<x
    types=OpenStudio::StringVector.new;%w[none water concrete brick stone].each{|t|types<<t}
    x=OpenStudio::Measure::OSArgument.makeChoiceArgument('mass_type',types,true);x.setDisplayName('Thermal mass preset');x.setDefaultValue('water');a<<x
    x=OpenStudio::Measure::OSArgument.makeIntegerArgument('count',true);x.setDefaultValue(4);x.setDisplayName('Number of equivalent units');a<<x
    [['liters_each',200.0,'Volume per unit (liters)'],['diameter_m',0.58,'Equivalent diameter (m)'],['solar_transmittance',0.1,'Summer shade solar transmittance'],['solar_reflectance',0.5,'Summer shade solar reflectance']].each{|key,value,label|x=OpenStudio::Measure::OSArgument.makeDoubleArgument(key,true);x.setDisplayName(label);x.setDefaultValue(value);a<<x}
    [['seasonal_shade',false,'Add seasonal exterior shade'],['replace_existing',false,'Replace existing fixed-window shading controls']].each{|key,value,label|x=OpenStudio::Measure::OSArgument.makeBoolArgument(key,true);x.setDisplayName(label);x.setDefaultValue(value);a<<x}
    [['summer_start','03-23'],['summer_end','10-31']].each{|key,value|x=OpenStudio::Measure::OSArgument.makeStringArgument(key,true);x.setDefaultValue(value);x.setDisplayName(key+' (MM-DD)');a<<x}
    a
  end
  def run(model,runner,args)
    super(model,runner,args);return false unless runner.validateUserArguments(arguments(model),args)
    cfg={'sunspace_zone'=>runner.getStringArgumentValue('sunspace_zone',args),'mass'=>{'type'=>runner.getStringArgumentValue('mass_type',args),'count'=>runner.getIntegerArgumentValue('count',args),'liters_each'=>runner.getDoubleArgumentValue('liters_each',args),'diameter_m'=>runner.getDoubleArgumentValue('diameter_m',args)},'shade'=>{'mode'=>runner.getBoolArgumentValue('seasonal_shade',args) ? 'seasonal' : 'keep','replace_existing'=>runner.getBoolArgumentValue('replace_existing',args),'start'=>runner.getStringArgumentValue('summer_start',args),'end'=>runner.getStringArgumentValue('summer_end',args),'solar_transmittance'=>runner.getDoubleArgumentValue('solar_transmittance',args),'solar_reflectance'=>runner.getDoubleArgumentValue('solar_reflectance',args)}}
    begin
      PersianRetrofit.apply(model.clone.to_Model,cfg)
      result=PersianRetrofit.apply(model,cfg);PersianRetrofit.outputs(model)
      runner.registerFinalCondition(JSON.generate(result));true
    rescue StandardError=>e
      runner.registerError(e.message);false
    end
  end
end
PersianSunspaceRetrofit.new.registerWithApplication
