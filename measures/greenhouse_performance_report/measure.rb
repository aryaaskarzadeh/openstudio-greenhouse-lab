require 'json'

class GreenhousePerformanceReport < OpenStudio::Measure::ReportingMeasure
  def name; 'Greenhouse Lab - Performance Report'; end
  def description; 'Explore hourly temperatures, heating and cooling in each zone without changing the design.'; end
  def modeler_description; 'Weather run periods only. Hourly means can hide short peaks. Sensible thermal demand excludes fan electricity.'; end
  remove_const(:NAMES) if const_defined?(:NAMES, false)
  remove_const(:TEMPLATE) if const_defined?(:TEMPLATE, false)
  NAMES = ['Site Outdoor Air Drybulb Temperature', 'Zone Mean Air Temperature', 'Zone Air System Sensible Heating Energy', 'Zone Air System Sensible Cooling Energy'].freeze

  def arguments(model = nil)
    args = OpenStudio::Measure::OSArgumentVector.new
    [['minimum_c', 'Lower temperature limit (C)', 5.0], ['maximum_c', 'Upper temperature limit (C)', 35.0]].each do |id, label, value|
      x = OpenStudio::Measure::OSArgument.makeDoubleArgument(id, true)
      x.setDisplayName(label)
      x.setDefaultValue(value)
      args << x
    end
    args
  end

  def energyPlusOutputRequests(runner, args)
    super(runner, args)
    requests = OpenStudio::IdfObjectVector.new
    NAMES.each do |variable|
      requests << OpenStudio::IdfObject.load("Output:Variable,*,#{variable},Hourly;").get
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
    periods = []
    sql.availableEnvPeriods.each do |env|
      type = sql.environmentType(env)
      next unless type.is_initialized && type.get.valueName == 'WeatherRunPeriod'
      keys = sql.availableKeyValues(env, 'Hourly', NAMES[1])
      weather_key = sql.availableKeyValues(env, 'Hourly', NAMES[0]).first
      values = lambda do |i, key|
        next nil if key.nil?
        ts = sql.timeSeries(env, 'Hourly', NAMES[i], key)
        next nil if ts.empty?
        ts.get.values.to_a.map { |v| v.finite? ? (i > 1 ? v / 3600000.0 : v).round(6) : nil }
      end
      zones = []
      dates = nil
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
        zones << {name: key, temp: values.call(1,key), heat: values.call(2,key), cool: values.call(3,key)}
      end
      next if zones.empty?
      periods << {name: env, dates: dates, outside: values.call(0,weather_key), zones: zones}
    end
    raise 'No hourly weather-period data. Add the reporting measure before running the simulation.' if periods.empty?
    data = JSON.generate({periods: periods, low: low, high: high}).gsub('<') { '\u003c' }.gsub('>') { '\u003e' }.gsub('&') { '\u0026' }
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
  @media print{button{display:none}section{break-inside:avoid}body{padding:0}}
  </style></head><body>
  <header><b>OPENSTUDIO &nbsp; / &nbsp; GREENHOUSE LAB</b><div class="row"><button id="lang">فارسی</button><button id="print" data-fa="چاپ / PDF">Print / PDF</button></div></header>
  <h1 data-fa="عملکرد حرارتی گلخانه و فضاهای ساختمان">Greenhouse and building performance</h1>
  <section class="row"><label><span data-fa="دورهٔ شبیه‌سازی">Weather period</span><select id="env"></select></label>
  <label><span data-fa="زون حرارتی">Thermal zone</span><select id="zone"></select></label>
  <label><span data-fa="ماه میلادی">Month</span><select id="month"></select></label>
  <label><span data-fa="کمینه °C">Low °C</span><input id="low" type="number" step="any"></label>
  <label><span data-fa="بیشینه °C">High °C</span><input id="high" type="number" step="any"></label></section>
  <div id="cards" class="cards"></div>
  <section><h2 data-fa="دمای ساعتی · درجهٔ سلسیوس">Hourly temperature · °C</h2>
  <div data-fa="سبز · زون انتخابی         خاکستری · بیرون        خط‌چین · حدود دما">Green · selected zone   /   Grey · outdoors   /   Dashed · temperature limits</div>
  <canvas id="chart" width="1160" height="350"></canvas><div id="hover" dir="ltr"></div></section>
  <section><h2 data-fa="بار محسوس ماهانه · کیلووات‌ساعت حرارتی">Monthly sensible demand · thermal kWh</h2>
  <div class="row"><b class="heat" data-fa="گرمایش">Heating</b><b class="cool" data-fa="سرمایش">Cooling</b></div>
  <canvas id="bars" width="1160" height="225"></canvas></section>
  <p class="muted" data-fa="محور زمان ابتدای هر ساعت است. میانگین ساعتی ممکن است اوج‌های کوتاه را پنهان کند. خط تیره یعنی دادهٔ کامل در دسترس نیست. بار حرارتی معادل برق مصرفی نیست. حدود انتخابی فقط گزارش را تغییر می‌دهند.">Times mark the start of each hour. Hourly means can hide short peaks. A dash means incomplete data. Thermal loads are not electricity use. Editing thresholds only changes this report.</p>
  <script>
  const data=__GREENHOUSE_DATA__;
  const $=id=>document.getElementById(id),num=Number.isFinite,fmt=n=>num(n)?n.toFixed(1):'—';
  let fa=false,view=null;
  const tr=(en,ir)=>fa?ir:en;
  function select(id,items){const el=$(id);el.textContent='';items.forEach((v,i)=>el.add(new Option(v,i)));}
  function period(){return data.periods[+$('env').value]}
  function populate(){
    const p=period();select('zone',p.zones.map(z=>z.name));
    select('month',[tr('All months','همهٔ ماه‌ها'),...new Set(p.dates.map(x=>x.slice(0,2)))]);
    render();
  }
  function render(){
    const p=period(),z=p.zones[+$('zone').value],m=$('month'),low=$('low').valueAsNumber,high=$('high').valueAsNumber;
    const ids=p.dates.map((_,i)=>i).filter(i=>!m.selectedIndex||p.dates[i].slice(0,2)===m.options[m.selectedIndex].text);
    const cards=$('cards'),chart=$('chart'),ctx=chart.getContext('2d'),bars=$('bars').getContext('2d');
    cards.textContent='';$('hover').textContent='';view=null;ctx.clearRect(0,0,1160,350);bars.clearRect(0,0,1160,225);
    if(!(low<high)){cards.textContent=tr('Check temperature limits','حدود دما را بررسی کنید');return;}
    const valid=a=>a&&a.length===p.dates.length?a:[];
    const temps=valid(z.temp),outside=valid(p.outside),ts=ids.map(i=>temps[i]).filter(num);
    if(!ts.length){cards.textContent=tr('No data','بدون داده');return}
    const min=a=>a.reduce((x,y)=>Math.min(x,y),Infinity),max=a=>a.reduce((x,y)=>Math.max(x,y),-Infinity);
    const sum=(arr,list)=>list.every(i=>num(valid(arr)[i]))?list.reduce((v,i)=>v+arr[i],0):null;
    function card(k,v,c=''){let a=document.createElement('article'),b=document.createElement('strong');a.textContent=k;b.textContent=v;b.className=c;a.append(b);cards.append(a);}
    card(tr('Min / max °C','کمینه / بیشینه °C'),fmt(min(ts))+' / '+fmt(max(ts)));
    card(tr('Hours below / above','ساعت زیر / بالای حد'),ts.filter(v=>v<low).length+' / '+ts.filter(v=>v>high).length);
    card(tr('Valid hours','ساعت معتبر'),ts.length+' / '+ids.length);
    card(tr('Heating kWh','گرمایش kWh'),fmt(sum(z.heat,ids)),'heat');card(tr('Cooling kWh','سرمایش kWh'),fmt(sum(z.cool,ids)),'cool');
    const all=ts.concat(ids.map(i=>outside[i]).filter(num),[low,high]),lo=Math.floor(min(all))-1,hi=Math.ceil(max(all))+1;
    const x=j=>56+1060*j/Math.max(1,ids.length-1),y=t=>304-282*(t-lo)/(hi-lo);
    ctx.font='15px sans-serif';ctx.fillStyle='#526962';
    for(let i=0;i<=5;i++){let t=lo+(hi-lo)*i/5;ctx.fillText(fmt(t),3,y(t)+4);ctx.fillStyle='#e2e8e4';ctx.fillRect(56,y(t),1060,1);ctx.fillStyle='#526962';}
    for(let k=0;k<=5;k++){let j=Math.round(k*(ids.length-1)/5);ctx.fillText(p.dates[ids[j]].slice(0,5),x(j)-20,335);}
    function line(arr,color,w){ctx.beginPath();let active=false;ids.forEach((i,j)=>{if(!num(arr[i])){active=false;return}if(active)ctx.lineTo(x(j),y(arr[i]));else ctx.moveTo(x(j),y(arr[i]));active=true;});ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke()}
    ctx.setLineDash([6,5]);for(let t of [low,high]){ctx.beginPath();ctx.moveTo(56,y(t));ctx.lineTo(1116,y(t));ctx.strokeStyle='#ad772c';ctx.stroke()}ctx.setLineDash([]);
    line(outside,'#9aa7ad',1);line(temps,'#00755a',1.8);view={p,ids,temps,outside};
    const months=[...new Set(ids.map(i=>p.dates[i].slice(0,2)))];
    const groups=months.map(m=>{const list=ids.filter(i=>p.dates[i].startsWith(m));return [sum(z.heat,list),sum(z.cool,list)]});
    const top=Math.max(1,...groups.flat().filter(num));bars.font='14px sans-serif';bars.textAlign='center';
    groups.forEach((g,j)=>{let cx=(j+.5)*1160/groups.length;bars.fillStyle='#344b47';bars.fillText(months[j],cx,213);
      g.forEach((v,k)=>{let bx=cx+(k?22:-22),h=num(v)?v/top*150:0;bars.fillStyle=k?'#1766aa':'#bc4234';bars.fillRect(bx-15,185-h,30,h);bars.fillText(fmt(v),bx,177-h,43);});});
  }
  $('chart').onmousemove=e=>{if(!view)return;let {p,ids,temps,outside}=view;
    const j=Math.round(Math.max(0,Math.min(1,(e.offsetX*1160/$('chart').clientWidth-56)/1060))*(ids.length-1)),i=ids[j];
    $('hover').textContent=p.dates[i]+'  |  '+tr('Zone','زون')+' '+fmt(temps[i])+' °C  |  '+tr('Outdoor','بیرون')+' '+fmt(outside[i])+' °C';};
  $('low').value=data.low;$('high').value=data.high;select('env',data.periods.map(p=>p.name));$('env').onchange=populate;
  ['zone','month','low','high'].forEach(id=>$(id).oninput=render);
  $('lang').onclick=()=>{fa=!fa;document.documentElement.dir=fa?'rtl':'ltr';document.documentElement.lang=fa?'fa':'en';
    document.querySelectorAll('[data-fa]').forEach(e=>{if(!e.dataset.en)e.dataset.en=e.textContent;e.textContent=fa?e.dataset.fa:e.dataset.en});
    $('lang').textContent=fa?'English':'فارسی';$('month').options[0].text=tr('All months','همهٔ ماه‌ها');render();};
  $('print').onclick=()=>window.print();populate();
  </script></body></html>
  HTML
end

GreenhousePerformanceReport.new.registerWithApplication
