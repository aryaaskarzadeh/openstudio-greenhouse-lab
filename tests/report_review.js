// Run against the Ruby template or an actual two-zone Rasht report.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const input=process.argv[2]||require.resolve('../measures/greenhouse_performance_report/measure.rb');
const html=fs.readFileSync(input,'utf8');
const code=html.split('<script>')[1].split('</script>')[0];
const zone={name:'Bay A',temp:[12,37,39,19,4],control:{season:'Open',shade:'Screen',labWindow:true,labShade:true,delta:1,threshold:26},allowed:[0,0,0,1,1],vent:[0,0,0,0,0],screen:[0,0,0,1,1],gain:[0,750,850,0,0]};
const mock={low:5,high:35,periods:[{name:'Annual',dates:['01-01 01:00','01-01 02:00','01-01 03:00','01-01 04:00','02-01 00:00'],outside:[1,25,27,19,0],zones:[zone,{name:'Room',temp:[21,21,24,24,21]}]}]};
const canvas=new Proxy({},{get:()=>()=>{}});
function element(){
 return {children:[],dataset:{},options:[],clientWidth:1160,selectedIndex:0,
 setAttribute(k,v){this[k]=v},get childElementCount(){return this.children.length},
 get textContent(){return (this.text||'')+this.children.map(x=>typeof x==='string'?x:x.textContent).join('')},
 set textContent(t){this.text=t;this.children=[];this.options=[];this.selectedIndex=0},
 get valueAsNumber(){return Number(this.value)},append(...v){this.children.push(...v)},
 add(o){if(!this.options.length)this.value=o.value;this.options.push(o)},getContext:()=>canvas};
}
const nodes={};for(const m of html.matchAll(/ id="([^"]+)"/g))nodes[m[1]]=element();
const document={getElementById:id=>nodes[id],createElement:element,querySelectorAll:()=>[],documentElement:{}};
const ctx={document,Option:function(text,value){this.text=text;this.value=value}};
vm.runInNewContext(code.replace('__GREENHOUSE_DATA__',JSON.stringify(mock)),ctx,{timeout:5000});
const n=nodes;
assert.ok(n.diagnosis.textContent.includes('°C'));
if(/(?:annual|review)\.html$/.test(input)){
 const annual=input.endsWith('annual.html');
 assert.equal(n.loadZone.options[+n.loadZone.value].text,'STUDIO');
 assert.equal(n.zone.options[+n.zone.value].text,'SUNSPACE');
 assert.equal(n.loadRows.children.length,annual?12:3);
 assert.equal(n.loadHeat.textContent,annual?'2242.35 kWh':'9.26 kWh');
 assert.equal(n.loadCool.textContent,annual?'537.41 kWh':'4.02 kWh');
 assert.match(n.diagnosis.textContent,/58\.67 °C/);
 n.loadZone.value=0;n.loadZone.oninput();
 assert.equal(n.loadHeat.textContent,'0.00 kWh');
 assert.equal(n.loadRows.children.length,0);
 assert.match(n.loadMessage.textContent,/zero/);
 n.loadZone.value=1;n.loadZone.oninput();
 if(annual){
   n.month.selectedIndex=3;n.month.oninput();assert.equal(n.loadRows.children.length,31);
   n.month.selectedIndex=0;n.month.oninput();
 }
}
if(!process.argv[2]){
 assert.equal(n.loadHeat.textContent,'—');
 assert.equal(n.loadRows.children.length,0);
 assert.match(n.loadMessage.textContent,/No load readings/);
 vm.runInNewContext("Object.assign(period().zones[1],{heat:[1,null,3,4,0],cool:[1,0,2,0,3]});populate()",ctx);
 assert.equal(+n.loadZone.value,1);
 assert.equal(n.loadHeat.textContent,'—');assert.equal(n.loadCool.textContent,'6.00 kWh');
 assert.match(n.loadMessage.textContent,/Incomplete/);
 assert.equal(n.loadRows.children.length,2);
 n.chart.onkeydown({key:'ArrowRight',preventDefault(){}});
 assert.match(n.diagnosis.textContent,/01-01 04:00/);
 n.chart.onkeydown({key:'ArrowLeft',preventDefault(){}});
 assert.match(n.diagnosis.textContent,/01-01 03:00/);
 assert.equal(n.events.options.length,2);
 assert.match(n.episode.textContent,/2 h · 6(\.0+)? °C·h/);
 assert.match(n.priority.textContent,/opening schedule/);

 assert.match(n.advice.textContent,/Start \/ End/);
 assert.match(n.advice.textContent,/Shade: Season start/);assert.match(n.advice.textContent,/all_year/);
 n.events.value=4;n.events.onchange();assert.match(n.diagnosis.textContent,/below limit/);
 assert.match(n.advice.textContent,/Glazing .*Infiltration/);
}
if(document.documentElement.dir==='rtl') n.lang.onclick();
n.lang.onclick();assert.equal(document.documentElement.dir,'rtl');
n.zoom.onclick();assert.equal(n.zoom.textContent,'کل بازه');
n.chart.onclick({offsetX:56});n.chart.onmousemove({offsetX:56});assert.match(n.hover.textContent,/زون/);
if(n.zone.options.length>1){
 const initial=Number(n.zone.value),other=initial===0?1:0;
 n.high.value=32;n.high.oninput();
 assert.equal(n.ranking.children.length,n.zone.options.length);
 n.zone.value=other;n.zone.oninput();assert.equal(n.high.value,vm.runInNewContext(`period().zones[${other}].band?.[1]??data.high`,ctx));
 n.high.value=28;n.high.oninput();
 n.zone.value=initial;n.zone.oninput();assert.equal(n.high.value,32);
 n.ranking.children[0].onclick();assert.ok(n.diagnosis.textContent.includes('°C'));
}
n.month.selectedIndex=1;n.month.oninput();assert.ok(n.diagnosis.textContent.includes(n.month.options[1].text+'-'));
n.high.value=2;n.high.oninput();assert.ok(n.guide.hidden);
n.high.value=22;n.high.oninput();assert.ok(!n.guide.hidden);
const evaluate=(script)=>vm.runInNewContext(script,ctx,{timeout:5000});
if(!process.argv[2]){
 evaluate("fa=false;diagnose({control:{windows:2,equipment:['East','West']},vent:[0.5],mix:[0.4]},0,39,5,35,22)");
 assert.match(n.advice.textContent,/East · West/);assert.doesNotMatch(n.advice.textContent,/Summer Window|Winter Cross Mixing/);
 evaluate("diagnose({control:{season:'night purge',equipment:['Vent 41']},allowed:[0],gain:[150]},0,39,5,35,22)");
 assert.match(n.advice.textContent,/Vent 41/);assert.doesNotMatch(n.advice.textContent,/Measures →/);
 evaluate("diagnose({control:{network:true}},0,39,5,35,22)");
 assert.match(n.advice.textContent,/AirflowNetwork/);
 evaluate("diagnose({control:{}},0,39,5,35,null)");
 assert.match(n.advice.textContent,/No single cause/);assert.equal(n.readings.children.length,0);
 evaluate("data.periods.push({name:'Other',dates:['11-10 01:00'],outside:null,zones:[{name:'<img onerror=alert(1)>',temp:[12]}]});$('env').value=1;$('env').onchange()");
 assert.equal(n.overview.hidden,true);assert.match(n.diagnosis.textContent,/11-10/);assert.equal(n.high.value,35);
}
console.log('PASS review, episode selection, chart inspection, Persian, zoom, zone, month and invalid limits');

