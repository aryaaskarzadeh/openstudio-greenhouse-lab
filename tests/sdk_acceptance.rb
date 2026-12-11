require_relative '../persian_sunspace/retrofit'
m=OpenStudio::Model::Model.new
m.getYearDescription.setCalendarYear(2006)
def box(model,x1,x2,name)
  points=OpenStudio::Point3dVector.new
  [[x1,0,0],[x1,5,0],[x2,5,0],[x2,0,0]].each{|p|points<<OpenStudio::Point3d.new(*p)}
  s=OpenStudio::Model::Space.fromFloorPrint(points,3,model).get;s.setName(name)
  z=OpenStudio::Model::ThermalZone.new(model);z.setName(name+' zone');s.setThermalZone(z);[s,z]
end
room,rz=box(m,0,4,'Custom Room');sun,sz=box(m,4,6,'Custom Sunspace')
sun.surfaces.select{|s|s.surfaceType=='Wall'}.each{|s|s.setWindowToWallRatio(0.6)}
sun.surfaces.flat_map{|s|s.subSurfaces.to_a}[0].setSubSurfaceType('OperableWindow')
cfg={'sunspace_zone'=>sz.nameString,'mass'=>{'type'=>'water','count'=>4,'liters_each'=>200,'diameter_m'=>0.58},'shade'=>{'mode'=>'seasonal','replace_existing'=>false,'start'=>'03-23','end'=>'10-31'}}
r=PersianRetrofit.apply(m,cfg);PersianRetrofit.apply(m,cfg)
raise 'Mass duplicated' unless m.getInternalMasss.size==1
raise 'Wrong capacity' unless (r[:mass][:capacity_kWh_per_K]-0.9270311111111113).abs<1e-8
control=m.getShadingControls[0];raise 'Operable glazing covered' if control.subSurfaces.any?{|s|s.subSurfaceType=='OperableWindow'}
schedule=control.schedule.get.to_ScheduleRuleset.get
[[1,15,0],[7,15,1]].each do |month,day,value|
  d=OpenStudio::Date.new(OpenStudio::MonthOfYear.new(month),day,m.getYearDescription.assumedYear)
  raise 'Season reversed' unless schedule.getDaySchedules(d,d)[0].values[0]==value
end
cfg['shade']['start']='11-01';cfg['shade']['end']='02-28';PersianRetrofit.apply(m,cfg)
control=m.getShadingControls[0];schedule=control.schedule.get.to_ScheduleRuleset.get
d=OpenStudio::Date.new(OpenStudio::MonthOfYear.new(1),15,m.getYearDescription.assumedYear)
raise 'Cross-year season failed' unless schedule.getDaySchedules(d,d)[0].values[0]==1
cfg['shade']['mode']='keep';%w[concrete brick stone].each{|t|cfg['mass']['type']=t;PersianRetrofit.apply(m,cfg)}
cfg['sunspace_zone']=rz.nameString;cfg['mass']['type']='water';PersianRetrofit.apply(m,cfg)
raise 'Other zone mass was deleted' unless m.getInternalMasss.size==2
PersianRetrofit.outputs(m)
puts JSON.generate({status:'PASS',custom_zone_names:true,idempotent:true,other_zone_preserved:true,winter_retraction:true,cross_year_season:true,presets:4,water_capacity_kWh_per_K:r[:mass][:capacity_kWh_per_K]})

specific=OpenStudio::Model::OutputVariable.new('Zone Mean Air Temperature',m)
specific.setReportingFrequency('Timestep')
specific.setKeyValue('Legacy Zone')
2.times { PersianRetrofit.outputs(m) }
raise 'Missing or duplicate wildcard' unless m.getOutputVariables.count{|v| v.variableName=='Zone Mean Air Temperature' && v.keyValue=='*' && v.reportingFrequency=='Timestep'}==1
puts 'PASS: stale zone output requests cannot suppress wildcard reporting'
