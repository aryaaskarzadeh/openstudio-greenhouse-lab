require 'json'

class GreenhousePerformanceReport < OpenStudio::Measure::ReportingMeasure
  def name; 'Greenhouse Lab - Performance Report'; end
  def description; 'Locate temperature excursions and check airflow, window gains and the relevant OpenStudio settings.'; end
  def modeler_description; 'Weather run periods only. Hourly means can hide short peaks. Sensible thermal demand excludes fan electricity.'; end
  remove_const(:NAMES) if const_defined?(:NAMES, false)
  remove_const(:TEMPLATE) if const_defined?(:TEMPLATE, false)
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
      end
      [zone.nameString.upcase, info]
    end
  end

  def arguments(model = nil)
    args = OpenStudio::Measure::OSArgumentVector.new
    [['minimum_c', 'Lower temperature limit (C)', 5.0], ['maximum_c', 'Upper temperature limit (C)', 35.0]].each do |id, label, value|
      x = OpenStudio::Measure::OSArgument.makeDoubleArgument(id, true)
      x.setDisplayName(label)
      x.setDefaultValue(value)
      args << x
    end
    [['focus_zone','Open on zone (Auto or exact name)','Auto'],['room_zone','Room with separate limits (None or exact name)','None']].each do |id,label,value|
      x=OpenStudio::Measure::OSArgument.makeStringArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(value); args << x
    end
    [['room_minimum_c','Room lower limit (C)',20.0],['room_maximum_c','Room upper limit (C)',28.0]].each do |id,label,value|
      x=OpenStudio::Measure::OSArgument.makeDoubleArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(value); args << x
    end
    [['plant_minimum_c','Plant band lower limit (C)',10.0],['plant_maximum_c','Plant band upper limit (C)',30.0]].each do |id,label,value|
      x=OpenStudio::Measure::OSArgument.makeDoubleArgument(id,true)
      x.setDisplayName(label); x.setDefaultValue(value); args << x
    end
    choices=OpenStudio::StringVector.new
    %w[English Persian].each{|v|choices << v}
    lang=OpenStudio::Measure::OSArgument.makeChoiceArgument('report_language',choices,true)
    lang.setDisplayName('Report language'); lang.setDefaultValue('English'); args << lang
    help = {
      'minimum_c' => 'Report threshold in C. Does not change thermostat settings.',
      'maximum_c' => 'Upper report threshold in C, greater than the lower limit.',
      'focus_zone' => 'Exact thermal zone name, ignoring case. Auto starts on a toolkit zone if one exists.',
      'room_zone' => 'Optional zone name, for example Studio. None uses the general limits throughout.',
      'room_minimum_c' => 'Lower threshold in C for the named room only. Ignored when no room is named.',
      'room_maximum_c' => 'Upper threshold in C for the room, greater than its lower limit.',
      'plant_minimum_c' => 'Lower edge in C of the band in which plants are comfortable. Used only to count hours in the band in the summary. Default 10.',
      'plant_maximum_c' => 'Upper edge in C of the plant band, greater than its lower edge. Default 30.',
      'report_language' => 'Initial report language. Switch at any time using the report header.'
    }
    described=OpenStudio::Measure::OSArgumentVector.new
    args.each do |arg|
      arg.setDescription(help.fetch(arg.name))
      described << arg
    end
    described
  end

  def energyPlusOutputRequests(runner, args)
    super(runner, args)
    requests = OpenStudio::IdfObjectVector.new
    NAMES.each do |variable|
      next if variable == 'Schedule Value'
      requests << OpenStudio::IdfObject.load("Output:Variable,*,#{variable},Hourly;").get
    end
    unless runner.lastOpenStudioModel.empty?
      schedules = inventory(runner).values.flat_map { |info| info.values_at(:season,:shade) }
      schedules.compact.uniq.each do |name|
        o = OpenStudio::IdfObject.load('Output:Variable,*,Schedule Value,Hourly;').get
        requests << o if o.setString(0,name)
      end
    end
    requests
  end

  def run(runner, args)
    super(runner, args)
    return false unless runner.validateUserArguments(arguments, args)
    low, high = %w[minimum_c maximum_c].map { |id| runner.getDoubleArgumentValue(id, args) }
    raise 'Check temperature limits.' unless low.finite? && high.finite? && low < high
    raise 'EnergyPlus SQL output is required.' if runner.lastEnergyPlusSqlFile.empty?
    sql = runner.lastEnergyPlusSqlFile.get
    focus,room,language=%w[focus_zone room_zone report_language].map{|id|runner.getStringArgumentValue(id,args).strip}
    room_low,room_high=%w[room_minimum_c room_maximum_c].map{|id|runner.getDoubleArgumentValue(id,args)}
    plant_low,plant_high=%w[plant_minimum_c plant_maximum_c].map{|id|runner.getDoubleArgumentValue(id,args)}
    raise 'Plant band limits must be finite and in ascending order.' unless plant_low.finite? && plant_high.finite? && plant_low<plant_high
    room=nil if room.empty? || room.casecmp('None').zero?
    focus=nil if focus.empty? || focus.casecmp('Auto').zero?
    raise 'Room limits must be finite and in ascending order.' if room && !(room_low.finite? && room_high.finite? && room_low<room_high)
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
      end
      next if zones.empty?
      # A misspelled zone name should not cost the whole report: warn once and
      # fall back (Auto for the focus zone, general limits for the room).
      find_zone=lambda do |name, role|
        index=zones.index{|z|z[:name].strip.casecmp(name).zero?}
        if index.nil? && !missing[role]
          missing[role]=true
          runner.registerWarning("#{role} '#{name}' not found in hourly results, using the default instead. Available zones: #{zones.map{|z|z[:name]}.join(', ')}")
        end
        index
      end
      room_index=room ? find_zone.call(room,'Room zone') : nil
      zones[room_index][:band]=[room_low,room_high] if room_index
      index=focus ? find_zone.call(focus,'Focus zone') : nil
      index ||= zones.index{|z|z[:control][:labWindow] || z[:control][:labShade]}
      periods << {name: env, dates: dates, outside: values.call(0,weather_key), zones: zones, focus: index || 0, room: room_index}
    end
    raise 'No hourly weather-period data. Add the reporting measure before running the simulation.' if periods.empty?
    data = JSON.generate({periods: periods, low: low, high: high, plantLow: plant_low, plantHigh: plant_high, persian: language=='Persian'}).gsub('<') { '\u003c' }.gsub('>') { '\u003e' }.gsub('&') { '\u0026' }
    html = TEMPLATE.sub('__GREENHOUSE_DATA__') { data }
    File.write('report.html', html)
    register_results(runner, periods.first, low, high, plant_low, plant_high)
    runner.registerFinalCondition("Created a local report for #{periods.length} weather period(s) and #{periods.first[:zones].length} zones.")
    true
  rescue StandardError => e
    runner.registerError(e.message)
    false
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
  :root{--ink:#221f1b;--muted:#665f56;--line:#e4e0da;--soft:#f8f7f5;--paper:#fff;--accent:#975615;--wash:#fff7e9;--green:#067259;--red:#bd392c;--blue:#2263bf;--track:#efede9;--gray:#85909e;--shadow:0 2px 6px #37220706;color-scheme:light}
  :root[data-theme=dark]{--ink:#f6f3eb;--muted:#bcb6af;--line:#393530;--paper:#191816;--soft:#211f1d;--accent:#efb574;--wash:#33271c;--green:#65d9ad;--red:#ff8577;--blue:#78b2ff;--gray:#949ba6;--track:#363432;color-scheme:dark}
  body{margin:0 auto;padding:0 28px 32px;max-width:1160px;font:15px/1.6 Geist,'Segoe UI',sans-serif;color:var(--ink);background:var(--paper);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
  :lang(fa) body{font-family:Vazir,Tahoma,sans-serif;line-height:1.9}
  header,.row,.tools,nav,.legend,.status,.summary,.pair{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
  header,.row{justify-content:space-between}
  header{padding:16px 0;border-bottom:1px solid var(--line)}
  .brand{display:flex;align-items:center;gap:9px;font:650 17px Geist,'Segoe UI',sans-serif;letter-spacing:-.4px;color:var(--ink)}
  nav{gap:20px}a{color:var(--accent);text-decoration:none;font-weight:550}a:hover{text-decoration:underline}
  h1,h2,p{margin:0}h1{font-size:clamp(25px,4vw,36px);line-height:1.4;letter-spacing:-.04em;margin:28px 0 16px}
  :lang(fa) h1{letter-spacing:normal}h2{font-size:20px;line-height:1.6;letter-spacing:-.02em}
  .muted,label,footer,#episode,.legend,#dateRange,#loadMessage,#loadScope{font-size:14px;color:var(--muted)}
  .tools{gap:7px}select,input,button,.switch{font:inherit;font-size:14px;font-weight:500;line-height:1.5;padding:8px 12px;border-radius:8px;border:1px solid var(--line);background:var(--paper);color:var(--ink);max-width:100%;min-height:39px;box-shadow:var(--shadow)}
  select,input{display:block;width:100%;text-overflow:ellipsis}input,select,bdi,canvas,strong,.value{direction:ltr;unicode-bidi:isolate}
  button,select,summary{cursor:pointer}button:hover,.switch:hover,button[aria-current=true]{border-color:var(--accent);color:var(--accent);background:var(--wash)}button:disabled{opacity:.55}
  :focus-visible{outline:3px solid var(--accent);outline-offset:3px}
  section,.cards{border:1px solid var(--line);border-radius:16px;padding:22px;margin:18px 0;box-shadow:var(--shadow);scroll-margin-top:16px}
  section.filters{display:grid;grid-template-columns:2.4fr 1.6fr 1.4fr 1fr 1fr;gap:12px;background:var(--soft);padding:16px}
  label span{display:block;margin-bottom:4px}label{max-width:100%}#loadZone,#events{min-width:0}.compact{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.compact select{width:auto;flex:1 1 215px}.compact span{flex:none;margin:0}
  .cards,#readings,#advice{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
  .cards{color:var(--muted);font-size:14px;padding:16px 20px}
  .cards article+article{border-inline-start:1px solid var(--line);padding-inline-start:16px}
  strong{font-size:clamp(17px,2vw,22px);display:block;color:var(--ink);text-align:start;font-family:Geist,'Segoe UI',sans-serif}
  [dir=rtl] strong{text-align:right}
  .legend{gap:18px;margin:12px 0}.legend span:before,.key:before{content:'';display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--green);margin-inline-end:7px}
  .legend span:nth-child(2):before{background:var(--gray)}.legend span:last-of-type:before{background:none;border-top:2px dashed var(--accent);height:4px;width:18px;border-radius:0}
  #chart{cursor:crosshair;width:100%;display:block;height:300px}#hover{font-size:14px;min-height:26px;margin:6px 0}
  #guide{--signal:var(--green)}#guide[data-state=hot]{--signal:var(--red)}#guide[data-state=cold]{--signal:var(--blue)}
  .status{margin-top:20px;border-top:1px solid var(--line);padding-top:17px;gap:10px;font-size:15px}
  .status strong{font-size:30px;letter-spacing:-.025em;color:var(--signal)}.status bdi{font-weight:550}
  #priority{padding:12px 16px;background:var(--wash);border-inline-start:3px solid var(--accent);border-radius:6px;margin:18px 0;font-weight:500}
  #readings{gap:0;grid-template-columns:repeat(auto-fit,minmax(min(158px,100%),1fr));padding-block-end:12px}
  #readings span{color:var(--muted);font-size:13px;padding:8px 0}
  #readings bdi{font:600 16px/1.6 Geist,'Segoe UI',sans-serif;color:var(--ink);display:block}
  #advice{grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:12px;margin:6px 0 14px}
  #advice article{border:1px solid var(--line);border-radius:12px;padding:16px;font-size:14px}
  #advice bdi{display:block;text-align:left;color:var(--accent);background:var(--soft);border-radius:6px;font:500 13px/1.7 Consolas,monospace;padding:10px;margin:10px 0}
  summary{cursor:pointer;color:var(--accent);font-weight:550}#ranking{justify-content:flex-start;padding:12px 0;max-height:240px;overflow:auto}#ranking button{overflow-wrap:anywhere;text-align:start}
  #loadScope{margin:8px 0 16px}#loadScope bdi,#loadScale bdi,#episode bdi,#hover bdi{display:inline-block}#loadScope bdi,#loadScale bdi{color:var(--ink)}.summary{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0}
  .summary>div{background:var(--soft);padding:12px 16px;border-radius:10px}.key:before{background:currentColor}
  .heat{color:var(--red)}.cool{color:var(--blue)}#loadMessage:not(:empty){margin-block:12px;padding:10px 14px;border:1px dashed var(--line);border-radius:8px}
  .pair{display:grid;grid-template-columns:76px 1fr 1fr;gap:18px;padding:9px 0;border-bottom:1px solid var(--line);font-size:14px}
  .pair:last-child{border:0}.pair>span{display:flex;align-items:center;gap:10px}.pair bdi{font-weight:550;min-width:57px;text-align:right}.pair> bdi{text-align:start}
  meter{appearance:none;display:block;flex:1;height:10px;border:0;border-radius:3px;background:var(--track);direction:ltr}
  meter::-webkit-meter-bar{height:10px;border:0;border-radius:3px;background:var(--track)}
  meter::-webkit-meter-optimum-value{background:currentColor;border-radius:3px}
  meter::-moz-meter-bar{background:currentColor;border-radius:3px}
  .pair{direction:inherit}.pair>span{direction:ltr}footer{margin-top:24px}.context{margin-top:20px;color:var(--muted)}.switch{color:var(--accent)}.context span{font-size:14px}
  @media(max-width:850px){section.filters{grid-template-columns:repeat(4,1fr)}.filters label:first-child,.filters label:nth-child(2),.filters label:nth-child(3){grid-column:span 2}.cards{grid-template-columns:repeat(2,1fr)}.cards article:nth-child(3){border:0;padding:0}.row>*{max-width:100%}.compact{gap:4px}}
  @media(max-width:580px){body{padding:0 14px 20px}section,.cards,section.filters{padding:14px;margin:12px 0}.cards{font-size:13px;gap:10px}.cards article+article{padding-inline-start:10px}h2{font-size:18px}h1{margin-top:18px}.tools{width:100%;gap:6px}.tools button{padding:7px 9px;font-size:13px}select,input{font-size:16px;padding:7px}.filters label:first-child,.filters label:nth-child(2){grid-column:1/-1}.compact,.compact select{width:100%}.compact span{flex-basis:100%}#readings{grid-template-columns:1fr 1fr;column-gap:8px}#readings bdi{font-size:15px}.summary{gap:6px}.summary>div{padding:9px;font-size:14px}.summary strong{font-size:16px}.pair{grid-template-columns:44px 1fr 1fr;gap:8px;font-size:13px}.pair>span{flex-direction:column-reverse;gap:6px;align-items:start}.pair bdi{min-width:0}.pair meter{width:100%;flex:none}.status{gap:6px 14px}.status strong{font-size:25px}#chart{height:245px}#events{font-size:14px}.legend{gap:8px 13px}.context{margin-top:12px}nav{gap:12px}.row .muted{flex-basis:100%}}
  @media print{body{padding:0;font-size:11pt}button,nav,.switch,#overview{display:none}section{padding:10px;border:0;box-shadow:none}.pair,article,#readings,canvas,.summary{break-inside:avoid}*{print-color-adjust:exact}h2{break-after:avoid}}
  #glance h3{margin:16px 0 2px;font-size:15px}#glance .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:2px 18px}
  #glance .grid div{padding:6px 0;border-bottom:1px solid var(--line)}#glance .grid span{display:block;font-size:13px;color:var(--muted)}
  #glance bdi{display:block;font:600 16px/1.6 Geist,'Segoe UI',sans-serif;color:var(--ink)}
  </style></head><body>
  <header><nav><b class="brand" dir="ltr">Greenhouse Lab</b></nav><div class="tools"><button id="theme">◐</button><button id="lang">فارسی</button><button id="csv" data-fa="دانلود CSV دوره">Export hourly CSV</button><button id="json" data-fa="دانلود JSON خلاصه">Download summary JSON</button><button id="print" data-fa="چاپ / PDF">Print / PDF</button></div></header>
  <h1 data-fa="گزارش عملکرد حرارتی">Thermal performance</h1>
  <section id="glance"><div class="row"><h2 data-fa="خلاصه در یک نگاه">At a glance</h2><span id="glanceScope" class="muted"></span></div><div id="glanceBody"></div></section>
  <section class="filters"><label><span data-fa="دورهٔ شبیه‌سازی">Weather period</span><select id="env"></select></label>
  <label><span data-fa="زون دما">Temperature zone</span><select id="zone"></select></label>
  <label><span data-fa="ماه میلادی">Month</span><select id="month"></select></label>
  <label><span data-fa="حد پایین (°C)">Low °C</span><input id="low" type="number" step="any"/></label>
  <label><span data-fa="حد بالا (°C)">High °C</span><input id="high" type="number" step="any"/></label></section>
  <details id="overview"><summary data-fa="مقایسهٔ زون‌ها و انتخاب ساعت بحرانی">Compare zones and jump to a critical hour</summary>
  <div id="ranking" class="row"></div></details><div id="cards" class="cards"></div>
  <section><div class="row"><h2 data-fa="دمای ساعتی">Hourly temperature</h2><button id="zoom">Inspect 48 hours</button></div>
  <div class="legend"><span data-fa="زون انتخابی">Selected zone</span><span data-fa="بیرون">Outdoors</span><span data-fa="حدود دما">Limits</span><bdi>°C</bdi></div>
  <canvas id="chart" tabindex="0" aria-describedby="hint hover" width="1160" height="350"></canvas><div id="hover"></div>
  <div class="row"><span id="hint" class="muted" data-fa="برای بررسی یک ساعت، روی نمودار بزنید یا از کلیدهای چپ و راست استفاده کنید.">Click the chart or use the left and right arrow keys to inspect an hour.</span><a href="#loads" data-fa="بار گرمایش و سرمایش ↓">Heating and cooling ↓</a></div></section>
  <section id="guide"><div class="row"><h2 data-fa="راهنمای معمار">Design review</h2><label class="compact"><span data-fa="انتخاب رخداد">Episode</span><select id="events"></select></label></div>
  <div id="diagnosis" class="status" aria-live="polite"></div><div id="episode"></div><p id="priority"></p><div id="readings"></div><div id="advice"></div>
  <p class="muted" data-fa="این شواهد ساعتی علت را به‌تنهایی ثابت نمی‌کنند. در یک کپی از مدل، هر بار یک ورودی را تغییر دهید. دوباره شبیه‌سازی کنید و ساعت‌های عبور از حد و بار هر دو فصل را بسنجید.">Hourly patterns suggest what to test. Change one input in a copy, rerun and compare hours outside the limits and both seasonal loads.</p></section>
  <section id="loads"><div class="row"><h2 data-fa="بار محسوس گرمایش و سرمایش">Sensible heating and cooling</h2><label class="compact"><span data-fa="زون بار">Load zone</span><select id="loadZone"></select></label></div>
  <p id="loadScope"></p><div class="summary"><div><span class="key heat" data-fa="مجموع گرمایش">Total heating</span><strong id="loadHeat"></strong></div><div><span class="key cool" data-fa="مجموع سرمایش">Total cooling</span><strong id="loadCool"></strong></div></div>
  <div id="loadMessage" role="status"></div><div id="loadScale" class="muted"></div><div id="loadRows"></div></section>
  <footer data-fa="زمان‌ها ابتدای ساعت را نشان می‌دهند. میانگین ساعتی ممکن است اوج‌های کوتاه را پنهان کند. خط تیره یعنی دادهٔ ناکافی. بار حرارتی با مصرف برق تفاوت دارد. تغییر حدود فقط روی گزارش اثر دارد.">Times mark the start of each hour. Hourly means can hide brief peaks. A dash means incomplete data. Thermal loads differ from electricity use. Editing thresholds only changes this report.</footer>
  <script>/*<![CDATA[*/
  const data=__GREENHOUSE_DATA__;
  const $=id=>document.getElementById(id),num=Number.isFinite,fmt=n=>num(n)?n.toFixed(1):'—';
  let fa=false,view=null,chosen=null,zoomed=false;
  const tr=(en,ir)=>fa?ir:en;
  function select(id,items){const el=$(id);el.textContent='';items.forEach((v,i)=>el.add(new Option(v,i)));}
  function period(){return data.periods[+$('env').value]}
  // The reader expects EnergyPlus interval ends, including 24:00 at midnight.
  function hourlyCsv(p){
    const labels=['Date/Time'],columns=[];
    const fields={temp:'Zone Mean Air Temperature [C]',heat:'Zone Air System Sensible Heating Energy [kWh]',
      cool:'Zone Air System Sensible Cooling Energy [kWh]',vent:'Zone Ventilation Current Density Volume Flow Rate [m3/s]',
      mix:'Zone Mixing Current Density Volume Flow Rate [m3/s]',gain:'Zone Windows Total Heat Gain Rate [W]',
      hsp:'Zone Thermostat Heating Setpoint Temperature [C]',csp:'Zone Thermostat Cooling Setpoint Temperature [C]'};
    function column(name,series,title){
      if(!Array.isArray(series)||series.length!==p.dates.length||!series.some(num))return;
      name=name.replace(/[\x00-\x1f\uFEFF]/g,' ').trim().replace(/^[=+@\-＝＋＠－]/u,"'$&");
      labels.push('"'+name.replace(/"/g,'""')+':'+title+'(Hourly)"');columns.push(series);
    }
    column('Environment',p.outside,'Site Outdoor Air Drybulb Temperature [C]');
    for(const z of p.zones)for(const [k,title] of Object.entries(fields))column(z.name,z[k],title);
    const rows=[labels.join(',')];
    p.dates.forEach((stamp,i)=>{
      const time=stamp.slice(0,5).replace('-','/')+' '+String(+stamp.slice(6,8)+1).padStart(2,'0')+':00:00';
      rows.push([time,...columns.map(a=>num(a[i])?a[i]:'')].join(','));
    });
    return '\uFEFF'+rows.join('\r\n')+'\r\n';
  }
  $('csv').onclick=()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([hourlyCsv(period())],{type:'text/csv;charset=utf-8'}));
    a.download='Greenhouse-hourly-'+(1+Number($('env').value))+'.csv';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  };
  // Key numbers per weather period. Names match the values the measure registers.
  const r2=x=>Math.round(x*100)/100,series=(p,a)=>Array.isArray(a)&&a.length===p.dates.length?a:[];
  const total=a=>a.reduce((s,v)=>s+v,0),plantBand=()=>[num(data.plantLow)?data.plantLow:10,num(data.plantHigh)?data.plantHigh:30];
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
  function summarize(p){
    const lo=data.low,hi=data.high,[pl,ph]=plantBand();
    const focus=zoneStats(p,p.zones[p.focus||0],lo,hi),rz=Number.isInteger(p.room)?p.zones[p.room]:null;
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
    return {period:p.name,hours:p.dates.length,plant_band_c:[pl,ph],focus_zone:focus,room_zone:room,values};
  }
  function summaryJson(){
    return JSON.stringify({schema:'greenhouse-lab-summary/1',report:'Greenhouse Lab - Performance Report',
      limits_c:[data.low,data.high],plant_band_c:plantBand(),periods:data.periods.map(summarize)},null,2)+'\n';
  }
  $('json').onclick=()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([summaryJson()],{type:'application/json;charset=utf-8'}));
    a.download='Greenhouse-summary.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  };
  // summarize() walks every zone x 8760 h and depends only on the period (limits and
  // plant band are fixed in `data`), so compute it once per weather period.
  const summaries=new Map();
  function cachedSummary(p){let s=summaries.get(p);if(!s){s=summarize(p);summaries.set(p,s)}return s}
  function renderGlance(){
    const p=period(),s=cachedSummary(p),body=$('glanceBody'),dash=v=>num(v)?String(v):'—';
    body.textContent='';
    $('glanceScope').textContent=tr('Weather period · ','دورهٔ شبیه‌سازی · ')+p.name+' · '+s.hours+' h';
    function group(title,name,cells){
      part(body,'h3',name?title+' · '+name:title);const grid=part(body,'div','','grid');
      for(const [label,value] of cells){const cell=part(grid,'div','');part(cell,'span',label);part(cell,'bdi',value).dir='ltr'}
    }
    const f=s.focus_zone,r=s.room_zone,pb=s.plant_band_c.join('–')+' °C';
    group(tr('Focus zone','زون اصلی'),f.zone,[
      [tr('Hours above ','ساعت بالای ')+f.limits_c[1]+' °C',dash(f.hours_above_limit)],
      [tr('Hours below ','ساعت زیر ')+f.limits_c[0]+' °C',dash(f.hours_below_limit)],
      [tr('Peak · minimum °C','بیشینه · کمینه °C'),num(f.peak_c)?fmt(f.peak_c)+' · '+fmt(f.minimum_c):'—'],
      [tr('Degree-hours above · below','درجه‌ساعت بالا · پایین'),num(f.degree_hours_above_limit)?fmt(f.degree_hours_above_limit)+' · '+fmt(f.degree_hours_below_limit):'—'],
      [tr('Hours in plant band ','ساعت در بازهٔ گیاه ')+pb,num(f.peak_c)?f.plant_band_hours+' / '+f.valid_hours:'—']]);
    if(r)group(tr('Room','اتاق'),r.zone,[
      [tr('Hours outside ','ساعت خارج از ')+r.limits_c.join('–')+' °C',dash(r.hours_outside_limits)],
      [tr('Peak · minimum °C','بیشینه · کمینه °C'),num(r.peak_c)?fmt(r.peak_c)+' · '+fmt(r.minimum_c):'—'],
      [tr('Degree-hours outside','درجه‌ساعت خارج از حد'),num(r.degree_hours_above_limit)?fmt(r.degree_hours_above_limit+r.degree_hours_below_limit):'—'],
      [tr('Heating · cooling kWh','گرمایش · سرمایش kWh'),dash(r.heating_kwh??0)+' · '+dash(r.cooling_kwh??0)]]);
    group(tr('All zones','همهٔ زون‌ها'),'',[
      [tr('Sensible heating kWh','گرمایش محسوس kWh'),dash(s.values.sensible_heating_kwh)],
      [tr('Sensible cooling kWh','سرمایش محسوس kWh'),dash(s.values.sensible_cooling_kwh)]]);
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
    metric('Shade schedule','برنامهٔ سایه‌بان',v('screen'),'');metric('Heating','گرمایش',v('heat'),'kWh',3);metric('Cooling','سرمایش',v('cool'),'kWh',3);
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
        'بار همان ساعت را با نقطهٔ تنظیم مقایسه کن. صاف شدن نمودار نزدیک دمای تنظیمی طبیعی است.'));
    }
    if((hot||cold) && v('mix')>0){
      note(tr('Air exchange between zones is active. Check which zone is warmer.','اختلاط فعال است. مشخص کن کدام زون گرم‌تر است.'),
        'ZoneMixing / ZoneCrossMixing → Schedule & Design Flow Rate',
        tr('Compare source and receiving temperatures. Flow alone does not establish the direction of heat transfer.',
        'دمای مبدأ و مقصد را مقایسه کن. دبی به‌تنهایی جهت انتقال گرما را مشخص نمی‌کند.'));
    }
    if((hot||cold) && (c.network||c.windows>1||c.flows>0||(!c.season&&v('vent')>0))){
      note(c.network?tr('AirflowNetwork is present in this model.','در این مدل شبکهٔ جریان هوا وجود دارد.'):
        tr('Review zone ventilation objects. ','اشیای تهویهٔ زون را بررسی کن. ')+(c.equipment||[]).join(' · '),
        c.network?'AirflowNetwork → Openings & controls':'Thermal Zones → ZoneVentilation',
        tr('Zone totals cannot identify an individual opening. Check schedules and flow controls separately.',
        'از مجموع دبی زون نمی‌توان وضعیت هر بازشو را تعیین کرد. کنترل و برنامهٔ هر مسیر را جداگانه بررسی کن.'));
    }
    if(!cold && c.season){
      let path='Summer Window → ',why,test;
      if(v('allowed')===0){
        why=tr('The window schedule is off for this hour.','در این ساعت برنامهٔ پنجره خاموش است.');
        path+='Start / End (MM-DD) + vent_start_hour / vent_end_hour';
        test=tr('If outside is cooler, check the date and daily hours. Check for overlap with winter mixing.','اگر بیرون خنک‌تر است، این تاریخ را در بازهٔ تهویه امتحان کن و هم‌پوشانی با اختلاط زمستانی را بررسی کن.');
      }else if(v('vent')>0){
        why=tr('Air is already moving through the zone.','تهویهٔ زون در این ساعت فعال است.');
        path+='Free area fraction';
        test=tr('Verify the actual clear opening. Compare shading before increasing area. Never exceed the physical opening.',
          'مساحت آزاد واقعی را کنترل کن. پیش از بزرگ کردن بازشو، سایه‌بان را مقایسه کن. از مساحت واقعی پنجره فراتر نرو.');
      }else if(num(c.threshold)&&t<c.threshold){
        why=tr('The hourly mean is below the opening threshold.','میانگین این ساعت زیر آستانهٔ بازشو است.');
        path+='Open above greenhouse temperature';
        test=tr('Check shorter intervals and outdoor conditions before lowering the threshold.','پیش از کاهش آستانه، گام‌های کوتاه‌تر و دمای بیرون را بررسی کن.');
      }else if(num(outside)&&num(c.delta)&&t-outside<c.delta){
        why=tr('Indoor minus outdoor is below the required difference of ','اختلاف دمای داخل و بیرون کمتر از حد تعیین‌شده است، یعنی ')+c.delta+' °C';
        path+='Minimum indoor minus outdoor temperature';
        test=tr('If outside is warmer, keep the opening closed and reduce solar gains. Check subhourly values first.',
        'اگر بیرون گرم‌تر است پنجره را بسته نگه دار و ورود تابش را کم کن. ابتدا مقادیر زیرساعتی را ببین.');
      }else if(num(v('wind'))&&num(c.wind)&&v('wind')>c.wind){
        why=tr('Wind exceeds the configured limit.','باد از حد تنظیم‌شده بیشتر است.');path+='Maximum wind speed';
        test=tr('Check exposure and equipment ratings. Keep the safety limit.','موقعیت بازشو و مشخصات سازنده را بررسی کن. حد ایمنی را حفظ کن.');
      }else{
        why=tr('Check the opening threshold and schedule.','آستانه و برنامهٔ بازشو را بررسی کن.');path+='Open above greenhouse temperature';
        test=tr('Compare shorter time steps against the opening temperature, wind and temperature difference.',
        'دما، باد و اختلاف دما را در گام‌های کوتاه‌تر با شرط‌های بازشو مقایسه کن.');
      }
      note(why,c.labWindow?'Measures → '+path:'ZoneVentilation:WindandStackOpenArea → '+(c.equipment||[]).join(' · ')+' → '+c.season,test);
    }
    if(!cold && v('gain')>0){
      const off=v('screen')===0,on=v('screen')>0;
      note(tr('Glazing contributes heat. ','پنجره‌ها در این ساعت گرما وارد می‌کنند. ')+(off?tr('Shade schedule is off.','برنامهٔ سایه‌بان خاموش است.'):on?tr('Shade is scheduled.','برنامهٔ سایه‌بان فعال است.'):''),
        c.labShade?'Measures → Thermal Mass and Shade → '+(off?'summer_start / summer_end + shade_start_hour / shade_end_hour':'Summer shade solar transmittance'):
          'Sub Surfaces → Shading Controls'+(c.blinds?.length?' → '+c.blinds.join(' · '):''),
        tr('Test the dates or a verified fabric. Compare winter heat and daylight as well.',
        'تاریخ‌ها یا پارچه‌ای با مشخصات معتبر را مقایسه کن. گرمایش زمستانی و نور روز را هم بسنج.'));
    }
    if(cold&&num(outside)&&outside<t)note(tr('Outdoor air is colder than the zone.','هوای بیرون از زون سردتر است.'),
      'Constructions → Glazing / Space Types → Infiltration',
      tr('Compare added storage only after checking glazing and ventilation losses.','اول تلفات شیشه و تهویه را بررسی کن، بعد جرم حرارتی بیشتر را مقایسه کن.'));
    if(!advice.childElementCount && (hot||cold))note(tr('No single cause is established.','علت مشخصی از داده‌های موجود به دست نمی‌آید.'),
      'Output Variables → Zone Mean Air Temperature',
      tr('Inspect schedules and subhourly loads before changing the model.','پیش از تغییر مدل، برنامه‌ها و بارهای زیرساعتی را بررسی کن.'));
    if(!advice.childElementCount)advice.textContent=tr('No limit exceeded at this hour.','در این ساعت دما از حدود تعیین‌شده عبور نکرده است.');
  }
  function part(parent,tag,text,kind=''){
    const el=document.createElement(tag);el.className=kind;el.textContent=text;parent.append(el);return el;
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
  if(typeof window!=='undefined'){
    let saved;try{saved=localStorage.getItem('gl-theme')}catch{}
    appearance(saved?saved==='dark':!!window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    $('theme').onclick=()=>{appearance(!dark());try{localStorage.setItem('gl-theme',dark()?'dark':'light')}catch{}render()};
    let pending;window.addEventListener('resize',()=>{clearTimeout(pending);pending=setTimeout(render,100)});
  }
  let zoomAnchor=null;
  function render(){
    renderGlance();
    const p=period(),z=p.zones[+$('zone').value],m=$('month'),low=$('low').valueAsNumber,high=$('high').valueAsNumber;
    const ids=p.dates.map((_,i)=>i).filter(i=>!m.selectedIndex||p.dates[i].slice(0,2)===m.options[m.selectedIndex].text);
    const cards=$('cards'),chart=$('chart'),ctx=chart.getContext('2d');
    cards.textContent='';$('hover').textContent='';view=null;ctx.clearRect(0,0,chart.width,chart.height);$('loads').hidden=true;
    $('guide').hidden=true;$('zoom').disabled=true;$('overview').hidden=true;
    if(!num(low)||!num(high)||!(low<high)){cards.textContent=tr('Check temperature limits','حدود دما را بررسی کنید');return;}
    limits.set(limitKey(+$('zone').value),[low,high]);
    rank(p,ids);
    const valid=a=>a&&a.length===p.dates.length?a:[];
    const temps=valid(z.temp),outside=valid(p.outside),ts=ids.map(i=>temps[i]).filter(num);
    const min=a=>a.reduce((x,y)=>Math.min(x,y),Infinity),max=a=>a.reduce((x,y)=>Math.max(x,y),-Infinity);
    const sum=(arr,list)=>list.every(i=>num(valid(arr)[i]))?list.reduce((v,i)=>v+arr[i],0):null;
    function card(k,v,c=''){let a=document.createElement('article'),b=document.createElement('strong');a.textContent=k;b.textContent=v;b.className=c;a.append(b);cards.append(a);}
    $('loads').hidden=false;
    if(!ts.length){cards.textContent=tr('No temperature readings','دمای این بازه ثبت نشده است');renderLoads(p,ids,sum);return}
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
      !evt?tr('Keep this hour as a reference. Check loads before tightening setpoints.','این ساعت را مبنا قرار بده و پیش از تغییر نقطهٔ تنظیم، بارها را بسنج.'):
      evt.kind<0?(z.vent?.[chosen]>0&&num(out)&&out<t?
        tr('Review the opening schedule during this cold spell. Verify fresh-air requirements before reducing flow.','برنامهٔ بازشو را در این دورهٔ سرد بررسی کن. پیش از کاهش دبی، نیاز هوای تازه را بسنج.'):
        tr('Compare night heat loss through glazing and infiltration against the base case.','اتلاف شبانهٔ شیشه و نفوذ هوا را با مدل پایه مقایسه کن.')):
      num(out)&&out>=t?tr('Outside air cannot cool this hour by sensible exchange. Test shade and internal gains first.','هوای بیرون در این ساعت خنک‌تر نیست. ابتدا سایه و بار داخلی را بررسی کن.'):
      z.allowed?.[chosen]===0&&num(out)&&out<t?tr('Check whether this cooler hour is excluded by the opening schedule.','بیرون خنک‌تر است اما برنامهٔ بازشو غیرفعال است. تاریخ شروع و ساعت‌های مجاز تهویه را بررسی کنید.'):
      z.gain?.[chosen]>0?tr('Compare a shaded run at this hour. Track winter heating and the full episode in °C·h.','سایه‌بان را برای همین ساعت آزمایش کن. گرمایش زمستان و درجه‌ساعت کل رخداد را بسنج.'):
      tr('Inspect hourly gains and air exchange. Request missing series before sizing an opening.','بارهای ورودی و تبادل هوا را بررسی کن. پیش از تعیین اندازهٔ بازشو، داده‌های ناقص را تکمیل کن.'));

  if(!zoomed||!ids.includes(zoomAnchor))zoomAnchor=chosen;
    $('zoom').hidden=ids.length<=48;
    const start=Math.max(0,Math.min(ids.indexOf(zoomAnchor)-24,ids.length-48)),plot=zoomed?ids.slice(start,start+48):ids;
    const all=plot.flatMap(i=>[temps[i],outside[i]]).filter(num).concat([low,high]),lo=Math.floor(min(all))-1,hi=Math.ceil(max(all))+1;
    const w=Math.max(200,chart.clientWidth),h=chart.clientHeight||300,ratio=typeof window==='undefined'?1:Math.min(2,window.devicePixelRatio||1);
    chart.width=Math.round(w*ratio);chart.height=Math.round(h*ratio);ctx.scale(ratio,ratio);
    const left=42,right=w-12,span=right-left,x=j=>plot.length===1?left+span/2:left+span*j/(plot.length-1),y=t=>h-36-(h-54)*(t-lo)/(hi-lo);
    const ink=dark()?'#c5beb4':'#635d55',green=dark()?'#65d9ad':'#067259';
    ctx.font='12px Segoe UI, sans-serif';ctx.textAlign='right';ctx.direction='ltr';
    for(let i=0;i<=5;i++){
      const t=lo+(hi-lo)*i/5;ctx.fillStyle=ink;ctx.fillText(fmt(t),left-7,y(t)+4);
      ctx.fillStyle=dark()?'#383532':'#ece9e4';ctx.fillRect(left,y(t),span,1);
    }
    const short=plot.length<=96,steps=Math.min(plot.length-1,Math.max(1,Math.min(7,Math.floor(span/(short?108:62)))));
    ctx.fillStyle=ink;
    for(let k=0;k<=steps;k++){
      const j=Math.round(k*(plot.length-1)/Math.max(1,steps));
      ctx.textAlign=!steps?'center':k===0?'left':k===steps?'right':'center';
      ctx.fillText(p.dates[plot[j]].slice(0,short?11:5),x(j),h-10);
    }
    function line(arr,color,width){
      ctx.beginPath();let active=false;
      plot.forEach((i,j)=>{
        if(!num(arr[i])){active=false;return}
        if(active)ctx.lineTo(x(j),y(arr[i]));else{ctx.moveTo(x(j),y(arr[i]));ctx.lineTo(x(j)+.6,y(arr[i]))}active=true;
      });
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
    }
    ctx.setLineDash([5,4]);
    for(const t of [low,high]){ctx.beginPath();ctx.moveTo(left,y(t));ctx.lineTo(right,y(t));ctx.strokeStyle=dark()?'#efb574':'#975615';ctx.stroke()}
    ctx.setLineDash([]);line(outside,'#8e98a5',1.25);line(temps,green,plot.length>1000?1:2);
    view={p,ids:plot,temps,outside,left,span};
    const px=x(plot.indexOf(chosen));ctx.fillStyle=ink;ctx.fillRect(px,16,1,h-50);
    ctx.beginPath();ctx.arc(px,y(temps[chosen]),5,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle=green;ctx.lineWidth=3;ctx.stroke();
    chart.setAttribute('aria-label',tr('Hourly temperature in Celsius','دمای ساعتی به سلسیوس'));
    showHour(chosen);renderLoads(p,ids,sum);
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
    if(typeof window!=='undefined')appearance(dark());
    $('lang').textContent=fa?'English':'فارسی';$('month').options[0].text=tr('All months','همهٔ ماه‌ها');render();};
  $('print').onclick=()=>window.print();populate();if(data.persian)$('lang').onclick();
  /*]]>*/</script></body></html>
  HTML
end

GreenhousePerformanceReport.new.registerWithApplication
