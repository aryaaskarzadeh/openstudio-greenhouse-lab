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
 assert.equal(n.loadHeat.textContent,annual?'2475.51 kWh':'14.93 kWh');
 assert.equal(n.loadCool.textContent,annual?'400.23 kWh':'0.46 kWh');
 assert.match(n.diagnosis.textContent,annual?/47\.38 °C/:/43\.32 °C/);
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
 assert.match(n.advice.textContent,/summer_start/);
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
 assert.ok(n.glanceBody.textContent.includes(evaluate('summarize(period()).focus_zone.zone')));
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

