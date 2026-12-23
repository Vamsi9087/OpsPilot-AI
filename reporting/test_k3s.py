import os
import unittest
from pathlib import Path
import yaml
from k3s import guard


class Schedule(unittest.TestCase):
    def test_gate_and_contention(self):
        with open(__file__) as first, open(__file__) as second:
            for value in (None, '', 'true'):
                with self.assertRaises(PermissionError):
                    guard(value, first)
            marker = 'host-stopped-state-transferred'
            guard(marker, first)
            with self.assertRaises(BlockingIOError):
                guard(marker, second)

    def test_manifest(self):
        root = Path(__file__).resolve().parents[1]
        pvc, job = yaml.safe_load_all((root / 'gitops/reporting/schedule.yaml').read_text())
        spec = job['spec']
        self.assertIs(spec['suspend'], True)
        self.assertEqual(spec['concurrencyPolicy'], 'Forbid')
        pod = spec['jobTemplate']['spec']['template']['spec']
        self.assertEqual(pod['volumes'][0]['persistentVolumeClaim']['claimName'], pvc['metadata']['name'])
        worker = pod['containers'][0]
        self.assertEqual(worker['volumeMounts'][0]['mountPath'], '/state')
        refs = {e['name']: e['valueFrom']['secretKeyRef']['name']
                for e in worker['env'] if e['name'] != 'HOME'}
        self.assertEqual(refs['CUTOVER'], 'reporting-cutover')
        self.assertEqual(refs['GH_TOKEN'], 'reporting-github')