const {readCsv}=require('../site/lab.js');
const parsed=readCsv(evaluate('hourlyCsv({dates:["01-01 23:00","01-02 00:00"],outside:[20,21],zones:[{name:"=BAD, A",temp:[30,31],cool:[0.5,0]}]})')).periods[0];
assert.deepEqual(parsed.dates,['01-01 23:00','01-02 00:00']);
assert.equal(parsed.zones[0].name,"'=BAD, A");
assert.deepEqual(parsed.zones[0].cool,[0.5,0]);
assert.deepEqual(parsed.outside,[20,21]);
if(process.argv[2]){
 const d=evaluate('data.periods[0]'),roundTrip=readCsv(evaluate('hourlyCsv(data.periods[0])')).periods[0];
 assert.deepEqual(roundTrip.dates,Array.from(d.dates));
 assert.deepEqual(roundTrip.zones[0].temp,Array.from(d.zones[0].temp));
}
console.log('PASS safe CSV export and hourly round-trip');
// At-a-glance summary and the machine-readable export.
{
 const exported=JSON.parse(evaluate('summaryJson()'));
 assert.equal(exported.schema,'greenhouse-lab-summary/1');
 const count=evaluate('data.periods.length');
 assert.equal(exported.periods.length,count);
 const d0=evaluate('JSON.parse(JSON.stringify(data.periods[0]))'),[lo,hi]=evaluate('[data.low,data.high]');
 const pb=exported.plant_band_c,fz=d0.zones[d0.focus||0],t=fz.temp.filter(Number.isFinite),v=exported.periods[0].values;
 assert.deepEqual(pb,[10,30]);
 assert.equal(v.focus_zone_hours_above_limit,t.filter(x=>x>hi).length);
 assert.equal(v.focus_zone_hours_below_limit,t.filter(x=>x<lo).length);
 assert.equal(v.focus_zone_peak_c,Math.round(Math.max(...t)*100)/100);
 assert.equal(v.focus_zone_minimum_c,Math.round(Math.min(...t)*100)/100);
 assert.equal(v.focus_zone_plant_band_hours,t.filter(x=>x>=10&&x<=30).length);
 assert.equal(v.focus_zone_degree_hours_above_limit,Math.round(t.reduce((a,x)=>a+Math.max(x-hi,0),0)*100)/100);
 assert.equal(v.focus_zone_degree_hours_below_limit,Math.round(t.reduce((a,x)=>a+Math.max(lo-x,0),0)*100)/100);
 const kwh=k=>Math.round(d0.zones.reduce((a,z)=>a+(z[k]||[]).filter(Number.isFinite).reduce((b,x)=>b+x,0),0)*100)/100;
 assert.equal(v.sensible_heating_kwh,kwh('heat'));assert.equal(v.sensible_cooling_kwh,kwh('cool'));
 assert.ok(n.verdict.textContent.replace(/ /g,' ').includes(evaluate('summarize(period()).focus_zone.zone')));
 assert.ok(n.glanceBody.children.length>=2);
 if(!process.argv[2]){
  assert.equal(v.focus_zone_hours_above_limit,2);assert.equal(v.focus_zone_hours_below_limit,1);
  assert.equal(v.focus_zone_degree_hours_above_limit,6);assert.equal(v.focus_zone_degree_hours_below_limit,1);
  assert.equal(v.focus_zone_plant_band_hours,2);assert.equal(exported.periods[0].room_zone,null);
  evaluate("data.plantLow=15;data.plantHigh=20");
  assert.equal(JSON.parse(evaluate('summaryJson()')).periods[0].values.focus_zone_plant_band_hours,1);
  evaluate("data.periods[0].room=1;data.periods[0].zones[1].band=[20,23]");
  const room=JSON.parse(evaluate('summaryJson()')).periods[0].values;
  assert.equal(room.room_hours_outside_limits,2);assert.equal(room.room_degree_hours_outside_limits,2);
  evaluate("delete data.plantLow;delete data.plantHigh;delete data.periods[0].room");
 }
 // The button must produce a JSON blob without touching the network.
 let blob=null,clicked=null;const original=ctx.document.createElement;
 ctx.Blob=function(parts,opts){blob={text:parts.join(''),type:opts.type}};
 ctx.URL={createObjectURL:()=>'blob:x',revokeObjectURL(){}};
 ctx.setTimeout=()=>0;
 ctx.document.createElement=()=>({click(){clicked=this.download}});
 n.json.onclick();
 ctx.document.createElement=original;
 assert.match(blob.type,/^application\/json/);assert.equal(clicked,'Greenhouse-summary.json');
 assert.equal(JSON.parse(blob.text).schema,'greenhouse-lab-summary/1');
 const html0=html.split('<head>')[1].split('</head>')[0];
 assert.match(html0,/default-src 'none'/);assert.doesNotMatch(html0,/connect-src [^;]*(https?:|\*)/);
}
console.log('PASS summary block, summary JSON values and download');


