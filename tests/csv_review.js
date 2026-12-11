'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {readCsv, formatSize, reportHTML} = require('../site/lab.js');
const sample = fs.readFileSync(require.resolve('../examples/synthetic_demo.csv'),'utf8');
const {dates,zones}=readCsv(sample).periods[0];
assert.equal(dates.length,168);
assert.equal(dates[0],'01-01 00:00');
assert.equal(dates.at(-1),'01-07 23:00');
assert.equal(zones.length,2);
assert.equal(Math.max(...zones[1].temp),26);
assert.equal(zones[0].heat[0],177615/3600000);
const header='Date/Time,"Bay, East:Zone Mean Air Temperature [F](Hourly)",Bay:Zone Air System Sensible Cooling Energy [Wh](Hourly)\n';
const crossing=readCsv(header+'12/31  24:00:00,68,33\n01/01  01:00:00,77,41').periods[0];
assert.equal(crossing.zones[0].name,'Bay, East');
assert.deepEqual(crossing.zones[0].temp,[20,25]);
assert.deepEqual(crossing.dates,['12-31 23:00','01-01 00:00']);
for(const text of ['foo,bar\n1,2',header+'02/31 01:00,55,33',header+'01/02 01:10,55,33',
  header+'01/01 02:00,1,1\n01/01 04:00,2,2',header+'01/01 01:00,=2+2,3',
  header+'01/01 01:00,NaN,3',header+'01/01 01:00,,3',header.replaceAll('Hourly','Daily')+'01/01 01:00,1,2',
  'timestamp,X:Zone Mean Air Temperature [C],x:Zone Mean Air Temperature [C]\n2025-01-01T01:00,1,2']){
  assert.throws(()=>readCsv(text));
}
assert.equal(formatSize(1048575),'1 MB');
assert.equal(formatSize(0),'0 B');
const evil={name:'</script><img src=x onerror=alert(1)>$&'};
const escaped=reportHTML('__START_FA__|__GREENHOUSE_DATA__',evil,'fa');
assert.equal(escaped.includes('<'),false);
assert.deepEqual(JSON.parse(escaped.split('|')[1]),evil);
console.log('PASS local CSV, end timestamps, units, invalid input, file sizes and safe HTML export');
