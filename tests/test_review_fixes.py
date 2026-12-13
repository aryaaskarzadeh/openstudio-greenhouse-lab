"""Fixes from the pre-launch review: process-tree kill, per-column CSV steps, compare cancel, error handling."""
import json
import os
import sqlite3
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from persian_sunspace import data, model, study
from persian_sunspace.data import InputError, load


class FakeProc:
    def __init__(self, pid=4321, alive=True):
        self.pid, self.alive, self.killed = pid, alive, False

    def poll(self):
        return None if self.alive else 0

    def kill(self):
        self.killed = True


class KillTreeTests(unittest.TestCase):
    def test_windows_uses_taskkill_tree(self):
        proc = FakeProc()
        with mock.patch.object(study.os, 'name', 'nt'), \
             mock.patch.object(study.subprocess, 'CREATE_NO_WINDOW', 0x08000000, create=True), \
             mock.patch.object(study.subprocess, 'run') as run:
            study.kill_tree(proc)
        argv = run.call_args[0][0]
        expected = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32', 'taskkill.exe')
        self.assertEqual(argv, [expected, '/PID', '4321', '/T', '/F'])
        self.assertFalse(run.call_args[1].get('shell'))
        self.assertTrue(proc.killed)  # still alive afterwards, so the fallback kill runs

    def test_posix_kills_process_group(self):
        proc = FakeProc(alive=False)
        with mock.patch.object(study.os, 'name', 'posix'), mock.patch.object(study.os, 'killpg', create=True) as killpg:
            study.kill_tree(proc)
            self.assertEqual(study.popen_kwargs(), {'start_new_session': True})
        import signal
        killpg.assert_called_once_with(4321, signal.SIGTERM)
        self.assertFalse(proc.killed)

    def test_job_cancel_uses_tree_kill(self):
        job = study.Job('study')
        job.proc = FakeProc()
        with mock.patch.object(study, 'kill_tree') as kill:
            job.cancel()
        kill.assert_called_once_with(job.proc)
        self.assertTrue(job.cancelled)


class MixedCsvTests(unittest.TestCase):
    def test_each_column_keeps_its_own_step(self):
        rows = ['Date/Time,Room:Zone Mean Air Temperature [C](TimeStep),Other:Zone Mean Air Temperature [C](Hourly)']
        for i in range(13):
            hour, minute = divmod(60 + i * 10, 60)
            rows.append(f'2024-01-01T{hour:02d}:{minute:02d},20,' + ('21' if minute == 0 else ''))
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder) / 'm.csv'
            p.write_text('\n'.join(rows) + '\n', encoding='utf-8')
            d = load(p)
        hours = {s['zone']: a['covered_hours'] for s, a in zip(d['series'], d['analysis'])}
        self.assertAlmostEqual(hours['Other'], 3)
        self.assertAlmostEqual(hours['Room'], 13 / 6, places=4)


