/* Local CSV workspace. File sizing and interaction adapted from dimah-s3.
 * Copyright (c) 2026 dimah, MIT. See notices.txt and THIRD_PARTY_NOTICES.md. */
'use strict';
(function () {
  const sizeLimit = 12 * 1024 * 1024;
  function formatSize(bytes, language = 'en') {
    const n = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (i < units.length - 1 && Number((n / 1024 ** i).toFixed(i ? 1 : 0)) >= 1024) i++;
    return new Intl.NumberFormat(language, {maximumFractionDigits:i ? 1 : 0}).format(n / 1024 ** i) + ' ' + units[i];
  }

  function fields(line) {
    const values = [];
    let field = '', quote = false;
    for (let i=0;i<line.length;i++) {
      const c = line[i];
      if (c === '"') {
        if (quote && line[i+1] === '"') {field += '"'; i++;}
        else quote = !quote;
      } else if (c === ',' && !quote) {
        values.push(field.trim()); field = '';
        if (values.length > 1024) throw Error('size');
      } else field += c;
    }
    if (quote) throw Error('format');
    values.push(field.trim());
    return values;
  }
  // EnergyPlus reports interval ends. Keep the start-hour convention of the native report.
  function readCsv(source) {
    if (source.length > sizeLimit || source.includes('\0')) throw Error('size');
    if (!source.trim() || source.split('\n', 9000).length > 8900) throw Error('hours');
    const lines = source.trim().split(/\r?\n/);
    const headers = fields(lines.shift());
    if (!/^(timestamp|date\s*\/\s*time)$/i.test(headers[0])) throw Error('format');
    const types = [
      ['temp', 'Zone Mean Air Temperature', 'C|F'],
      ['outside','Site Outdoor Air Drybulb Temperature','C|F'],
      ['heat','Zone Air System Sensible Heating Energy','J|Wh|kWh'],
      ['cool','Zone Air System Sensible Cooling Energy','J|Wh|kWh'],
      ['vent','Zone Ventilation Current Density Volume Flow Rate','m3/s|m³/s'],
      ['mix','Zone Mixing Current Density Volume Flow Rate','m3/s|m³/s'],
      ['gain','Zone Windows Total Heat Gain Rate','W'],
      ['hsp','Zone Thermostat Heating Setpoint Temperature','C|F'],
      ['csp','Zone Thermostat Cooling Setpoint Temperature','C|F']
    ].map(([key,title,unit])=>[key,new RegExp('^(.+):'+title+'\\s*\\[°?('+unit+')\\](?:\\s*\\(Hourly\\))?$','i')]);
    const columns=[], map=new Map(), dates=[];
    let outside = null, previous = null;
    headers.forEach((head,index)=>{
      for (const [key,pattern] of types) {
        const match = pattern.exec(head);
        if (!match) continue;
        const name = match[1].trim(), unit = match[2].toLowerCase();
        if (!name || name.length>240) throw Error('format');
        const id = name.toUpperCase();
        const zone = map.get(id) || {name};
        const arr=[];
        if (key==='outside') {
          if (outside) throw Error('duplicate');
          outside=arr;
        } else {
          if (zone[key]) throw Error('duplicate');
          zone[key]=arr;map.set(id,zone);
        }
        columns.push({index,arr,unit});
        break;
      }
    });
    if (columns.length>200 || map.size>100) throw Error('size');
    const zones=[...map.values()].filter(z=>z.temp);
    if (!zones.length) throw Error('temperature');
    const hasLeapDay=lines.some(l=>/^\s*"?0?2\/29\s/.test(l));
    let year=hasLeapDay?2000:2001, previousMonth=null;
    for (const line of lines) {
      if (!line.trim()) continue;
      const cells=fields(line);
      if (cells.length!==headers.length) throw Error('format');
      const m=/^(?:(\d{4})-)?(\d{1,2})[-/](\d{1,2})[T ]+(\d{1,2}):00(?::00)?$/.exec(cells[0]);
      if (!m) throw Error('hours');
      const [,yr,mo,day,hour]=m.map(Number);
      if (yr) year=yr;
      else if (previousMonth===12 && mo===1) year++;
      previousMonth=mo;
      const stamp=Date.UTC(year,mo-1,day,hour);
      const d=new Date(stamp-hour*3600000);
      if (hour>24 || d.getUTCDate()!==day || d.getUTCMonth()+1!==mo ||
          (previous!==null && stamp-previous!==3600000)) throw Error('hours');
      previous=stamp;
      dates.push(new Date(stamp-3600000).toISOString().slice(5,16).replace('T',' '));
      for (const {index,arr,unit} of columns) {
        let v = cells[index];
        if (!v) {arr.push(null);continue;}
        if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(v) || !Number.isFinite(+v)) throw Error('number');
        v=Number(v);
        arr.push(unit==='f'?(v-32)/1.8:unit==='j'?v/3600000:unit==='wh'?v/1000:v);
      }
    }
    if (!dates.length || dates.length>8784 || zones.some(z=>!z.temp.some(Number.isFinite))) throw Error('hours');
    return {periods:[{name:'EnergyPlus CSV',dates,zones,outside}],low:5,high:35};
  }
  function reportHTML(template, data, lang) {
    const safe=JSON.stringify(data).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026');
    return template.replace('__START_FA__',String(lang==='fa')).replace('__GREENHOUSE_DATA__',()=>safe);
  }
  if (typeof module!=='undefined') {module.exports={formatSize,readCsv,reportHTML};return;}
  const $=id=>document.getElementById(id);
  const local=(en,fa)=>ToolkitLocale.lang==='fa'?fa:en;
  const messages={
    size:['Use a CSV up to 12 MB, 100 zones and 200 recognized series.','حداکثر ۱۲ مگابایت، ۱۰۰ زون و ۲۰۰ سری پشتیبانی می‌شود.'],
    hours:['Use one continuous hourly run, up to 8,784 rows.','یک دورهٔ پیوستهٔ ساعتی با حداکثر ۸۷۸۴ ردیف انتخاب کنید.'],
    temperature:['Include Zone Mean Air Temperature [C] or [F] at hourly frequency.','ستون دمای میانگین هوای زون با واحد C یا F و گام ساعتی لازم است.'],
    duplicate:['Duplicate columns. Export only one hourly series per variable and zone.','ستون تکراری است. برای هر متغیر و زون فقط یک سری ساعتی بگیرید.'],
    format:['Choose a comma-separated EnergyPlus CSV with a Date/Time or timestamp column.','یک CSV با جداکنندهٔ ویرگول و ستون Date/Time یا timestamp انتخاب کنید.'],
    number:['Check the numeric data in the selected columns.','مقادیر عددی ستون‌های انتخابی را بررسی کنید.'],
    single:['Select one CSV file at a time.','هر بار فقط یک فایل CSV انتخاب کنید.']
  };
  let example=readCsv(window.labExample), current=example, info=null, issue=null, url=null, generation=0;
  let zoneIndex=example.periods[0].zones.length-1;
  function render() {
    const {zones,dates}=current.periods[0];
    const zone=zones[zoneIndex];
    const threshold=zone.temp.filter(Number.isFinite);
    const max=Math.max(...threshold), min=Math.min(...threshold);
    // FSI/PDI from @dimah-s3/ui isolate-text.ts, for mixed-direction file names.
    const isolateText = value => '\u2068' + value + '\u2069';
    $('dataName').textContent=info?isolateText(info.name):local('Example · January','نمونهٔ آموزشی · ژانویه');
    $('dataName').title=info?info.hash:'';
    $('dataInfo').textContent=[info?formatSize(info.size,ToolkitLocale.lang):'CSV',zones.length+local(' zones',' زون'),dates.length+local(' hours',' ساعت')].join(' · ');
    $('previewZone').replaceChildren(...zones.map((z,i)=>new Option(z.name,i)));
    $('previewZone').value=String(zoneIndex);
    $('temperature').textContent=max.toFixed(1)+' °C';
    $('peakAt').textContent=dates[zone.temp.indexOf(max)];
    $('chartStart').textContent=dates[0].slice(0,5);
    $('chartEnd').textContent=dates.at(-1).slice(0,5);
    let path='', move=true;
    zone.temp.forEach((v,i)=>{
      if (!Number.isFinite(v)) {move=true;return;}
      const x=480*i/Math.max(1,dates.length-1),y=100-90*(v-min)/Math.max(1,max-min);
      path+=(move?'M':'L')+x.toFixed(2)+' '+y.toFixed(2);move=false;
    });
    $('spark').setAttribute('d',path);
    $('spark').parentNode.setAttribute('aria-label',zone.name+' · '+min.toFixed(1)+' – '+max.toFixed(1)+' °C');
    $('issue').textContent=issue?local(...(messages[issue]||messages.format)):'';
    $('removeLocal').hidden=!info;
    $('saveLocal').hidden=!info;
    if (url) URL.revokeObjectURL(url);
    url=null;
    if (info) {
      const period=current.periods[0];
      const ordered=[zone,...zones.filter(item=>item!==zone)];
      const html=reportHTML(window.labTemplate,{...current,periods:[{...period,zones:ordered}]},ToolkitLocale.lang);
      url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
      $('saveLocal').href=url;
    }
    $('openLocal').href=url||'demo.html';
  }
  function reset(error=null){
    ++generation;issue=error;info=null;current=example;zoneIndex=example.periods[0].zones.length-1;
    $('filePick').value='';render();
  }
  async function loadFiles(files) {
    const ticket=++generation;
    if (files.length!==1) return reset('single');
    const file=files[0];
    if (!/\.csv$/i.test(file.name))return reset('format');
    if (file.size>sizeLimit)return reset('size');
    try {
      const bytes=await file.arrayBuffer();
      const parsed=readCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
      const digest=globalThis.crypto?.subtle?await crypto.subtle.digest('SHA-256',bytes):null;
      if(ticket!==generation)return;
      const hash=digest?'SHA-256 '+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join(''):'';
      current=parsed;info={name:file.name,size:file.size,hash};zoneIndex=0;issue=null;render();
    } catch (e) {if(ticket===generation)reset(e.message);}
  }
  $('filePick').onchange=e=>{if(e.target.files.length)loadFiles(e.target.files);};
  $('choose').onclick=()=>$('filePick').click();
  $('removeLocal').onclick=()=>reset();
  $('previewZone').onchange=e=>{zoneIndex=Number(e.target.value);render();};
  const drop=$('localDrop');
  for(const name of ['dragenter','dragover','dragleave','drop'])drop.addEventListener(name,e=>{
    e.preventDefault();drop.classList.toggle('over',name==='dragover'||name==='dragenter');
    if(name==='drop')loadFiles(e.dataTransfer.files);
  });
  document.addEventListener('toolkit-language',render);render();
})();
