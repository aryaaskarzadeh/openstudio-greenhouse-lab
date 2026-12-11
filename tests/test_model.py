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
if __name__=='__main__':unittest.main()
