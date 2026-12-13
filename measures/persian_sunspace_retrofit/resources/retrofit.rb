require 'json'
require 'zlib'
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
    raise "Sunspace: Thermal zone '#{name}' was not found in the model. Choose one of the zones in the list." unless opt.is_initialized
    raise "Sunspace: Thermal zone '#{name}' has no spaces, so there is nothing to modify." if opt.get.spaces.empty?
    opt.get
  end
  def self.season(model,start_md,end_md,name,labels=['Shade: Season start (MM-DD)','Shade: Season end (MM-DD)'])
    s=OpenStudio::Model::ScheduleRuleset.new(model);s.setName(name)
    limits=OpenStudio::Model::ScheduleTypeLimits.new(model)
    limits.setName(name+' Limits')
    limits.setLowerLimitValue(0.0);limits.setUpperLimitValue(1.0)
    limits.setNumericType('Continuous');limits.setUnitType('Dimensionless')
    raise 'Shade: could not assign the 0 to 1 schedule limits.' unless s.setScheduleTypeLimits(limits)
    s.defaultDaySchedule.addValue(OpenStudio::Time.new(0,24,0,0),0)
    dates=[start_md,end_md].each_with_index.map do |v,i|
      raise "#{labels[i]} must be MM-DD, for example 03-23 (got '#{v}')." unless v.to_s.match?(/^\d{2}-\d{2}$/)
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
    raise 'Shade: could not assign the year-round schedule limits.' unless s.setScheduleTypeLimits(limits)
    s.defaultDaySchedule.addValue(OpenStudio::Time.new(0,24,0,0),1)
    s
  end
  EXCHANGE_NAME='Winter Exchange '
  def self.date_ok(value,label)
    raise "#{label} must be MM-DD, for example 11-01 (got '#{value}')." unless value.to_s.match?(/\A\d{2}-\d{2}\z/)
    require 'date'
    begin
      Date.strptime('2001-'+value.to_s,'%Y-%m-%d')
    rescue ArgumentError
      raise "#{label} must be a real MM-DD date on a non-leap year (got '#{value}')."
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
    raise "Exchange: Receiving zone is blank and no conditioned zone shares an interior wall with sunspace '#{sun.nameString}'. Type the receiving zone name in Exchange: Receiving zone." if areas.empty?
    zones[areas.sort_by{|n,a|[-a,n]}.first[0]]
  end
  # The receiving room: a named zone, or the adjoining conditioned zone. With required=false a
  # model with no adjoining conditioned zone gives nil instead of an error.
  def self.room_zone(model,sun,name,required=true)
    name=name.to_s.strip
    unless name.empty?
      room=model.getThermalZoneByName(name)
      raise "Exchange: Receiving zone '#{name}' was not found in the model. Type an existing thermal zone name, or leave it blank for automatic." unless room.is_initialized
      room=room.get
      raise "Exchange: Receiving zone must differ from the sunspace (both are '#{name}')." if room.handle==sun.handle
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
  # EMS names may hold only letters, digits and underscores. A zone name that needs changing gets a short
  # checksum so that two different zone names can never share one set of EMS objects.
  def self.ems_id(zone)
    name=zone.nameString
    id=name.gsub(/[^A-Za-z0-9_]/,'_')
    id=id[0,40]+'_'+format('%08x',Zlib.crc32(name)) if id!=name || id.length>40
    id
  end
  def self.auto_base(zone)
    "#{AUTO_SHADE}_#{ems_id(zone)}"
  end
  AUTO_PARTS=/\A(.+?)_(Tsun|Troom|State|Hold|Program|Init|Manager|InitManager|Window\d+)\z/
  # The EMS objects of every automatic shade in the model, grouped by owner: PTK_AutoShade_<zone> for the
  # current names, plain PTK_AutoShade for the fixed names of earlier versions.
  def self.auto_shade_groups(model)
    lists=[model.getEnergyManagementSystemProgramCallingManagers,model.getEnergyManagementSystemPrograms,model.getEnergyManagementSystemActuators,model.getEnergyManagementSystemSensors,model.getEnergyManagementSystemGlobalVariables]
    lists.flat_map(&:to_a).select{|x|x.nameString.start_with?(AUTO_SHADE)}.group_by{|x|(m=AUTO_PARTS.match(x.nameString)) ? m[1] : x.nameString}
  end
  # Removes the EMS objects of this zone's automatic shade (idempotent re-runs, or a change to another control).
  # Other zones' shades are left alone. A group is this zone's when it carries the zone's name, when its
  # sunspace sensor reads this zone, or when an actuator acts on one of this zone's windows. Objects with the
  # old fixed names that belong to another zone are kept and reported in the returned warnings.
  def self.remove_auto_shade(model,sun)
    base=auto_base(sun)
    handles=sun.spaces.flat_map{|s|s.surfaces.flat_map{|f|f.subSurfaces.map{|w|w.handle.to_s}}}
    warnings=[]
    auto_shade_groups(model).each do |group,objs|
      tsun=objs.find{|x|x.respond_to?(:keyName) && x.nameString==group+'_Tsun'}
      acts=objs.select{|x|x.respond_to?(:actuatedComponent)}
      mine=group==base || (tsun && tsun.keyName.to_s.strip.casecmp?(sun.nameString)) ||
           acts.any?{|a|a.actuatedComponent.is_initialized && handles.include?(a.actuatedComponent.get.handle.to_s)}
      unless mine
        warnings<<"Shade: the model has an automatic shade from an earlier version (#{group}_*) that belongs to zone '#{tsun ? tsun.keyName : 'unknown'}', not '#{sun.nameString}'. It was left in place; run Thermal Mass and Shade again on that zone to give it zone-specific names." if group==AUTO_SHADE
        next
      end
      # actuators, managers and programs first, so nothing is left pointing at a removed object
      objs.sort_by{|x|x.respond_to?(:callingPoint) ? 0 : x.respond_to?(:lines) ? 1 : x.respond_to?(:actuatedComponent) ? 2 : 3}.each(&:remove)
    end
    warnings
  end
  # Close rule: T_sun > setpoint AND (no room OR T_room >= need OR T_sun > hard limit).
  # Open rule (hysteresis): T_sun < setpoint - deadband, or the room wants the heat: T_room < need - deadband.
  # The shade state lives in an EMS global variable; it changes only on the close or the open rule, and an
  # opening waits until the shade has been in its state for min_minutes (a hard-limit closing never waits).
  # The program sets the status of the Window Shading Control on every shaded window: exterior shade on (3) or off (0).
  def self.add_auto_shade(model,sun,windows,room,setpoint,need,hard,deadband=1.0,min_minutes=30.0)
    base=auto_base(sun)
    sensor=ems_sensor(model,base+'_Tsun','Zone Mean Air Temperature',sun)
    t="#{base}_Tsun"
    close="#{t} > #{setpoint}"
    open="#{t} < #{(setpoint-deadband).round(6)}"
    if room
      ems_sensor(model,base+'_Troom','Zone Mean Air Temperature',room)
      r="#{base}_Troom"
      close+=" && (#{r} >= #{need} || #{t} > #{hard})"
      open+=" || #{r} < #{(need-deadband).round(6)}"
    end
    state="#{base}_State";hold="#{base}_Hold"
    [state,hold].each{|n|OpenStudio::Model::EnergyManagementSystemGlobalVariable.new(model,n)}
    prog=OpenStudio::Model::EnergyManagementSystemProgram.new(model);prog.setName(base+'_Program')
    names=[]
    windows.each_with_index do |w,i|
      a=OpenStudio::Model::EnergyManagementSystemActuator.new(w,'Window Shading Control','Control Status')
      a.setName("#{base}_Window#{i+1}");names<<a.nameString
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
    init=OpenStudio::Model::EnergyManagementSystemProgram.new(model);init.setName(base+'_Init')
    init.addLine("SET #{state} = 0");init.addLine("SET #{hold} = 0")
    imgr=OpenStudio::Model::EnergyManagementSystemProgramCallingManager.new(model);imgr.setName(base+'_InitManager')
    raise 'Automatic shade: the EMS calling point BeginNewEnvironment could not be set.' unless imgr.setCallingPoint('BeginNewEnvironment')
    imgr.addProgram(init)
    mgr=OpenStudio::Model::EnergyManagementSystemProgramCallingManager.new(model);mgr.setName(base+'_Manager')
    raise 'Automatic shade: the EMS calling point BeginZoneTimestepBeforeInitHeatBalance could not be set.' unless mgr.setCallingPoint('BeginZoneTimestepBeforeInitHeatBalance')
    mgr.addProgram(prog)
    sensor
  end
  # Re-run leftovers: toolkit objects of the previous run that nothing uses any more. Objects still used by
  # another zone's setup have a use count above zero and stay.
  def self.remove_unused_mass(model)
    model.getConstructions.select{|x|x.nameString.start_with?(PREFIX) && x.nameString.include?(' equivalent mass construction') && x.directUseCount(true)==0}.each(&:remove)
    model.getStandardOpaqueMaterials.select{|x|x.nameString.start_with?(PREFIX) && x.nameString.include?(' equivalent mass material') && x.directUseCount(true)==0}.each(&:remove)
  end
  SHADE_SCHEDULES=[PREFIX+'Summer Shade Fractional',PREFIX+'Automatic Shade Allowed']
  def self.remove_unused_shade(model)
    model.getShades.select{|x|x.nameString.start_with?(PREFIX+'Retractable Summer Screen') && x.directUseCount(true)==0}.each(&:remove)
    model.getScheduleRulesets.select{|x|SHADE_SCHEDULES.any?{|n|x.nameString.start_with?(n)} && x.directUseCount(true)==0}.each(&:remove)
    model.getScheduleTypeLimitss.select{|x|SHADE_SCHEDULES.any?{|n|x.nameString.start_with?(n)} && x.directUseCount==0}.each(&:remove)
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
    raise "Exchange: Air flow each way (m³/s) must be above 0 and at most 5 (got #{flow})." unless flow>0 && flow<=5
    raise "Exchange: Only when sunspace warmer by (°C) must be from 0 to 10 (got #{delta})." unless delta.between?(0,10)
    raise "Exchange: Stop when room reaches (°C) must be from 15 to 35 (got #{cap})." unless cap.between?(15,35)
    mode=ex.fetch('season','dates').to_s
    raise "Exchange: Season mode must be dates or all_year (got '#{mode}')." unless EXCHANGE_SEASONS.include?(mode)
    start=ex.fetch('start','11-01');stop=ex.fetch('end','03-15')
    if mode=='dates'
      date_ok(start,'Exchange: Season start (MM-DD)');date_ok(stop,'Exchange: Season end (MM-DD)')
    end
    room=room_zone(model,sun,ex.fetch('zone',''))
    label=PREFIX+EXCHANGE_NAME+sun.nameString
    season=mode=='all_year' ? year_round(model,label+' Season') : season(model,start,stop,label+' Season',['Exchange: Season start (MM-DD)','Exchange: Season end (MM-DD)'])
    limit=OpenStudio::Model::ScheduleConstant.new(model);limit.setName(label+' Room Maximum Temperature');limit.setValue(cap)
    [['Up',room,sun,delta,:setMaximumReceivingTemperatureSchedule],['Down',sun,room,-delta,:setMaximumSourceTemperatureSchedule]].each do |dir,receiving,source,d,cap_setter|
      x=OpenStudio::Model::ZoneMixing.new(receiving)
      x.setName(label+(dir=='Up' ? ' Warm Air To Room' : ' Cool Air Return'))
      raise "Exchange: could not set the source zone of #{x.nameString}." unless x.setSourceZone(source)
      raise "Exchange: could not set the air flow of #{x.nameString}." unless x.setDesignFlowRate(flow)
      raise "Exchange: could not set the season schedule of #{x.nameString}." unless x.setSchedule(season)
      raise "Exchange: could not set the temperature difference of #{x.nameString}." unless x.setDeltaTemperature(d)
      raise "Exchange: could not set the room temperature limit of #{x.nameString}." unless x.send(cap_setter,limit)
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
    remove_unused_mass(model)
    if type!='none'
      raise "Mass: Material must be none, water, concrete, brick or stone (got '#{type}')." unless PRESETS.key?(type)
      count=Integer(mass.fetch('count',4));liters=Float(mass.fetch('liters_each',200));diameter=Float(mass.fetch('diameter_m',0.58))
      raise "Mass: Number of units must be from 1 to 100 (got #{count})." unless count.between?(1,100)
      raise "Mass: Volume per unit (L) must be from 1 to 2000 (got #{liters})." unless liters.between?(1,2000)
      raise "Mass: Unit diameter (m) must be from 0.1 to 3 (got #{diameter})." unless diameter.between?(0.1,3)
      volume=liters/1000.0;radius=diameter/2;height=volume/(Math::PI*radius**2)
      raise "Mass: A #{liters} L unit with diameter #{diameter} m would be #{height.round(3)} m tall. The height must be from 0.1 to 2.5 m, so change Mass: Volume per unit (L) or Mass: Unit diameter (m)." unless height.between?(0.1,2.5)
      footprint=count*Math::PI*radius**2
      raise "Mass: The #{count} units cover #{footprint.round(2)} m², more than 40 percent of the zone floor area (#{(sun.spaces.map(&:floorArea).sum*0.40).round(2)} m² allowed). Use fewer or smaller units." if footprint>sun.spaces.map(&:floorArea).sum*0.40
      area=count*(2*Math::PI*radius*height+Math::PI*radius**2) # exposed side and top, base excluded
      thickness=count*volume/area
      rho,cp,k,absorptance=PRESETS[type]
      mixing=mass.fetch('water_mixing','solid').to_s
      raise "Mass: Water mixing must be solid or mixed (got '#{mixing}')." unless WATER_MIXING.include?(mixing)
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
      raise "Shade: Sunspace '#{sun.nameString}' has no exterior fixed window, glass door or skylight to shade (operable windows are never shaded)." if windows.empty?
      warns=remove_auto_shade(model,sun)
      summary[:warnings]=warns unless warns.empty?
      previous_controls=windows.flat_map{|s|s.shadingControls.to_a}.uniq
      windows.each do |s|
        existing=s.shadingControls.to_a
        if existing.any?{|c|!c.nameString.start_with?(PREFIX)} && !shade.fetch('replace_existing',false)
          raise "Shade: Window '#{s.nameString}' already has a shading control. Turn on Shade: Replace existing shading controls, or turn off Shade: Add exterior shade."
        end
        s.removeAllShadingControls
      end
      previous_controls.select{|x|x.nameString.start_with?(PREFIX) && x.subSurfaces.empty?}.each(&:remove)
      remove_unused_shade(model)
      if shade['mode']=='seasonal'
        trans=Float(shade.fetch('solar_transmittance',0.1));reflect=Float(shade.fetch('solar_reflectance',0.5))
        raise "Shade: Solar transmittance (0–1) must be 0 or more (got #{trans})." unless trans>=0
        raise "Shade: Solar reflectance (0–1) must be 0 or more (got #{reflect})." unless reflect>=0
        raise "Shade: Solar transmittance (#{trans}) plus reflectance (#{reflect}) must be below 1 (EnergyPlus needs the two to add up to less than 1)." unless trans+reflect<1
        material=OpenStudio::Model::Shade.new(model);material.setName(PREFIX+'Retractable Summer Screen');material.setSolarTransmittance(trans);material.setSolarReflectance(reflect);material.setVisibleTransmittance(trans);material.setVisibleReflectance(reflect);material.setThermalHemisphericalEmissivity(0.9);material.setThermalTransmittance(0);material.setThickness(0.003);material.setConductivity(0.1);material.setShadetoGlassDistance(0.05)
        mode=shade.fetch('control','schedule').to_s
        raise "Shade: Control mode must be schedule, temperature or automatic (got '#{mode}')." unless SHADE_CONTROLS.include?(mode)
        control=OpenStudio::Model::ShadingControl.new(material);control.setName(PREFIX+'Seasonal Exterior Shade');control.setShadingType('ExteriorShade');control.setShadingControlType('OnIfScheduleAllows')
        # automatic mode is year-round: the schedule only says the control may act, EMS decides when the shade is down
        control.setSchedule(mode=='automatic' ? year_round(model,PREFIX+'Automatic Shade Allowed') : season(model,shade.fetch('start','03-23'),shade.fetch('end','10-31'),PREFIX+'Summer Shade Fractional'))
        if mode=='temperature' || mode=='automatic'
          setpoint=Float(shade.fetch('setpoint_c',27.0))
          raise "Shade: Close above sunspace air (°C) must be from 15 to 45 (got #{setpoint})." unless setpoint.between?(15,45)
        end
        if mode=='temperature'
          # Deploys only while the sunspace zone air is above the setpoint, and only when the season/hours schedule allows.
          raise 'Shade: could not set the shading control type to OnIfHighZoneAirTemperature.' unless control.setShadingControlType('OnIfHighZoneAirTemperature')
          raise 'Shade: could not set the shading control setpoint.' unless control.setSetpoint(setpoint)
        end
        if mode=='automatic'
          need=Float(shade.fetch('room_heat_need_c',22.0));hard=Float(shade.fetch('hard_limit_c',32.0))
          raise "Automatic shade: Room wants sun below (°C) must be from 10 to 30 (got #{need})." unless need.between?(10,30)
          raise "Automatic shade: Always close above (°C) must be from 20 to 50 (got #{hard})." unless hard.between?(20,50)
          raise "Automatic shade: Always close above (°C) (#{hard}) must be above Shade: Close above sunspace air (°C) (#{setpoint})." unless hard>setpoint
          deadband=Float(shade.fetch('deadband_c',1.0));dwell=Float(shade.fetch('min_minutes',30.0))
          raise "Automatic shade: Reopen deadband (°C) must be from 0 to 5 (got #{deadband})." unless deadband.between?(0,5)
          raise "Automatic shade: Minimum time between changes (min) must be from 0 to 240 (got #{dwell})." unless dwell.between?(0,240)
          auto_room=room_zone(model,sun,shade.fetch('room_zone',''),false)
        end
        windows.each{|s|raise "Shade: could not assign the shading control to window '#{s.nameString}'." unless control.addSubSurface(s)}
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
