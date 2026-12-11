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
    room=nil if room.empty? || room.casecmp('None').zero?
    focus=nil if focus.empty? || focus.casecmp('Auto').zero?
    raise 'Room limits must be finite and in ascending order.' if room && !(room_low.finite? && room_high.finite? && room_low<room_high)
    controls = inventory(runner)
    periods = []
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
      find_zone=lambda do |name|
        index=zones.index{|z|z[:name].strip.casecmp(name).zero?}
        raise "Zone '#{name}' not found in hourly results. Available zones: #{zones.map{|z|z[:name]}.join(', ')}" unless index
        index
      end
      zones[find_zone.call(room)][:band]=[room_low,room_high] if room
      index=focus ? find_zone.call(focus) : zones.index{|z|z[:control][:labWindow] || z[:control][:labShade]}
      periods << {name: env, dates: dates, outside: values.call(0,weather_key), zones: zones, focus: index || 0}
    end
    raise 'No hourly weather-period data. Add the reporting measure before running the simulation.' if periods.empty?
    data = JSON.generate({periods: periods, low: low, high: high, persian: language=='Persian'}).gsub('<') { '\u003c' }.gsub('>') { '\u003e' }.gsub('&') { '\u0026' }
    html = TEMPLATE.sub('__GREENHOUSE_DATA__') { data }
    File.write('report.html', html)
    runner.registerFinalCondition("Created a local report for #{periods.length} weather period(s) and #{periods.first[:zones].length} zones.")
    true
  rescue StandardError => e
    runner.registerError(e.message)
    false
  end

  TEMPLATE = <<~'HTML'
  <!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
  <title>Greenhouse Lab | OpenStudio</title>
  <style>
  *{box-sizing:border-box}body{margin:0 auto;padding:24px;max-width:1220px;color:#183735;background:#f3f6f2;font:15px/1.65 'Segoe UI',Tahoma,sans-serif}
  header,.row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px}
  header{border-bottom:1px solid #cad7d1;padding-bottom:14px}b{color:#17624d}h1{font-size:28px;line-height:1.35}h2{font-size:18px;margin:6px 0}
  section,article{background:white;border:1px solid #d6e2dc;border-radius:12px;padding:16px;margin:12px 0}
  select,input,button{display:block;color:inherit;background:white;font:inherit;border:1px solid #aebfb7;border-radius:7px;padding:5px 9px;max-width:100%}input{width:100px}label{max-width:100%}button{cursor:pointer}button:hover{background:#e8f4ec}
  .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px}article{margin:0;padding:14px}strong{font-size:21px;display:block;direction:ltr}
  canvas{width:100%;height:auto;display:block;direction:ltr}.muted{color:#526962}.heat{color:#bc4234}.cool{color:#1766aa}#hover{font-variant-numeric:tabular-nums;min-height:26px}
  #chart{cursor:crosshair}#guide{border-top:4px solid #08795c}#guide[data-state=hot]{border-color:#bb4b27}#guide[data-state=cold]{border-color:#1766aa}
  #readings{font-size:14px;display:flex;flex-wrap:wrap;gap:7px;margin:12px 0}#readings span{padding:5px 10px;background:#edf3f1;border-radius:6px}
  #advice{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr));gap:10px}#advice article{background:#f9fbfa}
  #advice bdi{direction:ltr;display:block;font-weight:600;color:#095f51;margin:6px 0;overflow-wrap:anywhere}#events{direction:ltr;max-width:100%}
  #overview{padding:10px 0}summary{cursor:pointer;color:#115e47;font-weight:600}#ranking{justify-content:flex-start;padding:12px 0;max-height:240px;overflow:auto}#ranking button{overflow-wrap:anywhere;text-align:start}#ranking button[aria-current=true]{border:2px solid #08795c;background:#eef9f4}#ranking button[data-alert=true]{color:#a03920}
  @media(max-width:600px){body{padding:10px}section{padding:12px}.row>*{min-width:0;max-width:100%}select{width:100%}.cards{grid-template-columns:repeat(2,minmax(0,1fr))}article{overflow-wrap:anywhere;min-width:0}strong{font-size:17px}#advice{grid-template-columns:1fr}#readings span{max-width:100%}h1{font-size:23px}}
  @media print{button{display:none}section{break-inside:avoid}body{padding:0}}
  </style></head><body>
  <header><b>OPENSTUDIO &nbsp; / &nbsp; GREENHOUSE LAB</b><div class="row"><button id="lang">فارسی</button><button id="csv" data-fa="دانلود CSV ساعتی دوره">Export hourly CSV</button><button id="print" data-fa="چاپ / PDF">Print / PDF</button></div></header>
  <h1 data-fa="تحلیل عملکرد حرارتی زون‌ها">Thermal performance by zone</h1>
  <section class="row"><label><span data-fa="دورهٔ شبیه‌سازی">Weather period</span><select id="env"></select></label>
  <label><span data-fa="زون حرارتی">Thermal zone</span><select id="zone"></select></label>
  <label><span data-fa="ماه میلادی">Month</span><select id="month"></select></label>
  <label><span data-fa="کمینه °C">Low °C</span><input id="low" type="number" step="any"></label>
  <label><span data-fa="بیشینه °C">High °C</span><input id="high" type="number" step="any"></label></section>
  <details id="overview"><summary data-fa="مقایسهٔ زون‌ها و انتخاب ساعت بحرانی">Compare zones and jump to a critical hour</summary>
  <div id="ranking" class="row"></div></details>
  <div id="cards" class="cards"></div>
  <section><h2 data-fa="دمای ساعتی · درجهٔ سلسیوس">Hourly temperature · °C</h2>
  <div data-fa="سبز · زون انتخابی         خاکستری · بیرون        خط‌چین · حدود دما">Green · selected zone   /   Grey · outdoors   /   Dashed · temperature limits</div>
  <canvas id="chart" width="1160" height="350"></canvas><div id="hover" dir="ltr"></div>
  <div class="row"><span class="muted" data-fa="روی نمودار بزن یا یک رخداد را انتخاب کن. حلقهٔ روی نمودار ساعت بررسی‌شده را نشان می‌دهد.">Click any hour or choose an episode. The ring marks the selected hour.</span>
  <button id="zoom" data-fa="نمای نزدیک ۴۸ ساعته">Inspect 48 hours</button></div></section>
  <section id="guide" aria-live="polite"><div class="row"><h2 data-fa="راهنمای معمار">Design review</h2><select aria-label="Temperature episode" id="events"></select></div>
  <h2 id="diagnosis"></h2><p id="episode"></p><p id="priority"></p><div id="readings"></div><div id="advice"></div>
  <p class="muted" data-fa="این سرنخ‌ها از میانگین‌های ساعتی‌اند. برای سنجش علت، در یک کپی فقط یک ورودی را عوض کن، دوباره Run بگیر و ساعت‌های داغ و بار هر دو فصل را مقایسه کن.">These are clues from hourly means. Change one input in a copy, rerun and compare exceedance hours and both seasonal loads.</p></section>
  <section><h2 data-fa="بار محسوس ماهانه · کیلووات‌ساعت حرارتی">Monthly sensible demand · thermal kWh</h2>
  <div class="row"><b class="heat" data-fa="گرمایش">Heating</b><b class="cool" data-fa="سرمایش">Cooling</b></div>
  <canvas id="bars" width="1160" height="225"></canvas></section>
  <p class="muted" data-fa="محور زمان ابتدای هر ساعت است. میانگین ساعتی ممکن است اوج‌های کوتاه را پنهان کند. خط تیره یعنی دادهٔ کامل در دسترس نیست. بار حرارتی معادل برق مصرفی نیست. حدود انتخابی فقط گزارش را تغییر می‌دهند.">Times mark the start of each hour. Hourly means can hide short peaks. A dash means incomplete data. Thermal loads are not electricity use. Editing thresholds only changes this report.</p>
  <script>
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
    chooseZone(p.focus||0);
  }
  function diagnose(z,i,t,lo,hi,out){
    const c=z.control||{},v=k=>Array.isArray(z[k])?z[k][i]:null;
    const outside=num(v('local'))?v('local'):out,limit=t>hi?hi:lo;
    const hot=t>hi,cold=t<lo,mode=hot?'hot':cold?'cold':'ok';
    $('guide').dataset.state=mode;
    $('diagnosis').textContent=period().dates[i]+'  ·  '+t.toFixed(2)+' °C  ·  '+(hot||cold?
      Math.abs(t-limit).toFixed(2)+tr(hot?' °C above limit':' °C below limit',hot?' درجه بالاتر از حد':' درجه پایین‌تر از حد'):
      tr('Within selected limits','در محدودهٔ انتخابی'));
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
    if(c.season){metric('Free area','سطح آزاد',c.area,'m²',2);metric('Window threshold','آستانهٔ بازشو',c.threshold,'°C');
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
  function render(){
    const p=period(),z=p.zones[+$('zone').value],m=$('month'),low=$('low').valueAsNumber,high=$('high').valueAsNumber;
    const ids=p.dates.map((_,i)=>i).filter(i=>!m.selectedIndex||p.dates[i].slice(0,2)===m.options[m.selectedIndex].text);
    const cards=$('cards'),chart=$('chart'),ctx=chart.getContext('2d'),bars=$('bars').getContext('2d');
    cards.textContent='';$('hover').textContent='';view=null;ctx.clearRect(0,0,1160,350);bars.clearRect(0,0,1160,225);
    $('guide').hidden=true;$('zoom').disabled=true;$('overview').hidden=true;
    if(!num(low)||!num(high)||!(low<high)){cards.textContent=tr('Check temperature limits','حدود دما را بررسی کنید');return;}
    limits.set(limitKey(+$('zone').value),[low,high]);
    rank(p,ids);
    const valid=a=>a&&a.length===p.dates.length?a:[];
    const temps=valid(z.temp),outside=valid(p.outside),ts=ids.map(i=>temps[i]).filter(num);
    if(!ts.length){cards.textContent=tr('No data','بدون داده');return}
    const min=a=>a.reduce((x,y)=>Math.min(x,y),Infinity),max=a=>a.reduce((x,y)=>Math.max(x,y),-Infinity);
    const sum=(arr,list)=>list.every(i=>num(valid(arr)[i]))?list.reduce((v,i)=>v+arr[i],0):null;
    function card(k,v,c=''){let a=document.createElement('article'),b=document.createElement('strong');a.textContent=k;b.textContent=v;b.className=c;a.append(b);cards.append(a);}
    card(tr('Min / max °C','کمینه / بیشینه °C'),fmt(min(ts))+' / '+fmt(max(ts)));
    card(tr('Hours below / above','ساعت زیر / بالای حد'),ts.filter(v=>v<low).length+' / '+ts.filter(v=>v>high).length);
    card(tr('Cold / heat excess · °C·h','شدت تجمعی سرما / گرما · درجه‌ساعت'),
      fmt(ts.reduce((s,t)=>s+Math.max(low-t,0),0))+' / '+fmt(ts.reduce((s,t)=>s+Math.max(t-high,0),0)));
    card(tr('Valid hours','ساعت معتبر'),ts.length+' / '+ids.length);
    card(tr('Heating kWh','گرمایش kWh'),fmt(sum(z.heat,ids)),'heat');card(tr('Cooling kWh','سرمایش kWh'),fmt(sum(z.cool,ids)),'cool');
    const maxTemp=max(ts),events=[];let last=null;
    for(const i of ids){
      const t=temps[i],kind=!num(t)?0:t>high?1:t<low?-1:0;
      if(!kind){last=null;continue}
      const diff=kind>0?t-high:low-t;
      if(!last||last.kind!==kind){last={kind,i,diff,h:0,first:i,total:0};events.push(last)}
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
    const rising=num(prev)&&ids.includes(chosen-1)?tr('Change in 1 h ','تغییر در یک ساعت ')+fmt(t-prev)+' °C':'';
    $('episode').textContent=[evt?p.dates[evt.first]+' → '+p.dates[evt.end]+' · '+evt.h+' h · '+fmt(evt.total)+' °C·h':'',rising].filter(Boolean).join('  |  ');
    const priority=$('priority');
    priority.textContent=tr('Next test · ','آزمایش بعدی · ')+(
      !evt?tr('Keep this hour as a reference. Check loads before tightening setpoints.','این ساعت را مبنا قرار بده و پیش از تغییر نقطهٔ تنظیم، بارها را بسنج.'):
      evt.kind<0?(z.vent?.[chosen]>0&&num(out)&&out<t?
        tr('Review the opening schedule during this cold spell. Verify fresh-air requirements before reducing flow.','برنامهٔ بازشو را در این دورهٔ سرد بررسی کن. پیش از کاهش دبی، نیاز هوای تازه را بسنج.'):
        tr('Compare night heat loss through glazing and infiltration against the base case.','اتلاف شبانهٔ شیشه و نفوذ هوا را با مدل پایه مقایسه کن.')):
      num(out)&&out>=t?tr('Outside air cannot cool this hour by sensible exchange. Test shade and internal gains first.','هوای بیرون در این ساعت خنک‌تر نیست. ابتدا سایه و بار داخلی را بررسی کن.'):
      z.allowed?.[chosen]===0&&num(out)&&out<t?tr('Check whether this cooler hour is excluded by the opening schedule.','بررسی کن چرا این ساعت با هوای خنک‌تر از برنامهٔ بازشو خارج است.'):
      z.gain?.[chosen]>0?tr('Compare a shaded run at this hour. Track winter heating and the full episode in °C·h.','سایه‌بان را برای همین ساعت آزمایش کن. گرمایش زمستان و درجه‌ساعت کل رخداد را بسنج.'):
      tr('Inspect hourly gains and air exchange. Request missing series before sizing an opening.','بارهای ورودی و تبادل هوا را بررسی کن. پیش از تعیین اندازهٔ بازشو، داده‌های ناقص را تکمیل کن.'));

    const start=Math.max(0,Math.min(ids.indexOf(chosen)-24,ids.length-48)),plot=zoomed?ids.slice(start,start+48):ids;
    const all=plot.flatMap(i=>[temps[i],outside[i]]).filter(num).concat([low,high]),lo=Math.floor(min(all))-1,hi=Math.ceil(max(all))+1;
    const x=j=>56+1060*j/Math.max(1,plot.length-1),y=t=>304-282*(t-lo)/(hi-lo);
    ctx.font='15px sans-serif';ctx.fillStyle='#526962';
    for(let i=0;i<=5;i++){let t=lo+(hi-lo)*i/5;ctx.fillText(fmt(t),3,y(t)+4);ctx.fillStyle='#e2e8e4';ctx.fillRect(56,y(t),1060,1);ctx.fillStyle='#526962';}
    for(let k=0;k<=5;k++){let j=Math.round(k*(plot.length-1)/5);ctx.fillText(p.dates[plot[j]].slice(0,zoomed?11:5),x(j)-(zoomed?43:20),335);}
    function line(arr,color,w){ctx.beginPath();let active=false;plot.forEach((i,j)=>{if(!num(arr[i])){active=false;return}if(active)ctx.lineTo(x(j),y(arr[i]));else ctx.moveTo(x(j),y(arr[i]));active=true;});ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke()}
    ctx.setLineDash([6,5]);for(let t of [low,high]){ctx.beginPath();ctx.moveTo(56,y(t));ctx.lineTo(1116,y(t));ctx.strokeStyle='#527f70';ctx.stroke()}ctx.setLineDash([]);
    line(outside,'#9aa7ad',1);line(temps,'#00755a',1.8);view={p,ids:plot,temps,outside};
    ctx.beginPath();ctx.arc(x(plot.indexOf(chosen)),y(temps[chosen]),6,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#075541';ctx.lineWidth=3;ctx.stroke();
    const months=[...new Set(ids.map(i=>p.dates[i].slice(0,2)))];
    const groups=months.map(m=>{const list=ids.filter(i=>p.dates[i].startsWith(m));return [sum(z.heat,list),sum(z.cool,list)]});
    const top=Math.max(1,...groups.flat().filter(num));bars.font='14px sans-serif';bars.textAlign='center';
    groups.forEach((g,j)=>{let cx=(j+.5)*1160/groups.length;bars.fillStyle='#344b47';bars.fillText(months[j],cx,213);
      g.forEach((v,k)=>{let bx=cx+(k?22:-22),h=num(v)?v/top*150:0;bars.fillStyle=k?'#1766aa':'#bc4234';bars.fillRect(bx-15,185-h,30,h);bars.fillText(fmt(v),bx,177-h,43);});});
  }
  $('chart').onmousemove=e=>{if(!view)return;let {p,ids,temps,outside}=view;
    const j=Math.round(Math.max(0,Math.min(1,(e.offsetX*1160/$('chart').clientWidth-56)/1060))*(ids.length-1)),i=ids[j];
    $('hover').textContent=p.dates[i]+'  |  '+tr('Zone','زون')+' '+fmt(temps[i])+' °C  |  '+tr('Outdoor','بیرون')+' '+fmt(outside[i])+' °C';};
  $('chart').onclick=e=>{if(!view)return;const j=Math.round(Math.max(0,Math.min(1,(e.offsetX*1160/$('chart').clientWidth-56)/1060))*(view.ids.length-1));chosen=view.ids[j];render()};
  $('zoom').onclick=()=>{zoomed=!zoomed;render()};
  $('events').onchange=()=>{chosen=+$('events').value;render()};
  $('low').value=data.low;$('high').value=data.high;select('env',data.periods.map(p=>p.name));$('env').onchange=()=>{chosen=null;zoomed=false;populate()};
  $('zone').oninput=()=>chooseZone(+$('zone').value);
  ['month','low','high'].forEach(id=>$(id).oninput=()=>{chosen=null;zoomed=false;render()});
  $('lang').onclick=()=>{fa=!fa;document.documentElement.dir=fa?'rtl':'ltr';document.documentElement.lang=fa?'fa':'en';
    document.querySelectorAll('[data-fa]').forEach(e=>{if(!e.dataset.en)e.dataset.en=e.textContent;e.textContent=fa?e.dataset.fa:e.dataset.en});
    $('lang').textContent=fa?'English':'فارسی';$('month').options[0].text=tr('All months','همهٔ ماه‌ها');render();};
  $('print').onclick=()=>window.print();populate();if(data.persian)$('lang').onclick();
  </script></body></html>
  HTML
end

GreenhousePerformanceReport.new.registerWithApplication
