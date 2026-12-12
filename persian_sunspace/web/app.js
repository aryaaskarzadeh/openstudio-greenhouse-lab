(function(root){'use strict';

function monthly(points,energy=false){const bins=new Map();for(const [t,v,h] of points){const k=t.slice(0,7);if(!bins.has(k))bins.set(k,[0,0]);const a=bins.get(k);a[0]+=energy?v:v*h;a[1]+=h;}return [...bins].sort((a,b)=>a[0].localeCompare(b[0])).map(([k,a])=>[k+'-01T00:00',energy?a[0]:a[0]/a[1],a[1]]);}
function filterPoints(points,from,to,part='all'){return points.filter(p=>p[0]>=from&&p[0]<=to&&(part==='all'||(part==='day'?+p[0].slice(11,13)>=8&&+p[0].slice(11,13)<18:+p[0].slice(11,13)<8||+p[0].slice(11,13)>=18)));}
function extent(points){let lo=Infinity,hi=-Infinity;for(const p of points){lo=Math.min(lo,p[1]);hi=Math.max(hi,p[1]);}return [lo,hi];}
function zoneDefaults(zones){
  if(!zones.length)return null;
  const room=zones.find(z=>z.conditioned)||zones[0];
  const other=zones.filter(z=>z.name!==room.name);
  return {kind:other.length?'attached':'standalone',room:room.name,sun:(other.find(z=>!z.conditioned)||other[0]||room).name};
}
function climateSeason(epw){
  const lines=epw.split(/\r?\n/), head=lines[0].split(',');
  if(head[0]!=='LOCATION')return null;
  const months=Array.from({length:12},()=>new Map());
  const days=[31,28,31,30,31,30,31,31,30,31,30,31];
  for(let i=8;i<lines.length;i++){
    const c=lines[i].split(',',8),m=Number(c[1])-1,d=Number(c[2]),h=Number(c[3]),t=Number(c[6]);
    if(!Number.isInteger(m)||!months[m]||!Number.isInteger(d)||d<1||d>days[m]||
       !Number.isInteger(h)||h<1||h>24||!c[6]?.trim()||!Number.isFinite(t)||t< -90||t>70)continue;
    months[m].set(24*(d-1)+h,t);
  }
  if(months.some((v,i)=>v.size<days[i]*24*0.95))return null;
  const means=months.map(v=>[...v.values()].reduce((a,b)=>a+b,0)/v.size);
  const scores=means.map((_,m)=>[0,1,2,3].reduce((a,k)=>a+means[(m+k)%12],0));
  if(Math.max(...scores)-Math.min(...scores)<0.001)return null;
  const start=scores.indexOf(Math.max(...scores)),end=(start+3)%12;
  const mm=m=>String(m+1).padStart(2,'0');
  return {city:head[1],start:mm(start)+'-01',end:mm(end)+'-'+days[end]};
}
const Core={monthly,filterPoints,extent,zoneDefaults,climateSeason};if(typeof module!=='undefined'&&module.exports){module.exports=Core;return;}root.PersianToolkit=Core;
const intl=root.ToolkitLocale;
const messages={
  "مدل زون حرارتی ندارد.":"No thermal zones found in this model.",
  "زون گلخانه و نوع پروژه را بررسی کنید.":"Check the project type and greenhouse zone.",
  "درجه‌ساعت خارج از محدوده":"Outside band (°C·h)",
  "زون هدف":"Target zone",
  "مقایسه بدون خط پایهٔ موفق ممکن نیست.":"Baseline failed. No comparison is available.",
  "دمای هوای بیرون": "Outdoor air temperature",
  "دمای هوای زون": "Zone air temperature",
  "دمای عملیاتی": "Operative temperature",
  "دمای تنظیمی گرمایش": "Heating setpoint",
  "دمای تنظیمی سرمایش": "Cooling setpoint",
  "دمای بیرون": "Outdoor temperature",
  "دمای اتاق": "Room temperature",
  "دمای گلخانه": "Sunspace temperature",
  "خطای پردازش": "Processing error",
  "دمای مدل ·": "Temperature ·",
  "سال محور، مرجع تقویمی است؛ سال واقعی در فایل ذخیره نشده است.": "Dates use a reference year because this file contains no year.",
  "نمونهٔ ساعتی": "hourly samples",
  "کل خروجی": "All outputs",
  "فایل خوانده شد؛ واحدهای دما به سلسیوس تبدیل و زمان‌ها از خود فایل استخراج شدند.": "Results loaded. Temperatures are in Celsius and timestamps come from the file.",
  "برای خواندن مقدار، نشانگر را روی نمودار حرکت بدهید.": "Move over the chart to read temperatures.",
  "در بازه یا انتخاب فعلی داده‌ای موجود نیست.": "No data for this selection.",
  "دمای هوا (°C)": "Temperature (°C)",
  "بار حرارتی (kWh)": "Thermal load (kWh)",
  "متغیر انرژی در این فایل موجود نیست.": "No energy series in this file.",
  "گرمایش": "Heating",
  "سرمایش": "Cooling",
  "دمای سری": "Temperature series",
  "کمینه °C": "Min °C",
  "میانگین °C": "Mean °C",
  "بیشینه °C": "Max °C",
  "پوشش ساعتی": "Hours covered",
  "طولانی‌ترین سکوی تقریباً ثابت:": "Longest near-constant period",
  "ساعت نزدیک": "hours near",
  "ساعت هم‌زمانی بار HVAC نزدیک همین دما در کل دوره:": "Hours with active HVAC near this temperature across the file",
  "در حال خواندن فایل…": "Reading file…",
  "بازهٔ زمانی معتبر انتخاب کنید.": "Select a valid date range.",
  "برای این ماه داده‌ای در فایل وجود ندارد.": "This file contains no data for that month.",
  "ظرفیت حرارتی معادل:": "Heat capacity",
  "kWh برای هر ۱°C تغییر دما": "kWh per 1°C change",
  "در حال خواندن زون‌های مدل…": "Reading thermal zones…",
  "زون‌ها از مدل خوانده شدند؛ اتاق و گلخانه را بررسی و انتخاب کنید.": "Zones loaded. Confirm the room and sunspace.",
  "فایل آب‌وهوا آماده است.": "Weather file ready.",
  "نتیجهٔ مقایسه": "Design comparison",
  "سناریو": "Case",
  "گرمایش kWh": "Heating kWh",
  "سرمایش kWh": "Cooling kWh",
  "نقض قید اتاق (ساعت)": "Room outside limits (h)",
  "نقض قید گلخانه (ساعت)": "Sunspace outside limits (h)",
  "وضعیت": "Status",
  "نمودار": "Chart",
  "برگزیدهٔ مجاز": "Best feasible",
  "مجاز": "Feasible",
  "خارج از قیود": "Outside limits",
  "نمایش": "View",
  "دریافت مدل‌ها، خروجی‌ها و گزارش مقایسه": "Download models, outputs and comparison",
  "ابزار بسته شد؛ می‌توانی این صفحه را ببندی.": "Toolkit stopped. You can close this page.",
  "چاپ / ذخیرهٔ PDF": "Print / Save PDF",
  "گزارش مستقل؛ داده‌ها داخل همین فایل‌اند.": "Standalone report with embedded data.",
  "OpenStudio آمادهٔ اجراست.": "OpenStudio is ready.",
  "OpenStudio پیدا نشد؛ نمودارها قابل استفاده‌اند. برای مدل‌سازی، نصب کامل OpenStudio Application لازم است.": "OpenStudio was not found. Charts are available. Install OpenStudio Application to run models.",
  "CSV فاقد طول بازه است؛ گام پایه از میانهٔ فاصلهٔ رکوردها محاسبه شده است.": "CSV interval estimated from the median spacing between records.",
  "در این بخش فقط SQL یا CSV خروجی انتخاب کنید.": "Choose a SQL or CSV results file.",
  "مقدار NaN یا Infinity قابل تحلیل نیست.": "NaN or infinite values cannot be analyzed.",
  "خروجی دمای قابل استفاده پیدا نشد؛ متغیر دمای زون را درخواست و مدل را دوباره اجرا کنید.": "No temperature data. Request zone temperature outputs and rerun your simulation.",
  "SQL بزرگ‌تر از حد ۲۵۰ مگابایت است؛ خروجی ضروری‌تر انتخاب کنید.": "SQL exceeds 250 MiB. Reduce the requested outputs.",
  "CSV بزرگ‌تر از حد ۲۵ مگابایت است؛ خروجی محدودتر انتخاب کنید.": "CSV exceeds 25 MiB. Choose a smaller export.",
  "CSV خالی است.": "The CSV is empty.",
  "CSV باید ستون تاریخ و حداقل یک ستون داده و دو ردیف زمانی داشته باشد.": "CSV needs a date column, a data column and at least two records.",
  "ستون اول CSV باید Date/Time یا timestamp باشد.": "The first column must be Date/Time or timestamp.",
  "تعداد ستون‌های CSV یکسان نیست.": "Inconsistent CSV column counts.",
  "تاریخ‌ها باید یکتا و صعودی باشند.": "Dates must be unique and increasing.",
  "CSV ماهانه برای تحلیل ساعتی مناسب نیست؛ خروجی ساعتی یا کوتاه‌تر انتخاب کنید.": "Choose hourly or finer resolution for this analysis.",
  "فاصله‌های نامنظم یا دادهٔ مفقود دیده شد؛ شکاف‌ها با مقدار صفر پر نشده‌اند.": "Irregular or missing records were found. Gaps remain missing.",
  "مقدار عددی نامعتبر در فایل.": "Invalid numeric value in file.",
  "بازهٔ زمانی هر رکورد باید بین صفر و ۲۴ ساعت باشد.": "Intervals must be positive and no longer than 24 hours.",
  "رکوردهای هم‌پوشان یا تکراری در یک سری زمانی وجود دارند.": "Duplicate or overlapping records in one series.",
  "این فایل، SQL نتایج EnergyPlus نیست.": "This is not an EnergyPlus results database.",
  "بیش از ۱۲۸ سری ضروری؛ خروجی را به زون‌های موردنظر محدود کنید.": "More than 128 series. Limit the export to the relevant zones.",
  "فایل SQL خراب، قفل یا ناسازگار است.": "The database is damaged, locked or incompatible.",
  "CSV را با کدگذاری UTF-8 ذخیره کنید.": "Save the CSV in UTF-8.",
  "CSV بیش از ۲۰۰ هزار ردیف دارد.": "CSV exceeds 200,000 rows.",
  "سرآیند DView ناقص است.": "Incomplete DView header.",
  "CSV بومی DView سال تقویمی را ذخیره نمی‌کند؛ ۲۰۰۱ محور مرجع است.": "DView CSV has no calendar year. Dates use 2001 as a reference.",
  "واحد هر ستون باید صریح باشد، مثل Room temperature [C].": "Include a unit in every column, for example Room temperature [C].",
  "چند دورهٔ اجرا وجود دارد؛ اولین دوره انتخاب شده است. سایر دوره‌ها جداگانه انتخاب شوند.": "Multiple run periods. The first is selected. Other periods can be selected separately.",
  "دورهٔ اجرای انتخاب‌شده وجود ندارد.": "The requested run period is missing.",
  "تعداد رکوردهای یک سری بیش از حد پردازش است.": "Too many records in one series.",
  "تاریخ CSV باید ISO یا قالب EnergyPlus مثل 01/31 24:00:00 باشد.": "Use ISO dates or EnergyPlus dates such as 01/31 24:00:00.",
  "ساعت نامعتبر در CSV.": "Invalid CSV time.",
  "گام زمانی باید مثبت باشد.": "Timestep must be positive.",
  "حفظ شده و صفر فرض نشده است.": "have been preserved as gaps.",
  "سکوی دما با بار فعال گرمایش/سرمایش هم‌زمان است؛ با کنترل ترموستات سازگار است.": "HVAC activity near the plateau is consistent with thermostat control.",
  "روز یا ماه نامعتبر در CSV.": "Invalid day or month in CSV.",
  "دادهٔ خالی در": "Missing values in",
  "بخش ثابت دیده شد؛ برای تشخیص علت، ترموستات، بار HVAC و دادهٔ خام بررسی شوند.": "A plateau was found. Check the thermostat, HVAC load and raw data.",
  "تغییرات دما وجود دارد؛ از دما به‌تنهایی روشن‌بودن HVAC نتیجه نمی‌شود.": "Temperature varies. Temperature alone cannot establish HVAC operation.",
  "تاریخ نامعتبر در خروجی SQL.": "Invalid SQL date.",
  "OpenStudio نصب نیست یا پیدا نشد. متغیر OPENSTUDIO_CLI را به فایل اجرایی آن تنظیم کنید.": "OpenStudio not found. Set OPENSTUDIO_CLI to the executable path.",
  "زون اتاق و گلخانه را جداگانه انتخاب کنید.": "Choose two different zones for the room and sunspace.",
  "حالت سایه‌بان معتبر نیست.": "Invalid shading mode.",
  "جرم حرارتی ناشناخته است.": "Unknown thermal mass.",
  "حداکثر ۱۲ سناریو در هر مقایسه مجاز است.": "A comparison supports up to 12 scenarios.",
  "OpenStudio CLI پیدا نشد.": "OpenStudio CLI was not found.",
  "EnergyPlus همراه OpenStudio پیدا نشد؛ نصب کامل OpenStudio Application لازم است.": "EnergyPlus was not found. Install the full OpenStudio Application.",
  "فایل آب‌وهوا EPW معتبر نیست.": "Invalid EPW weather file.",
  "کمترین بار حرارتی در سناریوهای آزموده‌شده با رعایت قیود.": "Lowest thermal load among the tested designs that met all limits.",
  "هیچ سناریوی موفقی همهٔ قیود را رعایت نکرد؛ برندهٔ مجاز وجود ندارد.": "No successful design met all limits. No winner was selected.",
  "را بررسی کنید.": "for details.",
  "برای مقایسهٔ سناریوها، یک دورهٔ آب‌وهوایی مشخص لازم است.": "Comparisons require one weather run period.",
  "پوشش زمانی خروجی‌ها برای مقایسه برابر نیست.": "Outputs have unequal coverage.",
  "زمان رکوردها برای ارزیابی برابر نیست.": "Timestamps are misaligned.",
  "حد پایین و بالای دما معتبر نیست.": "Check minimum and maximum temperatures.",
  "ساعت مجاز نقض قید معتبر نیست.": "Invalid allowed hours outside limits.",
  "تعداد واحدها باید عدد صحیح باشد.": "The number of units must be an integer.",
  "تعداد یا حجم جرم حرارتی معتبر نیست.": "Check mass count and volume.",
  "اجرای سناریو:": "Running design",
  "زمان اجرای سناریو تمام شد؛ گزارش اجرا را بررسی کنید.": "Simulation timed out. Check the log.",
  "اجرای نرم‌افزار ناموفق بود؛": "Run failed. Check",
  "خروجی زمانی خالی است.": "The time series is empty.",
  "EnergyPlus بدون خطای شدید تمام نشده است.": "EnergyPlus failed or reported severe errors.",
  "بازهٔ زمانی سناریو با خط پایه متفاوت است.": "Scenario dates differ from the baseline.",
  "متغیر ضروری برای ارزیابی قیود موجود نیست:": "Required output missing",
  "حجم فایل باید بین صفر و ۲۵۰ مگابایت باشد.": "File size must be positive and at most 250 MiB.",
  "تنظیمات بیش از حد بزرگ است.": "Configuration is too large.",
  "برای بستن ابزار تا پایان مقایسه صبر کنید.": "Wait until the comparison is complete.",
  "نوع فایل برای این بخش مناسب نیست.": "Unsupported file type for this operation.",
  "فایل EPW معتبر نیست.": "Invalid EPW file.",
  "شناسهٔ مدل و آب‌وهوا معتبر نیست.": "Invalid model or weather identifier.",
  "ابتدا مدل و آب‌وهوا را انتخاب کنید.": "Choose a model and weather file first.",
  "آماده‌سازی سناریوها": "Preparing designs",
  "خطای پردازش؛ گزارش برنامه را بررسی کنید.": "Processing failed. Check the application log.",
  "یک مقایسه در حال اجراست؛ تا پایان آن صبر کنید.": "A comparison is already running. Wait for it to finish."
};
function localize(value){
  if(intl.lang==='fa'||typeof value!=='string')return value;
  const key=value.trim();
  if(Object.hasOwn(messages,key))return value.replace(key,()=>messages[key]);
  for(const k of ['اجرای سناریو:', 'اجرای نرم‌افزار ناموفق بود؛','متغیر ضروری برای ارزیابی قیود موجود نیست:', 'دادهٔ خالی در']){
    if(value.startsWith(k))return value.replace(k,messages[k]).replace('را بررسی کنید.',messages['را بررسی کنید.']).replace('حفظ شده و صفر فرض نشده است.',messages['حفظ شده و صفر فرض نشده است.']);
  }
  return value;
}
const fa={format:v=>intl.formatNumber(v,intl.lang,{maximumFractionDigits:2})};
let latestReport, lastStatus, running=false;
const $=id=>document.getElementById(id),ns='http://www.w3.org/2000/svg',palette=['#687c80','#176bc3','#d68b1a','#8e5bb6','#12816a','#cf527e','#798222'];let dataset=null,selected=new Set(),period='all',massType='water',modelId=null,weatherId=null,engine=false;
const translate=()=>({'Site Outdoor Air Drybulb Temperature':localize('دمای هوای بیرون'),'Zone Mean Air Temperature':localize('دمای هوای زون'),'Zone Operative Temperature':localize('دمای عملیاتی'),'Zone Thermostat Heating Setpoint Temperature':localize('دمای تنظیمی گرمایش'),'Zone Thermostat Cooling Setpoint Temperature':localize('دمای تنظیمی سرمایش'),'Outside temperature':localize('دمای بیرون'),'Room temperature':localize('دمای اتاق'),'Sunspace temperature':localize('دمای گلخانه')});
function label(s){return (translate()[s.name]||s.name)+(s.zone&&s.zone!=='Environment'?' · '+s.zone:'');}
function status(msg,bad=false){lastStatus=[Object.keys(messages).find(k=>messages[k]===msg)||msg,bad];$('status').textContent=localize(msg);$('status').classList.toggle('error',bad);}
function node(tag,attrs={},text){let x=document.createElementNS(ns,tag);for(const [k,v]of Object.entries(attrs))x.setAttribute(k,v);if(text!==undefined)x.textContent=text;if(tag==='text'){x.setAttribute('direction','ltr');x.style.unicodeBidi='isolate';}return x;}
function empty(el){while(el.firstChild)el.removeChild(el.firstChild);}
function textEl(tag,text,parent,className){let x=document.createElement(tag);x.textContent=text;if(className)x.className=className;parent.appendChild(x);return x;}
function dateLabel(t){return intl.formatDate(t+'Z',intl.lang,{calendar:'gregory',month:'short',day:'numeric',timeZone:'UTC'});}
function axes(svg,lo,hi,height,ticks,title){empty(svg);let L=92,R=1170,T=25,B=height-60;if(hi<=lo)hi=lo+1;for(let i=0;i<=5;i++){let y=B-(B-T)*i/5;svg.appendChild(node('line',{x1:L,x2:R,y1:y,y2:y,stroke:'#d7e3df'}));svg.appendChild(node('text',{x:L-15,y:y+5,'text-anchor':'end','font-size':15},fa.format(lo+(hi-lo)*i/5)));}for(const [v,t]of ticks)svg.appendChild(node('text',{x:L+(R-L)*v,y:height-27,'text-anchor':'middle','font-size':13},t));svg.appendChild(node('text',{x:23,y:height/2,transform:'rotate(-90 23 '+height/2+')','text-anchor':'middle','font-size':17},title));return {x:v=>L+(R-L)*v,y:v=>B-(v-lo)/(hi-lo)*(B-T)};}
async function api(url,options){let r=await fetch(url,options),d=await r.json().catch(()=>({}));if(!r.ok)throw Error((intl.lang==='fa'&&d.error_fa)||d.error||localize('خطای پردازش'));return d;}
async function upload(file,url){if(!file)return;return api(url,{method:'POST',headers:{'X-Filename':encodeURIComponent(file.name)},body:file});}
function setTab(tab){$('data-panel').hidden=tab!=='data';$('model-panel').hidden=tab!=='model';$('tab-data').classList.toggle('active',tab==='data');$('tab-model').classList.toggle('active',tab==='model');if(root.showView&&!root.relocalizing)root.showView(tab==='data'?'results':'compare');}
function loadData(data){dataset=data;period='all';$('day-filter').value='all';selected=new Set(data.series.filter(s=>s.kind==='temperature'&&!/Operative|Setpoint/.test(s.name)).map(s=>s.id));if(!selected.size)selected=new Set(data.series.filter(s=>s.kind==='temperature').map(s=>s.id));$('charts').hidden=false;$('source-title').textContent=localize('دمای مدل · ')+data.source;empty($('warnings'));for(const w of data.warnings||[])textEl('div',localize(w),$('warnings'),'alert');if(data.calendar==='reference')textEl('div',localize('سال محور، مرجع تقویمی است؛ سال واقعی در فایل ذخیره نشده است.'),$('warnings'),'alert');empty($('series-controls'));data.series.filter(s=>s.kind==='temperature').forEach((s,i)=>{const l=document.createElement('label'),c=document.createElement('input');c.type='checkbox';c.checked=selected.has(s.id);c.onchange=()=>{c.checked?selected.add(s.id):selected.delete(s.id);drawTemperature();};l.appendChild(c);l.appendChild(document.createTextNode(' '+label(s)+' (°C)'));l.style.color=palette[i%palette.length];$('series-controls').appendChild(l);});const all=data.series.flatMap(s=>s.points.map(p=>p[0])).sort();$('from').value=all[0];$('to').value=all[all.length-1];$('coverage').textContent=fa.format(data.series.find(s=>s.kind==='temperature').points.length)+localize(' نمونهٔ ساعتی');empty($('energy-zone'));const zones=[...new Set(data.series.filter(s=>['heating','cooling'].includes(s.kind)).map(s=>s.zone))];for(const z of zones){const o=document.createElement('option');o.value=z;o.textContent=z||localize('کل خروجی');$('energy-zone').appendChild(o);}drawTemperature();drawEnergy();drawSummary();$('save-report').disabled=false;setTab('data');status(localize('فایل خوانده شد؛ واحدهای دما به سلسیوس تبدیل و زمان‌ها از خود فایل استخراج شدند.'));}
function drawTemperature(){if(!dataset)return;const temps=dataset.series.filter(s=>s.kind==='temperature'),show=temps.filter(s=>selected.has(s.id));let sets=show.map(s=>{let p=filterPoints(s.points,$('from').value,$('to').value,$('day-filter').value);return {s,p:period==='monthly'?monthly(p):p};}).filter(x=>x.p.length);let flat=sets.flatMap(x=>x.p);$('temperature').onmousemove=null;$('hover').textContent=localize('برای خواندن مقدار، نشانگر را روی نمودار حرکت بدهید.');if(!flat.length){empty($('temperature'));$('temperature').appendChild(node('text',{x:400,y:200},localize('در بازه یا انتخاب فعلی داده‌ای موجود نیست.')));return;}let [min,max]=extent(flat);min=Math.floor((min-1)/5)*5;max=Math.ceil((max+1)/5)*5;let first=flat.reduce((a,p)=>p[0]<a?p[0]:a,flat[0][0]),last=flat.reduce((a,p)=>p[0]>a?p[0]:a,flat[0][0]),start=Date.parse(first+'Z'),end=Date.parse(last+'Z'),span=Math.max(3600000,end-start),ticks=[];for(let i=0;i<=6;i++)ticks.push([i/6,dateLabel(new Date(start+span*i/6).toISOString().slice(0,16))]);const ax=axes($('temperature'),min,max,450,ticks,localize('دمای هوا (°C)'));for(const {s,p}of sets){let path='',previous=null;for(const [t,v]of p){const dt=Date.parse(t+'Z'),gap=previous!==null&&dt-previous>(period==='monthly'?40*86400000:1.6*3600000);path+=(!path||gap?'M':'L')+ax.x((dt-start)/span).toFixed(2)+','+ax.y(v).toFixed(2)+' ';previous=dt;}const color=palette[temps.indexOf(s)%palette.length];if(p.length===1)$('temperature').appendChild(node('circle',{cx:ax.x((Date.parse(p[0][0]+'Z')-start)/span),cy:ax.y(p[0][1]),r:5,fill:color}));$('temperature').appendChild(node('path',{d:path,fill:'none',stroke:color,'stroke-width':/Setpoint/.test(s.name)?1:1.7,'stroke-dasharray':/Setpoint/.test(s.name)?'7 5':''}));}$('temperature').onmousemove=e=>{let r=$('temperature').getBoundingClientRect(),ratio=Math.max(0,Math.min(1,((e.clientX-r.left)*1200/r.width-92)/1078)),at=start+ratio*span;const parts=sets.map(({s,p})=>{let a=0,b=p.length-1;while(a<b){let m=Math.floor((a+b)/2);Date.parse(p[m][0]+'Z')<at?a=m+1:b=m;}if(a>0&&Math.abs(Date.parse(p[a-1][0]+'Z')-at)<Math.abs(Date.parse(p[a][0]+'Z')-at))a--;if(period!=='monthly'&&Math.abs(Date.parse(p[a][0]+'Z')-at)>1800000)return label(s)+' —';return label(s)+': '+fa.format(p[a][1])+' °C';});$('hover').textContent=intl.formatDate(at,intl.lang,{calendar:'gregory',timeZone:'UTC',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' · '+parts.join(' | ');};}
function drawEnergy(){if(!dataset)return;let s=dataset.series.filter(x=>['heating','cooling'].includes(x.kind)&&x.zone===$('energy-zone').value),maps=s.map(x=>({s:x,p:monthly(filterPoints(x.points,$('from').value,$('to').value,$('day-filter').value),true)}));let keys=[...new Set(maps.flatMap(x=>x.p.map(p=>p[0])))].sort();let max=1;maps.forEach(x=>x.p.forEach(p=>max=Math.max(max,p[1])));let ax=axes($('energy'),0,max<10?Math.ceil(max):Math.ceil(max/10)*10,330,keys.map((t,i)=>[(i+.5)/Math.max(1,keys.length),dateLabel(t)]),localize('بار حرارتی (kWh)'));if(!keys.length){$('energy').appendChild(node('text',{x:400,y:150},localize('متغیر انرژی در این فایل موجود نیست.')));return;}for(const {s,p}of maps){for(const [t,v]of p){let i=keys.indexOf(t),x=ax.x((i+.5+(s.kind==='heating'?-.18:.04))/keys.length),bar=node('rect',{x,y:ax.y(v),width:Math.min(20,360/keys.length),height:ax.y(0)-ax.y(v),fill:s.kind==='heating'?'#cd3636':'#2079ce'});bar.appendChild(node('title',{},(s.kind==='heating'?localize('گرمایش'):localize('سرمایش'))+' '+dateLabel(t)+': '+fa.format(v)+' kWh'));$('energy').appendChild(bar);}}}
function drawSummary(){empty($('summary'));let table=document.createElement('table'),head=document.createElement('tr');for(const h of [localize('دمای سری'),localize('کمینه °C'),localize('میانگین °C'),localize('بیشینه °C'),localize('پوشش ساعتی')])textEl('th',h,head);table.appendChild(head);empty($('diagnostics'));for(const a of dataset.analysis){let tr=document.createElement('tr'),s=dataset.series.find(s=>s.id===a.series);for(const v of [s?label(s):a.name,fa.format(a.min_C),fa.format(a.mean_C),fa.format(a.max_C),fa.format(a.covered_hours)])textEl('td',v,tr);table.appendChild(tr);if(a.longest_flat_hours>=6){let card=document.createElement('article');textEl('h3',s?label(s):a.name,card);textEl('p',localize('طولانی‌ترین سکوی تقریباً ثابت: ')+fa.format(a.longest_flat_hours)+localize(' ساعت نزدیک ')+fa.format(a.flat_temperature_C)+' °C.',card);textEl('p',localize(a.interpretation),card);textEl('p',localize('ساعت هم‌زمانی بار HVAC نزدیک همین دما در کل دوره: ')+fa.format(a.hvac_active_near_flat_temperature_hours),card,'muted');$('diagnostics').appendChild(card);}}$('summary').appendChild(table);}
async function readOutput(file){try{status(localize('در حال خواندن فایل…'));loadData(await upload(file,'/api/outputs'));}catch(e){status(e.message,true);}}
function clearRangeError(){
  if(lastStatus?.[1] && ['بازهٔ زمانی معتبر انتخاب کنید.','برای این ماه داده‌ای در فایل وجود ندارد.'].includes(lastStatus[0])) {
    status(localize('فایل خوانده شد؛ واحدهای دما به سلسیوس تبدیل و زمان‌ها از خود فایل استخراج شدند.'));
  }
}
$('output-file').onchange=e=>readOutput(e.target.files[0]);$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('drag');};$('drop').ondragleave=()=>$('drop').classList.remove('drag');$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('drag');readOutput(e.dataTransfer.files[0]);};$('tab-data').onclick=()=>setTab('data');$('tab-model').onclick=()=>setTab('model');$('apply-range').onclick=()=>{if(!$('from').value||!$('to').value||$('from').value>$('to').value)return status(localize('بازهٔ زمانی معتبر انتخاب کنید.'),true);clearRangeError();period='range';drawTemperature();drawEnergy();};$('day-filter').onchange=()=>{drawTemperature();drawEnergy();};$('energy-zone').onchange=drawEnergy;
document.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>{if(!dataset)return;const previousPeriod=period;period=b.dataset.period;let all=dataset.series.filter(s=>s.kind==='temperature').flatMap(s=>s.points.map(p=>p[0])).sort();if(['all','monthly'].includes(period)){$('from').value=all[0];$('to').value=all[all.length-1];}else{const wanted=period==='winter'?'-01-15':'-07-10',candidate=all.find(t=>t.slice(4,10)===wanted)||all.find(t=>t.slice(5,7)===wanted.slice(1,3));if(!candidate){period=previousPeriod;status(localize('برای این ماه داده‌ای در فایل وجود ندارد.'),true);return;}const start=Date.parse(candidate.slice(0,10)+'T00:00Z');$('from').value=new Date(start).toISOString().slice(0,16);$('to').value=new Date(start+7*86400000-60000).toISOString().slice(0,16);}clearRangeError();drawTemperature();drawEnergy();});
$('save-report').onclick=()=>{if(root.EMBEDDED_DATA){root.print();return;}const a=document.createElement('a');a.href='/api/report';a.download='OpenStudio_Temperature_Report.html';a.click();};
function capacity(){let rho={water:998,concrete:2300,brick:1800,stone:2600},cp={water:4180,concrete:880,brick:840,stone:790};let volume=+$('mass-count').value*+$('mass-liters').value/1000;let k=volume*(rho[massType]||0)*(cp[massType]||0)/3600000;$('mass-capacity').textContent=localize('ظرفیت حرارتی معادل: ')+fa.format(k)+localize(' kWh برای هر ۱°C تغییر دما');}
document.querySelectorAll('[data-mass]').forEach(b=>b.onclick=()=>{massType=b.dataset.mass;document.querySelectorAll('[data-mass]').forEach(x=>x.classList.toggle('active',x===b));capacity();});for(const id of ['mass-count','mass-liters'])$(id).oninput=capacity;capacity();
let zoneData=[],season=null,weatherRequest=0,autoSeason=false;
for(const id of ['shade-start','shade-end','shade-mode'])$(id).addEventListener('input',()=>{autoSeason=false;});
function describeInputs(){
  const z=zoneData.find(z=>z.name===$('sun-zone').value),en=intl.lang==='en';
  $('zone-info').textContent=z?[
    z.name,fa.format(z.area_m2)+' m²',
    (en?'Eligible glazing ':'شیشهٔ قابل پوشش ')+fa.format(z.glazing_count)+' ('+fa.format(z.glazing_m2)+' m²)',
    (en?'Operable windows ':'پنجرهٔ بازشو ')+fa.format(z.operable_count),
    (en?'Existing shade controls on panes ':'شیشهٔ دارای کنترل ')+fa.format(z.shaded_count)
  ].join(' · '):'';
  $('shade-mode').disabled=!!z&&!z.glazing_count;
  if($('shade-mode').disabled)$('shade-mode').value='keep';
  $('apply-season').hidden=!season||$('shade-mode').disabled;
  $('weather-info').textContent=season?[season.city,season.start+' → '+season.end,
    en?'Suggested from outdoor temperature. Check solar exposure and crop needs.':'پیشنهاد بر پایهٔ دمای بیرون است. تابش و نیاز گیاه را بررسی کنید.'].join(' · '):'';
}
$('apply-season').onclick=()=>{
  if(!season)return;autoSeason=true;
  $('shade-start').value=season.start;$('shade-end').value=season.end;$('shade-mode').value='seasonal';
};
function standalone(){return $('project-kind').value==='standalone';}
function clearComparison(){
  latestReport=null;empty($('job-result'));
}
function canRun(){
  $('model-file').disabled=running;$('weather-file').disabled=running;
  const pair=standalone()||($('room-zone').value&&$('room-zone').value!==$('sun-zone').value);
  $('run-model').disabled=running||!(modelId&&weatherId&&engine&&pair&&$('sun-zone').value);
}
function projectMode(){
  const single=standalone();
  $('room-field').hidden=single;
  $('mixing-panel').hidden=single;
  for(const id of ['room-min','room-max','room-hours'])$(id).closest('label').hidden=single;
  if(single)$('transfer-enabled').checked=false;
  canRun();
}
$('project-kind').onchange=projectMode;
$('room-zone').onchange=canRun; $('sun-zone').onchange=()=>{ $('replace-shade').checked=false;describeInputs();canRun(); };
let modelRequest=0;
function applyModel(d){
  const defaults=zoneDefaults(d.zones);
  if(!defaults)throw Error(localize('مدل زون حرارتی ندارد.'));
  for(const id of ['room-zone','sun-zone']){
    empty($(id));
    for(const z of d.zones){
      let o=document.createElement('option');o.value=z.name;
      o.textContent=z.name+' · '+fa.format(z.area_m2)+' m²';$(id).appendChild(o);
    }
  }
  $('project-kind').value=defaults.kind;$('project-kind').disabled=d.zones.length===1;
  $('room-zone').value=defaults.room;$('sun-zone').value=defaults.sun;
  $('transfer-enabled').checked=false;empty($('winter-schedule'));
  for(const name of d.schedules){let o=document.createElement('option');o.value=name;o.textContent=name;$('winter-schedule').appendChild(o);}
  const winter=d.schedules.find(s=>/winter.*mix/i.test(s));
  if(winter)$('winter-schedule').value=winter;
  $('transfer-enabled').disabled=!d.schedules.length;
  zoneData=d.zones;modelId=d.id;$('replace-shade').checked=false;$('shade-mode').value='keep';describeInputs();projectMode();status(localize('زون گلخانه و نوع پروژه را بررسی کنید.'));
}
$('model-file').onchange=async e=>{
  const seq=++modelRequest;
  clearComparison();
  for(const id of ['room-zone','sun-zone','winter-schedule'])empty($(id));
  modelId=null;zoneData=[];describeInputs();canRun();
  try{
    status(localize('در حال خواندن زون‌های مدل…'));
    let d=await upload(e.target.files[0],'/api/model');
    if(seq!==modelRequest)return;
    applyModel(d);
  }catch(e){if(seq===modelRequest){modelId=null;canRun();status(e.message,true);}}
};
$('weather-file').onchange=async e=>{
  const seq=++weatherRequest,file=e.target.files[0];
  clearComparison();
  if(autoSeason){$('shade-mode').value='keep';autoSeason=false;}
  weatherId=null;season=null;describeInputs();canRun();if(!file)return;
  try{
    const d=await upload(file,'/api/weather');
    const proposed=file.size<16000000?climateSeason(await file.text()):null;
    if(seq!==weatherRequest)return;
    weatherId=d.id;season=proposed;describeInputs();status(localize('فایل آب‌وهوا آماده است.'));canRun();
  }catch(e){if(seq===weatherRequest){weatherId=null;canRun();status(e.message,true);}}
};
function runConfig(){let config={model_id:modelId,weather_id:weatherId,room_zone:$('room-zone').value,sunspace_zone:$('sun-zone').value,mass:{type:massType,count:+$('mass-count').value,liters_each:+$('mass-liters').value,diameter_m:+$('mass-diameter').value},shade:{mode:$('shade-mode').value,start:$('shade-start').value,end:$('shade-end').value,solar_transmittance:+$('shade-trans').value,solar_reflectance:+$('shade-reflect').value,replace_existing:$('replace-shade').checked},compare:$('compare').checked,limits:{room_min:+$('room-min').value,room_max:+$('room-max').value,sun_min:+$('sun-min').value,sun_max:+$('sun-max').value,allowed_room_hours:+$('room-hours').value,allowed_sun_hours:+$('sun-hours').value}};config.project_type=$('project-kind').value;
if(standalone()){
  config.room_zone=null;
  for(const key of ['room_min','room_max','allowed_room_hours'])delete config.limits[key];
}else if($('transfer-enabled').checked)config.airflow={sunspace_zone:config.sunspace_zone,room_zone:config.room_zone,schedule:$('winter-schedule').value,cfm:+$('transfer-cfm').value,room_cutoff:+$('transfer-cutoff').value};return config;}
function results(id,report){const solo=report.project_type==='standalone';latestReport=[id,report];empty($('job-result'));textEl('h2',localize('نتیجهٔ مقایسه'),$('job-result'));textEl('p',localize('زون هدف')+' · '+report.target_zone,$('job-result'));textEl('p',localize(report.conclusion),$('job-result'),report.best?'success':'failure');let table=document.createElement('table'),head=document.createElement('tr');for(const h of [localize('سناریو'),localize('گرمایش kWh'),localize('سرمایش kWh'),solo?localize('درجه‌ساعت خارج از محدوده'):localize('نقض قید اتاق (ساعت)'),localize('نقض قید گلخانه (ساعت)'),localize('وضعیت'),localize('نمودار')])textEl('th',h,head);table.appendChild(head);for(const r of report.results){let tr=document.createElement('tr');textEl('td',r.id,tr);if(r.status==='success'){for(const k of ['heating_kWh','cooling_kWh',solo?'sun_degree_hours':'room_violation_hours','sun_violation_hours'])textEl('td',fa.format(r.metrics[k]),tr);textEl('td',r.id===report.best?localize('برگزیدهٔ مجاز'):r.metrics.feasible?localize('مجاز'):localize('خارج از قیود'),tr);let td=document.createElement('td'),b=textEl('button',localize('نمایش'),td);b.onclick=async()=>{try{loadData(await api('/api/result/'+id+'/'+r.id));}catch(e){status(e.message,true);}};tr.appendChild(td);}else{let td=textEl('td',localize(r.error),tr);td.colSpan=6;td.className='failure';}table.appendChild(tr);}$('job-result').appendChild(table);let a=textEl('a',localize('دریافت مدل‌ها، خروجی‌ها و گزارش مقایسه'),$('job-result'));a.href='/api/archive/'+id;a.download='OpenStudio_Scenarios.zip';}
$('run-model').onclick=async()=>{clearComparison();running=true;canRun();try{let {id}=await api('/api/run',{method:'POST',body:JSON.stringify(runConfig())});let poll=async()=>{let j=await api('/api/job/'+id);status(j.message,j.status==='failed');if(j.status==='running'){setTimeout(()=>poll().catch(e=>{running=false;status(e.message,true);canRun();}),1200);}else{running=false;canRun();if(j.result)results(id,j.result);}};await poll();}catch(e){running=false;status(e.message,true);canRun();}};
$('close-app').onclick=async()=>{try{await api('/api/shutdown',{method:'POST',body:'{}'});status(localize('ابزار بسته شد؛ می‌توانی این صفحه را ببندی.'));$('close-app').disabled=true;}catch(e){status(e.message,true);}};
document.addEventListener('toolkit-language',()=>{
  root.relocalizing=true;try{relocalize();}finally{root.relocalizing=false;}
});
function relocalize(){
  describeInputs();
  const modelActive=!$('model-panel').hidden;const savedStatus=lastStatus;
  capacity();
  if(engine)$('engine').textContent=localize('OpenStudio آمادهٔ اجراست.');
  else $('engine').textContent=localize('OpenStudio پیدا نشد؛ نمودارها قابل استفاده‌اند. برای مدل‌سازی، نصب کامل OpenStudio Application لازم است.');
  if(dataset){
    const state=[period,selected,$('from').value,$('to').value,$('day-filter').value,$('energy-zone').value];
    loadData(dataset);
    [period,selected,$('from').value,$('to').value,$('day-filter').value,$('energy-zone').value]=state;
    const temps=dataset.series.filter(s=>s.kind==='temperature');
    $('series-controls').querySelectorAll('input').forEach((input,i)=>input.checked=selected.has(temps[i].id));
    drawTemperature();drawEnergy();
  }else if(lastStatus){status(...lastStatus);}
  if(savedStatus)status(...savedStatus);if(latestReport)results(...latestReport);
  if(modelActive)setTab('model');
  if(root.EMBEDDED_DATA){$('save-report').textContent=localize('چاپ / ذخیرهٔ PDF');$('offline-note').textContent=localize('گزارش مستقل؛ داده‌ها داخل همین فایل‌اند.');}
}
if(root.EMBEDDED_DATA){document.body.classList.add('embedded');$('view-results').hidden=false;$('drop').hidden=true;$('tab-model').hidden=true;$('close-app').hidden=true;$('save-report').textContent=localize('چاپ / ذخیرهٔ PDF');$('offline-note').textContent=localize('گزارش مستقل؛ داده‌ها داخل همین فایل‌اند.');loadData(root.EMBEDDED_DATA);}else api('/api/status').then(d=>{engine=d.openstudio;$('engine').textContent=engine?localize('OpenStudio آمادهٔ اجراست.'):localize('OpenStudio پیدا نشد؛ نمودارها قابل استفاده‌اند. برای مدل‌سازی، نصب کامل OpenStudio Application لازم است.');canRun();}).catch(e=>status(e.message,true));
function applyWeather(d){weatherId=d.id;season=null;describeInputs();canRun();}
function setEngine(on){engine=!!on;$('engine').textContent=engine?localize('OpenStudio آمادهٔ اجراست.'):localize('OpenStudio پیدا نشد؛ نمودارها قابل استفاده‌اند. برای مدل‌سازی، نصب کامل OpenStudio Application لازم است.');canRun();}
function clearStatus(){lastStatus=null;$('status').textContent='';$('status').classList.remove('error');}
root.GLApp={api,upload,loadData,status,clearStatus,setTab,fa,localize,applyModel,applyWeather,setEngine,zoneDefaults,textEl,empty,intl};
})(typeof window==='undefined'?globalThis:window);
