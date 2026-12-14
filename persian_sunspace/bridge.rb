require 'json'
require_relative 'retrofit'
cfg=JSON.parse(File.read(ARGV.fetch(0)))
model=OpenStudio::OSVersion::VersionTranslator.new.loadModelFromString(File.read(cfg.fetch('model'))).get
if cfg['epw']
  weather=OpenStudio::EpwFile.new(OpenStudio::Path.new(cfg['epw']))
  OpenStudio::Model::WeatherFile.setWeatherFile(model,weather)
  site=model.getSite;site.setLatitude(weather.latitude);site.setLongitude(weather.longitude);site.setTimeZone(weather.timeZone);site.setElevation(weather.elevation)
end
if cfg.fetch('action','inspect')=='inspect'
  zones=model.getThermalZones.map do |z|
    panes=z.spaces.flat_map{|space|space.surfaces.select{|wall|wall.outsideBoundaryCondition=='Outdoors'}.flat_map{|wall|wall.subSurfaces.to_a}}
    fixed=panes.select{|pane|%w[FixedWindow GlassDoor Skylight].include?(pane.subSurfaceType)}
    {name:z.nameString,area_m2:z.spaces.map(&:floorArea).sum,conditioned:z.thermostatSetpointDualSetpoint.is_initialized,
     ideal_loads:z.useIdealAirLoads,glazing_count:fixed.size,glazing_m2:fixed.map(&:grossArea).sum,
     shaded_count:fixed.count{|pane|!pane.shadingControls.empty?},operable_count:panes.count{|pane|pane.subSurfaceType=='OperableWindow'},
     operable_names:panes.select{|pane|pane.subSurfaceType=='OperableWindow'}.map(&:nameString).sort,
     # Summer Window can open through any exterior window, glass door or skylight: operable ones first.
     vent_names:panes.select{|pane|%w[OperableWindow FixedWindow GlassDoor Skylight].include?(pane.subSurfaceType)}
       .sort_by{|pane|[pane.subSurfaceType=='OperableWindow' ? 0 : 1,pane.nameString]}.map(&:nameString)}
  end
  File.write(cfg.fetch('result'),JSON.pretty_generate({zones:zones,schedules:model.getScheduleRulesets.map(&:nameString),version:OpenStudio.openStudioVersion}))
else
  summary=cfg['retrofit'] ? PersianRetrofit.apply(model,cfg['retrofit']) : {assumptions:['Baseline; no mass or shading modifications.']}
  PersianRetrofit.outputs(model)
  model.save(OpenStudio::Path.new(cfg.fetch('output_model')),true)
  ft=OpenStudio::EnergyPlus::ForwardTranslator.new;workspace=ft.translateModel(model)
  raise 'OpenStudio forward translation failed.' unless ft.errors.empty?
  # Optional paired transfer is explicit, never inferred from zone names.
  if cfg['airflow']
    a=cfg['airflow'];source=PersianRetrofit.zone(model,a.fetch('sunspace_zone'));sink=PersianRetrofit.zone(model,a.fetch('room_zone'))
    raise 'Transfer zones must differ.' if source.handle==sink.handle
    cfm=Float(a.fetch('cfm'));raise 'CFM must be between 0 and 2000.' unless cfm.between?(0,2000)
    winter=model.getScheduleRulesetByName(a.fetch('schedule')).get
    cutoff=Float(a.fetch('room_cutoff',21.5));raise 'Invalid room cutoff.' unless cutoff.between?(5,40)
    cap=OpenStudio::IdfObject.new('Schedule:Constant'.to_IddObjectType);cap.setString(0,'Persian Toolkit Room Cutoff');cap.setDouble(2,cutoff);workspace.addObject(cap)
    object=OpenStudio::IdfObject.new('ZoneCrossMixing'.to_IddObjectType)
    {0=>'Persian Toolkit Balanced Transfer',1=>sink.nameString,2=>winter.nameString,3=>'Flow/Zone',8=>source.nameString,12=>'Persian Toolkit Room Cutoff'}.each{|i,v|object.setString(i,v)}
    object.setDouble(4,cfm*0.00047194745);object.setDouble(9,0.5)
    raise 'Cross-mixing creation failed.' unless workspace.addObject(object).is_initialized
  end
  File.write(cfg.fetch('idf'),workspace.to_s)
  summary[:translation_warnings]=ft.warnings.map(&:logMessage)
  File.write(cfg.fetch('result'),JSON.pretty_generate(summary))
end