class ExecuteCancelTests(unittest.TestCase):
    def test_execute_registers_proc_and_stops_after_cancel(self):
        job = study.Job('compare')
        seen = []
        with tempfile.TemporaryDirectory() as folder:
            with mock.patch.object(model.subprocess, 'Popen') as popen:
                proc = popen.return_value
                proc.returncode = 0
                proc.wait.side_effect = lambda timeout=None: seen.append(job.proc) or job.update(cancelled=True)
                with self.assertRaises(InputError):
                    model.execute(['x'], folder, Path(folder) / 'log.txt', job=job)
        self.assertIs(seen[0], proc)
        self.assertIsNone(job.proc)

    def test_timeout_kills_the_tree(self):
        with tempfile.TemporaryDirectory() as folder:
            with mock.patch.object(model.subprocess, 'Popen') as popen, mock.patch.object(study, 'kill_tree') as kill:
                popen.return_value.wait.side_effect = [subprocess.TimeoutExpired('x', 1), None]
                with self.assertRaises(InputError):
                    model.execute(['x'], folder, Path(folder) / 'log.txt', timeout=1)
        kill.assert_called_once()

    def test_run_scenarios_stops_between_scenarios_when_cancelled(self):
        job = study.Job('compare')
        job.cancelled = True
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            cli = root / 'bin' / 'openstudio'
            cli.parent.mkdir()
            cli.write_text('')
            energy = root / 'EnergyPlus' / ('energyplus.exe' if os.name == 'nt' else 'energyplus')
            energy.parent.mkdir()
            energy.write_text('')
            (root / 'm.osm').write_text('x')
            (root / 'w.epw').write_bytes(b'\xef\xbb\xbfLOCATION,x')
            config = {'room_zone': 'R', 'sunspace_zone': 'S', 'limits': {'room_min': 20, 'room_max': 28, 'sun_min': 5, 'sun_max': 35,
                                                                       'allowed_room_hours': 0, 'allowed_sun_hours': 24}}
            with mock.patch.object(model, 'bridge') as bridge:
                with self.assertRaises(InputError):
                    model.run_scenarios(root / 'm.osm', root / 'w.epw', config, root / 'out', cli=cli, job=job)
            bridge.assert_not_called()

    def test_a_bad_scenario_is_marked_failed_and_the_rest_continue(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            cli = root / 'bin' / 'openstudio'
            cli.parent.mkdir()
            cli.write_text('')
            energy = root / 'EnergyPlus' / ('energyplus.exe' if os.name == 'nt' else 'energyplus')
            energy.parent.mkdir()
            energy.write_text('')
            (root / 'm.osm').write_text('x')
            (root / 'w.epw').write_bytes(b'LOCATION,x')
            config = {'room_zone': 'R', 'sunspace_zone': 'S', 'mass': {'type': 'water', 'count': 4, 'liters_each': 200},
                      'shade': {'mode': 'seasonal'}, 'limits': {'room_min': 20, 'room_max': 28, 'sun_min': 5, 'sun_max': 35,
                                                                 'allowed_room_hours': 0, 'allowed_sun_hours': 24}}
            with mock.patch.object(model, 'bridge', side_effect=[OSError('disk'), sqlite3.DatabaseError('bad'), ValueError('v')] + [InputError('e')] * 10):
                report = model.run_scenarios(root / 'm.osm', root / 'w.epw', config, root / 'out', cli=cli)
        self.assertTrue(all(r['status'] == 'failed' for r in report['results']))
        self.assertGreater(len(report['results']), 3)

    def test_evaluate_closes_connection_when_guard_fails(self):
        conn = mock.Mock()
        with mock.patch.object(model.sqlite3, 'connect', return_value=conn), \
             mock.patch.object(model, 'guard_sqlite', side_effect=sqlite3.Error('x')):
            with self.assertRaises(sqlite3.Error):
                model.evaluate('x.sql', 'R', 'S', {})
        conn.close.assert_called()


class SmallFixTests(unittest.TestCase):
    def test_truncated_doctor_json_is_none(self):
        with tempfile.TemporaryDirectory() as folder:
            d = Path(folder) / 'run' / 'a'
            d.mkdir(parents=True)
            (d / 'doctor.json').write_text('{"findings": [', encoding='utf-8')
            self.assertIsNone(study.doctor_findings(folder))

    def test_precheck_accepts_bom_epw(self):
        with tempfile.TemporaryDirectory() as folder:
            epw = Path(folder) / 'w.epw'
            epw.write_bytes(b'\xef\xbb\xbfLOCATION,A,B,C,D,E,F,1,2,3,4\n')
            osm = Path(folder) / 'm.osm'
            osm.write_text('OS:Version,'+chr(10), encoding='utf-8')
            codes = [f['id'] for f in study.precheck(osm, epw)]
        self.assertNotIn('epw-format', codes)


if __name__ == '__main__':
    unittest.main()
