import csv,json,sqlite3,tempfile,unittest
from datetime import datetime,timedelta
from pathlib import Path
from persian_sunspace.data import InputError,aggregate,load,normalize,parse_date,read_sql

def fixture(path):
 c=sqlite3.connect(path)
 c.executescript('''CREATE TABLE EnvironmentPeriods(EnvironmentPeriodIndex INTEGER,EnvironmentName TEXT,EnvironmentType INTEGER);
 CREATE TABLE Time(TimeIndex INTEGER,Year INTEGER,Month INTEGER,Day INTEGER,Hour INTEGER,Minute INTEGER,Interval REAL,EnvironmentPeriodIndex INTEGER,WarmupFlag INTEGER);
 CREATE TABLE ReportDataDictionary(ReportDataDictionaryIndex INTEGER,Name TEXT,KeyValue TEXT,Units TEXT,ReportingFrequency TEXT);
 CREATE TABLE ReportData(ReportDataDictionaryIndex INTEGER,TimeIndex INTEGER,Value REAL);
 INSERT INTO EnvironmentPeriods VALUES(1,'Weather',3);
 INSERT INTO ReportDataDictionary VALUES(1,'Zone Mean Air Temperature','Custom Persian Zone','C','Zone Timestep');
 INSERT INTO ReportDataDictionary VALUES(2,'Zone Air System Sensible Heating Energy','Custom Persian Zone','J','Zone Timestep');
 INSERT INTO ReportDataDictionary VALUES(3,'Zone Mean Air Temperature','Custom Persian Zone','C','Hourly');''')
 for i in range(1,7):
  c.execute('INSERT INTO Time VALUES(?,?,?,?,?,?,?,?,?)',(i,2024,2,29,i//6,i%6*10,10,1,0))
  c.execute('INSERT INTO ReportData VALUES(?,?,?)',(1,i,20+i))
  c.execute('INSERT INTO ReportData VALUES(?,?,?)',(2,i,600000))
 c.execute('INSERT INTO ReportData VALUES(3,6,999)')
 c.execute('INSERT INTO Time VALUES(7,2024,2,29,1,10,10,1,1)');c.execute('INSERT INTO ReportData VALUES(1,7,999)')
 c.commit();c.close()

class DataTests(unittest.TestCase):
 def setUp(self):self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name)
 def tearDown(self):self.tmp.cleanup()
 def csv(self,text):p=self.root/'data.csv';p.write_text(text,encoding='utf-8');return p
 def test_fahrenheit(self):self.assertAlmostEqual(normalize(98.6,'F')[0],37)
 def test_kelvin(self):self.assertAlmostEqual(normalize(273.15,'K')[0],0)
 def test_joules(self):self.assertEqual(normalize(3600000,'J'),(1,'kWh'))
 def test_midnight(self):self.assertEqual(parse_date('02/29 24:00:00'),datetime(2000,3,1))
 def test_invalid_clock(self):
  with self.assertRaises(InputError):parse_date('01/01 24:10:00')
 def test_interval_energy_conserved(self):
  p=aggregate([(datetime(2024,1,1,1,30),9,1.5)],'kWh');self.assertEqual(len(p),2);self.assertAlmostEqual(sum(x[1] for x in p),9)
 def test_weighted_temperature(self):
  p=aggregate([(datetime(2024,1,1,0,15),10,.25),(datetime(2024,1,1,1),30,.75)],'C');self.assertAlmostEqual(p[0][1],25)
 def test_overlap_rejected(self):
  with self.assertRaises(InputError):aggregate([(datetime(2024,1,1,1),10,1)]*2,'C')
 def test_sql_real_calendar_and_dynamic_name(self):
  p=self.root/'run.sql';fixture(p);d=load(p);self.assertEqual(d['calendar'],'simulation');self.assertIn('2024-02-29',d['series'][0]['points'][0][0]);self.assertEqual(d['series'][0]['zone'],'Custom Persian Zone')
 def test_sql_frequency_and_warmup(self):
  p=self.root/'run.sql';fixture(p);d=load(p);self.assertEqual(len(d['series']),2);self.assertAlmostEqual(d['series'][0]['points'][0][1],23.5);self.assertAlmostEqual(d['series'][1]['points'][0][1],1)
 def test_wrong_sql(self):
  p=self.root/'wrong.sql';sqlite3.connect(p).close()
  with self.assertRaises(InputError):load(p)
 def test_bad_sql(self):
  p=self.root/'wrong.sql';p.write_bytes(b'not SQLite')
  with self.assertRaises(InputError):load(p)
 def test_dview_short_file_fahrenheit(self):
  d=load(self.csv('wxDVFileHeaderVer.1\nRoom temperature\n0.5\n1\nF\n68\n86\n'));self.assertEqual(len(d['series'][0]['points']),2);self.assertEqual([p[1] for p in d['series'][0]['points']],[20,30]);self.assertEqual(d['calendar'],'reference')
 def test_standard_csv(self):
  d=load(self.csv('Date/Time,OtherRoom:Zone Mean Air Temperature [C](Hourly),OtherRoom:Zone Air System Sensible Heating Energy [J](Hourly)\n01/01 01:00:00,20,3600000\n01/01 02:00:00,21,7200000\n'));self.assertEqual(d['series'][0]['zone'],'OtherRoom');self.assertAlmostEqual(sum(p[1] for p in d['series'][1]['points']),3)
 def test_missing_values_not_zero(self):
  d=load(self.csv('timestamp,Room [C]\n2024-01-01T01:00,20\n2024-01-01T02:00,\n2024-01-01T03:00,22\n'));self.assertEqual(len(d['series'][0]['points']),2);self.assertTrue(d['warnings'])
 def test_units_required(self):
  with self.assertRaises(InputError):load(self.csv('timestamp,Room\n2024-01-01T01:00,20\n2024-01-01T02:00,21\n'))
 def test_duplicate_dates(self):
  with self.assertRaises(InputError):load(self.csv('timestamp,Room [C]\n2024-01-01T01:00,20\n2024-01-01T01:00,21\n'))
 def test_nonfinite(self):
  with self.assertRaises(InputError):load(self.csv('wxDVFileHeaderVer.1\nRoom\n0.5\n1\nC\nnan\n'))
 def test_ragged_csv(self):
  with self.assertRaises(InputError):load(self.csv('wxDVFileHeaderVer.1\nRoom\n0.5\n1\nC\n20,1\n'))
 def test_sql_no_write(self):
  p=self.root/'run.sql';fixture(p);before=p.read_bytes();load(p);self.assertEqual(before,p.read_bytes())
 def test_no_false_annual_assumption(self):
  d=load(self.csv('wxDVFileHeaderVer.1\nRoom\n0.5\n1\nC\n20\n'));self.assertAlmostEqual(d['analysis'][0]['covered_hours'],1)
 def test_csv_row_budget(self):
  from unittest.mock import patch
  p=self.csv('wxDVFileHeaderVer.1\nRoom\n0.5\n1\nC\n20\n21\n')
  with patch('persian_sunspace.data.MAX_CSV_ROWS',6):
   with self.assertRaises(InputError):load(p)
 def test_csv_byte_budget(self):
  from unittest.mock import patch
  p=self.csv('data is too long')
  with patch('persian_sunspace.data.MAX_CSV_BYTES',4):
   with self.assertRaises(InputError):load(p)

if __name__=='__main__':unittest.main()
