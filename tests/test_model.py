import unittest
from persian_sunspace.data import InputError
from persian_sunspace.model import choose_best,scenario_configs,validate_request
def config():return {'room_zone':'R','sunspace_zone':'S','mass':{'type':'water','count':4,'liters_each':200},'shade':{'mode':'seasonal'},'limits':{'room_min':20,'room_max':28,'sun_min':5,'sun_max':35,'allowed_room_hours':0,'allowed_sun_hours':24}}
class ModelTests(unittest.TestCase):
 def test_off_compares_with_preserved_shade_even_without_mass(self):
  c=config();c.pop('mass');c['shade']={'mode':'off','replace_existing':True}
  cases=scenario_configs(c)
  self.assertEqual(len(cases),2)
  self.assertEqual(cases[1][1]['shade'],c['shade'])
 def test_unknown_shade_mode_cannot_remove_controls(self):
  c=config();c['shade']['mode']='typo'
  with self.assertRaises(InputError):scenario_configs(c)
 def test_bounded_scenarios(self):
  cases=scenario_configs(config());self.assertEqual(len(cases),6);self.assertEqual(cases[0],('baseline',None));self.assertEqual(sorted(set(c['mass']['count'] for _,c in cases[1:])),[0,2,4])
 def test_same_zone_rejected(self):
  c=config();c['sunspace_zone']='R'
  with self.assertRaises(InputError):validate_request(c)
 def test_impossible_limits(self):
  c=config();c['limits']['sun_min']=40
  with self.assertRaises(InputError):validate_request(c)
 def test_winner_respects_comfort(self):
  a={'status':'success','id':'cheap','metrics':{'feasible':False,'heating_kWh':1,'cooling_kWh':1}};b={'status':'success','id':'valid','metrics':{'feasible':True,'heating_kWh':10,'cooling_kWh':20}}
  self.assertEqual(choose_best([a,b])['id'],'valid')
 def test_no_fake_winner(self):self.assertIsNone(choose_best([{'status':'failed','error':'bad run'}]))
 def test_no_automatic_thermostat_change(self):
  for _,c in scenario_configs(config()):
   if c:self.assertEqual(set(c),{'sunspace_zone','mass','shade'})
 def test_one_zone(self):
  c=config();c.pop('room_zone');c['project_type']='standalone'
  c['limits']={'sun_min':12,'sun_max':32,'allowed_sun_hours':24}
  self.assertEqual(len(scenario_configs(c)),6)
 def test_no_phantom_transfer(self):
  c=config();c.update(room_zone=None,project_type='standalone',airflow={'cfm':150})
  with self.assertRaises(InputError):validate_request(c)
 def test_no_implicit_standalone(self):
  c=config();c.pop('room_zone')
  with self.assertRaises(InputError):validate_request(c)
 def test_reject_unknown_project(self):
  c=config();c.update(project_type='other')
  with self.assertRaises(InputError):validate_request(c)
 def test_greenhouse_tie(self):
  rows=[{'id':i,'status':'success','metrics':{'standalone':True,'feasible':i>0,'sun_degree_hours':i,'heating_kWh':0,'cooling_kWh':0}} for i in [3,0,1]]
  self.assertEqual(choose_best(rows)['id'],1)
 def test_single_zone_native_timestep(self):
  import tempfile,sqlite3
  from pathlib import Path
  from test_data import fixture
  from persian_sunspace.model import evaluate
  with tempfile.TemporaryDirectory() as folder:
   sql=Path(folder)/'one.sql';fixture(sql)
   db=sqlite3.connect(sql)
   db.execute("INSERT INTO ReportDataDictionary VALUES(4,'Zone Air System Sensible Cooling Energy','Custom Persian Zone','J','Zone Timestep')")
   db.execute("INSERT INTO ReportData SELECT 4,TimeIndex,0 FROM Time");db.commit();db.close()
   m=evaluate(sql,None,'Custom Persian Zone',{'sun_min':20,'sun_max':24,'allowed_sun_hours':0})
   self.assertIsNone(m['room_violation_hours']);self.assertFalse(m['feasible'])
   self.assertAlmostEqual(m['sun_degree_hours'],0.5);self.assertAlmostEqual(m['heating_kWh'],1)
if __name__=='__main__':unittest.main()
