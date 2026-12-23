"""Offline migration contract. Run from the repository root."""
from base64 import b64decode
from pathlib import Path
import subprocess as sp
import yaml

base = ['helm', 'template', 'opspilot', 'gitops/data', '-n', 'opspilot-dev']
enable = ['--set', 'migration.enabled=true']
image = ['--set-string', 'migration.image=123456789012.dkr.ecr.ap-south-1.amazonaws.com/opspilot-dev@sha256:' + 'a'*64]
schemas = ['--set-file', 'migration.engine=engine/schema.sql,migration.recovery=recovery/schema.sql']
assert all(r['kind'] != 'Job' for r in yaml.safe_load_all(sp.check_output(base)))
for missing in [image, schemas]:
    assert sp.run(base + enable + missing, capture_output=True).returncode != 0
job, = [r for r in yaml.safe_load_all(sp.check_output(base + enable + image + schemas)) if r['kind']=='Job']
container, = job['spec']['template']['spec']['containers']
script = container['args'][0].replace('$$', '$')
assert script.rstrip() == Path('gitops/data/bootstrap.mjs').read_text().rstrip()
sp.run(['node', '--input-type=module', '--check'], input=script, text=True, check=True)
env = {v['name']: v for v in container['env']}
for name in ['engine', 'recovery']:
    assert b64decode(env[name.upper()+'_SQL']['value'], validate=True) == Path(name,'schema.sql').read_bytes()
for key in ['ADMIN','ENGINE','READER']:
    assert env[key]['valueFrom']['secretKeyRef']['key']=='password'
print('Migration gates, script, both schemas and secret references passed')
