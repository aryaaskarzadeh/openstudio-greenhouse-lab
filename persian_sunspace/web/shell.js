/* Greenhouse Lab app shell: navigation, home, study wizard, settings, about, status bar. English and Persian. */
(function(root){
'use strict';
const A=root.GLApp,intl=root.ToolkitLocale;
if(!A||typeof document==='undefined')return;
const $=id=>document.getElementById(id);
const L=(en,fa)=>intl.lang==='fa'?fa:en;
const fmt=v=>A.fa.format(v);
function el(tag,props,...kids){
  const x=document.createElement(tag);
  for(const [k,v] of Object.entries(props||{})){if(k==='class')x.className=v;else if(k==='text')x.textContent=v;else if(k.startsWith('on'))x[k]=v;else x.setAttribute(k,v);}
  for(const k of kids.flat())if(k!=null)x.append(k);
  return x;
}
const post=(url,body)=>A.api(url,{method:'POST',body:JSON.stringify(body||{})});
const fail=e=>A.status(e.message||String(e),true);

/* ---------- views, theme, status bar ---------- */
let current='home',lastStatus=null;
function showView(name){
  current=name;
  document.querySelectorAll('.view').forEach(v=>v.hidden=v.id!=='view-'+name);
  document.querySelectorAll('#nav button').forEach(b=>b.classList.toggle('active',b.dataset.view===name));
  if(['home','settings','about'].includes(name))A.clearStatus();
  if(name==='home')renderHome();
  if(name==='settings')loadSettings();
  if(name==='about')renderAbout();
  $('content').scrollTop=0;
}
root.showView=showView;
document.querySelectorAll('#nav button').forEach(b=>b.addEventListener('click',()=>{
  const v=b.dataset.view;
  if(v==='results'){A.setTab('data');}else if(v==='compare'){A.setTab('model');}else showView(v);
}));

const media=root.matchMedia?root.matchMedia('(prefers-color-scheme: dark)'):null;
let themePref='system';
function applyTheme(pref){
  themePref=['light','dark','system'].includes(pref)?pref:'system';
  const dark=themePref==='dark'||(themePref==='system'&&media&&media.matches);
  document.documentElement.setAttribute('data-theme',dark?'dark':'light');
  document.querySelectorAll('[data-theme-set]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.themeSet===(dark?'dark':'light'))));
  if($('set-theme'))$('set-theme').value=themePref;
  try{localStorage.setItem('gl-theme',themePref);}catch{}
}
if(media)media.addEventListener('change',()=>{if(themePref==='system')applyTheme('system');});
document.querySelectorAll('[data-theme-set]').forEach(b=>b.onclick=()=>{applyTheme(b.dataset.themeSet);post('/api/settings',{theme:b.dataset.themeSet}).catch(()=>{});});
let savedTheme='system';try{savedTheme=localStorage.getItem('gl-theme')||'system';}catch{}
applyTheme(savedTheme);

let info=null;
async function refreshStatus(){
  try{info=await A.api('/api/status');}catch(e){return;}
  renderStatusBar();
  A.setEngine(info.openstudio);
}
function renderStatusBar(){
  if(!info)return;
  const os=$('sb-os');
  os.className=info.openstudio?'good':'bad';
  os.textContent=info.openstudio
    ?'OpenStudio '+(info.version||'')+(info.energyplus?' · EnergyPlus '+info.energyplus:'')
    :L('OpenStudio not found (Settings)','OpenStudio پیدا نشد (تنظیمات)');
  os.title=info.cli||'';
  $('sb-folder').textContent=L('Results: ','نتایج: ')+info.results_dir;
  $('sb-folder').title=info.results_dir;
  $('sb-version').textContent='Greenhouse Lab '+info.app_version;
}

/* ---------- home ---------- */
async function renderHome(){
  try{
    const {recent}=await A.api('/api/recent');
    const box=$('recent-list');A.empty(box);
    $('recent-clear').hidden=!recent.length;
    if(!recent.length)box.append(el('p',{class:'empty',text:L('Nothing yet. Open a results file or start a study.','هنوز چیزی نیست. یک فایل نتایج باز کنید یا مطالعه‌ای شروع کنید.')}));
    for(const r of recent){
      box.append(el('div',{class:'item'},
        el('span',{class:'name',text:r.name}),
        el('span',{class:'kind',text:r.kind==='study'?L('study','مطالعه'):L('results','نتایج')}),
        el('span',{class:'path',text:r.path,title:r.path}),
        el('button',{text:L('Open','باز کردن'),onclick:()=>openRecent(r)}),
        el('button',{class:'quiet',text:L('Remove','حذف'),onclick:async()=>{await post('/api/recent/remove',{path:r.path});renderHome();}})));
    }
  }catch(e){fail(e);}
  try{
    const {templates}=await A.api('/api/templates');
    $('home-templates').hidden=!templates.length;
    const box=$('template-list');A.empty(box);
    for(const t of templates){
      const name=typeof t.name==='object'?(t.name[intl.lang]||t.name.en):t.name;
      const text=typeof t.description==='object'?(t.description[intl.lang]||t.description.en||''):t.description;
      box.append(el('div',{class:'item'},el('span',{class:'name',text:name}),el('span',{class:'path',text}),el('button',{text:L('Open','باز کردن'),onclick:()=>openTemplate(t.id)})));
    }
  }catch(e){}
}
async function openRecent(r){
  try{
    if(r.kind==='study'){
      const d=await post('/api/open-path',{kind:'study',path:r.path});
      W.studyId=d.id;W.studyName=d.name;W.result={report:d.report,sql:d.sql,steps:[],explain:null,folder:r.path};W.model=null;
      showView('study');setStep(5);
    }else{
      A.status(L('Reading the file…','در حال خواندن فایل…'));
      A.loadData(await post('/api/open-path',{kind:'results',path:r.path}));
    }
  }catch(e){fail(e);renderHome();}
}
async function openTemplate(id){
  try{
    const d=await post('/api/template/open',{id});
    resetStudy();
    useModel(d.model);W.templateWeather=d.weather_name||'';
    showView('study');setStep(2);
  }catch(e){fail(e);}
}
$('home-open-results').onclick=()=>$('output-file').click();
$('home-results-path-go').onclick=async()=>{
  const path=$('home-results-path').value.trim();if(!path)return;
  try{A.status(L('Reading the file…','در حال خواندن فایل…'));A.loadData(await post('/api/open-path',{kind:'results',path}));}catch(e){fail(e);}
};
$('home-new-study').onclick=()=>{showView('study');setStep(W.step||1);};
$('recent-clear').onclick=async()=>{await post('/api/recent/clear');renderHome();};

/* ---------- study wizard ---------- */
const W={step:1,model:null,weather:null,checkKey:'',check:null,studyId:null,studyName:'',result:null,job:null,rec:null};
function resetStudy(){Object.assign(W,{step:1,model:null,weather:null,checkKey:'',check:null,studyId:null,studyName:'',result:null,job:null});
  $('st-model-info').hidden=true;$('st-weather-info').hidden=true;$('st-zones').hidden=true;$('st1-next').disabled=true;
  $('st-run-log').hidden=true;$('st-run-failure').hidden=true;$('st-run-bar').hidden=true;$('st-run-message').textContent='';$('st4-next').hidden=true;$('st-run-start').disabled=false;
  $('st-report-frame').hidden=true;$('st-report-frame').removeAttribute('src');}
const HINTS={1:['Choose your model and weather file.','مدل و فایل آب‌وهوا را انتخاب کنید.'],2:['Checking the model before the run.','بررسی مدل پیش از اجرا.'],3:['Choose the settings for this study.','تنظیمات این مطالعه را انتخاب کنید.'],4:['Ready to run.','آمادهٔ اجرا.'],5:['The study is ready to review.','مطالعه آمادهٔ بررسی است.']};
function stepHint(){const h=HINTS[W.step];A.status(L(h[0],h[1]));}
function setStep(n){
  W.step=n;
  document.querySelectorAll('.step').forEach(s=>s.hidden=s.id!=='step-'+n);
  document.querySelectorAll('#stepper li').forEach(li=>{const k=+li.dataset.step;li.classList.toggle('current',k===n);li.classList.toggle('done',k<n);});
  stepHint();
  if(n===2)startCheck();
  if(n===3)prepareSettings();
  if(n===4)prepareRun();
  if(n===5)renderResult();
  $('content').scrollTop=0;
}
document.querySelectorAll('[data-back]').forEach(b=>b.onclick=()=>setStep(+b.dataset.back));
$('st1-next').onclick=()=>setStep(2);
$('st2-next').onclick=()=>setStep(3);
$('st3-next').onclick=()=>{try{collectConfig();$('st3-error').hidden=true;setStep(4);}catch(e){$('st3-error').textContent=e.message;$('st3-error').hidden=false;}};
$('st4-next').onclick=()=>setStep(5);
$('st-new').onclick=()=>{resetStudy();setStep(1);};

function sunZone(){return W.model&&W.model.zones.find(z=>z.name===$('st-sun').value);}
function standalone(){return $('st-kind').value==='standalone';}
function validPair(){return !!(W.model&&W.weather&&$('st-sun').value&&(standalone()||($('st-room').value&&$('st-room').value!==$('st-sun').value)));}
function refreshStep1(){
  $('st-room-field').hidden=standalone();
  $('st1-next').disabled=!validPair();
  W.checkKey='';
}
function useModel(d){
  W.model=d;W.checkKey='';
  const defaults=A.zoneDefaults(d.zones);
  if(!defaults){W.model=null;throw Error(L('The model has no thermal zones.','مدل زون حرارتی ندارد.'));}
  for(const id of ['st-room','st-sun']){const s=$(id);A.empty(s);for(const z of d.zones)s.append(el('option',{value:z.name,text:z.name+' · '+fmt(z.area_m2)+' m²'}));}
  $('st-kind').value=defaults.kind;$('st-kind').disabled=d.zones.length===1;
  $('st-room').value=defaults.room;$('st-sun').value=defaults.sun;
  $('st-zones').hidden=false;
  $('st-model-info').textContent=d.name+' · '+d.zones.length+L(' thermal zone(s)',' زون حرارتی')+(d.version?' · OpenStudio '+d.version:'');
  $('st-model-info').hidden=false;
  try{A.applyModel(d);}catch(e){}
  refreshStep1();
}
function useWeather(d){
  W.weather=d;W.checkKey='';
  $('st-weather-info').textContent=d.name;$('st-weather-info').hidden=false;
  try{A.applyWeather(d);}catch(e){}
  refreshStep1();
}
async function loadModel(promise){
  W.model=null;$('st1-next').disabled=true;
  try{A.status(L('Reading the model zones…','در حال خواندن زون‌های مدل…'));useModel(await promise);A.status(L('Check the project type and the greenhouse zone.','نوع پروژه و زون گلخانه را بررسی کنید.'));}
  catch(e){fail(e);}
}
async function loadWeather(promise){
  W.weather=null;$('st1-next').disabled=true;
  try{useWeather(await promise);A.status(L('Weather file is ready.','فایل آب‌وهوا آماده است.'));}catch(e){fail(e);}
}
$('st2-weather-file').onchange=async e=>{if(e.target.files[0]){await loadWeather(A.upload(e.target.files[0],'/api/weather'));if(W.weather)startCheck();}};
$('st-model-file').onchange=e=>{if(e.target.files[0])loadModel(A.upload(e.target.files[0],'/api/model'));};
$('st-weather-file').onchange=e=>{if(e.target.files[0])loadWeather(A.upload(e.target.files[0],'/api/weather'));};
$('st-model-path-go').onclick=()=>{const p=$('st-model-path').value.trim();if(p)loadModel(post('/api/open-path',{kind:'model',path:p}));};
$('st-weather-path-go').onclick=()=>{const p=$('st-weather-path').value.trim();if(p)loadWeather(post('/api/open-path',{kind:'weather',path:p}));};
for(const id of ['st-kind','st-room','st-sun'])$(id).onchange=refreshStep1;

/* step 2: check */
const SEV={error:['Error','خطا'],warning:['Warning','هشدار'],info:['Info','اطلاع']};
function renderFindings(){
  const box=$('st-findings');A.empty(box);
  const c=W.check;if(!c)return;
  const lang=intl.lang==='fa'?'fa':'en';
  const card=f=>{const t=f[lang]||f.en;
    return el('div',{class:'finding '+f.severity},
      el('div',{},el('span',{class:'sev',text:SEV[f.severity]?SEV[f.severity][lang==='fa'?1:0]:f.severity}),el('b',{text:t.title}),f.object?el('span',{class:'muted',text:'  ·  '+f.object}):null),
      t.explain?el('div',{text:t.explain}):null,t.fix&&f.severity!=='info'?el('div',{class:'fix',text:L('What to do: ','راه‌حل: ')+t.fix}):null);};
  const important=c.findings.filter(f=>f.severity!=='info'),infos=c.findings.filter(f=>f.severity==='info');
  if(!important.length)box.append(el('div',{class:'finding info'},el('b',{text:L('No problems found.','مشکلی پیدا نشد.')})));
  important.forEach(f=>box.append(card(f)));
  if(infos.length)box.append(el('details',{},el('summary',{text:L('Information ('+infos.length+')','اطلاعات ('+fmt(infos.length)+')')}),...infos.map(card)));
  const n=c.counts||{};
  $('st-check-summary').textContent=L(`${n.error||0} error(s), ${n.warning||0} warning(s), ${n.info||0} info`,`${fmt(n.error||0)} خطا، ${fmt(n.warning||0)} هشدار، ${fmt(n.info||0)} اطلاع`);
  $('st-continue-wrap').hidden=!(n.error>0);
  $('st2-next').disabled=n.error>0&&!$('st-continue').checked;
  $('st-check-engine').textContent=c.engine==='doctor'
    ?L('Checked with the Greenhouse Lab Model Doctor measure through OpenStudio.','با اندازه‌گیر Model Doctor از طریق OpenStudio بررسی شد.')
    :L('OpenStudio could not be used, so only the built-in quick checks ran.','OpenStudio استفاده نشد؛ فقط بررسی‌های سریع داخلی انجام شد.');
  const link=$('st-doctor-report');link.hidden=c.report!=='doctor';if(W.checkJob)link.href='/api/study/'+W.checkJob+'/report?which=doctor';
}
$('st-continue').onchange=renderFindings;
async function startCheck(){
  const need=!W.weather&&!!W.model;$('st2-need-weather').hidden=!need;$('st-check-run').parentElement.hidden=need;
  if(need){$('st2-weather-text').textContent=L('The template does not include a weather file. Choose an EPW file'+(W.templateWeather?' (the workflow names '+W.templateWeather+')':'')+' to continue.','الگو فایل آب‌وهوا ندارد. برای ادامه یک فایل EPW انتخاب کنید'+(W.templateWeather?' (گردش‌کار '+W.templateWeather+' را نام برده است)':'')+'.');$('st2-next').disabled=true;return;}
  if(!validPair())return setStep(1);
  const key=[W.model.id,W.weather.id,$('st-sun').value].join('|');
  if(W.checkKey===key&&W.check)return renderFindings();
  W.check=null;A.empty($('st-findings'));$('st2-next').disabled=true;$('st-check-run').disabled=true;
  $('st-check-bar').hidden=false;$('st-check-bar').classList.add('indeterminate');$('st-check-summary').textContent=L('Checking…','در حال بررسی…');
  try{
    const {id}=await post('/api/study/check',{model_id:W.model.id,weather_id:W.weather.id,zone:$('st-sun').value,language:intl.lang});
    const job=await waitJob(id);
    if(job.status!=='complete')throw Error(L(job.message,job.message_fa||job.message));
    W.check=job.result;W.checkKey=key;W.checkJob=id;
  }catch(e){fail(e);W.check={engine:'python',findings:[],counts:{error:0,warning:0,info:0},report:null};}
  $('st-check-bar').hidden=true;$('st-check-run').disabled=false;
  renderFindings();
}
$('st-check-run').onclick=()=>{W.checkKey='';startCheck();};
async function waitJob(id,onUpdate){
  let since=0;
  for(;;){
    const j=await A.api('/api/job/'+id+'?since='+since);
    since=j.next;if(onUpdate)onUpdate(j);
    if(j.status!=='running')return j;
    await new Promise(r=>setTimeout(r,j.kind==='study'?700:400));
  }
}

/* step 3: settings */
const PROFILE_LABELS={recommended:['Recommended (automatic)','پیشنهادی (خودکار)'],tutorial:['Tutorial','آموزشی'],custom:['Custom','سفارشی']};
const profileLabel=k=>{const l=PROFILE_LABELS[k];return l?L(l[0],l[1]):k;};
function profileSettings(){
  const p=document.querySelector('input[name=profile]:checked').value;
  const base=p==='tutorial'?W.rec.tutorial:W.rec.settings;
  return {profile:p,settings:JSON.parse(JSON.stringify(base))};
}
function summaries(){
  if(!W.rec)return;
  const {profile,settings:s}=profileSettings();
  const custom=profile==='custom'?readCustom():{};
  const pick=(v,k)=>custom[k]!=null&&custom[k]!==''?custom[k]:v;
  const b=s.barrels,sh=s.shade,v=s.vent,x=s.exchange;
  $('part-barrels').textContent=L(`${pick(b.count,'barrels_count')} barrels of ${pick(b.liters_each,'barrels_liters')} L`,`${fmt(pick(b.count,'barrels_count'))} بشکه، هر کدام ${fmt(pick(b.liters_each,'barrels_liters'))} لیتر`);
  const auto=sh.shade_control==='automatic'&&profile!=='tutorial';
  $('part-shade').textContent=auto
    ?L(`Automatic: closes above ${pick(sh.shade_setpoint_c,'shade_setpoint_c')} °C, transmittance ${pick(sh.solar_transmittance,'shade_transmittance')}`,`خودکار: بالای ${fmt(pick(sh.shade_setpoint_c,'shade_setpoint_c'))} درجه بسته می‌شود`)
    :L(`Seasonal, ${pick(sh.summer_start,'shade_start')} to ${pick(sh.summer_end,'shade_end')}, transmittance ${pick(sh.solar_transmittance,'shade_transmittance')}`,`فصلی، از ${pick(sh.summer_start,'shade_start')} تا ${pick(sh.summer_end,'shade_end')}`);
  $('part-vent').textContent=L(`Opens above ${pick(v.threshold,'vent_threshold')} °C, ${pick(v.clear_area_m2,'vent_area_m2')} m² clear area`,`بالای ${fmt(pick(v.threshold,'vent_threshold'))} درجه باز می‌شود، ${fmt(pick(v.clear_area_m2,'vent_area_m2'))} متر مربع`);
  $('part-exchange').textContent=L(`${pick(x.exchange_flow_m3s,'exchange_flow_m3s')} m³/s when the greenhouse is ${pick(x.exchange_delta_c,'exchange_delta_c')} °C warmer, up to ${pick(x.exchange_max_c,'exchange_max_c')} °C`,`${fmt(pick(x.exchange_flow_m3s,'exchange_flow_m3s'))} متر مکعب بر ثانیه وقتی گلخانه ${fmt(pick(x.exchange_delta_c,'exchange_delta_c'))} درجه گرم‌تر است`);
  $('profile-recommended-text').textContent=(W.rec.objective?W.rec.objective[intl.lang==='fa'?'fa':'en']:'');
}
function readCustom(){
  const out={};
  document.querySelectorAll('[data-custom]').forEach(i=>{const v=i.value.trim();if(v!=='')out[i.dataset.custom]=i.type==='number'?Number(v):v;});
  return out;
}
async function prepareSettings(){
  if(!W.rec){try{W.rec=await A.api('/api/recommended');}catch(e){return fail(e);}
    const base=W.rec.settings;
    const defaults={barrels_count:base.barrels.count,barrels_liters:base.barrels.liters_each,shade_transmittance:base.shade.solar_transmittance,shade_setpoint_c:base.shade.shade_setpoint_c,shade_start:base.shade.summer_start,shade_end:base.shade.summer_end,vent_threshold:base.vent.threshold,vent_area_m2:base.vent.clear_area_m2,exchange_flow_m3s:base.exchange.exchange_flow_m3s,exchange_delta_c:base.exchange.exchange_delta_c,exchange_max_c:base.exchange.exchange_max_c};
    document.querySelectorAll('[data-custom]').forEach(i=>{i.value=defaults[i.dataset.custom];});}
  // Summer Window opens through any exterior window (operable ones first) or all windows of the zone.
  const z=sunZone(),names=z?(z.vent_names||z.operable_names||[]):[];
  const sel=$('st-vent-window');A.empty(sel);
  const operable=new Set(z&&z.operable_names||[]),whole=names.length?'All windows in '+z.name:null;
  for(const n of names.filter(n=>operable.has(n)))sel.append(el('option',{value:n,text:n}));
  if(whole)sel.append(el('option',{value:whole,text:L('All windows of '+z.name,'همهٔ پنجره‌های '+z.name)}));
  for(const n of names.filter(n=>!operable.has(n)))sel.append(el('option',{value:n,text:n}));
  if(names.includes('East Vent'))sel.value='East Vent';
  else if(whole&&!operable.size)sel.value=whole;
  const ventBox=document.querySelector('[data-part=vent]');
  ventBox.disabled=!names.length;if(!names.length)ventBox.checked=false;
  $('st-vent-window-wrap').hidden=!names.length||!ventBox.checked;
  const ex=document.querySelector('[data-part=exchange]');ex.disabled=standalone();if(standalone())ex.checked=false;
  document.querySelectorAll('.room-limit').forEach(l=>l.hidden=standalone());
  $('custom-fields').hidden=document.querySelector('input[name=profile]:checked').value!=='custom';
  summaries();
}
document.querySelectorAll('input[name=profile]').forEach(i=>i.onchange=prepareSettings);
document.querySelectorAll('[data-custom]').forEach(i=>i.oninput=summaries);
document.querySelector('[data-part=vent]').onchange=()=>{$('st-vent-window-wrap').hidden=!document.querySelector('[data-part=vent]').checked;};
function num(id,label){const v=Number($(id).value);if($(id).value.trim()===''||!Number.isFinite(v))throw Error(L(label+' must be a number.',label+' باید عدد باشد.'));return v;}
function collectConfig(){
  const parts={};document.querySelectorAll('[data-part]').forEach(c=>parts[c.dataset.part]=c.checked);
  const profile=document.querySelector('input[name=profile]:checked').value;
  const limits={sun_min:num('lim-sun-min',L('Greenhouse minimum','کمینهٔ گلخانه')),sun_max:num('lim-sun-max',L('Greenhouse maximum','بیشینهٔ گلخانه')),plant_min:num('lim-plant-min',L('Plant band minimum','کمینهٔ باند گیاه')),plant_max:num('lim-plant-max',L('Plant band maximum','بیشینهٔ باند گیاه'))};
  if(!standalone()){limits.room_min=num('lim-room-min',L('Room minimum','کمینهٔ اتاق'));limits.room_max=num('lim-room-max',L('Room maximum','بیشینهٔ اتاق'));}
  if(limits.sun_min>=limits.sun_max||limits.plant_min>=limits.plant_max||(limits.room_min!=null&&limits.room_min>=limits.room_max))throw Error(L('Each lower limit must be below its upper limit.','کران پایین باید از کران بالا کمتر باشد.'));
  if(!Object.values(parts).some(Boolean))throw Error(L('Turn on at least one part.','دست‌کم یک بخش را روشن کنید.'));
  const config={model_id:W.model.id,weather_id:W.weather.id,name:W.model.name.replace(/\.osm$/i,''),project_type:$('st-kind').value,sunspace_zone:$('st-sun').value,
    room_zone:standalone()?null:$('st-room').value,profile,parts,limits,language:intl.lang};
  if(profile==='custom')config.custom=readCustom();
  if(parts.vent&&$('st-vent-window').value)config.vent_window=$('st-vent-window').value;
  return config;
}

/* step 4: run */
function prepareRun(){
  let c;try{c=collectConfig();}catch(e){return setStep(3);}
  W.config=c;
  const on=Object.entries(c.parts).filter(([,v])=>v).map(([k])=>({barrels:L('barrels','بشکه‌ها'),shade:L('shade','سایه‌بان'),vent:L('vent','دریچه'),exchange:L('exchange','تبادل هوا')}[k]));
  $('st-run-summary').textContent=L(`${c.name}: ${profileLabel(c.profile)} profile, parts: ${on.join(', ')}. The run takes a few seconds to a few minutes.`,`${c.name}: پروفایل ${profileLabel(c.profile)}، بخش‌ها: ${on.join('، ')}. اجرا چند ثانیه تا چند دقیقه طول می‌کشد.`);
  $('st-run-start').hidden=false;
  if(!info||!info.openstudio){$('st-run-start').disabled=true;$('st-run-message').textContent=L('OpenStudio was not found. Set its path in Settings.','OpenStudio پیدا نشد. مسیر آن را در تنظیمات بگذارید.');}
  else{$('st-run-start').disabled=false;if(W.job==null)$('st-run-message').textContent='';}
}
$('st-run-start').onclick=async()=>{
  let c;try{c=collectConfig();}catch(e){return setStep(3);}
  $('st-run-start').disabled=true;$('st4-back').disabled=true;$('st-run-cancel').hidden=false;$('st4-next').hidden=true;
  $('st-run-failure').hidden=true;W.failMessage=null;const log=$('st-run-log');log.textContent='';log.hidden=false;
  const bar=$('st-run-bar');bar.hidden=false;bar.classList.add('indeterminate');
  try{
    const {id}=await post('/api/study/run',c);
    W.job=id;W.studyId=id;W.studyName=c.name;
    const j=await waitJob(id,j=>{
      $('st-run-message').textContent=L(j.message,j.message_fa||j.message);
      if(j.progress>0){bar.classList.remove('indeterminate');bar.firstElementChild.style.width=Math.round(j.progress*100)+'%';}
      if(j.log.length){log.append(document.createTextNode(j.log.join('\n')+'\n'));log.scrollTop=log.scrollHeight;}
    });
    W.result=j.result||{steps:[],explain:null};W.job=null;
    if(j.status==='complete'){bar.firstElementChild.style.width='100%';setStep(5);}
    else{W.failMessage=L(j.message,j.message_fa||j.message);$('st-run-message').textContent='';A.status(W.failMessage,true);renderFailure();$('st-run-failure').scrollIntoView({block:'start'});}
  }catch(e){fail(e);}
  bar.classList.remove('indeterminate');$('st-run-cancel').hidden=true;$('st4-back').disabled=false;$('st-run-start').disabled=false;
};
$('st-run-cancel').onclick=()=>{if(W.job)post('/api/job/'+W.job+'/cancel').catch(fail);};
function explainBlock(e){
  const lang=intl.lang==='fa'?'fa':'en';
  return el('div',{class:'explain'},el('b',{text:e.title[lang]}),el('div',{text:e.explain[lang]}),el('div',{class:'fix',text:L('What to do: ','راه‌حل: ')+e.fix[lang]}),
    el('pre',{text:e.text}),e.count>1?el('div',{class:'muted',text:L('Repeated '+e.count+' times.','تکرار: '+fmt(e.count)+' بار.')}):null,
    el('div',{class:'links'},...(e.links||[]).slice(0,3).map(l=>el('a',{href:l.url,target:'_blank',rel:'noopener',text:l.title}))));
}
function renderFailure(){
  const box=$('st-run-failure');A.empty(box);if(!W.result||W.step!==4&&!W.failMessage)return;
  const r=W.result,x=r.explain;
  box.hidden=false;
  box.append(el('h3',{text:L('The run did not finish','اجرا کامل نشد')}));
  if(x&&(x.fatal||x.first_problem)){
    box.append(el('p',{text:L('EnergyPlus reported this problem, explained in plain language:','EnergyPlus این مشکل را گزارش کرد؛ توضیح ساده:')}));
    box.append(explainBlock(x.fatal||x.first_problem));
    if(x.fatal&&x.first_problem&&x.first_problem.line!==x.fatal.line)box.append(el('p',{class:'muted',text:L('First problem in the file:','نخستین مشکل در فایل:')}),explainBlock(x.first_problem));
  }else if(W.failMessage)box.append(el('p',{text:W.failMessage}));
  for(const s of r.steps||[])for(const m of s.errors)box.append(el('div',{class:'finding error'},el('b',{text:s.measure}),el('div',{text:m})));
  if(!x&&!(r.steps||[]).some(s=>s.errors.length))box.append(el('p',{class:'muted',text:L('See the log above for details.','برای جزئیات، گزارش بالا را ببینید.')}));
}

/* step 5: results */
function renderResult(){
  const r=W.result||{steps:[],explain:null},box=$('st-result-summary');A.empty(box);
  box.append(el('p',{class:'success',text:L('Finished: ','تمام شد: ')+(W.studyName||'')}));
  if(r.folder)box.append(el('p',{class:'muted',text:L('Saved in ','ذخیره شده در ')+r.folder}));
  if(r.explain&&r.explain.counts)box.append(el('p',{text:L(`EnergyPlus: ${r.explain.counts.warning} warning(s), ${r.explain.counts.severe} severe error(s).`,`EnergyPlus: ${fmt(r.explain.counts.warning)} هشدار، ${fmt(r.explain.counts.severe)} خطای شدید.`)}));
  if(r.steps&&r.steps.length)box.append(el('ul',{},...r.steps.map(s=>el('li',{text:s.measure+' · '+s.result+(s.warnings.length?' · '+L(s.warnings.length+' warning(s)',fmt(s.warnings.length)+' هشدار'):'')}))));
  $('st-show-report').disabled=!r.report;$('st-open-report-window').disabled=!r.report;$('st-show-charts').disabled=!r.sql;
  $('st-compare').hidden=!W.model;
  if(r.report&&!$('st-report-frame').getAttribute('src'))showReport();
}
function reportUrl(){return '/api/study/'+W.studyId+'/report';}
function showReport(){const f=$('st-report-frame');f.src=reportUrl();f.hidden=false;}
$('st-show-report').onclick=showReport;
$('st-open-report-window').onclick=()=>root.open(reportUrl(),'_blank');
$('st-show-charts').onclick=async()=>{try{A.status(L('Reading the results…','در حال خواندن نتایج…'));A.loadData(await A.api('/api/study/'+W.studyId+'/data'));}catch(e){fail(e);}};
$('st-compare').onclick=()=>A.setTab('model');

/* ---------- settings ---------- */
async function loadSettings(){
  try{
    const d=await A.api('/api/settings');
    $('set-cli').value=d.settings.cli_path;$('set-results').value=d.effective.results_dir;
    $('set-lang').value=intl.lang;$('set-theme').value=themePref;
    $('set-shortcuts').hidden=!d.shortcuts;
    $('set-cli-now').textContent=d.effective.cli?L('In use: ','در حال استفاده: ')+d.effective.cli:L('OpenStudio was not found. Pick an install below or type the path.','OpenStudio پیدا نشد. یکی از نصب‌ها را انتخاب کنید یا مسیر را بنویسید.');
    const box=$('set-installs');A.empty(box);
    for(const i of d.installs)box.append(el('div',{class:'item'},el('span',{class:'name',text:(i.kind==='app'?'OpenStudio Application ':'OpenStudio SDK ')+(i.version||'')}),el('span',{class:'kind',text:i.energyplus?'EnergyPlus '+i.energyplus:''}),el('span',{class:'path',text:i.cli,title:i.cli}),
      el('button',{text:i.cli===d.effective.cli?L('In use','در حال استفاده'):L('Use this','استفاده'),disabled:i.cli===d.effective.cli?'':null,onclick:()=>saveSettings({cli_path:i.cli})})));
  }catch(e){fail(e);}
}
async function saveSettings(update,msg){
  try{await post('/api/settings',update);await refreshStatus();await loadSettings();
    const m=$('set-msg');m.textContent=msg||L('Saved.','ذخیره شد.');m.classList.remove('bad');m.hidden=false;}
  catch(e){const m=$('set-msg');m.textContent=e.message;m.classList.add('bad');m.hidden=false;}
}
$('set-cli-save').onclick=()=>saveSettings({cli_path:$('set-cli').value});
$('set-results-save').onclick=()=>saveSettings({results_dir:$('set-results').value});
$('set-lang').onchange=()=>{intl.set($('set-lang').value);post('/api/settings',{language:$('set-lang').value}).catch(()=>{});};
$('set-theme').onchange=()=>{applyTheme($('set-theme').value);post('/api/settings',{theme:$('set-theme').value}).catch(()=>{});};
async function shortcut(where){
  const m=$('set-shortcut-msg');
  try{const d=await post('/api/shortcuts',{where});m.textContent=L('Created: ','ساخته شد: ')+d.path;}catch(e){m.textContent=e.message;}
}
$('set-startmenu').onclick=()=>shortcut('startmenu');
$('set-desktop').onclick=()=>shortcut('desktop');

/* ---------- about ---------- */
function renderAbout(){if(info)$('about-version').textContent=info.app_version;}
$('about-update').onclick=async()=>{
  const out=$('about-update-result');out.textContent=L('Checking GitHub…','در حال بررسی GitHub…');
  try{
    const d=await A.api('/api/update-check');A.empty(out);
    if(d.newer){out.append(L('A newer version is available: ','نسخهٔ تازه‌تری هست: ')+d.latest+' ',el('a',{href:d.url,target:'_blank',rel:'noopener',text:L('Download','دریافت')}));}
    else out.textContent=L('You have the latest version ('+d.current+').','آخرین نسخه را دارید ('+d.current+').');
  }catch(e){out.textContent=e.message;}
};

/* ---------- language: placeholders and re-render ---------- */
function placeholders(){document.querySelectorAll('[data-ph-en]').forEach(i=>i.placeholder=intl.lang==='fa'?i.dataset.phFa:i.dataset.phEn);}
document.addEventListener('toolkit-language',()=>{
  placeholders();renderStatusBar();
  if(current==='study'&&!$('status').classList.contains('error'))stepHint();
  if(W.check&&W.step===2)renderFindings();
  if(W.rec&&W.step===3)summaries();
  if(W.step===4&&W.result&&!$('st-run-failure').hidden)renderFailure();
  if(W.step===5&&current==='study')renderResult();
  if(current==='home')renderHome();
  if(current==='about')renderAbout();
  if(current==='settings')loadSettings();
  const s=document.querySelector('#set-lang');if(s)s.value=intl.lang;
});

/* ---------- start ---------- */
(async()=>{
  placeholders();
  await refreshStatus();
  try{const d=await A.api('/api/settings');
    if(d.settings.theme&&d.settings.theme!==themePref)applyTheme(d.settings.theme);
    let stored=null;try{stored=localStorage.getItem('ost-language');}catch{}
    if(d.settings.language&&!stored&&d.settings.language!==intl.lang)intl.set(d.settings.language);}catch(e){}
  showView('home');
})();
})(typeof window==='undefined'?globalThis:window);
