import os
import shutil
import tempfile
import unittest
from pathlib import Path
from export import ROOT, export, plan


class Fixture(unittest.TestCase):
    def test_snapshot(self):
        with tempfile.TemporaryDirectory(dir=os.environ['KIROCREW_SCRATCH']) as tmp:
            root = Path(tmp)
            shutil.copytree(ROOT / 'queue', root / 'queue')
            md = '# Incident 7\nAlert firing\nSeverity SEV2\nRemediation blocked\nVerification pending\n'
            rows = [[7, 9, md, role, state, 2, '=secret', 0, 4, '2026-01-01T00:00:00Z']
                    for role, state in [('aws','ok'), ('security','=secret')]]
            export([row[:6] + [None]*4 for row in rows], root)
            self.assertEqual(len(next(d for t, _, d in plan(root / 'generated') if t == '04 AI Token Usage')), 1)
            export(rows, root)
            jobs = list(plan(root / 'generated'))
            export(reversed(rows), root)
            self.assertEqual(jobs, list(plan(root / 'generated')))
            self.assertEqual(list(plan(ROOT / 'queue')), list(plan(root / 'queue')))
            self.assertNotIn('=secret', str(jobs))
            data = {t:d for t, _, d in jobs}
            self.assertEqual(len(data['02 Incident History']), 2)
            self.assertEqual(data['04 AI Token Usage'][1][4:7], ['unknown','0','4'])
            self.assertEqual(data['06 Agent Performance'][1][7:9], ['2','1'])
            self.assertIn('aws: ok', data['02 Incident 7 Revision 9'])
            rows[0][2] += 'secret'
            with self.assertRaises(ValueError):
                export(rows, root)
