const assert=require('node:assert/strict');const {monthly,filterPoints,extent}=require('../persian_sunspace/web/app.js');
let p=[['2024-01-01T00:00',10,.25],['2024-01-01T01:00',30,.75],['2024-02-01T00:00',40,1]];
assert.equal(monthly(p)[0][1],25);assert.equal(monthly(p,true)[0][1],40);assert.deepEqual(extent(p),[10,40]);
assert.equal(filterPoints(p,'2024-01','2024-01-31').length,2);
let daily=[['2024-01-01T07:00',1,1],['2024-01-01T08:00',1,1],['2024-01-01T18:00',1,1]];
assert.equal(filterPoints(daily,'2024','2025','day').length,1);assert.equal(filterPoints(daily,'2024','2025','night').length,2);
assert.equal(monthly([['2024-01-01T00:00',1,1],['2025-01-01T00:00',2,1]]).length,2);
console.log('PASS: weighted monthly means, conserved energy, date ranges, day/night, multi-year separation');

const locale=require('../persian_sunspace/web/locale.js');
const {best}=require('../site/case.js');
assert.equal(locale.resolveLocale(undefined),'en');
assert.equal(locale.resolveLocale('__proto__'),'en');
assert.equal(locale.getLocaleDirection('fa'),'rtl');
assert.equal(locale.getLocaleDirection('en'),'ltr');
assert.equal(locale.formatNumber(12,'fa'),'۱۲');
assert.equal(best(0),null);
assert.equal(best(12.99),null);
assert.equal(best(13)[0],159);
assert.deepEqual(best(24).slice(0,2),[318,23.5]);
assert.equal(best(NaN),null);
console.log('PASS: locale fallback, RTL, numbers and constrained design ranking');

// Simulate history restoration after pageshow without firing an input event.
const controls={flow:{value:'318'},cut:{value:'23.5'},limit:{valueAsNumber:24},
  heat:{},cool:{},peak:{},red:{style:{}},verdict:{},winner:{}};
let show, frame;
require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../site/case.js'),'utf8'),{
  ToolkitLocale:{lang:'en', formatNumber:locale.formatNumber},
  document:{getElementById:id=>controls[id],addEventListener(){},querySelectorAll:()=>[]},
  window:{addEventListener:(name,fn)=>{if(name==='pageshow')show=fn}},
  requestAnimationFrame:fn=>{frame=fn}
});
assert.match(controls.winner.textContent,/318 CFM/);
show();
controls.limit.valueAsNumber=0;
frame();
assert.match(controls.verdict.textContent,/Exceeds allowance/);
assert.match(controls.winner.textContent,/None of the six/);
console.log('PASS: restored history values update both the verdict and the ranking');

const {zoneDefaults}=require('../persian_sunspace/web/app.js');
assert.equal(zoneDefaults([]),null);
assert.equal(zoneDefaults([{name:'Bay West'}]).kind,'standalone');
const z=zoneDefaults([{name:'Bay A'},{name:'Bay B'},{name:'Studio',conditioned:true}]);
assert.equal(z.room,'Studio');assert.equal(z.sun,'Bay A');
assert.equal(zoneDefaults([{name:'North'},{name:'South'}]).sun,'South');
console.log('PASS: standalone and multi-zone detection with arbitrary zone names');
const {climateSeason}=require('../persian_sunspace/web/app.js');
function climateExample(warm){
  const rows=['LOCATION,Example',...Array(7).fill('header')];
  for(let m=1;m<=12;m++)for(let d=1;d<=new Date(Date.UTC(2023,m,0)).getUTCDate();d++)
    for(let h=1;h<=24;h++)rows.push([2023,m,d,h,60,'',warm.includes(m)?28:8].join(','));
  return rows.join('\n');
}
assert.deepEqual(climateSeason(climateExample([5,6,7,8])),{city:'Example',start:'05-01',end:'08-31'});
assert.deepEqual(climateSeason(climateExample([11,12,1,2])),{city:'Example',start:'11-01',end:'02-28'});
assert.equal(climateSeason('LOCATION,Empty'),null);
assert.equal(climateSeason(climateExample([])),null);
console.log('PASS: northern, southern, incomplete and uniform weather inputs');
require('./report_review.js');
require('./csv_review.js');
