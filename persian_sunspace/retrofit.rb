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
        control=OpenStudio::Model::ShadingControl.new(material);control.setName(PREFIX+'Seasonal Exterior Shade');control.setShadingType('ExteriorShade');control.setShadingControlType('OnIfScheduleAllows')
        control.setSchedule(season(model,shade.fetch('start','03-23'),shade.fetch('end','10-31'),PREFIX+'Summer Shade Fractional'))
        windows.each{|s|raise 'Shade assignment failed.' unless control.addSubSurface(s)}
        summary[:shade]={fixed_glazing_count:windows.size,start:shade.fetch('start','03-23'),end:shade.fetch('end','10-31'),solar_transmittance:trans,solar_reflectance:reflect}
        summary[:assumptions]<<'Seasonal retractable exterior screen. Operable windows are deliberately not covered. No frame or structural design.'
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
    model.getOutputSQLite.setOptionType('SimpleAndTabular')
  end
end