// ---- Report v2: executive summary, monthly breakdown, compare, export, palette ----------------
(async()=>{
 const real=!!process.argv[2],rd=x=>JSON.parse(JSON.stringify(x));
 // The template must not contain the old warm palette.
 for(const c of ['#975615','#efb574','#fff7e9','#33271c'])assert.ok(!html.toLowerCase().includes(c),'old colour '+c);
 const setLang=f=>{while(evaluate('fa')!==f)n.lang.onclick()};
 const find=(el,pred)=>{if(pred(el))return el;for(const c of el.children||[])if(c&&typeof c==='object'){const r=find(c,pred);if(r)return r}return null};
 const reset=()=>{
  if(!real)evaluate("data.periods.length=1;$('env').value=0;$('env').onchange()");
  evaluate('summaries.clear()');n.month.selectedIndex=0;
  n.zone.value=evaluate('period().focus||0');n.zone.oninput();
  n.low.value=evaluate('data.low');n.low.oninput();n.high.value=evaluate('data.high');n.high.oninput();
 };
 const wasFa=evaluate('fa');setLang(false);reset();
 const capture=fn=>{
  let got=null;const original=ctx.document.createElement;
  ctx.Blob=function(parts,opts){this.text=parts.join('');this.type=opts.type};
  ctx.URL={createObjectURL:b=>{got={text:b.text,type:b.type};return 'blob:x'},revokeObjectURL(){}};
  ctx.setTimeout=()=>0;ctx.document.createElement=()=>({click(){got.name=this.download}});
  try{fn()}finally{ctx.document.createElement=original}
  return got;
 };
 const P=evaluate('rd=x=>JSON.parse(JSON.stringify(x));rd(period())'),lo=evaluate('data.low'),hi=evaluate('data.high');
 const fi=P.focus||0,roomIdx=Number.isInteger(P.room)?P.room:null;
 // monthlyStats against a brute-force count for the focus zone.
 const rows=rd(evaluate('monthlyStats(period(),period().focus||0,data.low,data.high,period().focus||0)'));
 const T=P.zones[fi].temp;
 assert.equal(rows.reduce((a,r)=>a+r.hours,0),P.dates.length);
 for(const r of rows){
  const ids=P.dates.map((d,i)=>d.slice(0,2)===r.month?i:-1).filter(i=>i>=0),t=ids.map(i=>T[i]).filter(Number.isFinite);
  assert.equal(r.hours,ids.length);assert.equal(r.hours_above_limit,t.filter(v=>v>hi).length);assert.equal(r.hours_below_limit,t.filter(v=>v<lo).length);
  assert.equal(r.plant_band_hours,t.filter(v=>v>=10&&v<=30).length);assert.equal(r.peak_c,Math.round(Math.max(...t)*100)/100);
 }
 // The summary JSON carries the same table; the load zone is the room when there is one.
 const exp=JSON.parse(evaluate('summaryJson()')).periods[0];
 assert.deepEqual(exp.monthly,rd(evaluate('monthlyStats(period(),period().focus||0,data.low,data.high,period().room??(period().focus||0))')));
 assert.equal(exp.monthly.length,new Set(P.dates.map(d=>d.slice(0,2))).size);
 assert.ok(n.verdict.textContent.replace(/ /g,' ').includes('is in the plant band')&&/% of [\d,]+ h\./.test(n.verdict.textContent.replace(/ /g,' ')));
 // variableCsv: header, row count, and the original hourly CSV is unchanged.
 const vc=evaluate('variableCsv(period(),"temp",-1)').split('\r\n');
 assert.ok(vc[0].startsWith('\uFEFFDate/Time,"'));assert.equal(vc[0].split('","').length,P.zones.filter(z=>Array.isArray(z.temp)&&z.temp.some(Number.isFinite)).length);
 assert.equal(vc.length,P.dates.length+2);
 assert.equal(evaluate('variableCsv(period(),"outside",-1)').split('\r\n')[0],'\uFEFFDate/Time,"Environment:Site Outdoor Air Drybulb Temperature [C](Hourly)"');
 const legacy=(p=>{ // the pre-v2 writer, kept here as the byte-compatibility reference
  const labels=['Date/Time'],columns=[],fields={temp:'Zone Mean Air Temperature [C]',heat:'Zone Air System Sensible Heating Energy [kWh]',
   cool:'Zone Air System Sensible Cooling Energy [kWh]',vent:'Zone Ventilation Current Density Volume Flow Rate [m3/s]',
   mix:'Zone Mixing Current Density Volume Flow Rate [m3/s]',gain:'Zone Windows Total Heat Gain Rate [W]',
   hsp:'Zone Thermostat Heating Setpoint Temperature [C]',csp:'Zone Thermostat Cooling Setpoint Temperature [C]'};
  const col=(name,series,title)=>{if(!Array.isArray(series)||series.length!==p.dates.length||!series.some(Number.isFinite))return;
   name=name.replace(/[\x00-\x1f\uFEFF]/g,' ').trim().replace(/^[=+@\-＝＋＠－]/u,"'$&");labels.push('"'+name.replace(/"/g,'""')+':'+title+'(Hourly)"');columns.push(series)};
  col('Environment',p.outside,'Site Outdoor Air Drybulb Temperature [C]');
  for(const z of p.zones)for(const [k,title] of Object.entries(fields))col(z.name,z[k],title);
  const out=[labels.join(',')];
  p.dates.forEach((st,i)=>out.push([st.slice(0,5).replace('-','/')+' '+String(+st.slice(6,8)+1).padStart(2,'0')+':00:00',...columns.map(a=>Number.isFinite(a[i])?a[i]:'')].join(',')));
  return '\uFEFF'+out.join('\r\n')+'\r\n';
 })(P);
 assert.equal(evaluate('hourlyCsv(period())'),legacy);
 // Compare: this report's own exports must give no change.
 const ownJson=evaluate('summaryJson()'),ownCsv=evaluate('hourlyCsv(period())');
 for(const [text,name] of [[ownJson,'own.json'],[ownCsv,'own.csv']]){
  const B=evaluate(`parseRun(${JSON.stringify(text)},${JSON.stringify(name)})`);
  ctx.__B=B;const cr=rd(evaluate('compareRows(cachedSummary(period()),__B)'));
  assert.ok(cr.length>=9);
  for(const r of cr)assert.ok(r.verdict==='same'||r.verdict==='none','delta '+r.en+' '+r.delta+' '+name);
 }
 n.compareFile.files=[{name:'own.json',size:ownJson.length,text:()=>Promise.resolve(ownJson)}];
 await n.compareFile.onchange();
 assert.equal(n.compareResults.hidden,false);assert.match(n.compareStatus.textContent,/0 worse/);assert.ok(n.compareRows.children.length>=9);
 assert.equal(n.compareCsv.disabled,false);
 const cc=capture(()=>n.compareCsv.onclick());assert.equal(cc.name,'Greenhouse-comparison.csv');assert.match(cc.text,/Metric.*Verdict/);
 // A run that is worse: more hours above the limit.
 const j=JSON.parse(ownJson);j.periods[0].focus_zone.hours_above_limit+=10;j.periods[0].focus_zone.plant_band_hours=Math.max(0,j.periods[0].focus_zone.plant_band_hours-1);
 n.compareFile.files=[{name:'worse.json',size:5,text:()=>Promise.resolve(JSON.stringify(j))}];await n.compareFile.onchange();
 const rowOf=n.compareRows.children.find(r=>r.children[0].textContent==='Hours above limit');
 assert.match(rowOf.children[4].textContent,/Worse/);assert.match(rowOf.children[3].textContent,/\+10/);assert.match(n.compareStatus.textContent,/[1-9]\d* worse/);
 // Limits that differ produce a warning, not an error.
 j.periods[0].focus_zone.limits_c=[0,40];n.compareFile.files=[{name:'limits.json',size:5,text:()=>Promise.resolve(JSON.stringify(j))}];await n.compareFile.onchange();
 assert.match(n.compareStatus.textContent,/not directly comparable/);assert.equal(n.compareStatus.dataset.state,'warn');
 // Bad files give a clear message and no results.
 for(const [text,name,pattern] of [['not json {{','x.json',/valid JSON/],['{"schema":"other"}','x.json',/not a Greenhouse Lab summary/],['','e.csv',/empty/],['a,b\n1,2\n','x.csv',/Date\/Time/],['Date/Time,X\n01/01 01:00:00,5\n','y.csv',/Zone Mean Air Temperature/]]){
  n.compareFile.files=[{name,size:text.length,text:()=>Promise.resolve(text)}];await n.compareFile.onchange();
  assert.match(n.compareStatus.textContent,pattern);assert.equal(n.compareStatus.dataset.state,'error');assert.equal(n.compareResults.hidden,true);
 }
 // A summary JSON of the wrong shape names the field instead of failing inside the page.
 const load=async(name,text)=>{n.compareFile.files=[{name,size:text.length,text:()=>Promise.resolve(text)}];await n.compareFile.onchange()};
 for(const [mutate,pattern] of [[x=>{x.limits_c='5-35'},/expected shape \(limits_c\)/],[x=>{x.plant_band_c=[10]},/expected shape \(plant_band_c\)/],
   [x=>{x.periods[0].focus_zone.peak_c='hot'},/periods\[0\]\.focus_zone\.peak_c/],[x=>{x.periods[0].monthly={}},/periods\[0\]\.monthly/],
   [x=>{x.periods[0].values.sensible_heating_kwh=[1]},/values\.sensible_heating_kwh/],[x=>{x.periods[0].focus_zone=null},/focus_zone/]]){
  const bad=JSON.parse(ownJson);mutate(bad);await load('bad.json',JSON.stringify(bad));
  assert.match(n.compareStatus.textContent,pattern);assert.equal(n.compareStatus.dataset.state,'error');assert.equal(n.compareResults.hidden,true);
 }
 // A different (hostile) focus zone: values shown as text, verdicts hidden, a clear warning.
 const hostile='<img src=x onerror=alert(1)> & "B"',hz=JSON.parse(ownJson);hz.periods[0].focus_zone.zone=hostile;hz.periods[0].period='Other <b>';
 await load('<script>.json',JSON.stringify(hz));
 assert.equal(n.compareResults.hidden,false);assert.equal(n.compareStatus.dataset.state,'error');assert.match(n.compareStatus.textContent,/Different focus zones/);
 assert.ok(n.compareStatus.textContent.includes(hostile));assert.match(n.compareStatus.textContent,/no period named/);
 assert.ok(n.compareName.textContent.includes('<script>.json'));
 for(const r of n.compareRows.children)assert.equal(r.children[4].textContent,'—');
 // A version-1 summary (no monthly block) hides the monthly comparison.
 const v1=JSON.parse(ownJson);for(const s of v1.periods)delete s.monthly;await load('v1.json',JSON.stringify(v1));
 assert.equal(n.compareMonths.hidden,true);assert.equal(n.compareMonthsTitle.hidden,true);assert.match(n.compareStatus.textContent,/0 worse/);
 await load('own.json',ownJson);assert.equal(n.compareMonths.hidden,false);
 // CSV: sub-hourly, repeated hours and a missing focus zone are refused with a reason.
 const fzName=P.zones[fi].name,head='Date/Time,"'+fzName.replace(/"/g,'""')+':Zone Mean Air Temperature [C](Hourly)"\n';
 for(const [rows,pattern] of [['01/01 01:15:00,5\n',/not on the hour/],['01/01 01:00:00,5\n01/01 01:00:00,6\n',/at least one whole hour/],['01/01 02:00:00,5\n01/01 01:00:00,6\n',/at least one whole hour/]]){
  await load('sub.csv',head+rows);assert.match(n.compareStatus.textContent,pattern);assert.equal(n.compareStatus.dataset.state,'error');
 }
 await load('other.csv','Date/Time,"<i>OTHER</i>:Zone Mean Air Temperature [C](Hourly)"\n01/01 01:00:00,5\n');
 assert.match(n.compareStatus.textContent,/no zone named/);assert.ok(n.compareStatus.textContent.includes('<i>OTHER</i>'));
 // Hostile zone names in the new sections stay text.
 // Hostile zone names stay text: the page never parses strings as HTML, and the new sections show them literally.
 assert.doesNotMatch(code,/\.(?:inner|outer)HTML\b|insertAdjacentHTML|document\.write/);
 if(!real){
  const evil='<img src=x onerror=alert(1)>';evaluate(`period().zones[period().focus||0].name=${JSON.stringify(evil)};summaries.clear()`);n.high.oninput();
  assert.ok(n.monthScope.textContent.includes(evil));assert.ok(n.verdict.textContent.includes(evil));
  assert.ok(evaluate('variableCsv(period(),"temp",-1)').includes('<img src=x onerror=alert(1)>:Zone Mean Air Temperature'));
  evaluate(`period().zones[period().focus||0].name='Bay A';summaries.clear()`);n.high.oninput();
 }
 // A CSV from EnergyPlus: quotes, CRLF, J energy, 24:00 interval end.
 const FZ=fzName.toUpperCase().replace(/"/g,'""'),e1='\uFEFFDate/Time,"'+FZ+':Zone Mean Air Temperature [C](Hourly)","'+FZ+':Zone Air System Sensible Heating Energy [J](Hourly)"\r\n 01/01  23:00:00,40,7200000\r\n 01/01  24:00:00,20,0\r\n';
 const eb=rd(evaluate(`(()=>{const p=parseCsvRun(${JSON.stringify(e1)});return {dates:p.dates,heat:p.zones[0].heat,temp:p.zones[0].temp}})()`));
 assert.deepEqual(eb.dates,['01-01 22:00','01-01 23:00']);assert.deepEqual(eb.heat,[2,0]);
 n.compareClear.onclick();assert.equal(n.compareResults.hidden,true);assert.equal(n.compareStatus.textContent,'');
 // Export.
 const keys=Array.from(n.exportVar.options).map(o=>o.value);
 assert.ok(keys.includes('temp')&&keys.includes('outside'));assert.equal(keys.includes('shadeOn'),evaluate('period().zones.some(z=>Array.isArray(z.shadeOn))'));
 n.exportVar.value='temp';n.exportZone.value='-1';n.exportVar.onchange();
 assert.match(n.exportInfo.textContent,new RegExp('^\\d+ columns × '+P.dates.length.toLocaleString('en-US')+' hours$'));
 const ex=capture(()=>n.exportGo.onclick());assert.match(ex.name,/^Greenhouse-temp-/);assert.equal(ex.text.split('\r\n').length,P.dates.length+2);
 // Shade card and the automatic badge, only for a zone with shadeOn.
 evaluate("Object.assign(period().zones[period().focus||0],{shadeOn:period().dates.map((_,i)=>i%2?1:0)});period().zones[period().focus||0].control={...period().zones[period().focus||0].control,autoShade:true};summaries.clear()");
 n.high.oninput();
 const card=find(n.glanceBody,e=>e.children&&e.children[0]&&e.children[0].textContent==='Ventilation and shade');
 assert.ok(card,'shade card');assert.match(card.textContent,/Automatic \(EMS\)/);assert.match(card.textContent,/shade down · mean on \d+%/);
 assert.ok(JSON.parse(evaluate('summaryJson()')).periods[0].focus_zone.shade_down_hours>0);
 assert.ok(Array.from(n.exportVar.options).some(o=>o.value==='shadeOn'));
 evaluate("delete period().zones[period().focus||0].shadeOn;delete period().zones[period().focus||0].control.autoShade;summaries.clear()");n.high.oninput();
 assert.ok(!JSON.parse(evaluate('summaryJson()')).periods[0].focus_zone.hasOwnProperty('shade_down_hours'));
 // Persian still works end to end.
 setLang(true);assert.match(n.verdict.textContent.replace(/ /g,' '),/بازهٔ مناسب گیاه/);
 assert.equal(document.documentElement.dir,'rtl');setLang(false);
 if(!real){
  // Hand-checked against the five-hour mock: Bay A 12,37,39,19 (Jan) and 4 (Feb), limits 5-35, plant band 10-30.
  // Room heating in January has a missing hour, so its sum is null (a dash), as in the loads section.
  const m=rd(evaluate('monthlyStats(period(),period().zones[0],5,35,period().zones[1])'));
  assert.deepEqual(m,[{month:'01',hours:4,valid_hours:4,hours_above_limit:2,hours_below_limit:0,degree_hours_above_limit:6,degree_hours_below_limit:0,plant_band_hours:2,minimum_c:12,mean_c:26.75,peak_c:39,vent_hours:0,heating_kwh:null,cooling_kwh:3},
   {month:'02',hours:1,valid_hours:1,hours_above_limit:0,hours_below_limit:1,degree_hours_above_limit:0,degree_hours_below_limit:1,plant_band_hours:0,minimum_c:4,mean_c:4,peak_c:4,vent_hours:0,heating_kwh:0,cooling_kwh:3}]);
  assert.equal(n.verdict.textContent.replace(/ /g,' '),'Bay A is in the plant band (10–30 °C) for 40% of 5 h. Main risk: overheating — 2 h above 35 °C (peak 39.0 °C on 01-01 03:00).');
  const cards=n.glanceBody.children;
  assert.equal(cards.length,5);
  assert.equal(cards[0].children[0].textContent,'Hours in plant band 10–30 °C');assert.equal(cards[0].children[1].textContent,'2 h');assert.match(cards[0].textContent,/40% of 5 h/);
  assert.equal(cards[1].children[1].textContent,'2 h');assert.match(cards[1].textContent,/6\.0 °C·h above/);assert.match(cards[1].textContent,/What this means:.*What to try:/);
  assert.equal(cards[2].children[1].textContent,'1 h');assert.equal(cards[3].children[1].textContent,'39.0 / 4.0 °C');
  assert.match(cards[3].textContent,/Peak 01-01 03:00 · minimum 02-01 00:00/);assert.match(cards[4].textContent,/8\.00 · 6\.00 kWh/);
  // The peak button selects the peak hour again after the reader moved away.
  n.chart.onkeydown({key:'ArrowRight',preventDefault(){}});
  const jump=find(n.glanceBody,e=>e.id==='peakJump');assert.ok(jump);n.chart.onkeydown({key:'ArrowRight',preventDefault(){}});jump.onclick();
  assert.match(n.diagnosis.textContent,/01-01 03:00/);assert.equal(evaluate('zoomed'),false);
  // With a room: verdict sentence and room card; monthly heating comes from the room.
  evaluate("period().room=1;period().zones[1].band=[20,28];summaries.clear()");n.high.oninput();
  assert.match(n.verdict.textContent.replace(/ /g,' '),/ Room needs 8\.00 kWh heating and 6\.00 kWh cooling\.$/);
  // January room heating has a missing hour (null); its cooling is complete (1+0+2+0).
  {const m0=JSON.parse(evaluate('summaryJson()')).periods[0].monthly[0];assert.equal(m0.heating_kwh,null);assert.equal(m0.cooling_kwh,3)}
  assert.match(find(n.glanceBody,e=>e.children&&e.children[0]&&/^Room: heating/.test(e.children[0].textContent)).textContent,/8\.00 · 6\.00 kWh/);
  evaluate("delete period().room;delete period().zones[1].band;summaries.clear()");n.high.oninput();
  // Monthly table: one row per month, totals, and the selected month highlighted.
  assert.equal(n.monthRows.children.length,2);assert.match(n.monthRows.children[0].textContent,/01 · January/);
  assert.match(n.monthFoot.textContent,/Total/);
  n.month.selectedIndex=2;n.month.oninput();assert.equal(n.monthRows.children[1]['aria-current'],'true');assert.equal(n.monthRows.children[0]['aria-current'],undefined);
  assert.ok(Array.from(n.exportRange.options).some(o=>o.value==='month'));
  n.month.selectedIndex=0;n.month.oninput();
  const mc=capture(()=>n.monthCsv.onclick());assert.match(mc.name,/^Greenhouse-monthly-/);assert.equal(mc.text.split('\r\n')[0],'\uFEFFmonth,hours,valid_hours,hours_above_limit,hours_below_limit,degree_hours_above_limit,degree_hours_below_limit,plant_band_hours,minimum_c,mean_c,peak_c,vent_hours,heating_kwh,cooling_kwh');
  // Same numbers as Ruby: the shared fixture gives exactly the values the measure registers
  // (tests/native_measures.rb runs the measure on the same data), including Ruby's rounding of halves.
  {
   const fx=require('./fixtures/report_summary.json');
   for(const [x,y] of fx.rounding)assert.equal(evaluate(`r2(${x})`),y,`r2(${x}) must equal Ruby ${x}.round(2)`);
   const fp={name:'Fixture',dates:fx.dates,outside:fx.outside,focus:0,room:1,
     zones:fx.zones.map((z,i)=>i===1?Object.assign({},z,{band:fx.room_band}):Object.assign({},z))};
   const got=JSON.parse(evaluate(`(()=>{const saved=[data.low,data.high,data.plantLow,data.plantHigh];
     Object.assign(data,{low:${fx.low},high:${fx.high},plantLow:${fx.plant_low},plantHigh:${fx.plant_high}});
     try{return JSON.stringify(summarize(${JSON.stringify(fp)}).values)}
     finally{[data.low,data.high,data.plantLow,data.plantHigh]=saved}})()`));
   assert.deepEqual(got,fx.expected);
  }
 }
 setLang(wasFa);
 console.log('PASS executive summary, monthly stats, compare runs, export, shade card and palette');
})().catch(e=>{console.error(e);process.exit(1)});
