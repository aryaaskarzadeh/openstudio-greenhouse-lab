require 'json'

class GreenhousePerformanceReport < OpenStudio::Measure::ReportingMeasure
  def name; 'Greenhouse Lab - Performance Report'; end
  def description; 'Greenhouse and sunspace performance report: plant-band hours, overheating and cold risk, monthly breakdown, hour-by-hour diagnosis, run comparison and CSV export, in English and Persian.'; end
  def modeler_description; 'Weather run periods only. Hourly means can hide short peaks. Sensible thermal demand excludes fan electricity.'; end
  remove_const(:NAMES) if const_defined?(:NAMES, false)
  remove_const(:SHADE_ON) if const_defined?(:SHADE_ON, false)
  remove_const(:ARGUMENTS) if const_defined?(:ARGUMENTS, false)
  remove_const(:TEMPLATE) if const_defined?(:TEMPLATE, false)
  SHADE_ON = 'Surface Shading Device Is On Time Fraction'.freeze
  NAMES = ['Site Outdoor Air Drybulb Temperature', 'Zone Mean Air Temperature', 'Zone Air System Sensible Heating Energy', 'Zone Air System Sensible Cooling Energy',
           'Zone Ventilation Current Density Volume Flow Rate', 'Zone Mixing Current Density Volume Flow Rate',
           'Zone Windows Total Heat Gain Rate', 'Zone Outdoor Air Wind Speed',
           'Zone Thermostat Heating Setpoint Temperature', 'Zone Thermostat Cooling Setpoint Temperature',
           'Schedule Value', 'Zone Outdoor Air Drybulb Temperature'].freeze

  # Inventory the actual thermal zones once per phase. SQL keys may be upper-case.
  def inventory(runner)
    return {} if runner.lastOpenStudioModel.empty?
    model = runner.lastOpenStudioModel.get
    network = model.getModelObjects.any? { |o| o.iddObjectType.valueName.start_with?('OS_AirflowNetwork') }
    programs = model.getEnergyManagementSystemPrograms.map(&:nameString)
    # An automatic shade belongs to the zone its Tsun sensor reads: PTK_AutoShade_<id>_Tsun, or the
    # fixed PTK_AutoShade_Tsun of earlier versions. Only a complete shade (sensor and program) counts.
    shaded = model.getEnergyManagementSystemSensors.filter_map do |x|
      m = /\A(PTK_AutoShade(?:_.+)?)_Tsun\z/.match(x.nameString)
      x.keyName.to_s.strip.upcase if m && programs.include?(m[1] + '_Program')
    end
    legacy_shade = programs.include?('PTK_AutoShade_Program') && shaded.empty?
    lab_shade_zones = model.getThermalZones.count do |z|
      cs = z.spaces.flat_map { |s| s.surfaces.flat_map { |f| f.subSurfaces.flat_map { |w| w.shadingControls.to_a } } }.uniq { |c| c.handle.to_s }
      cs.size == 1 && cs.first.nameString.start_with?('Persian Toolkit Seasonal Exterior Shade')
    end
    # A guard belongs to the zone its Tsun sensor reads: PTK_VentGuard_<zone>_Tsun, or the fixed
    # PTK_VentGuard_Tsun of earlier versions. Only a complete guard (sensor and program) counts.
    guarded = model.getEnergyManagementSystemSensors.filter_map do |x|
      m = /\A(PTK_VentGuard(?:_.+)?)_Tsun\z/.match(x.nameString)
      x.keyName.to_s.strip.upcase if m && programs.include?(m[1] + '_Program')
    end
    legacy_guard = programs.include?('PTK_VentGuard_Program') && guarded.empty?
    lab_zones = model.getThermalZones.count { |z| z.equipment.any? { |e| e.nameString == 'Greenhouse Lab Natural Ventilation ' + z.nameString } }
    model.getThermalZones.to_h do |zone|
      subs = zone.spaces.flat_map { |s| s.surfaces.flat_map { |f| f.subSurfaces.to_a } }
      shades = subs.flat_map { |w| w.shadingControls.to_a }.uniq { |c| c.handle.to_s }
      vents = zone.equipment.map { |e| e.to_ZoneVentilationWindandStackOpenArea }.select(&:is_initialized).map(&:get)
      flows = zone.equipment.count { |e| e.to_ZoneVentilationDesignFlowRate.is_initialized }
      info = { windows: vents.size, flows: flows, shades: shades.size, network: network,
               equipment: vents.map(&:nameString), blinds: shades.map(&:nameString) }
      if vents.size == 1 && flows.zero? && !network
        v = vents.first
        info.merge!(season: v.openingAreaFractionSchedule.nameString, threshold: v.minimumIndoorTemperature,
                    delta: v.deltaTemperature, wind: v.maximumWindSpeed, area: v.openingArea,
                    labWindow: v.nameString == 'Greenhouse Lab Natural Ventilation ' + zone.nameString)
        # A schedule can override the scalar input. Avoid relying on an inactive threshold.
        info.delete(:threshold) if v.minimumIndoorTemperatureSchedule.is_initialized
        info.delete(:delta) if v.deltaTemperatureSchedule.is_initialized
      end
      if shades.size == 1
        shade = shades.first
        info[:shade] = shade.schedule.get.nameString if shade.schedule.is_initialized
        info[:labShade] = shade.nameString.start_with?('Persian Toolkit Seasonal Exterior Shade')
        # The automatic shade (EMS) acts on the windows of the lab shading control.
        # (per zone, like the vent guard; a legacy shade is attributed only when one zone has a lab shade)
        if info[:labShade] && (shaded.include?(zone.nameString.upcase) || (legacy_shade && lab_shade_zones == 1))
          info[:autoShade] = true
          info[:shadedWindows] = subs.select { |w| w.shadingControls.any? { |c| c.nameString.start_with?('Persian Toolkit Seasonal Exterior Shade') } }.map(&:nameString).sort
        end
      end
      # a legacy guard without a readable sensor is attributed only when the model has a single lab window
      info[:ventGuard] = true if info[:labWindow] && (guarded.include?(zone.nameString.upcase) || (legacy_guard && lab_zones == 1))
      [zone.nameString.upcase, info]
    end
  end

  # Display order, names and help follow the pattern "Group: Name (unit)".
  ARGUMENTS = [
    [:string, 'focus_zone', 'Greenhouse: Zone (Auto or name)', 'Auto',
     'Thermal zone the report opens on and summarises. Auto picks the zone with a Greenhouse Lab vent or shade, otherwise the first zone. Names match ignoring case; an unknown name falls back to Auto with a warning. Default Auto.'],
    [:double, 'minimum_c', 'Greenhouse: Lower limit (°C)', 5.0,
     'Hours with air below this count as cold risk, in °C. Must be below the upper limit; values outside -50 to 80 °C give a warning. Default 5. Changes only the report, never the thermostat.'],
    [:double, 'maximum_c', 'Greenhouse: Upper limit (°C)', 35.0,
     'Hours with air above this count as overheating risk, in °C. Must be above the lower limit; values outside -50 to 80 °C give a warning (100, for example, turns the count off). Default 35.'],
    [:double, 'plant_minimum_c', 'Plant band: Lower edge (°C)', 10.0,
     'Lower edge of the band the crop grows well in, in °C. Must be below the upper edge; values outside -50 to 80 °C give a warning. Default 10. Used for the hours in the plant band.'],
    [:double, 'plant_maximum_c', 'Plant band: Upper edge (°C)', 30.0,
     "Upper edge of the plant band, in °C. Must be above the lower edge; values outside -50 to 80 °C give a warning. Default 30. Use your crop's range."],
    [:string, 'room_zone', 'Room: Zone (None or name)', 'None',
     'An adjoining room judged against its own limits, for example Studio. None judges every zone against the greenhouse limits. An unknown name falls back to None with a warning. Default None.'],
    [:double, 'room_minimum_c', 'Room: Lower limit (°C)', 20.0,
     'Comfort lower limit for the room, in °C. Must be below the room upper limit; values outside -50 to 80 °C give a warning. Default 20. Ignored when Room: Zone is None.'],
    [:double, 'room_maximum_c', 'Room: Upper limit (°C)', 28.0,
     'Comfort upper limit for the room, in °C. Must be above the room lower limit; values outside -50 to 80 °C give a warning. Default 28. Ignored when Room: Zone is None.']
  ].freeze

  OUTPUTS = [
    ['focus_zone_peak_c', :double, 'Focus zone: peak temperature', 'C',
     'Highest hourly mean air temperature of the focus zone in the first weather period.'],
    ['focus_zone_minimum_c', :double, 'Focus zone: minimum temperature', 'C',
     'Lowest hourly mean air temperature of the focus zone.'],
    ['focus_zone_hours_above_limit', :integer, 'Focus zone: hours above the upper limit', nil,
     'Hours with the focus zone above the greenhouse upper limit.'],
    ['focus_zone_hours_below_limit', :integer, 'Focus zone: hours below the lower limit', nil,
     'Hours with the focus zone below the greenhouse lower limit.'],
    ['focus_zone_degree_hours_above_limit', :double, 'Focus zone: degree-hours above the upper limit', 'C-h',
     'Sum over the hours of how far the focus zone is above the upper limit.'],
    ['focus_zone_degree_hours_below_limit', :double, 'Focus zone: degree-hours below the lower limit', 'C-h',
     'Sum over the hours of how far the focus zone is below the lower limit.'],
    ['focus_zone_plant_band_hours', :integer, 'Focus zone: hours in the plant band', nil,
     'Hours with the focus zone inside the plant band.'],
    ['sensible_heating_kwh', :double, 'Sensible heating, all zones', 'kWh',
     'Zone air system sensible heating energy of all zones.'],
    ['sensible_cooling_kwh', :double, 'Sensible cooling, all zones', 'kWh',
     'Zone air system sensible cooling energy of all zones.'],
    ['room_hours_outside_limits', :integer, 'Room: hours outside its limits', nil,
     'Hours with the room zone outside its own limits. Only with a room zone.'],
    ['room_degree_hours_outside_limits', :double, 'Room: degree-hours outside its limits', 'C-h',
     'Sum over the hours of how far the room is outside its limits. Only with a room zone.'],
    ['room_heating_kwh', :double, 'Room: sensible heating', 'kWh',
     'Sensible heating energy of the room zone. Only with a room zone.'],
    ['room_cooling_kwh', :double, 'Room: sensible cooling', 'kWh',
     'Sensible cooling energy of the room zone. Only with a room zone.']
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

  def arguments(model = nil)
    args = OpenStudio::Measure::OSArgumentVector.new
    ARGUMENTS.each do |kind, id, label, default, help|
      x = kind == :string ? OpenStudio::Measure::OSArgument.makeStringArgument(id, true) : OpenStudio::Measure::OSArgument.makeDoubleArgument(id, true)
      x.setDisplayName(label)
      x.setDescription(help)
      x.setDefaultValue(default)
      args << x
    end
    choices = OpenStudio::StringVector.new
    %w[English Persian].each { |v| choices << v }
    lang = OpenStudio::Measure::OSArgument.makeChoiceArgument('report_language', choices, true)
    lang.setDisplayName('Report: Language')
    lang.setDescription('English or Persian. The language the report opens in; switch at any time in the report header. Default English.')
    lang.setDefaultValue('English')
    args << lang
    args
  end

  def energyPlusOutputRequests(runner, args)
    super(runner, args)
    requests = OpenStudio::IdfObjectVector.new
    NAMES.each do |variable|
      next if variable == 'Schedule Value'
      requests << OpenStudio::IdfObject.load("Output:Variable,*,#{variable},Hourly;").get
    end
    begin
      add_control_requests(runner, requests)
    rescue StandardError => e
      # A problem reading the model must not stop the simulation: the report then lacks only the control series.
      runner.registerWarning("Report: the shade and vent schedule outputs were not requested (#{e.class}: #{e.message}).")
    end
    requests
  end

  def add_control_requests(runner, requests)
    unless runner.lastOpenStudioModel.empty?
      controls = inventory(runner)
      # Automatic shade (EMS): the fraction of each hour the shading device is down.
      requests << OpenStudio::IdfObject.load("Output:Variable,*,#{SHADE_ON},Hourly;").get if controls.values.any? { |info| info[:autoShade] }
      schedules = controls.values.flat_map { |info| info.values_at(:season,:shade) }
      schedules.compact.uniq.each do |name|
        o = OpenStudio::IdfObject.load('Output:Variable,*,Schedule Value,Hourly;').get
        requests << o if o.setString(0,name)
      end
    end
  end

  # Hourly mean of `Surface Shading Device Is On Time Fraction` over the given windows
  # (SQL keys may be upper-case), or nil when none has a full-length series.
  def shade_on(sql, env, windows, size)
    keys = sql.availableKeyValues(env, 'Hourly', SHADE_ON).map { |k| [k.upcase, k] }.to_h
    found = Array(windows).map do |w|
      actual = keys[w.to_s.upcase]
      next nil unless actual
      ts = sql.timeSeries(env, 'Hourly', SHADE_ON, actual)
      next nil if ts.empty?
      vals = ts.get.values.to_a
      vals.size == size ? vals.map { |v| v.finite? ? v : nil } : nil
    end.compact
    return nil if found.empty?
    (0...size).map { |i| vals = found.map { |a| a[i] }.compact; vals.empty? ? nil : (vals.sum / vals.size).round(6) }
  end

  def run(runner, args)
    super(runner, args)
    return false unless runner.validateUserArguments(arguments, args)
    low, high = %w[minimum_c maximum_c].map { |id| runner.getDoubleArgumentValue(id, args) }
    # Limits only need to be finite and in order, as before; a value outside the usual
    # -50 to 80 °C range (for example 100 to switch the overheating count off) only warns.
    check_pair = lambda do |label, lo, hi, lower, upper|
      raise "#{label}: the #{lower} (#{lo} °C) must be a number below the #{upper} (#{hi} °C)." unless lo.finite? && hi.finite? && lo < hi
      runner.registerWarning("#{label}: #{lo} to #{hi} °C is outside the usual -50 to 80 °C range; check that this is intended.") unless [lo, hi].all? { |v| v.between?(-50.0, 80.0) }
    end
    check_pair.call('Greenhouse limits', low, high, 'lower limit', 'upper limit')
    sql = sql_file(runner)
    raise 'EnergyPlus SQL results not found. Run the simulation with this reporting measure in the workflow.' unless sql
    focus,room,language=%w[focus_zone room_zone report_language].map{|id|runner.getStringArgumentValue(id,args).strip}
    room_low,room_high=%w[room_minimum_c room_maximum_c].map{|id|runner.getDoubleArgumentValue(id,args)}
    plant_low,plant_high=%w[plant_minimum_c plant_maximum_c].map{|id|runner.getDoubleArgumentValue(id,args)}
    check_pair.call('Plant band', plant_low, plant_high, 'lower edge', 'upper edge')
    room=nil if room.empty? || room.casecmp('None').zero?
    focus=nil if focus.empty? || focus.casecmp('Auto').zero?
    check_pair.call('Room limits', room_low, room_high, 'lower limit', 'upper limit') if room
    controls = inventory(runner)
    periods = []
    missing = {}
    sql.availableEnvPeriods.each do |env|
      type = sql.environmentType(env)
      next unless type.is_initialized && type.get.valueName == 'WeatherRunPeriod'
      keys = sql.availableKeyValues(env, 'Hourly', NAMES[1])
      weather_key = sql.availableKeyValues(env, 'Hourly', NAMES[0]).first
      available = NAMES.map { |name| sql.availableKeyValues(env, 'Hourly', name).map { |k| [k.upcase,k] }.to_h }
      dates = nil
      values = lambda do |i, key|
        next nil if key.nil?
        actual = available[i][key.upcase]
        next nil unless actual
        ts = sql.timeSeries(env, 'Hourly', NAMES[i], actual)
        next nil if ts.empty?
        next nil unless ts.get.values.size == dates.size
        ts.get.values.to_a.map { |v| v.finite? ? ([2,3].include?(i) ? v / 3600000.0 : v).round(6) : nil }
      end
      zones = []
      keys.each do |key|
        series = sql.timeSeries(env, 'Hourly', NAMES[1], key)
        next if series.empty?
        # Label the start of the hourly interval, including the last hour of each day.
        stamps = series.get.dateTimes.map do |dt|
          start = dt - OpenStudio::Time.new(0, 1, 0, 0)
          format('%02d-%02d %02d:00', start.date.monthOfYear.value, start.date.dayOfMonth, start.time.hours)
        end
        next if stamps.empty?
        dates ||= stamps
        raise 'Different zone time axes in one weather period.' if dates != stamps
        ctrl = controls.fetch(key.upcase,{})
        zones << {name: key, temp: values.call(1,key), heat: values.call(2,key), cool: values.call(3,key),
                  control: ctrl, vent: values.call(4,key), mix: values.call(5,key), gain: values.call(6,key),
                  wind: values.call(7,key), hsp: values.call(8,key), csp: values.call(9,key),
                  allowed: values.call(10,ctrl[:season]), screen: values.call(10,ctrl[:shade]), local: values.call(11,key)}
        if ctrl[:autoShade]
          on = shade_on(sql, env, ctrl[:shadedWindows], dates.size)
          zones.last[:shadeOn] = on if on
        end
      end
      next if zones.empty?
      # A misspelled zone name should not cost the whole report: warn once and
      # fall back (Auto for the focus zone, general limits for the room).
      find_zone=lambda do |name, role|
        index=zones.index{|z|z[:name].strip.casecmp(name).zero?}
        if index.nil? && !missing[role]
          missing[role]=true
          runner.registerWarning("#{role} '#{name}' is not in the hourly results; using #{role.start_with?('Room') ? 'None' : 'Auto'}. Zones: #{zones.map{|z|z[:name]}.join(', ')}.")
        end
        index
      end
      room_index=room ? find_zone.call(room,'Room zone') : nil
      zones[room_index][:band]=[room_low,room_high] if room_index
      index=focus ? find_zone.call(focus,'Focus zone') : nil
      index ||= zones.index{|z|z[:control][:labWindow] || z[:control][:labShade]}
      periods << {name: env, dates: dates, outside: values.call(0,weather_key), zones: zones, focus: index || 0, room: room_index}
    end
    raise 'No hourly weather-file results. Add this reporting measure before running, and simulate a weather-file run period (design days are not reported).' if periods.empty?
    # Escape markup characters and the JavaScript line terminators U+2028/U+2029.
    data = JSON.generate({periods: periods, low: low, high: high, plantLow: plant_low, plantHigh: plant_high, persian: language=='Persian'})
             .gsub('<') { '\u003c' }.gsub('>') { '\u003e' }.gsub('&') { '\u0026' }.gsub("\u2028") { '\u2028' }.gsub("\u2029") { '\u2029' }
    html = TEMPLATE.sub('__GREENHOUSE_DATA__') { data }
    File.write('report.html', html)
    register_results(runner, periods.first, low, high, plant_low, plant_high)
    runner.registerFinalCondition("Created a local report for #{periods.length} weather period(s) and #{periods.first[:zones].length} zones.")
    true
  rescue StandardError => e
    runner.registerError(e.message)
    runner.registerInfo("Report error #{e.class} at #{(e.backtrace || []).first(5).join(' < ')}")
    false
  end

  # The EnergyPlus results of this run, or nil when there are none.
  def sql_file(runner)
    sql = runner.lastEnergyPlusSqlFile
    sql.empty? ? nil : sql.get
  end

  # Key results of the first weather period as measure outputs, so a
  # workflow (PAT, an OSW, an agent) can compare runs without parsing HTML.
  # The report's "Download summary JSON" button computes the same numbers
  # (summarize() in the template), so keep the two in step.
  def summary_values(period, low, high, plant_low, plant_high)
    values = []
    zone = period[:zones][period[:focus]]
    temps = (zone[:temp] || []).compact
    unless temps.empty?
      values << ['focus_zone_peak_c', temps.max.to_f.round(2), 'C']
      values << ['focus_zone_minimum_c', temps.min.to_f.round(2), 'C']
      values << ['focus_zone_hours_above_limit', temps.count { |t| t > high }, nil]
      values << ['focus_zone_hours_below_limit', temps.count { |t| t < low }, nil]
      values << ['focus_zone_degree_hours_above_limit', temps.sum(0.0) { |t| [t - high, 0.0].max }.round(2), 'C-h']
      values << ['focus_zone_degree_hours_below_limit', temps.sum(0.0) { |t| [low - t, 0.0].max }.round(2), 'C-h']
      values << ['focus_zone_plant_band_hours', temps.count { |t| t >= plant_low && t <= plant_high }, nil]
    end
    { heat: 'sensible_heating_kwh', cool: 'sensible_cooling_kwh' }.each do |key, name|
      total = period[:zones].sum(0.0) { |z| (z[key] || []).compact.sum(0.0) }
      values << [name, total.to_f.round(2), 'kWh']
    end
    if period[:room]
      room = period[:zones][period[:room]]
      band = room[:band]
      rtemps = (room[:temp] || []).compact
      if band
        values << ['room_hours_outside_limits', rtemps.count { |t| t < band[0] || t > band[1] }, nil]
        values << ['room_degree_hours_outside_limits', rtemps.sum(0.0) { |t| [band[0] - t, t - band[1], 0.0].max }.round(2), 'C-h']
      end
      values << ['room_heating_kwh', (room[:heat] || []).compact.sum(0.0).round(2), 'kWh']
      values << ['room_cooling_kwh', (room[:cool] || []).compact.sum(0.0).round(2), 'kWh']
    end
    values
  end

  def register_results(runner, period, low, high, plant_low = 10.0, plant_high = 30.0)
    summary_values(period, low, high, plant_low, plant_high).each do |name, value, unit|
      unit ? runner.registerValue(name, value, unit) : runner.registerValue(name, value)
    end
  end

  # OpenStudio Application names a custom report in Results Summary from its
  # <title>, but reads it through an XML parser (QDomDocument in
  # ResultsTabView.cpp). If the page is not well-formed XML the title is lost
  # and the entry shows as "Custom Report N". So keep this template valid XML:
  # an uppercase DOCTYPE, void tags closed with "/>", and the script in CDATA.
  TEMPLATE = <<~'HTML'
  <!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"/>
  <title>Greenhouse Lab Performance Report</title>
  <style>
  *{box-sizing:border-box;min-width:0}
  :root{--paper:#ffffff;--soft:#f6f7f6;--ink:#171717;--muted:#5c5c5c;--line:#e5e5e5;--track:#ececec;--accent:#176849;--accent-strong:#11553b;--wash:#ecf7f0;--heat:#c0362a;--cool:#1f66c7;--heat-soft:#d9685c;--cool-soft:#5f8fd8;--outdoor:#8a8a8a;--band:rgba(23,104,73,.09);--warn:#8a5a00;--onaccent:#ffffff;--shadow:0 1px 2px rgba(0,0,0,.05);color-scheme:light}
  :root[data-theme=dark]{--paper:#0a0a0a;--soft:#151515;--ink:#fafafa;--muted:#a3a3a3;--line:#2a2a2a;--track:#262626;--accent:#79d7aa;--accent-strong:#a3e6c4;--wash:#183326;--heat:#f07a6f;--cool:#72aaf5;--heat-soft:#a04d44;--cool-soft:#4a6fa8;--outdoor:#9e9e9e;--band:rgba(121,215,170,.10);--warn:#e0b25a;--onaccent:#0a0a0a;--shadow:none;color-scheme:dark}
  body{margin:0 auto;padding:0 28px 32px;max-width:1160px;font:15px/1.6 Geist,'Segoe UI',system-ui,sans-serif;color:var(--ink);background:var(--paper);font-variant-numeric:tabular-nums;overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
  :lang(fa) body{font-family:Vazir,Vazirmatn,Tahoma,sans-serif;line-height:1.9}
  header,.row,.tools,.legend,.status,.pair,.brandrow,#toc,.controls{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
  header,.row{justify-content:space-between}
  header{padding:14px 0;border-bottom:1px solid var(--line)}
  .brandrow{gap:10px}.mark{flex:none;display:block}.mark.lg{display:none}
  .brand{display:flex;align-items:center;gap:9px;font:650 17px Geist,'Segoe UI',system-ui,sans-serif;letter-spacing:-.4px;color:var(--ink)}
  a{color:var(--accent);text-decoration:none;font-weight:550}a:hover{text-decoration:underline}
  .skip{position:absolute;inset-inline-start:12px;top:-60px;background:var(--accent);color:var(--onaccent);padding:8px 14px;border-radius:8px;z-index:9}.skip:focus{top:10px}
  h1,h2,h3,p,dl,dd{margin:0}
  .eyebrow{margin-top:28px;font-size:13px;font-weight:550;color:var(--muted)}
  h1{font-size:clamp(26px,4vw,38px);line-height:1.25;font-weight:650;letter-spacing:-.035em;margin:4px 0 8px}
  :lang(fa) h1{letter-spacing:normal;line-height:1.5}
  h2{font-size:20px;line-height:1.5;font-weight:650;letter-spacing:-.015em}
  :lang(fa) h2{letter-spacing:normal}
  #reportMeta{font-size:14px;color:var(--muted)}#monthScope bdi,#loadScope bdi{white-space:nowrap}.printonly{display:none}
  .muted,label,footer,#episode,.legend,#dateRange,#loadMessage,#loadScope,.help,#monthScope,#exportInfo,#compareName{font-size:14px;color:var(--muted)}
  #toc{gap:6px 18px;margin:16px 0 4px;padding:10px 0;border-block:1px solid var(--line);font-size:14px}
  .tools{gap:7px}
  select,input,button,.switch{font:inherit;font-size:14px;font-weight:500;line-height:1.5;padding:8px 12px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);max-width:100%;min-height:40px;box-shadow:var(--shadow)}
  select,input{display:block;width:100%;text-overflow:ellipsis;text-align:start}input[type=number]{direction:ltr}
  input[type=file]{padding:6px 10px;width:auto;max-width:100%}
  bdi,canvas,strong,.value{direction:ltr;unicode-bidi:isolate}
  button,select,summary{cursor:pointer}button:hover,.switch:hover,button[aria-current=true]{border-color:var(--accent);color:var(--accent);background:var(--wash)}button:disabled{opacity:.5;cursor:default}
  button.primary{background:var(--accent);border-color:var(--accent);color:var(--onaccent)}button.primary:hover{background:var(--accent-strong);border-color:var(--accent-strong);color:var(--onaccent)}
  button.link{border:0;background:none;box-shadow:none;padding:4px 0;min-height:32px;color:var(--accent);font-weight:600;text-align:start}button.link:hover{background:none;text-decoration:underline}
  :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  section,.cards{border:1px solid var(--line);border-radius:12px;padding:22px;margin:20px 0;box-shadow:var(--shadow);scroll-margin-top:16px}
  section.filters{display:grid;grid-template-columns:2.4fr 1.6fr 1.4fr 1fr 1fr;gap:12px;background:var(--soft);padding:16px}
  label span{display:block;margin-bottom:4px}label{max-width:100%}#loadZone,#events{min-width:0}.compact{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.compact select{width:auto;flex:1 1 215px}.compact span{flex:none;margin:0}
  .cards,#readings,#advice{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
  .cards{color:var(--muted);font-size:14px;padding:16px 20px}
  .cards article+article{border-inline-start:1px solid var(--line);padding-inline-start:16px}
  strong{font-size:clamp(17px,2vw,22px);display:block;color:var(--ink);text-align:start;font-weight:650;font-family:Geist,'Segoe UI',system-ui,sans-serif}
  [dir=rtl] strong{text-align:right}
  .legend{gap:8px 18px;margin:12px 0}.legend span:before,.key:before{content:'';display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--accent);margin-inline-end:7px}
  .legend .ko:before{background:var(--outdoor)}.legend .kb:before{width:14px;border-radius:3px;background:var(--band);border:1px solid var(--accent)}
  .legend .kh:before,.legend .kc:before{background:none;border-top:2px dashed var(--heat);height:4px;width:18px;border-radius:0}.legend .kc:before{border-top-color:var(--cool)}
  .legend .b0:before{background:var(--cool)}.legend .b1:before{background:var(--cool-soft)}.legend .b2:before{background:var(--accent)}.legend .b3:before{background:var(--heat-soft)}.legend .b4:before{background:var(--heat)}
  .legend .b0:before,.legend .b1:before,.legend .b2:before,.legend .b3:before,.legend .b4:before{border-radius:3px;border:0;height:10px;width:14px}
  #chart{cursor:crosshair;width:100%;display:block;height:300px}#monthChart{width:100%;display:block;height:230px}#hover{font-size:14px;min-height:26px;margin:6px 0}
  #guide{--signal:var(--accent)}#guide[data-state=hot]{--signal:var(--heat)}#guide[data-state=cold]{--signal:var(--cool)}
  .status{margin-top:20px;border-top:1px solid var(--line);padding-top:17px;gap:10px;font-size:15px}
  .status strong{font-size:30px;letter-spacing:-.025em;color:var(--signal)}.status bdi{font-weight:550}
  #priority{padding:12px 16px;background:var(--wash);border-inline-start:3px solid var(--accent);border-radius:6px;margin:18px 0;font-weight:500}
  #readings{gap:0;grid-template-columns:repeat(auto-fit,minmax(min(158px,100%),1fr));padding-block-end:12px}
  #readings span{color:var(--muted);font-size:13px;padding:8px 0}
  #readings bdi{font:600 16px/1.6 Geist,'Segoe UI',system-ui,sans-serif;color:var(--ink);display:block}
  #advice{grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:12px;margin:6px 0 14px}
  #advice article{border:1px solid var(--line);border-radius:12px;padding:16px;font-size:14px}
  #advice bdi{display:block;text-align:left;color:var(--accent);background:var(--soft);border-radius:6px;font:500 13px/1.7 Consolas,monospace;padding:10px;margin:10px 0}
  summary{color:var(--accent);font-weight:550}#ranking{justify-content:flex-start;padding:12px 0;max-height:240px;overflow:auto}#ranking button{overflow-wrap:anywhere;text-align:start}
  #loadScope{margin:8px 0 16px}#loadScope bdi,#loadScale bdi,#episode bdi,#hover bdi{display:inline-block}#loadScope bdi,#loadScale bdi{color:var(--ink)}.summary{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0}
  .summary>div{background:var(--soft);padding:12px 16px;border-radius:10px}.key:before{background:currentColor}
  .heat{color:var(--heat)}.cool{color:var(--cool)}#loadMessage:not(:empty){margin-block:12px;padding:10px 14px;border:1px dashed var(--line);border-radius:8px}
  .pair{display:grid;grid-template-columns:76px 1fr 1fr;gap:18px;padding:9px 0;border-bottom:1px solid var(--line);font-size:14px}
  .pair:last-child{border:0}.pair>span{display:flex;align-items:center;gap:10px}.pair bdi{font-weight:550;min-width:57px;text-align:right}.pair> bdi{text-align:start}
  meter{appearance:none;display:block;flex:1;height:10px;border:0;border-radius:3px;background:var(--track);direction:ltr;color:var(--accent);width:100%}
  meter::-webkit-meter-bar{height:10px;border:0;border-radius:3px;background:var(--track)}
  meter::-webkit-meter-optimum-value,meter::-webkit-meter-suboptimum-value,meter::-webkit-meter-even-less-good-value{background:currentColor;border-radius:3px}
  meter::-moz-meter-bar{background:currentColor;border-radius:3px}
  .pair{direction:inherit}.pair>span{direction:ltr}footer{margin-top:24px}.context{margin-top:20px;color:var(--muted)}.switch{color:var(--accent)}.context span{font-size:14px}
  #glance{background:var(--soft)}#glanceScope{font-size:14px;color:var(--muted)}
  #verdict{font-size:17px;line-height:1.7;margin:12px 0 18px;font-weight:500;max-width:78ch}
  #glanceBody{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr));gap:16px}
  .kpi{display:flex;flex-direction:column;gap:6px;border:1px solid var(--line);border-radius:12px;padding:16px;background:var(--paper);box-shadow:var(--shadow)}
  .kpi h3{font-size:13px;font-weight:550;color:var(--muted);line-height:1.5}
  .kpi .v{font-size:28px;font-weight:650;letter-spacing:-.02em;line-height:1.25}.kpi .v2{font-size:22px}
  .kpi.hot .v{color:var(--heat)}.kpi.cold .v{color:var(--cool)}
  .kpi .sub{font-size:13.5px;color:var(--muted)}
  .kpi dl{margin-top:auto;padding-top:10px;border-top:1px solid var(--line);font-size:13.5px}
  .kpi dt{font-weight:600;font-size:12.5px;margin-top:6px}.kpi dd{color:var(--muted)}
  .badge{align-self:flex-start;font-size:12px;font-weight:600;padding:1px 9px;border-radius:99px;background:var(--wash);color:var(--accent-strong);border:1px solid var(--line)}
  .scroll{overflow-x:auto;margin-top:12px;border-radius:8px}.scroll:focus-visible{outline:2px solid var(--accent)}
  table{border-collapse:collapse;width:100%;font-size:13.5px}
  caption{caption-side:top;text-align:start;color:var(--muted);font-size:13px;padding-bottom:8px}
  th,td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:end;white-space:nowrap;vertical-align:baseline}
  th:first-child,td:first-child{text-align:start}
  thead th{font-weight:600;color:var(--muted);font-size:12.5px;white-space:normal;overflow-wrap:normal;word-break:normal;min-width:4.5em;vertical-align:bottom}
  tbody th{font-weight:500}
  tfoot th,tfoot td{font-weight:650;border-top:2px solid var(--line);border-bottom:0}
  tr[aria-current=true]{background:var(--wash)}
  td.better,td.worse,td.same{font-weight:600;text-align:start}td.better{color:var(--accent)}td.worse{color:var(--heat)}td.same{color:var(--muted)}
  .controls{margin:14px 0 8px;align-items:flex-end}.controls label{flex:1 1 200px}.controls label.file{flex:2 1 280px}
  #compareStatus{font-size:14px;margin:8px 0;min-height:22px}#compareStatus[data-state=error]{color:var(--heat);font-weight:600}#compareStatus[data-state=warn]{color:var(--warn)}
  #compareResults h3,#compare h3{font-size:15px;margin:18px 0 0}
  #export select{width:auto;min-width:200px}
  @media(max-width:850px){section.filters{grid-template-columns:repeat(4,1fr)}.filters label:first-child,.filters label:nth-child(2),.filters label:nth-child(3){grid-column:span 2}.cards{grid-template-columns:repeat(2,1fr)}.cards article:nth-child(3){border:0;padding:0}.row>*{max-width:100%}.compact{gap:4px}}
  @media(max-width:580px){body{padding:0 14px 20px}section,.cards,section.filters{padding:14px;margin:14px 0}.cards{font-size:13px;gap:10px}.cards article+article{padding-inline-start:10px}h2{font-size:18px}.eyebrow{margin-top:18px}.tools{width:100%;gap:6px}.tools button{padding:7px 9px;font-size:13px;min-height:40px}select,input{font-size:16px;padding:7px}.filters label:first-child,.filters label:nth-child(2){grid-column:1/-1}.compact,.compact select{width:100%}.compact span{flex-basis:100%}#readings{grid-template-columns:1fr 1fr;column-gap:8px}#readings bdi{font-size:15px}.summary{gap:6px}.summary>div{padding:9px;font-size:14px}.summary strong{font-size:16px}.pair{grid-template-columns:44px 1fr 1fr;gap:8px;font-size:13px}.pair>span{flex-direction:column-reverse;gap:6px;align-items:start}.pair bdi{min-width:0}.pair meter{width:100%;flex:none}.status{gap:6px 14px}.status strong{font-size:25px}#chart{height:245px}#monthChart{height:210px}#events{font-size:14px}.legend{gap:8px 13px}.context{margin-top:12px}#toc{gap:2px 14px}#toc a{padding:6px 0}.row .muted{flex-basis:100%}#glanceBody{grid-template-columns:1fr}.kpi .v{font-size:26px}.controls label,.controls label.file{flex-basis:100%}.controls button,#export button,#export select{min-height:44px;width:100%}#export select{min-width:0}input[type=file]{width:100%}}
  @page{size:A4;margin:12mm}
  @media print{
  :root,:root[data-theme=dark]{--paper:#ffffff;--soft:#f6f7f6;--ink:#171717;--muted:#5c5c5c;--line:#d4d4d4;--track:#ececec;--accent:#176849;--accent-strong:#11553b;--wash:#ecf7f0;--heat:#c0362a;--cool:#1f66c7;--heat-soft:#d9685c;--cool-soft:#5f8fd8;--outdoor:#8a8a8a;--band:rgba(23,104,73,.09);--warn:#8a5a00;--shadow:none;color-scheme:light}
  *{print-color-adjust:exact;-webkit-print-color-adjust:exact}
  body{padding:0;font-size:10.5pt;max-width:none}
  header .tools,#toc,.filters,.skip,#overview,#export,.controls,button,input,.row.context a,#hint,#events,#reportMeta,#guide .compact,#loads .compact,.switch{display:none!important}
  .printonly{display:block;font-size:10pt;color:var(--muted);margin:2px 0 8px}
  header .mark.md{display:none}header .mark.lg{display:block}
  .printfoot{display:flex!important;align-items:center;gap:8px;margin-top:14px;padding-top:8px;border-top:1px solid var(--line)}
  section,.cards{border:0;box-shadow:none;padding:6px 0;margin:10px 0}
  #glance{background:none}
  .kpi,.pair,article,#readings,canvas,.summary,tr,.scroll{break-inside:avoid}
  .scroll{overflow:visible}
  h2,h3{break-after:avoid}
  #chart{height:260px}#monthChart{height:200px}
  .keep{break-inside:avoid}
  #compare.noprint{display:none}
  }
  </style></head><body>
  <a class="skip" href="#glance" data-fa="پرش به خلاصه">Skip to summary</a>
  <header><div class="brandrow"><svg class="mark md" viewBox="0 0 32 32" width="26" height="26" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="8" fill="#13694a"/><circle cx="24.5" cy="8" r="3" fill="#ffc857"/><path d="M8 25V8.5M8 11.5l16.5 6.5V25M5.5 25h21" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg><svg class="mark lg" viewBox="0 0 32 32" width="40" height="40" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="8" fill="#13694a"/><circle cx="24.5" cy="8" r="2.6" fill="#ffc857"/><path d="M8 25V8.5M8 11.5l16.5 6.5V25M5.5 25h21" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M21.5 10.5 17 17" stroke="#ffc857" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="1.6 1.8"/><path d="M15.5 24.5c-3-.6-3.6-3.4-2.8-5.6 2.5.4 3.4 2.8 2.8 5.6Z" fill="#9be3bf"/></svg><b class="brand" dir="ltr">Greenhouse Lab</b></div><div class="tools"><button id="theme" type="button" aria-label="Dark mode">◐</button><button id="lang" type="button">فارسی</button><button id="csv" type="button" data-fa="دانلود CSV دوره">Export hourly CSV</button><button id="json" type="button" data-fa="دانلود JSON خلاصه">Download summary JSON</button><button id="print" type="button" data-fa="چاپ / PDF">Print / PDF</button></div></header>
  <p class="eyebrow" data-fa="گزارش عملکرد">Performance report</p>
  <h1 data-fa="گزارش عملکرد حرارتی">Thermal performance</h1>
  <p id="reportMeta"></p><p id="printMeta" class="printonly"></p>
  <nav id="toc" data-fa-aria="بخش‌های گزارش" aria-label="Report sections"><a href="#glance" data-fa="خلاصه">Summary</a><a href="#monthly" data-fa="ماهانه">Monthly</a><a href="#hourly" data-fa="نمودار ساعتی">Hourly chart</a><a href="#guide" data-fa="راهنمای معمار">Design review</a><a href="#loads" data-fa="بار گرمایش و سرمایش">Loads</a><a href="#compare" data-fa="مقایسهٔ اجرا">Compare runs</a><a href="#export" data-fa="خروجی داده">Export data</a></nav>
  <section id="glance" aria-labelledby="glanceTitle"><div class="row"><h2 id="glanceTitle" data-fa="خلاصه برای تصمیم‌گیری">Summary for decisions</h2><span id="glanceScope"></span></div><p id="verdict" aria-live="polite"></p><div id="glanceBody"></div></section>
  <section class="filters"><label><span data-fa="دورهٔ شبیه‌سازی">Weather period</span><select id="env"></select></label>
  <label><span data-fa="زون دما">Temperature zone</span><select id="zone"></select></label>
  <label><span data-fa="ماه میلادی">Month</span><select id="month"></select></label>
  <label><span data-fa="حد پایین (°C)">Low °C</span><input id="low" type="number" step="any"/></label>
  <label><span data-fa="حد بالا (°C)">High °C</span><input id="high" type="number" step="any"/></label></section>
  <details id="overview"><summary data-fa="مقایسهٔ زون‌ها و انتخاب ساعت بحرانی">Compare zones and jump to a critical hour</summary>
  <div id="ranking" class="row"></div></details><div id="cards" class="cards"></div>
  <section id="monthly" aria-labelledby="monthTitle"><div class="row"><h2 id="monthTitle" data-fa="تفکیک ماهانه">Monthly breakdown</h2><button id="monthCsv" type="button" data-fa="دانلود CSV ماهانه">Download monthly CSV</button></div>
  <p id="monthScope"></p>
  <div class="legend" id="monthLegend"></div>
  <canvas id="monthChart" role="img" width="1160" height="230"></canvas>
  <div class="scroll" tabindex="0" role="region" aria-labelledby="monthTitle"><table id="monthTable"><caption data-fa="ساعت‌ها و انرژی هر ماه برای زون دمای انتخاب‌شده">Hours and energy per month for the selected temperature zone</caption><thead id="monthHead"></thead><tbody id="monthRows"></tbody><tfoot id="monthFoot"></tfoot></table></div></section>
  <section id="hourly" aria-labelledby="hourlyTitle"><div class="keep"><div class="row"><h2 id="hourlyTitle" data-fa="دمای ساعتی">Hourly temperature</h2><button id="zoom" type="button">Inspect 48 hours</button></div>
  <div class="legend"><span class="kz" data-fa="زون انتخابی">Selected zone</span><span class="ko" data-fa="بیرون">Outdoors</span><span class="kb" data-fa="بازهٔ گیاه">Plant band</span><span class="kh" data-fa="حد بالا">Upper limit</span><span class="kc" data-fa="حد پایین">Lower limit</span><bdi>°C</bdi></div>
  <canvas id="chart" role="img" tabindex="0" aria-describedby="hint hover" width="1160" height="350"></canvas></div><div id="hover"></div>
  <div class="row"><span id="hint" class="help" data-fa="برای بررسی یک ساعت، روی نمودار بزنید یا از کلیدهای چپ و راست استفاده کنید.">Click the chart or use the left and right arrow keys to inspect an hour.</span><a href="#loads" data-fa="بار گرمایش و سرمایش ↓">Heating and cooling ↓</a></div></section>
  <section id="guide" aria-labelledby="guideTitle"><div class="row"><h2 id="guideTitle" data-fa="راهنمای معمار">Design review</h2><label class="compact"><span data-fa="انتخاب رخداد">Episode</span><select id="events"></select></label></div>
  <div id="diagnosis" class="status" aria-live="polite"></div><div id="episode"></div><p id="priority"></p><div id="readings"></div><div id="advice"></div>
  <p class="muted" data-fa="این شواهد ساعتی علت را به‌تنهایی ثابت نمی‌کنند. در یک کپی از مدل، هر بار یک ورودی را تغییر دهید. دوباره شبیه‌سازی کنید و ساعت‌های عبور از حد و بار هر دو فصل را بسنجید.">Hourly patterns suggest what to test. Change one input in a copy, rerun and compare hours outside the limits and both seasonal loads.</p></section>
  <section id="loads" aria-labelledby="loadsTitle"><div class="row"><h2 id="loadsTitle" data-fa="بار محسوس گرمایش و سرمایش">Sensible heating and cooling</h2><label class="compact"><span data-fa="زون بار">Load zone</span><select id="loadZone"></select></label></div>
  <p id="loadScope"></p><div class="summary"><div><span class="key heat" data-fa="مجموع گرمایش">Total heating</span><strong id="loadHeat"></strong></div><div><span class="key cool" data-fa="مجموع سرمایش">Total cooling</span><strong id="loadCool"></strong></div></div>
  <div id="loadMessage" role="status"></div><div id="loadScale" class="muted"></div><div id="loadRows"></div></section>
  <section id="compare" class="noprint" aria-labelledby="compareTitle"><h2 id="compareTitle" data-fa="مقایسهٔ دو اجرا">Compare runs</h2>
  <p class="help" data-fa="فایل JSON خلاصه یا CSV ساعتی را که گزارش اجرای دیگری خروجی داده است بارگذاری کنید. هیچ داده‌ای از این صفحه خارج نمی‌شود.">Load the summary JSON or hourly CSV that another run's report exported. Nothing leaves this page.</p>
  <div class="controls"><label class="file"><span data-fa="فایل اجرای دیگر (JSON یا CSV)">Other run (JSON or CSV)</span><input type="file" id="compareFile" accept=".json,.csv,application/json,text/csv"/></label><button id="compareClear" type="button" data-fa="پاک کردن" disabled="disabled">Clear</button><button id="compareCsv" type="button" data-fa="دانلود CSV مقایسه" disabled="disabled">Download comparison CSV</button></div>
  <p id="compareStatus" role="status"></p>
  <div id="compareResults" hidden="hidden"><p id="compareName"></p>
  <div class="scroll" tabindex="0" role="region" aria-labelledby="compareTitle"><table id="compareTable"><caption data-fa="این گزارش (A) در برابر اجرای بارگذاری‌شده (B)">This report (A) against the loaded run (B)</caption><thead><tr><th scope="col" data-fa="شاخص">Metric</th><th scope="col" data-fa="این گزارش (A)">This report (A)</th><th scope="col" data-fa="اجرای بارگذاری‌شده (B)">Loaded run (B)</th><th scope="col" data-fa="تغییر (B − A)">Change (B − A)</th><th scope="col" data-fa="ارزیابی">Verdict</th></tr></thead><tbody id="compareRows"></tbody></table></div>
  <h3 id="compareMonthsTitle" data-fa="مقایسهٔ ماهانه">Monthly comparison</h3>
  <div class="scroll" tabindex="0" role="region" aria-labelledby="compareMonthsTitle"><table id="compareMonths"></table></div></div></section>
  <section id="export" aria-labelledby="exportTitle"><h2 id="exportTitle" data-fa="خروجی هر متغیر">Export any variable</h2>
  <p class="help" data-fa="یک متغیر، یک زون و یک بازه را انتخاب کنید تا CSV ساعتی آن ساخته شود. فقط متغیرهای موجود در این دوره فهرست می‌شوند.">Pick a variable, a zone and a range to download its hourly CSV. Only variables present in this period are listed.</p>
  <div class="controls"><label><span data-fa="متغیر">Variable</span><select id="exportVar"></select></label><label><span data-fa="زون">Zone</span><select id="exportZone"></select></label><label><span data-fa="بازه">Range</span><select id="exportRange"></select></label><button id="exportGo" type="button" class="primary" data-fa="دانلود CSV">Download CSV</button></div>
  <p id="exportInfo"></p></section>
  <footer data-fa="زمان‌ها ابتدای ساعت را نشان می‌دهند. میانگین ساعتی ممکن است اوج‌های کوتاه را پنهان کند. خط تیره یعنی دادهٔ ناکافی. بار حرارتی با مصرف برق تفاوت دارد. تغییر حدود فقط روی گزارش اثر دارد. مقایسه و خروجی داده فقط در همین صفحه انجام می‌شود.">Times mark the start of each hour. Hourly means can hide brief peaks. A dash means incomplete data. Thermal loads differ from electricity use. Editing thresholds only changes this report. Comparison and export run only in this page.</footer>
  <p class="printonly printfoot"><svg class="mark md" viewBox="0 0 32 32" width="24" height="24" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="8" fill="#13694a"/><circle cx="24.5" cy="8" r="3" fill="#ffc857"/><path d="M8 25V8.5M8 11.5l16.5 6.5V25M5.5 25h21" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span dir="ltr">Greenhouse Lab</span><span data-fa="· گزارش عملکرد · greenhouselab.dev">· Performance Report · greenhouselab.dev</span></p>
  <script>/*<![CDATA[*/
  const data=__GREENHOUSE_DATA__;
  const $=id=>document.getElementById(id),num=Number.isFinite,fmt=n=>num(n)?n.toFixed(1):'—';
  let fa=false,view=null,chosen=null,zoomed=false,zoomAnchor=null,cmp=null;
  const tr=(en,ir)=>fa?ir:en;
  // Thousands separators, kWh formatting, and an isolate that keeps numbers/names LTR inside Persian sentences.
  const nf=n=>String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g,',');
  const kwhText=v=>!num(v)?'—':Math.abs(v)>=100?nf(v):v.toFixed(2);
  const iso=s=>fa?'⁦'+s+'⁩':String(s);
  const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
  const MONTHS_FA=['ژانویه','فوریه','مارس','آوریل','مه','ژوئن','ژوئیه','اوت','سپتامبر','اکتبر','نوامبر','دسامبر'];
  const monthName=mm=>tr(MONTHS,MONTHS_FA)[+mm-1]||mm;
  function select(id,items){const el=$(id);el.textContent='';items.forEach((v,i)=>el.add(new Option(v,i)));}
  function period(){return data.periods[+$('env').value]}
  function part(parent,tag,text,kind=''){
    const el=document.createElement(tag);el.className=kind;el.textContent=text;parent.append(el);return el;
  }
  function saveFile(name,text,type){
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([text],{type}));
    a.download=name;a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  }
  // ---- Variables available for export and comparison -----------------------------------------
  // `title` is the EnergyPlus-style "Variable [unit]" header written to CSV files.
  const VARS=[
    {key:'temp',en:'Zone air temperature',fa:'دمای هوای زون',unit:'°C',title:'Zone Mean Air Temperature [C]'},
    {key:'heat',en:'Sensible heating',fa:'گرمایش محسوس',unit:'kWh',title:'Zone Air System Sensible Heating Energy [kWh]'},
    {key:'cool',en:'Sensible cooling',fa:'سرمایش محسوس',unit:'kWh',title:'Zone Air System Sensible Cooling Energy [kWh]'},
    {key:'vent',en:'Ventilation flow',fa:'دبی تهویه',unit:'m³/s',title:'Zone Ventilation Current Density Volume Flow Rate [m3/s]'},
    {key:'mix',en:'Zone mixing flow',fa:'دبی اختلاط زون‌ها',unit:'m³/s',title:'Zone Mixing Current Density Volume Flow Rate [m3/s]'},
    {key:'gain',en:'Window heat gain',fa:'گرمای ورودی پنجره‌ها',unit:'W',title:'Zone Windows Total Heat Gain Rate [W]'},
    {key:'wind',en:'Local wind speed',fa:'سرعت باد محلی',unit:'m/s',title:'Zone Outdoor Air Wind Speed [m/s]'},
    {key:'hsp',en:'Heating setpoint',fa:'نقطهٔ تنظیم گرمایش',unit:'°C',title:'Zone Thermostat Heating Setpoint Temperature [C]'},
    {key:'csp',en:'Cooling setpoint',fa:'نقطهٔ تنظیم سرمایش',unit:'°C',title:'Zone Thermostat Cooling Setpoint Temperature [C]'},
    {key:'local',en:'Local outdoor air',fa:'هوای بیرون محلی',unit:'°C',title:'Zone Outdoor Air Drybulb Temperature [C]'},
    {key:'allowed',en:'Opening schedule',fa:'برنامهٔ بازشو',unit:'',title:'Opening Schedule Value [-]'},
    {key:'screen',en:'Shade schedule',fa:'برنامهٔ سایه‌بان',unit:'',title:'Shade Schedule Value [-]'},
    {key:'shadeOn',en:'Shade on fraction',fa:'کسر زمان روشن بودن سایه‌بان',unit:'',title:'Surface Shading Device Is On Time Fraction [-]'}];
  const OUTSIDE={key:'outside',en:'Site outdoor air',fa:'هوای بیرون',unit:'°C',title:'Site Outdoor Air Drybulb Temperature [C]'};
  const HOURLY_KEYS=['temp','heat','cool','vent','mix','gain','hsp','csp'];
  const varOf=k=>k==='outside'?OUTSIDE:VARS.find(v=>v.key===k);
  // ---- CSV writer. The reader expects EnergyPlus interval ends, including 24:00 at midnight. --
  const csvName=s=>String(s).replace(/[\x00-\x1f﻿]/g,' ').trim().replace(/^[=+@\-＝＋＠－]/u,"'$&");
  function csvText(p,cols,ids){
    const labels=['Date/Time'],used=[];
    for(const c of cols){
      if(!Array.isArray(c.series)||c.series.length!==p.dates.length||!c.series.some(num))continue;
      labels.push('"'+csvName(c.name).replace(/"/g,'""')+':'+c.title+'(Hourly)"');used.push(c.series);
    }
    const rows=[labels.join(',')];
    for(const i of ids||p.dates.map((_,j)=>j)){
      const stamp=p.dates[i];
      rows.push([stamp.slice(0,5).replace('-','/')+' '+String(+stamp.slice(6,8)+1).padStart(2,'0')+':00:00',...used.map(a=>num(a[i])?a[i]:'')].join(','));
    }
    return {text:'﻿'+rows.join('\r\n')+'\r\n',columns:used.length};
  }
  function columnsFor(p,key,zoneIndex){
    if(key==='outside')return [{name:'Environment',title:OUTSIDE.title,series:p.outside}];
    const v=VARS.find(x=>x.key===key);
    return v?(zoneIndex<0?p.zones:[p.zones[zoneIndex]]).filter(Boolean).map(z=>({name:z.name,title:v.title,series:z[key]})):[];
  }
  function hourlyCsv(p){
    const cols=columnsFor(p,'outside',-1);
    for(const z of p.zones)for(const k of HOURLY_KEYS)cols.push({name:z.name,title:varOf(k).title,series:z[k]});
    return csvText(p,cols).text;
  }
  function variableCsv(p,key,zoneIndex,ids){return csvText(p,columnsFor(p,key,zoneIndex),ids).text}
  $('csv').onclick=()=>saveFile('Greenhouse-hourly-'+(1+Number($('env').value))+'.csv',hourlyCsv(period()),'text/csv;charset=utf-8');
  // ---- Key numbers. Names match the values the measure registers (keep in step with Ruby). ----
  // r2 and total give the same results as Ruby Float#round(2) and Array#sum, so these numbers equal the
  // values the measure registers: half away from zero with Ruby's correction for binary fractions
  // (2.675 -> 2.68, -3.125 -> -3.13), and Kahan-Babuska compensated summation.
  const r2=x=>{if(!num(x))return x;const xs=x*100;let f=Math.sign(xs)*Math.round(Math.abs(xs));
    if(x>0){if((f+.5)/100<=x)f+=1}else if(x<0){if((f-.5)/100>=x)f-=1}return f/100};
  const series=(p,a)=>Array.isArray(a)&&a.length===p.dates.length?a:[];
  const total=a=>{let f=0,c=0;for(const x of a){const t=f+x;c+=Math.abs(f)>=Math.abs(x)?(f-t)+x:(x-t)+f;f=t}return f+c},plantBand=()=>[num(data.plantLow)?data.plantLow:10,num(data.plantHigh)?data.plantHigh:30];
  const zn=(p,z)=>typeof z==='number'?p.zones[z]:z;
  function zoneStats(p,z,lo,hi){
    const [pl,ph]=plantBand(),t=series(p,z.temp).filter(num),heat=series(p,z.heat).filter(num),cool=series(p,z.cool).filter(num);
    return {zone:z.name,limits_c:[lo,hi],valid_hours:t.length,
      hours_above_limit:t.filter(v=>v>hi).length,hours_below_limit:t.filter(v=>v<lo).length,
      hours_outside_limits:t.filter(v=>v<lo||v>hi).length,
      peak_c:t.length?r2(t.reduce((m,v)=>Math.max(m,v),-Infinity)):null,minimum_c:t.length?r2(t.reduce((m,v)=>Math.min(m,v),Infinity)):null,
      degree_hours_above_limit:t.length?r2(total(t.map(v=>Math.max(v-hi,0)))):null,degree_hours_below_limit:t.length?r2(total(t.map(v=>Math.max(lo-v,0)))):null,
      plant_band_hours:t.filter(v=>v>=pl&&v<=ph).length,
      heating_kwh:heat.length?r2(total(heat)):null,cooling_kwh:cool.length?r2(total(cool)):null};
  }
  // Vent and shade counts exist only when the series do, so older data keeps its exact summary.
  function ventShade(p,z){
    const o={},V=series(p,z.vent).filter(num),S=series(p,z.shadeOn).filter(num);
    if(V.length)o.vent_hours=V.filter(v=>v>0).length;
    if(S.length){o.shade_down_hours=S.filter(v=>v>=.5).length;o.shade_on_mean=Math.round(total(S)/S.length*1000)/1000}
    return o;
  }
  // One monthly row for the hour indices `ids`: temperature of z, energy of the load zone lz.
  function hourStats(p,z,lz,lo,hi,ids,month){
    const [pl,ph]=plantBand(),T=series(p,z.temp),V=series(p,z.vent),S=series(p,z.shadeOn);
    const t=ids.map(i=>T[i]).filter(num),has=t.length>0;
    // Like the loads section: a sum with any missing hour is shown as a dash (null).
    const sum=a=>{const v=ids.map(i=>a[i]);return v.length&&v.every(num)?r2(total(v)):null};
    const o={month,hours:ids.length,valid_hours:t.length,
      hours_above_limit:has?t.filter(v=>v>hi).length:null,hours_below_limit:has?t.filter(v=>v<lo).length:null,
      degree_hours_above_limit:has?r2(total(t.map(v=>Math.max(v-hi,0)))):null,degree_hours_below_limit:has?r2(total(t.map(v=>Math.max(lo-v,0)))):null,
      plant_band_hours:has?t.filter(v=>v>=pl&&v<=ph).length:null,
      minimum_c:has?r2(t.reduce((m,v)=>Math.min(m,v),Infinity)):null,mean_c:has?r2(total(t)/t.length):null,
      peak_c:has?r2(t.reduce((m,v)=>Math.max(m,v),-Infinity)):null};
    if(V.some(num))o.vent_hours=ids.filter(i=>V[i]>0).length;
    if(S.some(num))o.shade_down_hours=ids.filter(i=>S[i]>=.5).length;
    o.heating_kwh=sum(series(p,lz.heat));o.cooling_kwh=sum(series(p,lz.cool));
    return o;
  }
  function monthGroups(p){
    const g=new Map();
    p.dates.forEach((d,i)=>{const m=d.slice(0,2);if(!g.has(m))g.set(m,[]);g.get(m).push(i)});
    return g;
  }
  // z and loadZone may be zone objects or indices.
  function monthlyStats(p,z,lo,hi,loadZone){
    z=zn(p,z);const lz=zn(p,loadZone)||z;
    return Array.from(monthGroups(p),([m,ids])=>hourStats(p,z,lz,lo,hi,ids,m));
  }
  function summarize(p){
    const lo=data.low,hi=data.high,[pl,ph]=plantBand();
    const fz=p.zones[p.focus||0],rz=Number.isInteger(p.room)?p.zones[p.room]:null;
    const focus=Object.assign(zoneStats(p,fz,lo,hi),ventShade(p,fz));
    const room=rz?zoneStats(p,rz,...(rz.band||[lo,hi])):null;
    const all=k=>r2(total(p.zones.map(z=>total(series(p,z[k]).filter(num)))));
    const values={};
    if(focus.valid_hours)Object.assign(values,{focus_zone_peak_c:focus.peak_c,focus_zone_minimum_c:focus.minimum_c,
      focus_zone_hours_above_limit:focus.hours_above_limit,focus_zone_hours_below_limit:focus.hours_below_limit,
      focus_zone_degree_hours_above_limit:focus.degree_hours_above_limit,focus_zone_degree_hours_below_limit:focus.degree_hours_below_limit,
      focus_zone_plant_band_hours:focus.plant_band_hours});
    values.sensible_heating_kwh=all('heat');values.sensible_cooling_kwh=all('cool');
    if(room)Object.assign(values,{room_hours_outside_limits:room.hours_outside_limits,
      room_degree_hours_outside_limits:r2(total(series(p,rz.temp).filter(num).map(v=>Math.max(room.limits_c[0]-v,v-room.limits_c[1],0)))),
      room_heating_kwh:room.heating_kwh??0,room_cooling_kwh:room.cooling_kwh??0});
    return {period:p.name,hours:p.dates.length,plant_band_c:[pl,ph],focus_zone:focus,room_zone:room,values,
      monthly:monthlyStats(p,fz,lo,hi,rz||fz)};
  }
  function summaryJson(){
    return JSON.stringify({schema:'greenhouse-lab-summary/1',report:'Greenhouse Lab - Performance Report',
      limits_c:[data.low,data.high],plant_band_c:plantBand(),periods:data.periods.map(summarize)},null,2)+'\n';
  }
  $('json').onclick=()=>saveFile('Greenhouse-summary.json',summaryJson(),'application/json;charset=utf-8');
  // summarize() walks every zone x 8760 h and depends only on the period (limits and
  // plant band are fixed in `data`), so compute it once per weather period.
  const summaries=new Map();
  function cachedSummary(p){let s=summaries.get(p);if(!s){s=summarize(p);summaries.set(p,s)}return s}
  function extremes(p,z){
    const T=series(p,z.temp);let pk=-1,mn=-1;
    T.forEach((t,i)=>{if(!num(t))return;if(pk<0||t>T[pk])pk=i;if(mn<0||t<T[mn])mn=i});
    return {pk,mn};
  }
  // ---- Executive summary -----------------------------------------------------------------------
  function renderGlance(){
    const p=period(),s=cachedSummary(p),f=s.focus_zone,z=p.zones[p.focus||0],body=$('glanceBody');
    const [pl,ph]=s.plant_band_c,[lo,hi]=f.limits_c,H=f.valid_hours,N=s.hours,r=s.room_zone;
    body.textContent='';
    $('glanceScope').textContent=tr('Weather period · ','دورهٔ شبیه‌سازی · ')+p.name+' · '+nf(N)+' h';
    $('reportMeta').textContent=[p.name,z.name,nf(N)+' h',tr('limits ','حدود دما ')+iso(lo+'–'+hi+' °C'),tr('plant band ','بازهٔ گیاه ')+iso(pl+'–'+ph+' °C')].join(' · ');
    function card(o){
      const a=part(body,'article','','kpi'+(o.tone?' '+o.tone:''));
      part(a,'h3',o.label);
      if(o.badge)part(a,'span',o.badge,'badge');
      part(part(a,'p','','v'),'bdi',o.value).dir='ltr';
      if(o.sub)part(a,'p',o.sub,'sub');
      if(num(o.meter)){const m=part(a,'meter','');m.min=0;m.max=1;m.value=o.meter;m.setAttribute('aria-label',o.label)}
      if(o.value2){part(part(a,'p','','v v2'),'bdi',o.value2).dir='ltr';part(a,'p',o.sub2,'sub')}
      if(o.action){const b=part(a,'button',o.action.text,'link');b.type='button';b.id=o.action.id;b.onclick=o.action.run}
      const dl=part(a,'dl','');
      part(dl,'dt',tr('What this means:','یعنی چه:'));part(dl,'dd',o.means);
      part(dl,'dt',tr('What to try:','چه چیزی را امتحان کنید:'));part(dl,'dd',o.tryIt);
    }
    const pct=H?Math.round(100*f.plant_band_hours/H):0;
    let verdict;
    if(!H){
      verdict=tr('No temperature readings for '+z.name+'.','برای '+iso(z.name)+' دمایی ثبت نشده است.');
    }else{
      const a=f.hours_above_limit,b=f.hours_below_limit,{pk,mn}=extremes(p,z);
      let risk;
      if(!a&&!b)risk=tr('No hours outside '+lo+'–'+hi+' °C.','هیچ ساعتی خارج از '+iso(lo+'–'+hi+' °C')+' نیست.');
      else if(a&&(!b||f.degree_hours_above_limit>=f.degree_hours_below_limit))
        risk=tr('Main risk: overheating — '+nf(a)+' h above '+hi+' °C (peak '+fmt(f.peak_c)+' °C on '+p.dates[pk]+').',
          'خطر اصلی: گرمای بیش از حد — '+iso(nf(a)+' h')+' بالای '+iso(hi+' °C')+' (بیشینه '+iso(fmt(f.peak_c)+' °C')+' در '+iso(p.dates[pk])+').');
      else risk=tr('Main risk: cold — '+nf(b)+' h below '+lo+' °C (minimum '+fmt(f.minimum_c)+' °C on '+p.dates[mn]+').',
          'خطر اصلی: سرما — '+iso(nf(b)+' h')+' زیر '+iso(lo+' °C')+' (کمینه '+iso(fmt(f.minimum_c)+' °C')+' در '+iso(p.dates[mn])+').');
      verdict=tr(z.name+' is in the plant band ('+pl+'–'+ph+' °C) for '+pct+'% of '+nf(H)+' h. ',
        iso(z.name)+' در '+iso(pct+'%')+' از '+iso(nf(H)+' h')+' در بازهٔ مناسب گیاه ('+iso(pl+'–'+ph+' °C')+') قرار دارد. ')+risk;
      if(r)verdict+=tr(' '+r.zone+' needs '+kwhText(r.heating_kwh??0)+' kWh heating and '+kwhText(r.cooling_kwh??0)+' kWh cooling.',
        ' اتاق '+iso(r.zone)+' به '+iso(kwhText(r.heating_kwh??0)+' kWh')+' گرمایش و '+iso(kwhText(r.cooling_kwh??0)+' kWh')+' سرمایش نیاز دارد.');
      card({label:tr('Hours in plant band '+pl+'–'+ph+' °C','ساعت در بازهٔ گیاه '+iso(pl+'–'+ph+' °C')),
        value:nf(f.plant_band_hours)+' h',sub:tr(pct+'% of '+nf(H)+' h',iso(pct+'%')+' از '+iso(nf(H)+' h')),meter:f.plant_band_hours/H,
        means:tr('Share of hours the air stays where the crop grows well.','سهم ساعت‌هایی که هوا در محدوده‌ای مناسب برای رشد گیاه می‌ماند.'),
        tryIt:pct<50?tr('Most hours are lost to heat or cold. Start with the larger of the two risk cards.','بیشتر ساعت‌ها به‌دلیل گرما یا سرما از دست می‌رود. از کارتِ خطرِ بزرگ‌تر شروع کنید.')
          :tr('Keep this run as the baseline and compare one change at a time.','این اجرا را مبنا نگه دارید و هر بار فقط یک تغییر را مقایسه کنید.')});
      card({label:tr('Hours above '+hi+' °C','ساعت بالای '+iso(hi+' °C')),tone:a?'hot':'',value:nf(a)+' h',
        sub:tr(fmt(f.degree_hours_above_limit)+' °C·h above',iso(fmt(f.degree_hours_above_limit)+' °C·h')+' بالاتر از حد'),
        means:tr('Hours above '+hi+' °C stress plants. °C·h also counts how far above.','ساعت‌های بالاتر از '+iso(hi+' °C')+' به گیاه فشار می‌آورند. درجه‌ساعت نشان می‌دهد دما چقدر از حد بالاتر رفته است.'),
        tryIt:a?tr('Test exterior shade (Thermal Mass and Shade) and a larger or all-year vent (Summer Window). Judge by °C·h, not hours alone.',
          'سایه‌بان بیرونی (Thermal Mass and Shade) و بازشوی بزرگ‌تر یا فعال در تمام سال (Summer Window) را امتحان کنید. نتیجه را با درجه‌ساعت بسنجید، نه فقط با تعداد ساعت.')
          :tr('No hours above this limit.','هیچ ساعتی بالاتر از این حد نیست.')});
      card({label:tr('Hours below '+lo+' °C','ساعت زیر '+iso(lo+' °C')),tone:b?'cold':'',value:nf(b)+' h',
        sub:tr(fmt(f.degree_hours_below_limit)+' °C·h below',iso(fmt(f.degree_hours_below_limit)+' °C·h')+' پایین‌تر از حد'),
        means:tr('Hours below '+lo+' °C risk chilling or frost damage.','ساعت‌های زیر '+iso(lo+' °C')+' خطر سرمازدگی یا یخ‌زدگی دارند.'),
        tryIt:b?tr('Add thermal mass, cut night losses (glazing, infiltration), and check the vent closes on cold nights.',
          'جرم حرارتی اضافه کنید، تلفات شبانه (شیشه و نفوذ هوا) را کم کنید و بررسی کنید بازشو در شب‌های سرد بسته می‌شود.')
          :tr('No hours below this limit.','هیچ ساعتی پایین‌تر از این حد نیست.')});
      card({label:tr('Peak and minimum','بیشینه و کمینه'),value:fmt(f.peak_c)+' / '+fmt(f.minimum_c)+' °C',
        sub:tr('Peak '+p.dates[pk]+' · minimum '+p.dates[mn],'بیشینه '+iso(p.dates[pk])+' · کمینه '+iso(p.dates[mn])),
        action:{id:'peakJump',text:tr('Inspect peak hour','بررسی ساعت اوج'),run:()=>jumpToHour(pk,p.focus||0)},
        means:tr('Extremes of hourly mean air; brief peaks inside an hour can be higher.','مقادیر حدی میانگین ساعتیِ هوا؛ اوج‌های کوتاه درون یک ساعت می‌تواند بالاتر باشد.'),
        tryIt:tr('Inspect the peak hour below to see vent, shade and window gain at that moment.','ساعت اوج را در راهنمای معمار ببینید تا وضعیت بازشو، سایه‌بان و گرمای ورودی پنجره‌ها را در همان لحظه بدانید.')});
    }
    if(r)card({label:tr(r.zone+': heating · cooling',iso(r.zone)+': گرمایش · سرمایش'),
      value:kwhText(r.heating_kwh??0)+' · '+kwhText(r.cooling_kwh??0)+' kWh',
      sub:r.valid_hours?tr(nf(r.hours_outside_limits)+' h outside '+r.limits_c.join('–')+' °C',iso(nf(r.hours_outside_limits)+' h')+' خارج از '+iso(r.limits_c.join('–')+' °C')):'',
      means:tr("Sensible energy the room's ideal heating and cooling must add or remove. Not electricity.",'انرژی محسوسی که گرمایش و سرمایش ایده‌آل اتاق باید اضافه یا کم کند. مصرف برق نیست.'),
      tryIt:tr('Compare with a run without the sunspace changes (Compare runs) to see the net effect.','برای دیدن اثر خالص، با اجرایی بدون تغییرهای فضای آفتابی مقایسه کنید (بخش مقایسهٔ اجرا).')});
    else card({label:tr('All zones: sensible heating · cooling','همهٔ زون‌ها: گرمایش · سرمایش محسوس'),
      value:kwhText(s.values.sensible_heating_kwh)+' · '+kwhText(s.values.sensible_cooling_kwh)+' kWh',
      sub:tr('Sum over '+p.zones.length+' zones',' مجموع '+iso(p.zones.length)+' زون'),
      means:tr('Sensible energy the ideal heating and cooling must add or remove in every zone. Not electricity.','انرژی محسوسی که گرمایش و سرمایش ایده‌آل در همهٔ زون‌ها باید اضافه یا کم کند. مصرف برق نیست.'),
      tryIt:tr('Compare with a run of the base model (Compare runs), changing one thing at a time.','با اجرای مدل پایه مقایسه کنید (بخش مقایسهٔ اجرا) و هر بار فقط یک چیز را تغییر دهید.')});
    if(H&&(f.vent_hours>0||f.shade_down_hours!==undefined)){
      const rows=[];
      if(f.vent_hours>0||f.shade_down_hours===undefined)rows.push([nf(f.vent_hours)+' h',tr('vent open · '+Math.round(100*f.vent_hours/N)+'% of hours',iso(Math.round(100*f.vent_hours/N)+'%')+' از ساعت‌ها بازشو باز است')]);
      if(f.shade_down_hours!==undefined)rows.push([nf(f.shade_down_hours)+' h',tr('shade down · mean on '+Math.round(100*f.shade_on_mean)+'%','سایه‌بان پایین · میانگین روشن '+iso(Math.round(100*f.shade_on_mean)+'%'))]);
      const c=z.control||{};
      card({label:tr('Ventilation and shade','تهویه و سایه‌بان'),badge:c.autoShade||c.ventGuard?tr('Automatic (EMS)','خودکار (EMS)'):'',
        value:rows[0][0],sub:rows[0][1],value2:rows[1]?.[0],sub2:rows[1]?.[1],
        means:tr('How often the openings and shade acted over the period.','بازشوها و سایه‌بان در طول دوره چند ساعت عمل کرده‌اند.'),
        tryIt:tr('Check the monthly table: vent and shade hours should fall in the warm months.','جدول ماهانه را ببینید: ساعت‌های بازشو و سایه‌بان باید در ماه‌های گرم باشد.')});
    }
    // Keep each number with its unit on one line.
    $('verdict').textContent=verdict.replace(/(\d) (°C|h|kWh)(?!\w)/g,'$1\u00a0$2');
  }
  // Select the peak hour in the chart and design review.
  function jumpToHour(index,zoneIndex){
    $('month').selectedIndex=0;
    if(+$('zone').value!==zoneIndex){$('zone').value=String(zoneIndex);[$('low').value,$('high').value]=band(zoneIndex)}
    chosen=index;zoomed=false;render();
    if(typeof window!=='undefined'){$('chart').focus?.();$('chart').scrollIntoView?.({block:'center'})}
  }
  const limits=new Map();
  function limitKey(index){return $('env').value+'/'+index}
  function band(index){return limits.get(limitKey(index))||period().zones[index].band||[data.low,data.high]}
  function chooseZone(index){
    $('zone').value=String(index);
    [$('low').value,$('high').value]=band(index);
    chosen=null;zoomed=false;render();
  }
  function rank(p,ids){
    const target=$('ranking');target.textContent='';
    $('overview').hidden=p.zones.length<2;
    if($('overview').hidden)return;
    const entries=p.zones.map((zone,index)=>{
      const [a,b]=band(index);let hot=0,cold=0,worst=0,count=0;
      for(const i of ids){const t=zone.temp?.[i];if(!num(t))continue;
        count++;if(t>b)hot++;if(t<a)cold++;worst=Math.max(worst,t-b,a-t);}
      return {index,zone,a,b,hot,cold,worst,count};
    });
    entries.sort((a,b)=>b.worst-a.worst||(b.hot+b.cold)-(a.hot+a.cold));
    for(const {index,zone,a,b,hot,cold,count} of entries){
      const btn=document.createElement('button');
      btn.textContent=zone.name+' · '+a+'–'+b+' °C · '+(count?
        tr('above ','بالا ')+hot+' / '+tr('below ','پایین ')+cold+' · '+count+'/'+ids.length+' h':tr('No data','بدون داده'));
      btn.dataset.alert=String(hot+cold>0);btn.setAttribute('aria-current',String(index===+$('zone').value));
      btn.onclick=()=>chooseZone(index);target.append(btn);
    }
  }
  function populate(){
    const p=period();select('zone',p.zones.map(z=>z.name));
    select('month',[tr('All months','همهٔ ماه‌ها'),...new Set(p.dates.map(x=>x.slice(0,2)))]);
    select('loadZone',p.zones.map(z=>z.name));$('loadZone').value=String(preferredLoad(p));
    chooseZone(p.focus||0);
  }
  // ---- Design review ------------------------------------------------------------------------------
  function diagnose(z,i,t,lo,hi,out){
    const c=z.control||{},v=k=>Array.isArray(z[k])?z[k][i]:null;
    const outside=num(v('local'))?v('local'):out,limit=t>hi?hi:lo;
    const hot=t>hi,cold=t<lo,mode=hot?'hot':cold?'cold':'ok';
    $('guide').dataset.state=mode;
    const title=$('diagnosis');title.textContent='';
    part(title,'bdi',z.name||'');part(title,'bdi',period().dates[i]);
    part(title,'strong',t.toFixed(2)+' °C');
    if(hot||cold){
      const diff=part(title,'span','');part(diff,'bdi',Math.abs(t-limit).toFixed(2)+' °C');
      diff.append(tr(hot?' above limit':' below limit',hot?' بالاتر از حد':' پایین‌تر از حد'));
    }else part(title,'span',tr('Within selected limits','در محدودهٔ انتخابی'));
    const readings=$('readings'),advice=$('advice');readings.textContent='';advice.textContent='';
    function metric(en,ir,x,unit,digits=1){
      if(!num(x))return;
      const el=document.createElement('span'),value=document.createElement('bdi');value.dir='ltr';
      value.textContent=x.toFixed(digits)+' '+unit;el.append(tr(en,ir)+' ',value);readings.append(el);
    }
    metric('Outdoor','بیرون',outside,'°C');metric('Window heat gain','گرمای ورودی پنجره‌ها',v('gain'),'W',0);
    metric('Ventilation','تهویه',v('vent'),'m³/s',3);metric('Mixing','اختلاط',v('mix'),'m³/s',3);
    metric('Local wind','باد محلی',v('wind'),'m/s');metric('Opening schedule','برنامهٔ بازشو',v('allowed'),'');
    metric('Shade schedule','برنامهٔ سایه‌بان',v('screen'),'');metric('Shade on fraction','کسر روشن بودن سایه‌بان',v('shadeOn'),'',2);
    metric('Heating','گرمایش',v('heat'),'kWh',3);metric('Cooling','سرمایش',v('cool'),'kWh',3);
    if(c.season){metric('Free area','سطح آزاد',c.area,'m²',3);metric('Window threshold','آستانهٔ بازشو',c.threshold,'°C');
      metric('Required difference','اختلاف لازم',c.delta,'°C',2);}
    function note(why,path,test){
      const box=document.createElement('article'),label=document.createElement('bdi');label.textContent=path;
      box.append(why,label,test);advice.append(box);
    }
    const ac=v('csp'),ht=v('hsp'),set=hot?ac:cold?ht:null;
    if(num(ac)&&num(ht)&&ac>ht && (hot||cold||v('cool')>0||v('heat')>0)){
      const actual=num(set)?set:v('cool')>0?ac:ht;
      note(tr('Thermostat target at this hour','دمای تنظیمی این ساعت')+' '+fmt(actual)+' °C',
        'Thermal Zones → Thermostat → Schedules',
        tr('Compare the target and active load before changing comfort limits. A flat trace near a target is expected.',
        'بار همان ساعت را با نقطهٔ تنظیم مقایسه کنید. صاف شدن نمودار نزدیک دمای تنظیمی طبیعی است.'));
    }
    if((hot||cold) && v('mix')>0){
      note(tr('Air exchange between zones is active. Check which zone is warmer.','اختلاط فعال است. مشخص کنید کدام زون گرم‌تر است.'),
        'ZoneMixing / ZoneCrossMixing → Schedule & Design Flow Rate',
        tr('Compare source and receiving temperatures. Flow alone does not establish the direction of heat transfer.',
        'دمای مبدأ و مقصد را مقایسه کنید. دبی به‌تنهایی جهت انتقال گرما را مشخص نمی‌کند.'));
    }
    if((hot||cold) && (c.network||c.windows>1||c.flows>0||(!c.season&&v('vent')>0))){
      note(c.network?tr('AirflowNetwork is present in this model.','در این مدل شبکهٔ جریان هوا وجود دارد.'):
        tr('Review zone ventilation objects. ','اشیای تهویهٔ زون را بررسی کنید. ')+(c.equipment||[]).join(' · '),
        c.network?'AirflowNetwork → Openings & controls':'Thermal Zones → ZoneVentilation',
        tr('Zone totals cannot identify an individual opening. Check schedules and flow controls separately.',
        'از مجموع دبی زون نمی‌توان وضعیت هر بازشو را تعیین کرد. کنترل و برنامهٔ هر مسیر را جداگانه بررسی کنید.'));
    }
    if(!cold && c.season){
      let path='Summer Window → ',why,test;
      if(v('allowed')===0){
        why=tr('The window schedule is off for this hour.','در این ساعت برنامهٔ پنجره خاموش است.');
        path+='Season: Start / End (MM-DD) + Hours: Daily start / end';
        test=tr('If outside is cooler, check the date and daily hours, or set Season: Mode to all_year. Check for overlap with winter mixing.',
          'اگر بیرون خنک‌تر است، تاریخ و ساعت‌های روزانه را بررسی کنید یا Season: Mode را روی all_year بگذارید. هم‌پوشانی با اختلاط زمستانی را هم کنترل کنید.');
      }else if(v('vent')>0){
        why=tr('Air is already moving through the zone.','تهویهٔ زون در این ساعت فعال است.');
        path+='Opening: Free area fraction';
        test=tr('Verify the actual clear opening. Compare shading before increasing area. Never exceed the physical opening.',
          'مساحت آزاد واقعی را کنترل کنید. پیش از بزرگ کردن بازشو، سایه‌بان را مقایسه کنید. از مساحت واقعی پنجره فراتر نروید.');
      }else if(num(c.threshold)&&t<c.threshold){
        why=tr('The hourly mean is below the opening threshold.','میانگین این ساعت زیر آستانهٔ بازشو است.');
        path+='Control: Open above greenhouse air (°C)';
        test=tr('Check shorter intervals and outdoor conditions before lowering the threshold.','پیش از کاهش آستانه، گام‌های کوتاه‌تر و دمای بیرون را بررسی کنید.');
      }else if(num(outside)&&num(c.delta)&&t-outside<c.delta){
        why=tr('Indoor minus outdoor is below the required difference of ','اختلاف دمای داخل و بیرون کمتر از حد تعیین‌شده است، یعنی ')+c.delta+' °C';
        path+='Control: Indoor warmer than outdoor by (°C)';
        test=tr('If outside is warmer, keep the opening closed and reduce solar gains. Check subhourly values first.',
        'اگر بیرون گرم‌تر است، پنجره را بسته نگه دارید و ورود تابش را کم کنید. ابتدا مقادیر زیرساعتی را ببینید.');
      }else if(num(v('wind'))&&num(c.wind)&&v('wind')>c.wind){
        why=tr('Wind exceeds the configured limit.','باد از حد تنظیم‌شده بیشتر است.');path+='Control: Close above wind speed (m/s)';
        test=tr('Check exposure and equipment ratings. Keep the safety limit.','موقعیت بازشو و مشخصات سازنده را بررسی کنید. حد ایمنی را حفظ کنید.');
      }else{
        why=tr('Check the opening threshold and schedule.','آستانه و برنامهٔ بازشو را بررسی کنید.');path+='Control: Open above greenhouse air (°C)';
        test=tr('Compare shorter time steps against the opening temperature, wind and temperature difference.',
        'دما، باد و اختلاف دما را در گام‌های کوتاه‌تر با شرط‌های بازشو مقایسه کنید.');
      }
      note(why,c.labWindow?'Measures → '+path:'ZoneVentilation:WindandStackOpenArea → '+(c.equipment||[]).join(' · ')+' → '+c.season,test);
    }
    if(!cold && v('gain')>0){
      const off=v('screen')===0,on=v('screen')>0;
      note(tr('Glazing contributes heat. ','پنجره‌ها در این ساعت گرما وارد می‌کنند. ')+(off?tr('Shade schedule is off.','برنامهٔ سایه‌بان خاموش است.'):on?tr('Shade is scheduled.','برنامهٔ سایه‌بان فعال است.'):'')+
        (c.autoShade?tr(' Automatic shade (EMS) is installed.',' سایه‌بان خودکار (EMS) نصب شده است.'):''),
        c.labShade?'Measures → Thermal Mass and Shade → '+(c.autoShade?'Automatic shade: Always close above (°C)':off?'Shade: Season start / end + Shade: Daily start / end hour':'Shade: Solar transmittance'):
          'Sub Surfaces → Shading Controls'+(c.blinds?.length?' → '+c.blinds.join(' · '):''),
        tr('Test the dates or a verified fabric. Compare winter heat and daylight as well.',
        'تاریخ‌ها یا پارچه‌ای با مشخصات معتبر را مقایسه کنید. گرمایش زمستانی و نور روز را هم بسنجید.'));
    }
    if(cold&&num(outside)&&outside<t)note(tr('Outdoor air is colder than the zone.','هوای بیرون از زون سردتر است.'),
      'Constructions → Glazing / Space Types → Infiltration',
      tr('Compare added storage only after checking glazing and ventilation losses.','اول تلفات شیشه و تهویه را بررسی کنید، بعد جرم حرارتی بیشتر را مقایسه کنید.'));
    if(!advice.childElementCount && (hot||cold))note(tr('No single cause is established.','علت مشخصی از داده‌های موجود به دست نمی‌آید.'),
      'Output Variables → Zone Mean Air Temperature',
      tr('Inspect schedules and subhourly loads before changing the model.','پیش از تغییر مدل، برنامه‌ها و بارهای زیرساعتی را بررسی کنید.'));
    if(!advice.childElementCount)advice.textContent=tr('No limit exceeded at this hour.','در این ساعت دما از حدود تعیین‌شده عبور نکرده است.');
  }
  function preferredLoad(p){
    if(Number.isInteger(p.room)&&p.zones[p.room])return p.room;
    const active=p.zones.map(z=>[z.heat,z.cool].some(a=>a?.some(v=>num(v)&&v>0)));
    return active.filter(Boolean).length===1?active.indexOf(true):p.focus||0;
  }
  function renderLoads(p,ids,sum){
    const z=p.zones[+$('loadZone').value],tempZone=p.zones[+$('zone').value];
    const scope=$('loadScope'),rows=$('loadRows'),msg=$('loadMessage'),scale=$('loadScale');
    rows.textContent='';scale.textContent='';msg.textContent='';
    scope.textContent=tr('Temperature · ','دما · ');part(scope,'bdi',tempZone.name);
    scope.append(tr('  /  Loads · ','  /  بار · '));part(scope,'bdi',z.name);
    scope.append('  /  ');part(scope,'bdi',p.dates[ids[0]]+' → '+p.dates[ids[ids.length-1]]+' · '+ids.length+' h');
    if(zoomed)scope.append(tr(' · Chart zoom does not filter totals.',' · بزرگ‌نمایی نمودار جمع بار را تغییر نمی‌دهد.'));
    const energy=v=>!num(v)?'—':v>0&&v<.005?'<0.01':v.toFixed(2);
    const totals=list=>[sum(z.heat,list),sum(z.cool,list)],values=totals(ids);
    ['loadHeat','loadCool'].forEach((id,j)=>$(id).textContent=energy(values[j])+(num(values[j])?' kWh':''));
    if(![z.heat,z.cool].some(a=>ids.some(i=>num(a?.[i])))){
      msg.textContent=tr('No load readings for this zone and period. Request hourly Zone Air System Sensible Heating Energy and Cooling Energy in OpenStudio.','برای این زون و بازه بار ثبت نشده است. در OpenStudio خروجی‌های ساعتی گرمایش و سرمایش محسوس زون را فعال کنید.');
      return;
    }
    if(values.every(v=>v===0)){
      msg.textContent=tr('Both recorded loads are zero for this range. Check the HVAC assignment or select a conditioned load zone.','هر دو بار ثبت‌شده در این بازه صفرند. اتصال سیستم به زون را بررسی کنید یا زون دارای گرمایش و سرمایش را برای بار انتخاب کنید.');
      return;
    }
    if(!values.every(num))msg.textContent=tr('Incomplete series. A dash replaces any total with missing hours.','داده‌ها کامل نیستند. هر جمعی که یک یا چند ساعت آن ثبت نشده با خط تیره نمایش داده می‌شود.');
    const dates=ids.map(i=>p.dates[i]),monthly=dates.some(s=>s.slice(0,2)!==dates[0].slice(0,2));
    const daily=!monthly&&dates.some(s=>s.slice(0,5)!==dates[0].slice(0,5)),groups=new Map();
    ids.forEach((i,j)=>{
      const key=monthly?dates[j].slice(0,2):daily?dates[j].slice(0,5):dates[j].slice(6,11);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(i);
    });
    const series=Array.from(groups,([key,list])=>[key,totals(list)]);
    const top=series.reduce((mx,[,pair])=>Math.max(mx,...pair.filter(num)),0);
    scale.textContent=(monthly?tr('By month (MM)','ماهانه (ماه)'):daily?tr('By day (MM-DD)','روزانه (ماه و روز)'):tr('By hour','ساعتی'))+
      tr(' · shared scale · available hours only',' · مقیاس مشترک · فقط ساعت‌های بازه')+'  ';
    part(scale,'bdi',top?'0 – '+energy(top)+' kWh':'kWh');
    for(const [key,pair] of series){
      const row=part(rows,'div','','pair');part(row,'bdi',key);
      pair.forEach((v,j)=>{
        const cell=part(row,'span','',j?'cool':'heat'),name=j?tr('Cooling','سرمایش'):tr('Heating','گرمایش');
        cell.title=key+' · '+name+' · '+(num(v)?v.toFixed(4)+' kWh':'—');
        if(num(v)&&top){
          const bar=part(cell,'meter','',j?'cool':'heat');bar.max=top;bar.value=v;
          bar.setAttribute('aria-label',name+' '+key+' (kWh)');
        }
        const label=part(cell,'bdi',energy(v));label.setAttribute('aria-label',cell.title);
      });
    }
  }
  function appearance(dark){
    document.documentElement.dataset.theme=dark?'dark':'light';
    $('theme').textContent=dark?'☀':'◐';
    $('theme').title=dark?tr('Light mode','حالت روشن'):tr('Dark mode','حالت تاریک');
    $('theme').setAttribute('aria-label',$('theme').title);
  }
  const dark=()=>document.documentElement.dataset?.theme==='dark';
  // Canvas colours come from the CSS variables in a browser; the literals are the mock/fallback.
  function palette(){
    const d=dark(),c=d?{ink:'#fafafa',muted:'#a3a3a3',line:'#2a2a2a',accent:'#79d7aa',heat:'#f07a6f',cool:'#72aaf5','heat-soft':'#a04d44','cool-soft':'#4a6fa8',outdoor:'#9e9e9e',band:'rgba(121,215,170,.10)',paper:'#0a0a0a'}
      :{ink:'#171717',muted:'#5c5c5c',line:'#e5e5e5',accent:'#176849',heat:'#c0362a',cool:'#1f66c7','heat-soft':'#d9685c','cool-soft':'#5f8fd8',outdoor:'#8a8a8a',band:'rgba(23,104,73,.09)',paper:'#ffffff'};
    if(typeof window!=='undefined'&&typeof getComputedStyle==='function'){
      const cs=getComputedStyle(document.documentElement);
      for(const k of Object.keys(c)){const v=cs.getPropertyValue('--'+k).trim();if(v)c[k]=v}
    }
    return c;
  }
  function prepCanvas(canvas,fallback){
    const ctx=canvas.getContext('2d'),w=Math.max(200,canvas.clientWidth),h=canvas.clientHeight||fallback;
    const ratio=typeof window==='undefined'?1:Math.min(2,window.devicePixelRatio||1);
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);ctx.scale(ratio,ratio);
    return {ctx,w,h};
  }
  if(typeof window!=='undefined'){
    let saved;try{saved=localStorage.getItem('gl-theme')}catch{}
    appearance(saved?saved==='dark':!!window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    $('theme').onclick=()=>{appearance(!dark());try{localStorage.setItem('gl-theme',dark()?'dark':'light')}catch{}render()};
    let pending;window.addEventListener('resize',()=>{clearTimeout(pending);pending=setTimeout(render,100)});
    // Print in light colours: redraw the canvases before the dialog, restore afterwards.
    let restore=false;
    window.addEventListener('beforeprint',()=>{if(dark()){restore=true;document.documentElement.dataset.theme='light';render()}});
    window.addEventListener('afterprint',()=>{if(restore){restore=false;document.documentElement.dataset.theme='dark';render()}});
  }
  // ---- Monthly breakdown --------------------------------------------------------------------------
  function monthContext(){
    const p=period(),z=p.zones[+$('zone').value];
    return {p,z,lz:p.zones[+$('loadZone').value]||z,lo:$('low').valueAsNumber,hi:$('high').valueAsNumber};
  }
  function binCounts(p,z,lo,hi,ids){
    const [pl,ph]=plantBand(),T=series(p,z.temp),c=[0,0,0,0,0];let n=0;
    for(const i of ids){const t=T[i];if(!num(t))continue;n++;c[t<lo?0:t>hi?4:t<pl?1:t>ph?3:2]++}
    return {c,n};
  }
  function renderMonthly(){
    const {p,z,lz,lo,hi}=monthContext(),rows=monthlyStats(p,z,lo,hi,lz),groups=monthGroups(p);
    const sel=$('month').selectedIndex?$('month').options[$('month').selectedIndex].text:null;
    const all=hourStats(p,z,lz,lo,hi,p.dates.map((_,i)=>i),tr('Total','جمع')),[pl,ph]=plantBand();
    $('monthly').hidden=false;
    const scope=$('monthScope');scope.textContent=tr('Zone · ','زون · ');part(scope,'bdi',z.name);
    scope.append(tr('  /  Limits · ','  /  حدود · '));part(scope,'bdi',lo+'–'+hi+' °C');
    scope.append(tr('  /  Plant band · ','  /  بازهٔ گیاه · '));part(scope,'bdi',pl+'–'+ph+' °C');
    scope.append(tr('  /  Loads of · ','  /  بار زون · '));part(scope,'bdi',lz.name);
    // Stacked share-of-hours bars.
    const bins=rows.map(r=>binCounts(p,z,lo,hi,groups.get(r.month))),C=palette(),legend=$('monthLegend');
    const names=[tr('Below lower limit','زیر حد پایین'),tr('Lower limit to plant band','حد پایین تا بازهٔ گیاه'),tr('Plant band','بازهٔ گیاه'),tr('Plant band to upper limit','بازهٔ گیاه تا حد بالا'),tr('Above upper limit','بالای حد بالا')];
    legend.textContent='';names.forEach((n,j)=>part(legend,'span',n,'key b'+j));
    const canvas=$('monthChart'),{ctx,w,h}=prepCanvas(canvas,230);
    const left=40,right=w-8,top=10,base=h-26,slot=(right-left)/Math.max(1,rows.length),bw=Math.min(slot*.7,60);
    ctx.clearRect(0,0,w,h);ctx.font='12px Geist, Segoe UI, sans-serif';ctx.direction='ltr';
    for(let k=0;k<=4;k++){
      const y=base-(base-top)*k/4;ctx.fillStyle=C.line;ctx.fillRect(left,y,right-left,1);
      ctx.fillStyle=C.muted;ctx.textAlign='right';ctx.fillText(k*25+'%',left-6,y+4);
    }
    const fills=[C.cool,C['cool-soft'],C.accent,C['heat-soft'],C.heat],alpha=[1,1,1,1,1];
    rows.forEach((r,j)=>{
      const x=left+slot*j+(slot-bw)/2;let y=base;
      bins[j].c.forEach((count,b)=>{
        if(!count)return;const hh=(base-top)*count/bins[j].n;y-=hh;
        ctx.globalAlpha=alpha[b];ctx.fillStyle=fills[b];ctx.fillRect(x,y,bw,hh);
      });
      ctx.globalAlpha=1;ctx.fillStyle=r.month===sel?C.ink:C.muted;ctx.textAlign='center';ctx.fillText(r.month,x+bw/2,h-8);
    });
    ctx.globalAlpha=1;
    canvas.setAttribute('aria-label',tr('Share of hours per month by temperature range for '+z.name+'. Plant band share over the period: '+
      (all.hours_above_limit===null?'no data':Math.round(100*all.plant_band_hours/Math.max(1,all.valid_hours))+'%')+'.',
      'سهم ساعت‌ها در هر ماه بر پایهٔ بازهٔ دما برای '+z.name+'. سهم بازهٔ گیاه در کل دوره: '+
      (all.hours_above_limit===null?'بدون داده':Math.round(100*all.plant_band_hours/Math.max(1,all.valid_hours))+'٪')+'.'));
    // Table.
    const hasVent=rows.some(r=>r.vent_hours!==undefined),hasShade=rows.some(r=>r.shade_down_hours!==undefined);
    const heads=[['Month','ماه'],['Hours','ساعت'],['Hours above limit','ساعت بالای حد'],['Hours below limit','ساعت زیر حد'],['°C·h above','درجه‌ساعت بالای حد'],['°C·h below','درجه‌ساعت زیر حد'],
      ['Plant band h (%)','ساعت در بازهٔ گیاه (٪)'],['Min °C','کمینه '+iso('°C')],['Mean °C','میانگین '+iso('°C')],['Max °C','بیشینه '+iso('°C')]];
    if(hasVent)heads.push(['Vent open h','ساعت باز بودن دریچه']);if(hasShade)heads.push(['Shade down h','ساعت سایه‌بان پایین']);
    heads.push(['Heating kWh','گرمایش '+iso('kWh')],['Cooling kWh','سرمایش '+iso('kWh')]);
    const head=$('monthHead');head.textContent='';const hr=part(head,'tr','');
    heads.forEach(([en,ir],j)=>{const th=part(hr,'th',tr(en,ir));th.setAttribute('scope','col')});
    const n0=v=>num(v)?nf(v):'—',n1=v=>fmt(v);
    function fill(parent,r,label,isHead){
      const row=part(parent,'tr','');
      const first=part(row,'th',label);first.setAttribute('scope','row');
      const cell=text=>{part(part(row,'td',''),'bdi',text)};
      cell(n0(r.hours));cell(n0(r.hours_above_limit));cell(n0(r.hours_below_limit));cell(n1(r.degree_hours_above_limit));cell(n1(r.degree_hours_below_limit));
      cell(num(r.plant_band_hours)?nf(r.plant_band_hours)+' ('+Math.round(100*r.plant_band_hours/Math.max(1,r.valid_hours))+'%)':'—');
      cell(n1(r.minimum_c));cell(n1(r.mean_c));cell(n1(r.peak_c));
      if(hasVent)cell(n0(r.vent_hours));if(hasShade)cell(n0(r.shade_down_hours));
      cell(kwhText(r.heating_kwh));cell(kwhText(r.cooling_kwh));
      return row;
    }
    const body=$('monthRows'),foot=$('monthFoot');body.textContent='';foot.textContent='';
    for(const r of rows){const row=fill(body,r,r.month+' · '+monthName(r.month));if(r.month===sel)row.setAttribute('aria-current','true')}
    fill(foot,all,tr('Total','جمع'));
  }
  $('monthCsv').onclick=()=>{
    const {p,z,lz,lo,hi}=monthContext(),rows=monthlyStats(p,z,lo,hi,lz);
    if(!rows.length||!(lo<hi))return;
    const keys=Object.keys(rows[0]),text=[keys.join(','),...rows.map(r=>keys.map(k=>r[k]===null||r[k]===undefined?'':r[k]).join(','))].join('\r\n')+'\r\n';
    saveFile('Greenhouse-monthly-'+(1+Number($('env').value))+'.csv','﻿'+text,'text/csv;charset=utf-8');
  };
  // ---- Compare two runs ---------------------------------------------------------------------------
  function bad(en,ir){const e=new Error(tr(en,ir));e.en=en;e.fa=ir;return e}
  // Quoted fields, BOM, CRLF.
  function csvRows(text){
    const rows=[];let row=[],cell='',quoted=false;
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else quoted=false}else cell+=c}
      else if(c==='"'&&!cell)quoted=true;
      else if(c===','){row.push(cell);cell=''}
      else if(c==='\n'||c==='\r'){
        if(c==='\r'&&text[i+1]==='\n')i++;
        row.push(cell);cell='';if(row.length>1||row[0]!=='')rows.push(row);row=[];
        if(rows.length>9000)throw bad('The CSV has too many rows. Use one hourly run of at most 8,784 hours.','تعداد ردیف‌های CSV زیاد است. یک اجرای ساعتی با حداکثر ۸۷۸۴ ساعت بارگذاری کنید.');
      }else cell+=c;
    }
    if(quoted)throw bad('The CSV has an unclosed quote.','در CSV یک نقل‌قول بسته نشده است.');
    if(cell||row.length){row.push(cell);rows.push(row)}
    return rows;
  }
  const COLUMN=/^(.*):([^:[]+?)\s*\[([^\]]*)\]\s*(?:\(\s*hourly\s*\))?\s*$/i;
  const VAR_BY_NAME=new Map([...VARS,OUTSIDE].map(v=>[v.title.replace(/\s*\[.*$/,'').toLowerCase(),v.key]));
  function parseCsvRun(text){
    const rows=csvRows(text);
    if(rows.length<2||!/^(date\s*\/\s*time|timestamp)$/i.test(rows[0][0].trim()))
      throw bad('This CSV needs a Date/Time column first and one row per hour. Load the hourly CSV exported by a Greenhouse Lab report.','ستون اول CSV باید Date/Time باشد و هر ردیف یک ساعت را نشان دهد. CSV ساعتی خروجی گزارش Greenhouse Lab را بارگذاری کنید.');
    const heads=rows[0],zones=new Map(),cols=[];let outside=null;
    heads.forEach((h,index)=>{
      const m=COLUMN.exec(h.trim());if(!m)return;
      let key=VAR_BY_NAME.get(m[2].trim().toLowerCase());
      if(!key&&/^zone ventilation .*volume flow rate$/i.test(m[2].trim()))key='vent';
      if(!key)return;
      const unit=m[3].trim().toLowerCase(),arr=[],name=m[1].trim();
      if(key==='outside'){if(outside)return;outside=arr}
      else{
        const id=name.toUpperCase(),zone=zones.get(id)||{name};
        if(zone[key])return;zone[key]=arr;zones.set(id,zone);
      }
      const per=(key==='heat'||key==='cool')?(unit==='j'?3.6e6:unit==='wh'?1000:1):1;
      cols.push({index,arr,unit,per});
    });
    const list=[...zones.values()].filter(z=>z.temp);
    if(!list.length)throw bad('No Zone Mean Air Temperature column was found. Export it at hourly frequency.','ستون Zone Mean Air Temperature پیدا نشد. آن را با گام ساعتی خروجی بگیرید.');
    const leap=rows.some(r=>/^\s*(?:\d{4}[-/])?0?2[/-]29\s/.test(r[0]));
    const dates=[];let prev=0;
    rows.slice(1).forEach((cells,n)=>{
      if(cells.length!==heads.length)throw bad('Row '+(n+2)+' has '+cells.length+' fields but the header has '+heads.length+'.','ردیف '+(n+2)+' دارای '+cells.length+' ستون است، ولی سرایند '+heads.length+' ستون دارد.');
      const m=/^\s*(?:\d{4}[-/])?(\d{1,2})[-/](\d{1,2})[T ]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/.exec(cells[0]);
      if(!m)throw bad('Row '+(n+2)+': the time "'+cells[0].slice(0,30)+'" is not MM/DD HH:MM:SS.','ردیف '+(n+2)+': زمان «'+cells[0].slice(0,30)+'» به شکل MM/DD HH:MM:SS نیست.');
      // Interval end to the report's interval-start label (24:00 stays on the same day at 23:00).
      if(m[4]!=='00'||(m[5]&&m[5]!=='00'))
        throw bad('Row '+(n+2)+': the time '+cells[0].trim().slice(0,30)+' is not on the hour. Export the variables at hourly frequency.','ردیف '+(n+2)+': زمان '+cells[0].trim().slice(0,30)+' سر ساعت نیست. متغیرها را با گام ساعتی خروجی بگیرید.');
      const t=Date.UTC(leap?2000:2001,+m[1]-1,+m[2],+m[3])-3600000;
      // Hours must move forward in whole hours (a run may skip hours, or cross New Year).
      const wrap=dates.length&&dates[dates.length-1]==='12-31 23:00'&&/^01-01 00:00/.test(new Date(t).toISOString().slice(5,16).replace('T',' '));
      if(n&&!wrap&&!(t-prev>=3600000&&(t-prev)%3600000===0))
        throw bad('Row '+(n+2)+': the time is not at least one whole hour after the previous row (sub-hourly, repeated or out of order). Load one hourly run.','ردیف '+(n+2)+': زمان دست‌کم یک ساعت کامل پس از ردیف قبل نیست (زیرساعتی، تکراری یا نامرتب). یک اجرای ساعتی بارگذاری کنید.');
      prev=t;
      dates.push(new Date(t).toISOString().slice(5,16).replace('T',' '));
      for(const c of cols){
        let v=cells[c.index].trim();
        if(v===''){c.arr.push(null);continue}
        if(!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(v))throw bad('Row '+(n+2)+': "'+v.slice(0,20)+'" is not a number.','ردیف '+(n+2)+': «'+v.slice(0,20)+'» عدد نیست.');
        v=+v;c.arr.push(c.unit==='f'?(v-32)/1.8:v/c.per);
      }
    });
    if(!dates.length)throw bad('The CSV has no hourly rows.','CSV ردیف ساعتی ندارد.');
    // Focus and room zones follow this report's names, so the same rooms are compared.
    const A=period(),byName=nm=>list.findIndex(z=>z.name.trim().toLowerCase()===String(nm||'').trim().toLowerCase());
    const fz=A.zones[A.focus||0],rz=Number.isInteger(A.room)?A.zones[A.room]:null;
    const focus=byName(fz.name);
    if(focus<0)throw bad('The CSV has no zone named '+fz.name+' (it has '+list.map(z=>z.name).join(', ')+'). Compare runs of the same model, or switch this report to a zone both runs share.',
      'در CSV زونی به نام '+fz.name+' نیست (زون‌های آن: '+list.map(z=>z.name).join('، ')+'). دو اجرای یک مدل را مقایسه کنید.');
    let room=rz?byName(rz.name):-1;
    if(room>=0&&rz.band)list[room].band=rz.band;
    return {name:'CSV',dates,outside,zones:list,focus,room:room>=0?room:null};
  }
  // A summary JSON from another run is untrusted: check its shape before any field is used.
  function checkSummary(j){
    const fail=where=>{throw bad('The summary JSON is not in the expected shape ('+where+'). Load the file saved by "Download summary JSON".',
      'ساختار JSON خلاصه درست نیست ('+where+'). فایلی را بارگذاری کنید که دکمهٔ «دانلود JSON خلاصه» ذخیره کرده است.')};
    const pair=(a,where)=>{if(!(Array.isArray(a)&&a.length===2&&a.every(num)))fail(where)};
    const obj=(o,where)=>{if(!o||typeof o!=='object'||Array.isArray(o))fail(where)};
    const nums=(o,where)=>{for(const [k,v] of Object.entries(o))if(typeof v==='number'?!num(v):v!==null&&k!=='zone'&&k!=='month'&&k!=='limits_c')fail(where+'.'+k)};
    const zone=(z,where)=>{obj(z,where);if(typeof z.zone!=='string')fail(where+'.zone');pair(z.limits_c,where+'.limits_c');nums(z,where)};
    pair(j.limits_c,'limits_c');pair(j.plant_band_c,'plant_band_c');
    j.periods.forEach((s,i)=>{
      const at='periods['+i+']';obj(s,at);
      if(typeof s.period!=='string')fail(at+'.period');if(!num(s.hours))fail(at+'.hours');
      pair(s.plant_band_c,at+'.plant_band_c');zone(s.focus_zone,at+'.focus_zone');
      if(s.room_zone!==null&&s.room_zone!==undefined)zone(s.room_zone,at+'.room_zone');
      obj(s.values,at+'.values');nums(s.values,at+'.values');
      if(s.monthly!==undefined){
        if(!Array.isArray(s.monthly))fail(at+'.monthly');
        s.monthly.forEach((m,k)=>{obj(m,at+'.monthly['+k+']');if(typeof m.month!=='string')fail(at+'.monthly['+k+'].month');nums(m,at+'.monthly['+k+']')});
      }
    });
  }
  // The period of run B shown beside this report's period: same name, else same position, else the first.
  function pickPeriod(j){
    const name=period().name,idx=+$('env').value;
    const byName=j.periods.find(x=>x.period===name);
    const s=byName||j.periods[idx]||j.periods[0];
    Object.defineProperty(s,'source',{value:j,configurable:true});
    Object.defineProperty(s,'matched',{value:!!byName,configurable:true});
    return s;
  }
  function parseRun(text,fileName){
    text=String(text).replace(/^﻿/,'');
    if(!text.trim())throw bad('The file is empty.','فایل خالی است.');
    if(/^\s*[{[]/.test(text)||/\.json$/i.test(fileName||'')){
      let j;try{j=JSON.parse(text)}catch{throw bad('This is not valid JSON. Load the summary JSON exported by a Greenhouse Lab report.','این فایل JSON معتبر نیست. JSON خلاصه را که گزارش Greenhouse Lab خروجی داده است بارگذاری کنید.')}
      if(!j||typeof j.schema!=='string'||!j.schema.startsWith('greenhouse-lab-summary/')||!Array.isArray(j.periods)||!j.periods.length)
        throw bad('This JSON is not a Greenhouse Lab summary (schema greenhouse-lab-summary/…).','این JSON خلاصهٔ Greenhouse Lab نیست (طرح greenhouse-lab-summary/…).');
      checkSummary(j);
      return pickPeriod(j);
    }
    return summarize(parseCsvRun(text));
  }
  // Rows: [en, fa, a, b, direction (+1 higher is better, -1 lower is better), digits]
  function compareRows(A,B){
    const a=A.focus_zone,b=B.focus_zone,av=A.values||{},bv=B.values||{},rows=[];
    const add=(en,ir,x,y,dir,digits)=>rows.push({en,fa:ir,a:num(x)?x:null,b:num(y)?y:null,dir,digits});
    add('Hours in plant band','ساعت در بازهٔ گیاه',a.plant_band_hours,b.plant_band_hours,1,0);
    add('Hours above limit','ساعت بالای حد',a.hours_above_limit,b.hours_above_limit,-1,0);
    add('Hours below limit','ساعت زیر حد',a.hours_below_limit,b.hours_below_limit,-1,0);
    add('°C·h above limit','درجه‌ساعت بالای حد',a.degree_hours_above_limit,b.degree_hours_above_limit,-1,2);
    add('°C·h below limit','درجه‌ساعت زیر حد',a.degree_hours_below_limit,b.degree_hours_below_limit,-1,2);
    add('Peak °C','بیشینه °C',a.peak_c,b.peak_c,-1,2);
    add('Minimum °C','کمینه °C',a.minimum_c,b.minimum_c,1,2);
    add('Sensible heating kWh','گرمایش محسوس kWh',av.sensible_heating_kwh,bv.sensible_heating_kwh,-1,2);
    add('Sensible cooling kWh','سرمایش محسوس kWh',av.sensible_cooling_kwh,bv.sensible_cooling_kwh,-1,2);
    if(A.room_zone&&B.room_zone){
      add('Room hours outside limits','ساعت اتاق خارج از حد',A.room_zone.hours_outside_limits,B.room_zone.hours_outside_limits,-1,0);
      add('Room heating kWh','گرمایش اتاق kWh',av.room_heating_kwh,bv.room_heating_kwh,-1,2);
      add('Room cooling kWh','سرمایش اتاق kWh',av.room_cooling_kwh,bv.room_cooling_kwh,-1,2);
    }
    if(num(a.vent_hours)&&num(b.vent_hours))add('Vent open hours','ساعت باز بودن دریچه',a.vent_hours,b.vent_hours,0,0);
    if(num(a.shade_down_hours)&&num(b.shade_down_hours))add('Shade down hours','ساعت پایین بودن سایه‌بان',a.shade_down_hours,b.shade_down_hours,0,0);
    for(const r of rows){
      r.delta=r.a===null||r.b===null?null:r.b-r.a;
      // dir 0: neither direction is better (how often a vent or shade acted), so only say it changed.
      r.verdict=r.delta===null?'none':Math.abs(r.delta)<.005?'same':!r.dir?'changed':(r.dir>0?r.delta>0:r.delta<0)?'better':'worse';
    }
    return rows;
  }
  const VERDICT={better:['▲ Better','▲ بهتر'],worse:['▼ Worse','▼ بدتر'],same:['＝ Same','＝ بدون تغییر'],changed:['◆ Changed','◆ تغییر کرده'],none:['—','—']};
  const shown=(v,d)=>v===null?'—':d?v.toFixed(d):nf(v);
  const signed=(v,d)=>v===null?'—':(v>0?'+':v<0?'−':'')+(d?Math.abs(v).toFixed(d):nf(Math.abs(v)));
  function compareWith(sB,label){cmp={B:sB,label:label||'',error:null};renderCompare()}
  function renderCompare(){
    const res=$('compareResults'),status=$('compareStatus'),has=!!(cmp&&cmp.B);
    res.hidden=!has;$('compareCsv').disabled=!has;$('compareClear').disabled=!cmp;
    $('compare').className=has?'':'noprint';
    status.dataset.state='';
    if(!cmp){status.textContent='';return}
    if(cmp.error){status.dataset.state='error';status.textContent=cmp.error.en?tr(cmp.error.en,cmp.error.fa):cmp.error.message;return}
    if(cmp.B.source)cmp.B=pickPeriod(cmp.B.source);
    const A=cachedSummary(period()),B=cmp.B,rows=compareRows(A,B),count=k=>rows.filter(r=>r.verdict===k).length;
    // Different focus zones: keep both columns, but a better/worse verdict would mislead.
    const sameZone=String(A.focus_zone.zone).trim().toLowerCase()===String(B.focus_zone.zone||'').trim().toLowerCase();
    if(!sameZone){
      for(const r of rows)r.verdict='none';
      status.dataset.state='error';
      status.textContent=tr('Different focus zones: '+A.focus_zone.zone+' in this report, '+B.focus_zone.zone+' in the loaded run. Both are shown, but verdicts are hidden. Compare runs of the same model.',
        'زون اصلی دو اجرا یکی نیست: '+iso(A.focus_zone.zone)+' در این گزارش و '+iso(B.focus_zone.zone)+' در اجرای بارگذاری‌شده. هر دو نشان داده می‌شوند، اما ارزیابی بهتر یا بدتر پنهان است. دو اجرای یک مدل را مقایسه کنید.');
    }
    const notes=[],la=A.focus_zone.limits_c,lb=B.focus_zone.limits_c||[],pa=A.plant_band_c,pb=B.plant_band_c||[];
    if(la.join()!==lb.join()||pa.join()!==pb.join())
      notes.push(tr('The loaded run uses limits '+lb.join('–')+' °C and plant band '+pb.join('–')+' °C (this report: '+la.join('–')+' and '+pa.join('–')+' °C), so the numbers are not directly comparable.',
        'اجرای بارگذاری‌شده از حدود '+iso(lb.join('–')+' °C')+' و بازهٔ گیاه '+iso(pb.join('–')+' °C')+' استفاده کرده است (این گزارش: '+iso(la.join('–')+' و '+pa.join('–')+' °C')+')، پس عددها را نمی‌توان مستقیم مقایسه کرد.'));
    if(B.source&&!B.matched)notes.push(tr('The loaded run has no period named '+A.period+'; its period '+B.period+' is used.','اجرای بارگذاری‌شده دوره‌ای به نام '+iso(A.period)+' ندارد؛ دورهٔ '+iso(B.period)+' آن به کار رفته است.'));
    if(A.hours!==B.hours)notes.push(tr('The runs cover '+nf(A.hours)+' and '+nf(B.hours)+' hours.','دو اجرا '+iso(nf(A.hours))+' و '+iso(nf(B.hours))+' ساعت را پوشش می‌دهند.'));
    if(sameZone){status.dataset.state=notes.length?'warn':'ok';
    status.textContent=tr('Compared '+rows.length+' metrics: '+count('better')+' better, '+count('worse')+' worse, '+count('same')+' unchanged. ',
      iso(rows.length)+' شاخص مقایسه شد: '+iso(count('better'))+' بهتر، '+iso(count('worse'))+' بدتر، '+iso(count('same'))+' بدون تغییر. ')+notes.join(' ');}
    else if(notes.length)status.textContent+=' '+notes.join(' ');
    const name=$('compareName');name.textContent=tr('Loaded run (B) · ','اجرای بارگذاری‌شده (B) · ');part(name,'bdi',[cmp.label,B.period,B.focus_zone.zone].filter(Boolean).join(' · '));
    const body=$('compareRows');body.textContent='';
    for(const r of rows){
      const row=part(body,'tr',''),first=part(row,'th',tr(r.en,r.fa));first.setAttribute('scope','row');
      part(part(row,'td',''),'bdi',shown(r.a,r.digits));part(part(row,'td',''),'bdi',shown(r.b,r.digits));part(part(row,'td',''),'bdi',signed(r.delta,r.digits));
      const [en,ir]=VERDICT[r.verdict];part(row,'td',tr(en,ir),r.verdict);
    }
    const mt=$('compareMonths');mt.textContent='';
    const ma=A.monthly,mb=B.monthly,both=Array.isArray(ma)&&Array.isArray(mb)&&mb.length>0;
    // A version-1 summary has no monthly block: hide the monthly comparison.
    $('compareMonthsTitle').hidden=!both;mt.hidden=!both;
    if(both){
      const by=new Map(mb.map(m=>[m.month,m])),head=part(part(mt,'thead',''),'tr','');
      [['Month','ماه'],['Plant band h (A)','ساعت بازهٔ گیاه (A)'],['Plant band h (B)','ساعت بازهٔ گیاه (B)'],['Hours above (A)','ساعت بالای حد (A)'],['Hours above (B)','ساعت بالای حد (B)']]
        .forEach(([en,ir])=>part(head,'th',tr(en,ir)).setAttribute('scope','col'));
      const tb=part(mt,'tbody','');
      for(const m of ma){
        const o=by.get(m.month)||{},row=part(tb,'tr',''),th=part(row,'th',m.month+' · '+monthName(m.month));th.setAttribute('scope','row');
        for(const v of [m.plant_band_hours,o.plant_band_hours,m.hours_above_limit,o.hours_above_limit])part(part(row,'td',''),'bdi',num(v)?nf(v):'—');
      }
    }
  }
  function comparisonCsv(){
    const A=cachedSummary(period()),rows=compareRows(A,cmp.B);
    const q=s=>'"'+String(s).replace(/"/g,'""')+'"';
    return '﻿'+[['Metric','This report (A)','Loaded run (B)','Change (B - A)','Verdict'].map(q).join(','),
      ...rows.map(r=>[q(r.en),r.a??'',r.b??'',r.delta===null?'':Math.round(r.delta*1e6)/1e6,q(VERDICT[r.verdict][0].replace(/^\S+\s?/,'')||'n/a')].join(','))].join('\r\n')+'\r\n';
  }
  function loadCompareFile(file){
    if(!file)return Promise.resolve();
    const fail=e=>{cmp={B:null,error:e};renderCompare()};
    if(file.size>30e6){fail(bad('The file is larger than 30 MB.','حجم فایل بیش از ۳۰ مگابایت است.'));return Promise.resolve()}
    return Promise.resolve(file.text()).then(t=>{
      try{compareWith(parseRun(t,file.name),file.name)}catch(e){fail(e)}
    },()=>fail(bad('The file could not be read.','خواندن فایل ممکن نشد.')));
  }
  $('compareFile').onchange=()=>loadCompareFile($('compareFile').files&&$('compareFile').files[0]);
  $('compareClear').onclick=()=>{cmp=null;try{$('compareFile').value=''}catch{}renderCompare()};
  $('compareCsv').onclick=()=>{if(cmp&&cmp.B)saveFile('Greenhouse-comparison.csv',comparisonCsv(),'text/csv;charset=utf-8')};
  // ---- Export any variable ------------------------------------------------------------------------
  function exportHours(){
    const p=period(),r=$('exportRange').value;
    if(r==='zoom'&&view)return view.ids;
    if(r==='month'&&$('month').selectedIndex>0){
      const mm=$('month').options[$('month').selectedIndex].text;
      return p.dates.map((_,i)=>i).filter(i=>p.dates[i].slice(0,2)===mm);
    }
    return p.dates.map((_,i)=>i);
  }
  function updateExportInfo(){
    const p=period(),key=$('exportVar').value,zi=+$('exportZone').value;
    $('exportZone').disabled=key==='outside';
    const cols=key?csvText(p,columnsFor(p,key,key==='outside'?-1:zi),[]).columns:0,hours=exportHours().length;
    $('exportInfo').textContent=tr(cols+' columns × '+nf(hours)+' hours',iso(cols)+' ستون × '+iso(nf(hours))+' ساعت');
    $('exportGo').disabled=!cols;
  }
  function renderExport(){
    const p=period(),keepVar=$('exportVar').value,keepZone=$('exportZone').value,keepRange=$('exportRange').value;
    const keys=VARS.map(v=>v.key).filter(k=>p.zones.some(z=>series(p,z[k]).some(num)));
    if(series(p,p.outside).some(num))keys.push('outside');
    const vs=$('exportVar');vs.textContent='';
    for(const k of keys){const v=varOf(k);vs.add(new Option(tr(v.en,v.fa)+(v.unit?' ('+v.unit+')':''),k))}
    if(keys.includes(keepVar))vs.value=keepVar;
    const zs=$('exportZone');zs.textContent='';
    zs.add(new Option(tr('All zones','همهٔ زون‌ها'),'-1'));p.zones.forEach((z,i)=>zs.add(new Option(z.name,String(i))));
    if(keepZone!==undefined&&Array.from(zs.options).some(o=>o.value===keepZone))zs.value=keepZone;
    const ranges=[['all',tr('Whole period','کل دوره')]];
    if($('month').selectedIndex>0)ranges.push(['month',tr('Selected month ','ماه انتخاب‌شده ')+$('month').options[$('month').selectedIndex].text]);
    if(zoomed&&view)ranges.push(['zoom',tr('Inspected 48 hours','۴۸ ساعت در حال بررسی')]);
    const rs=$('exportRange');rs.textContent='';ranges.forEach(([v,t])=>rs.add(new Option(t,v)));
    if(ranges.some(r=>r[0]===keepRange))rs.value=keepRange;
    updateExportInfo();
  }
  $('exportVar').onchange=$('exportZone').onchange=$('exportRange').onchange=updateExportInfo;
  $('exportGo').onclick=()=>{
    const p=period(),key=$('exportVar').value,zi=key==='outside'?-1:+$('exportZone').value;
    if(!key)return;
    saveFile('Greenhouse-'+key+'-'+(zi<0?'all-zones':'zone'+(zi+1))+'.csv',variableCsv(p,key,zi,exportHours()),'text/csv;charset=utf-8');
  };
  // ---- Hourly chart and design review -------------------------------------------------------------
  function render(){
    renderGlance();
    const p=period(),z=p.zones[+$('zone').value],m=$('month'),low=$('low').valueAsNumber,high=$('high').valueAsNumber;
    const ids=p.dates.map((_,i)=>i).filter(i=>!m.selectedIndex||p.dates[i].slice(0,2)===m.options[m.selectedIndex].text);
    const cards=$('cards'),chart=$('chart'),ctx=chart.getContext('2d');
    cards.textContent='';$('hover').textContent='';view=null;ctx.clearRect(0,0,chart.width,chart.height);$('loads').hidden=true;
    $('guide').hidden=true;$('zoom').disabled=true;$('overview').hidden=true;$('monthly').hidden=true;
    $('printMeta').textContent=[p.name,z.name,tr('limits ','حدود دما ')+iso(low+'–'+high+' °C'),m.selectedIndex?m.options[m.selectedIndex].text:tr('all months','همهٔ ماه‌ها')].join(' · ');
    renderCompare();
    if(!num(low)||!num(high)||!(low<high)){cards.textContent=tr('Check temperature limits','حدود دما را بررسی کنید');return;}
    limits.set(limitKey(+$('zone').value),[low,high]);
    rank(p,ids);
    renderMonthly();
    const valid=a=>a&&a.length===p.dates.length?a:[];
    const temps=valid(z.temp),outside=valid(p.outside),ts=ids.map(i=>temps[i]).filter(num);
    const min=a=>a.reduce((x,y)=>Math.min(x,y),Infinity),max=a=>a.reduce((x,y)=>Math.max(x,y),-Infinity);
    const sum=(arr,list)=>list.every(i=>num(valid(arr)[i]))?list.reduce((v,i)=>v+arr[i],0):null;
    function card(k,v,c=''){let a=document.createElement('article'),b=document.createElement('strong');a.textContent=k;b.textContent=v;b.className=c;a.append(b);cards.append(a);}
    $('loads').hidden=false;
    if(!ts.length){cards.textContent=tr('No temperature readings','دمای این بازه ثبت نشده است');renderLoads(p,ids,sum);renderExport();return}
    card(tr('Min / max °C','کمینه / بیشینه °C'),fmt(min(ts))+' / '+fmt(max(ts)));
    card(tr('Hours below / above','ساعت زیر / بالای حد'),ts.filter(v=>v<low).length+' / '+ts.filter(v=>v>high).length);
    card(tr('Cold / heat excess · °C·h','شدت تجمعی سرما / گرما · درجه‌ساعت'),
      fmt(ts.reduce((s,t)=>s+Math.max(low-t,0),0))+' / '+fmt(ts.reduce((s,t)=>s+Math.max(t-high,0),0)));
    card(tr('Valid hours','ساعت معتبر'),ts.length+' / '+ids.length);
    const maxTemp=max(ts),events=[];let last=null;
    for(const i of ids){
      const t=temps[i],kind=!num(t)?0:t>high?1:t<low?-1:0;
      if(!kind){last=null;continue}
      const diff=kind>0?t-high:low-t;
      if(!last||last.kind!==kind||i!==last.end+1){last={kind,i,diff,h:0,first:i,total:0};events.push(last)}
      if(diff>last.diff){last.diff=diff;last.i=i}last.h++;last.total+=diff;last.end=i;
    }
    events.sort((a,b)=>b.diff-a.diff);
    if(!ids.includes(chosen)||!num(temps[chosen]))chosen=events.length?events[0].i:ids.find(i=>temps[i]===maxTemp);
    const menu=$('events');menu.textContent='';
    if(!events.some(e=>e.i===chosen))menu.add(new Option(p.dates[chosen]+' · '+tr('Selected hour','ساعت انتخابی'),chosen));
    for(const e of events)menu.add(new Option((e.kind>0?'↑ ':'↓ ')+p.dates[e.i]+' · '+temps[e.i].toFixed(2)+' °C · '+e.h+' h',e.i));
    menu.value=String(chosen);$('guide').hidden=false;$('zoom').disabled=false;
    $('zoom').textContent=zoomed?tr('Full range','کل بازه'):tr('Inspect 48 hours','نمای نزدیک ۴۸ ساعته');
    diagnose(z,chosen,temps[chosen],low,high,outside[chosen]);
    const evt=events.find(e=>e.first<=chosen&&chosen<=e.end);
    const prev=temps[chosen-1],t=temps[chosen],out=z.local?.[chosen]??outside[chosen];
    const episode=$('episode');episode.textContent='';
    if(evt){
      episode.append(tr('Episode · ','بازهٔ رخداد · '));
      part(episode,'bdi',p.dates[evt.first]+' → '+p.dates[evt.end]+' · '+evt.h+' h · '+fmt(evt.total)+' °C·h');
    }
    if(num(prev)&&ids.includes(chosen-1)){
      episode.append((evt?'  /  ':'')+tr('Change in 1 h ','تغییر در یک ساعت '));
      part(episode,'bdi',(t>prev?'+':'')+fmt(t-prev)+' °C');
    }
    const priority=$('priority');
    priority.textContent=tr('Next test · ','آزمایش بعدی · ')+(
      !evt?tr('Keep this hour as a reference. Check loads before tightening setpoints.','این ساعت را مبنا قرار دهید و پیش از تغییر نقطهٔ تنظیم، بارها را بسنجید.'):
      evt.kind<0?(z.vent?.[chosen]>0&&num(out)&&out<t?
        tr('Review the opening schedule during this cold spell. Verify fresh-air requirements before reducing flow.','برنامهٔ بازشو را در این دورهٔ سرد بررسی کنید. پیش از کاهش دبی، نیاز هوای تازه را بسنجید.'):
        tr('Compare night heat loss through glazing and infiltration against the base case.','اتلاف شبانهٔ شیشه و نفوذ هوا را با مدل پایه مقایسه کنید.')):
      num(out)&&out>=t?tr('Outside air cannot cool this hour by sensible exchange. Test shade and internal gains first.','هوای بیرون در این ساعت خنک‌تر نیست. ابتدا سایه و بار داخلی را بررسی کنید.'):
      z.allowed?.[chosen]===0&&num(out)&&out<t?tr('Check whether this cooler hour is excluded by the opening schedule.','بیرون خنک‌تر است اما برنامهٔ بازشو غیرفعال است. تاریخ شروع و ساعت‌های مجاز تهویه را بررسی کنید.'):
      z.gain?.[chosen]>0?tr('Compare a shaded run at this hour. Track winter heating and the full episode in °C·h.','سایه‌بان را برای همین ساعت آزمایش کنید. گرمایش زمستان و درجه‌ساعت کل رخداد را بسنجید.'):
      tr('Inspect hourly gains and air exchange. Request missing series before sizing an opening.','بارهای ورودی و تبادل هوا را بررسی کنید. پیش از تعیین اندازهٔ بازشو، داده‌های ناقص را تکمیل کنید.'));
    if(!zoomed||!ids.includes(zoomAnchor))zoomAnchor=chosen;
    $('zoom').hidden=ids.length<=48;
    const start=Math.max(0,Math.min(ids.indexOf(zoomAnchor)-24,ids.length-48)),plot=zoomed?ids.slice(start,start+48):ids;
    const all=plot.flatMap(i=>[temps[i],outside[i]]).filter(num).concat([low,high]),lo=Math.floor(min(all))-1,hi=Math.ceil(max(all))+1;
    const {ctx:g,w,h}=prepCanvas(chart,300),C=palette();
    const left=42,right=w-12,span=right-left,x=j=>plot.length===1?left+span/2:left+span*j/(plot.length-1),y=t=>h-36-(h-54)*(t-lo)/(hi-lo);
    g.font='12px Geist, Segoe UI, sans-serif';g.textAlign='right';g.direction='ltr';
    // Plant band first, so gridlines and lines sit on top.
    const [pl,ph]=plantBand(),yTop=y(Math.min(ph,hi)),yBot=y(Math.max(pl,lo));
    if(yBot>yTop){g.fillStyle=C.band;g.fillRect(left,yTop,span,yBot-yTop)}
    for(let i=0;i<=5;i++){
      const tv=lo+(hi-lo)*i/5;g.fillStyle=C.muted;g.fillText(fmt(tv),left-7,y(tv)+4);
      g.fillStyle=C.line;g.fillRect(left,y(tv),span,1);
    }
    const short=plot.length<=96,steps=Math.min(plot.length-1,Math.max(1,Math.min(7,Math.floor(span/(short?108:62)))));
    g.fillStyle=C.muted;
    for(let k=0;k<=steps;k++){
      const j=Math.round(k*(plot.length-1)/Math.max(1,steps));
      g.textAlign=!steps?'center':k===0?'left':k===steps?'right':'center';
      g.fillText(p.dates[plot[j]].slice(0,short?11:5),x(j),h-10);
    }
    function line(arr,color,width){
      g.beginPath();let active=false;
      plot.forEach((i,j)=>{
        if(!num(arr[i])){active=false;return}
        if(active)g.lineTo(x(j),y(arr[i]));else{g.moveTo(x(j),y(arr[i]));g.lineTo(x(j)+.6,y(arr[i]))}active=true;
      });
      g.strokeStyle=color;g.lineWidth=width;g.stroke();
    }
    g.setLineDash([5,4]);
    [[high,C.heat],[low,C.cool]].forEach(([tv,color])=>{g.beginPath();g.moveTo(left,y(tv));g.lineTo(right,y(tv));g.strokeStyle=color;g.lineWidth=1.5;g.stroke()});
    g.setLineDash([]);line(outside,C.outdoor,1.25);line(temps,C.accent,plot.length>1000?1:2);
    view={p,ids:plot,temps,outside,left,span};
    const px=x(plot.indexOf(chosen));g.fillStyle=C.ink;g.fillRect(px,16,1,h-50);
    g.beginPath();g.arc(px,y(temps[chosen]),5,0,Math.PI*2);g.fillStyle=C.paper;g.fill();g.strokeStyle=C.accent;g.lineWidth=3;g.stroke();
    chart.setAttribute('aria-label',tr('Hourly air temperature of '+z.name+': minimum '+fmt(min(ts))+', maximum '+fmt(max(ts))+' °C, '+ts.filter(v=>v>high).length+' h above '+high+' °C.',
      'دمای ساعتی هوای '+z.name+': کمینه '+fmt(min(ts))+'، بیشینه '+fmt(max(ts))+' °C، '+ts.filter(v=>v>high).length+' ساعت بالای '+high+' °C.'));
    showHour(chosen);renderLoads(p,ids,sum);renderExport();
  }
  function showHour(i){
    if(!view)return;
    const {p,temps,outside}=view;
    const tip=$('hover');tip.textContent='';
    part(tip,'bdi',p.dates[i]);tip.append('  |  '+tr('Zone','زون')+' ');
    part(tip,'bdi',fmt(temps[i])+' °C');tip.append('  |  '+tr('Outdoor','بیرون')+' ');
    part(tip,'bdi',fmt(outside[i])+' °C');
  }
  function point(e){
    const {ids,left,span}=view;
    return ids[Math.round(Math.max(0,Math.min(1,(e.offsetX-left)/span))*(ids.length-1))];
  }
  $('chart').onmousemove=e=>{if(view)showHour(point(e))};
  $('chart').onmouseleave=()=>showHour(chosen);
  $('chart').onclick=e=>{if(view&&num(view.temps[point(e)])){chosen=point(e);render()}};
  $('chart').onkeydown=e=>{
    if(!view||!['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();const step=e.key==='ArrowRight'?1:-1;
    for(let j=view.ids.indexOf(chosen)+step;j>=0&&j<view.ids.length;j+=step){
      if(num(view.temps[view.ids[j]])){chosen=view.ids[j];render();break}
    }
  };
  $('zoom').onclick=()=>{zoomAnchor=chosen;zoomed=!zoomed;render()};
  $('events').onchange=()=>{zoomAnchor=chosen=+$('events').value;render()};
  $('loadZone').oninput=render;
  $('low').value=data.low;$('high').value=data.high;select('env',data.periods.map(p=>p.name));$('env').onchange=()=>{chosen=null;zoomed=false;populate()};
  $('zone').oninput=()=>chooseZone(+$('zone').value);
  ['month','low','high'].forEach(id=>$(id).oninput=()=>{chosen=null;zoomed=false;render()});
  $('lang').onclick=()=>{fa=!fa;document.documentElement.dir=fa?'rtl':'ltr';document.documentElement.lang=fa?'fa':'en';
    document.querySelectorAll('[data-fa]').forEach(e=>{if(!e.dataset.en)e.dataset.en=e.textContent;e.textContent=fa?e.dataset.fa:e.dataset.en});
    document.querySelectorAll('[data-fa-aria]').forEach(e=>{if(!e.dataset.enAria)e.dataset.enAria=e.getAttribute('aria-label');e.setAttribute('aria-label',fa?e.dataset.faAria:e.dataset.enAria)});
    if(typeof window!=='undefined')appearance(dark());
    $('lang').textContent=fa?'English':'فارسی';$('month').options[0].text=tr('All months','همهٔ ماه‌ها');render();};
  $('print').onclick=()=>window.print();populate();if(data.persian)$('lang').onclick();
  /*]]>*/</script></body></html>
  HTML
end

GreenhousePerformanceReport.new.registerWithApplication
