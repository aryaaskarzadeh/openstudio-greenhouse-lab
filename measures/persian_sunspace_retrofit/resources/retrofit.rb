require 'json'
module PersianRetrofit
  PREFIX='Persian Toolkit '
  PRESETS={
    'water'=>[998.0,4180.0,0.60,0.90],
    'concrete'=>[2300.0,880.0,1.40,0.65],
    'brick'=>[1800.0,840.0,0.72,0.70],
    'stone'=>[2600.0,790.0,2.50,0.65]
  }
  # Effective conductivity for water in a barrel when natural convection mixes it.
  # A 200 L barrel (about 0.58 m across and 0.76 m tall) heated through its wall by a few kelvin
  # has Ra around 1e10, where Nu is in the hundreds. The equivalent slab is only about 0.12 m thick,
  # so a factor of 10 (k=6 W/mK) is a conservative choice: it brings the slab Biot number with a
  # 5 W/m2K room film from about 1 (solid, k=0.6) to about 0.1, i.e. nearly uniform temperature.
  WATER_MIXED_K=6.0
  WATER_MIXING=%w[solid mixed]
  SHADE_CONTROLS=%w[schedule temperature automatic]
  EXCHANGE_SEASONS=%w[dates all_year]
  AUTO_SHADE='PTK_AutoShade'
  EMS_ON_EXTERIOR_SHADE=3 # EnergyPlus window shading control status: 0 = off, 3 = exterior shade on
  def self.zone(model,name)
    opt=model.getThermalZoneByName(name.to_s)
    raise "Thermal zone not found: #{name}" unless opt.is_initialized
    raise 'Selected zone has no space.' if opt.get.spaces.empty?
    opt.get
  end
  def self.season(model,start_md,end_md,name)
    s=OpenStudio::Model::ScheduleRuleset.new(model);s.setName(name)
    limits=OpenStudio::Model::ScheduleTypeLimits.new(model)
    limits.setName(name+' Limits')
    limits.setLowerLimitValue(0.0);limits.setUpperLimitValue(1.0)
    limits.setNumericType('Continuous');limits.setUnitType('Dimensionless')
    raise 'Cannot assign fractional shade limits.' unless s.setScheduleTypeLimits(limits)
    s.defaultDaySchedule.addValue(OpenStudio::Time.new(0,24,0,0),0)
    dates=[start_md,end_md].map do |v|
      raise 'Use MM-DD seasonal dates.' unless v.to_s.match?(/^\d{2}-\d{2}$/)
      m,d=v.split('-').map(&:to_i)
      OpenStudio::Date.new(OpenStudio::MonthOfYear.new(m),d)
    end
    ranges=dates[0]<=dates[1] ? [[dates[0],dates[1]]] : [[dates[0],OpenStudio::Date.new(OpenStudio::MonthOfYear.new(12),31)],[OpenStudio::Date.new(OpenStudio::MonthOfYear.new(1),1),dates[1]]]
    ranges.each do |a,b|
      r=OpenStudio::Model::ScheduleRule.new(s);r.setStartDate(a);r.setEndDate(b)
      %w[Sunday Monday Tuesday Wednesday Thursday Friday Saturday].each{|day|r.send("setApply#{day}",true)}
      r.daySchedule.addValue(OpenStudio::Time.new(0,24,0,0),1)
    end
    s
  end
  # A schedule that is 1 every hour of the year (no dates, no hours).
  def self.year_round(model,name)
    s=OpenStudio::Model::ScheduleRuleset.new(model);s.setName(name)
    limits=OpenStudio::Model::ScheduleTypeLimits.new(model)
    limits.setName(name+' Limits')
    limits.setLowerLimitValue(0.0);limits.setUpperLimitValue(1.0)
    limits.setNumericType('Continuous');limits.setUnitType('Dimensionless')
    raise 'Cannot assign year-round limits.' unless s.setScheduleTypeLimits(limits)
    s.defaultDaySchedule.addValue(OpenStudio::Time.new(0,24,0,0),1)
    s
  end
  EXCHANGE_NAME='Winter Exchange '
  def self.date_ok(value,label)
    raise "Use MM-DD #{label} dates." unless value.to_s.match?(/\A\d{2}-\d{2}\z/)
    require 'date'
    begin
      Date.strptime('2001-'+value.to_s,'%Y-%m-%d')
    rescue ArgumentError
      raise "Use MM-DD #{label} dates."
    end
  end
  def self.conditioned?(z)
    z.thermostatSetpointDualSetpoint.is_initialized || !z.equipment.empty? || z.airLoopHVAC.is_initialized
  end
  # Conditioned zone sharing the most interior surface area (Surface boundary) with the sunspace.
  def self.adjoining_zone(model,sun)
    areas=Hash.new(0.0);zones={}
    sun.spaces.flat_map{|sp|sp.surfaces.to_a}.each do |f|
      next unless f.outsideBoundaryCondition=='Surface' && f.adjacentSurface.is_initialized
      other=f.adjacentSurface.get.space
      next unless other.is_initialized && other.get.thermalZone.is_initialized
      z=other.get.thermalZone.get
      next if z.handle==sun.handle || !conditioned?(z)
      areas[z.nameString]+=f.grossArea;zones[z.nameString]=z
    end
    raise 'No conditioned zone shares an interior wall with the sunspace. Name the receiving zone in exchange_zone.' if areas.empty?
    zones[areas.sort_by{|n,a|[-a,n]}.first[0]]
  end
  # The receiving room: a named zone, or the adjoining conditioned zone. With required=false a
  # model with no adjoining conditioned zone gives nil instead of an error.
  def self.room_zone(model,sun,name,required=true)
    name=name.to_s.strip
    unless name.empty?
      room=model.getThermalZoneByName(name)
      raise "Exchange zone not found: #{name}" unless room.is_initialized
      room=room.get
      raise 'Exchange zone must differ from the sunspace.' if room.handle==sun.handle
      return room
    end
    begin
      adjoining_zone(model,sun)
    rescue StandardError
      raise if required
      nil
    end
  end
  def self.ems_sensor(model,name,variable,zone)
    x=OpenStudio::Model::EnergyManagementSystemSensor.new(model,variable)
    x.setName(name);x.setKeyName(zone.nameString)
    x
  end
  # Removes the EMS objects of the automatic shade (idempotent re-runs, or a change to another control).
  def self.remove_auto_shade(model)
    pick=->(list){list.select{|x|x.nameString.start_with?(AUTO_SHADE)}}
    pick.(model.getEnergyManagementSystemProgramCallingManagers).each(&:remove)
    pick.(model.getEnergyManagementSystemPrograms).each(&:remove)
    pick.(model.getEnergyManagementSystemActuators).each(&:remove)
    pick.(model.getEnergyManagementSystemSensors).each(&:remove)
    pick.(model.getEnergyManagementSystemGlobalVariables).each(&:remove)
  end
  # Close rule: T_sun > setpoint AND (no room OR T_room >= need OR T_sun > hard limit).
  # Open rule (hysteresis): T_sun < setpoint - deadband, or the room wants the heat: T_room < need - deadband.
  # The shade state lives in an EMS global variable; it changes only on the close or the open rule, and an
  # opening waits until the shade has been in its state for min_minutes (a hard-limit closing never waits).
  # The program sets the status of the Window Shading Control on every shaded window: exterior shade on (3) or off (0).
  def self.add_auto_shade(model,sun,windows,room,setpoint,need,hard,deadband=1.0,min_minutes=30.0)
    remove_auto_shade(model)
    sensor=ems_sensor(model,AUTO_SHADE+'_Tsun','Zone Mean Air Temperature',sun)
    t="#{AUTO_SHADE}_Tsun"
    close="#{t} > #{setpoint}"
    open="#{t} < #{(setpoint-deadband).round(6)}"
    if room
      ems_sensor(model,AUTO_SHADE+'_Troom','Zone Mean Air Temperature',room)
      r="#{AUTO_SHADE}_Troom"
      close+=" && (#{r} >= #{need} || #{t} > #{hard})"
      open+=" || #{r} < #{(need-deadband).round(6)}"
    end
    state="#{AUTO_SHADE}_State";hold="#{AUTO_SHADE}_Hold"
    [state,hold].each{|n|OpenStudio::Model::EnergyManagementSystemGlobalVariable.new(model,n)}
    prog=OpenStudio::Model::EnergyManagementSystemProgram.new(model);prog.setName(AUTO_SHADE+'_Program')
    names=[]
    windows.each_with_index do |w,i|
      a=OpenStudio::Model::EnergyManagementSystemActuator.new(w,'Window Shading Control','Control Status')
      a.setName("#{AUTO_SHADE}_Window#{i+1}");names<<a.nameString
    end
    # Hold counts minutes since the last change of state (ZoneTimeStep is in hours).
    ["SET #{hold} = #{hold} + ZoneTimeStep * 60","IF #{close}","  IF #{state} == 0","    SET #{state} = 1","    SET #{hold} = 0","  ENDIF",
     "ELSEIF #{open}","  IF #{state} == 1 && #{hold} >= #{min_minutes}","    SET #{state} = 0","    SET #{hold} = 0","  ENDIF","ENDIF",
     "IF #{state} == 1"].each{|l|prog.addLine(l)}
    names.each{|n|prog.addLine("  SET #{n} = #{EMS_ON_EXTERIOR_SHADE}")}
    prog.addLine('ELSE')
    names.each{|n|prog.addLine("  SET #{n} = 0")}
    prog.addLine('ENDIF')
    # Global variables must be set before they are read: start every environment with the shade up.
    init=OpenStudio::Model::EnergyManagementSystemProgram.new(model);init.setName(AUTO_SHADE+'_Init')
    init.addLine("SET #{state} = 0");init.addLine("SET #{hold} = 0")
    imgr=OpenStudio::Model::EnergyManagementSystemProgramCallingManager.new(model);imgr.setName(AUTO_SHADE+'_InitManager')
    raise 'EMS calling point failed.' unless imgr.setCallingPoint('BeginNewEnvironment')
    imgr.addProgram(init)
    mgr=OpenStudio::Model::EnergyManagementSystemProgramCallingManager.new(model);mgr.setName(AUTO_SHADE+'_Manager')
    raise 'EMS calling point failed.' unless mgr.setCallingPoint('BeginZoneTimestepBeforeInitHeatBalance')
    mgr.addProgram(prog)
    sensor
  end
  def self.remove_exchange(model,sun)
    model.getZoneMixings.select{|x|x.nameString.start_with?(PREFIX+EXCHANGE_NAME) && ((x.zone.is_initialized && x.zone.get.handle==sun.handle) || (x.sourceZone.is_initialized && x.sourceZone.get.handle==sun.handle))}.each(&:remove)
    # A schedule's use count includes its own rules and day schedules, so test for remaining mixing users instead.
    used=model.getZoneMixings.flat_map{|x|[x.schedule,x.maximumReceivingTemperatureSchedule,x.maximumSourceTemperatureSchedule]}.map{|o|o.respond_to?(:is_initialized) ? (o.is_initialized ? o.get : nil) : o}.compact.map{|o|o.handle.to_s}
    (model.getScheduleRulesets.to_a+model.getScheduleConstants.to_a).select{|x|x.nameString.start_with?(PREFIX+EXCHANGE_NAME) && !used.include?(x.handle.to_s)}.each(&:remove)
    model.getScheduleTypeLimitss.select{|x|x.nameString.start_with?(PREFIX+EXCHANGE_NAME) && x.directUseCount==0}.each(&:remove)
  end
  def self.add_exchange(model,sun,ex)
    flow=Float(ex.fetch('flow_m3s',0.15));delta=Float(ex.fetch('delta_c',2.0));cap=Float(ex.fetch('max_c',24.0))
    raise 'Exchange flow must be above 0 and at most 5 m3/s.' unless flow>0 && flow<=5
    raise 'Exchange temperature difference must be 0..10 C.' unless delta.between?(0,10)
    raise 'Exchange maximum room temperature must be 15..35 C.' unless cap.between?(15,35)
    mode=ex.fetch('season','dates').to_s
    raise 'Exchange season must be dates or all_year.' unless EXCHANGE_SEASONS.include?(mode)
    start=ex.fetch('start','11-01');stop=ex.fetch('end','03-15')
    if mode=='dates'
      date_ok(start,'winter');date_ok(stop,'winter')
    end
    room=room_zone(model,sun,ex.fetch('zone',''))
    label=PREFIX+EXCHANGE_NAME+sun.nameString
    season=mode=='all_year' ? year_round(model,label+' Season') : season(model,start,stop,label+' Season')
    limit=OpenStudio::Model::ScheduleConstant.new(model);limit.setName(label+' Room Maximum Temperature');limit.setValue(cap)
    [['Up',room,sun,delta,:setMaximumReceivingTemperatureSchedule],['Down',sun,room,-delta,:setMaximumSourceTemperatureSchedule]].each do |dir,receiving,source,d,cap_setter|
      x=OpenStudio::Model::ZoneMixing.new(receiving)
      x.setName(label+(dir=='Up' ? ' Warm Air To Room' : ' Cool Air Return'))
      raise 'Exchange source zone failed.' unless x.setSourceZone(source)
      raise 'Exchange flow failed.' unless x.setDesignFlowRate(flow)
      raise 'Exchange schedule failed.' unless x.setSchedule(season)
      raise 'Exchange temperature difference failed.' unless x.setDeltaTemperature(d)
      raise 'Exchange maximum temperature failed.' unless x.send(cap_setter,limit)
    end
    return {to_zone:room.nameString,flow_m3s:flow,delta_c:delta,room_max_c:cap,season:'all_year'} if mode=='all_year'
    {to_zone:room.nameString,flow_m3s:flow,delta_c:delta,room_max_c:cap,start:start,end:stop}
  end
  def self.apply(model,cfg)
    sun=zone(model,cfg.fetch('sunspace_zone'))
    summary={zone:sun.nameString,assumptions:[]}
    mass=cfg.fetch('mass',{})
    type=mass.fetch('type','none')
    # Idempotence: remove only toolkit-owned mass instances and definitions.
    model.getInternalMasss.select{|x|x.nameString.start_with?(PREFIX) && x.space.is_initialized && x.space.get.thermalZone.is_initialized && x.space.get.thermalZone.get.handle==sun.handle}.each(&:remove)
    model.getInternalMassDefinitions.select{|x|x.nameString.start_with?(PREFIX) && x.directUseCount==0}.each(&:remove)
    if type!='none'
      raise 'Unknown thermal mass preset.' unless PRESETS.key?(type)
      count=Integer(mass.fetch('count',4));liters=Float(mass.fetch('liters_each',200));diameter=Float(mass.fetch('diameter_m',0.58))
      raise 'Use 1..100 units, 1..2000 liters/unit, diameter 0.1..3 m.' unless count.between?(1,100) && liters.between?(1,2000) && diameter.between?(0.1,3)
      volume=liters/1000.0;radius=diameter/2;height=volume/(Math::PI*radius**2)
      raise 'Equivalent unit height must be 0.1..2.5 m.' unless height.between?(0.1,2.5)
      footprint=count*Math::PI*radius**2
      raise 'Mass footprint exceeds 40% of the zone floor area.' if footprint>sun.spaces.map(&:floorArea).sum*0.40
      area=count*(2*Math::PI*radius*height+Math::PI*radius**2) # exposed side and top, base excluded
      thickness=count*volume/area
      rho,cp,k,absorptance=PRESETS[type]
      mixing=mass.fetch('water_mixing','solid').to_s
      raise 'Water mixing must be solid or mixed.' unless WATER_MIXING.include?(mixing)
      k=WATER_MIXED_K if type=='water' && mixing=='mixed'
      mat=OpenStudio::Model::StandardOpaqueMaterial.new(model);mat.setName(PREFIX+type+' equivalent mass material')
      mat.setRoughness('MediumSmooth');mat.setThickness(thickness);mat.setConductivity(k);mat.setDensity(rho);mat.setSpecificHeat(cp);mat.setSolarAbsorptance(absorptance);mat.setVisibleAbsorptance(absorptance);mat.setThermalAbsorptance(0.9)
      cons=OpenStudio::Model::Construction.new(model);cons.setName(PREFIX+type+' equivalent mass construction');cons.insertLayer(0,mat)
      defn=OpenStudio::Model::InternalMassDefinition.new(model);defn.setName(PREFIX+type+' mass definition');defn.setSurfaceArea(area);defn.setConstruction(cons)
      # Split the requested TOTAL inventory over spaces; do not multiply mass by space count.
      total_floor=sun.spaces.map(&:floorArea).sum
      sun.spaces.each do |space|
        instance=OpenStudio::Model::InternalMass.new(defn);instance.setName(PREFIX+type+' mass '+space.nameString);instance.setSpace(space);instance.setMultiplier(space.floorArea/total_floor)
      end
      summary[:mass]={type:type,count:count,liters_each:liters,volume_m3:count*volume,exposed_area_m2:area,equivalent_thickness_m:thickness,mass_kg:count*volume*rho,capacity_kWh_per_K:count*volume*rho*cp/3600000,footprint_m2:footprint,conductivity_W_per_mK:k}
      summary[:mass][:water_mixing]=mixing if type=='water'
      summary[:assumptions]<<'Equivalent InternalMass, not a stratified fluid tank. No water circulation, evaporation, freezing, barrel self-shading, or explicit cylinder mesh. Properties are design assumptions; exposed side and top only.'
      summary[:assumptions]<<"Water mixing 'mixed' uses an effective conductivity of #{WATER_MIXED_K} W/mK to stand in for natural convection inside the barrel; it is a lumped approximation, not a convection model." if type=='water' && mixing=='mixed'
    end
    shade=cfg.fetch('shade',{})
    if shade.fetch('mode','keep')!='keep'
      windows=sun.spaces.flat_map{|s|s.surfaces.flat_map{|f|f.subSurfaces.to_a}}.select{|s|s.surface.get.outsideBoundaryCondition=='Outdoors' && %w[FixedWindow GlassDoor Skylight].include?(s.subSurfaceType)}
      raise 'No eligible exterior fixed glazing in selected sunspace.' if windows.empty?
      remove_auto_shade(model)
      previous_controls=windows.flat_map{|s|s.shadingControls.to_a}.uniq
      windows.each do |s|
        existing=s.shadingControls.to_a
        if existing.any?{|c|!c.nameString.start_with?(PREFIX)} && !shade.fetch('replace_existing',false)
          raise 'Existing glazing controls found. Explicitly enable replacement or keep existing controls.'
        end
        s.removeAllShadingControls
      end
      previous_controls.select{|x|x.nameString.start_with?(PREFIX) && x.subSurfaces.empty?}.each(&:remove)
      if shade['mode']=='seasonal'
        trans=Float(shade.fetch('solar_transmittance',0.1));reflect=Float(shade.fetch('solar_reflectance',0.5))
        raise 'Invalid solar transmittance/reflectance.' unless trans>=0 && reflect>=0 && trans+reflect<=1
        material=OpenStudio::Model::Shade.new(model);material.setName(PREFIX+'Retractable Summer Screen');material.setSolarTransmittance(trans);material.setSolarReflectance(reflect);material.setVisibleTransmittance(trans);material.setVisibleReflectance(reflect);material.setThermalHemisphericalEmissivity(0.9);material.setThermalTransmittance(0);material.setThickness(0.003);material.setConductivity(0.1);material.setShadetoGlassDistance(0.05)
        mode=shade.fetch('control','schedule').to_s
        raise 'Shade control must be schedule, temperature or automatic.' unless SHADE_CONTROLS.include?(mode)
        control=OpenStudio::Model::ShadingControl.new(material);control.setName(PREFIX+'Seasonal Exterior Shade');control.setShadingType('ExteriorShade');control.setShadingControlType('OnIfScheduleAllows')
        # automatic mode is year-round: the schedule only says the control may act, EMS decides when the shade is down
        control.setSchedule(mode=='automatic' ? year_round(model,PREFIX+'Automatic Shade Allowed') : season(model,shade.fetch('start','03-23'),shade.fetch('end','10-31'),PREFIX+'Summer Shade Fractional'))
        if mode=='temperature' || mode=='automatic'
          setpoint=Float(shade.fetch('setpoint_c',27.0))
          raise 'Shade setpoint must be 15..45 C.' unless setpoint.between?(15,45)
        end
        if mode=='temperature'
          # Deploys only while the sunspace zone air is above the setpoint, and only when the season/hours schedule allows.
          raise 'Shade control type failed.' unless control.setShadingControlType('OnIfHighZoneAirTemperature')
          raise 'Shade setpoint failed.' unless control.setSetpoint(setpoint)
        end
        if mode=='automatic'
          need=Float(shade.fetch('room_heat_need_c',22.0));hard=Float(shade.fetch('hard_limit_c',32.0))
          raise 'Room heat need must be 10..30 C.' unless need.between?(10,30)
          raise 'Shade hard limit must be 20..50 C and above the shade setpoint.' unless hard.between?(20,50) && hard>setpoint
          deadband=Float(shade.fetch('deadband_c',1.0));dwell=Float(shade.fetch('min_minutes',30.0))
          raise 'Shade deadband must be 0..5 C.' unless deadband.between?(0,5)
          raise 'Shade minimum time must be 0..240 minutes.' unless dwell.between?(0,240)
          auto_room=room_zone(model,sun,shade.fetch('room_zone',''),false)
        end
        windows.each{|s|raise 'Shade assignment failed.' unless control.addSubSurface(s)}
        add_auto_shade(model,sun,windows,auto_room,setpoint,need,hard,deadband,dwell) if mode=='automatic'
        summary[:shade]={fixed_glazing_count:windows.size,start:shade.fetch('start','03-23'),end:shade.fetch('end','10-31'),solar_transmittance:trans,solar_reflectance:reflect}
        summary[:shade].merge!(control:mode,setpoint_c:setpoint) if mode=='temperature'
        summary[:shade].merge!(control:mode,setpoint_c:setpoint,room_heat_need_c:need,hard_limit_c:hard,deadband_c:deadband,min_minutes:dwell,room_zone:auto_room ? auto_room.nameString : nil,year_round:true) if mode=='automatic'
        summary[:assumptions]<<'Seasonal retractable exterior screen. Operable windows are deliberately not covered. No frame or structural design.'
      end
    end
    if cfg.key?('exchange')
      ex=cfg['exchange']||{}
      remove_exchange(model,sun)
      if ex.fetch('enabled',false)
        summary[:exchange]=add_exchange(model,sun,ex)
        summary[:assumptions]<<'Winter exchange uses ZoneMixing as a lumped stand-in for buoyant flow through openings; the flow rate is fixed, not computed from opening size and temperature difference.'
      end
    end
    summary
  end
  def self.outputs(model)
    %w[Site\ Outdoor\ Air\ Drybulb\ Temperature Zone\ Mean\ Air\ Temperature Zone\ Operative\ Temperature Zone\ Thermostat\ Heating\ Setpoint\ Temperature Zone\ Thermostat\ Cooling\ Setpoint\ Temperature Zone\ Air\ System\ Sensible\ Heating\ Energy Zone\ Air\ System\ Sensible\ Cooling\ Energy].each do |name|
      unless model.getOutputVariables.any?{|o|o.variableName==name && o.reportingFrequency=='Timestep' && o.keyValue=='*'}
        v=OpenStudio::Model::OutputVariable.new(name,model);v.setKeyValue('*');v.setReportingFrequency('Timestep')
      end
    end
    # Only with the automatic shade: when and where the shade is down, one value per shaded window.
    if model.getEnergyManagementSystemPrograms.any?{|x|x.nameString.start_with?(AUTO_SHADE)}
      name='Surface Shading Device Is On Time Fraction'
      unless model.getOutputVariables.any?{|o|o.variableName==name && o.reportingFrequency=='Timestep' && o.keyValue=='*'}
        v=OpenStudio::Model::OutputVariable.new(name,model);v.setKeyValue('*');v.setReportingFrequency('Timestep')
      end
    end
    model.getOutputSQLite.setOptionType('SimpleAndTabular')
  end
end
