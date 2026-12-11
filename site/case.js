'use strict';
// Flow, cutoff, annual sensible heating and cooling kWh, peak °C, violation minutes.
const cases = [
  [159,21.5,615.344289,951.444942,38.469152,850],
  [159,22.5,608.155596,951.445714,38.429385,850],
  [159,23.5,604.072665,951.446371,38.301013,780],
  [318,21.5,607.596257,951.445071,38.470006,850],
  [318,22.5,598.688241,951.445907,38.421331,840],
  [318,23.5,595.738637,951.417776,38.302564,790]
];
function best(hours) {
  if(!Number.isFinite(hours)||hours<0||hours>8760)return null;
  return cases.filter(c=>c[5]<=hours*60+1e-8).sort((a,b)=>(a[2]+a[3])-(b[2]+b[3]))[0]||null;
}
if(typeof module!=='undefined')module.exports={best,cases};
else {
  const el=id=>document.getElementById(id);
  function render(){
    const fa=ToolkitLocale.lang==='fa', n=v=>ToolkitLocale.formatNumber(v,ToolkitLocale.lang,{maximumFractionDigits:2});
    const row=cases.find(c=>c[0]===parseFloat(el('flow').value)&&c[1]===parseFloat(el('cut').value));
    const hours=el('limit').valueAsNumber, valid=Number.isFinite(hours)&&hours>=0&&hours<=8760;
    const winner=best(hours);
    el('heat').textContent=n(row[2])+' kWh';el('cool').textContent=n(row[3])+' kWh';el('peak').textContent=n(row[4])+' °C';
    el('red').style.width=(100*row[2]/(row[2]+row[3]))+'%';
    el('verdict').textContent=valid?(fa?'ساعت خارج از محدودهٔ گلخانه برای این حالت برابر است با '+n(row[5]/60):n(row[5]/60)+' hours outside sunspace limits')+' · '+(row[5]<=hours*60+1e-8?(fa?'مجاز':'Within allowance'):(fa?'غیرمجاز':'Exceeds allowance')):(fa?'عددی از صفر تا ۸۷۶۰ انتخاب کنید.':'Enter a limit between 0 and 8,760 hours.');
    el('winner').textContent=!valid?'':winner?(fa?'کمترین بار مجاز بین شش حالت':'Lowest feasible load across six designs')+' · '+n(winner[0])+' CFM / '+n(winner[1])+' °C / '+n(winner[2]+winner[3])+' kWh':(fa?'هیچ‌کدام از شش حالت مجاز نیست.':'None of the six options meets this limit.');
  }
  document.addEventListener('toolkit-language',render);
  document.querySelectorAll('input,select').forEach(e=>{
    e.addEventListener('input',render);
    e.addEventListener('change',render);
  });
  // History navigation can restore form values after the initial render.
  window.addEventListener('pageshow',()=>requestAnimationFrame(render));
  render();
}
