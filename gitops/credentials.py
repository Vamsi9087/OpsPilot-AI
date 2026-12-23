"""Create missing dev Secrets without putting their values in logs or arguments."""
import base64
import json
import os
import secrets
import string
import subprocess
import sys
from urllib.parse import quote


def password():
    return ''.join(secrets.choice(string.ascii_letters + string.digits) for _ in range(48))


def ensure(name, values, namespace='opspilot-dev', labels=None):
    cmd = ['kubectl', '-n', namespace]
    raw = subprocess.check_output(cmd + ['get', 'secret', name, '--ignore-not-found', '-o', 'json'])
    if raw:
        obj = json.loads(raw)
        data = {k: base64.b64decode(v).decode() for k, v in obj['data'].items()}
        if not all(data.get(k) for k in values):
            sys.exit(f'Incomplete secret: {name}')
        if labels and not labels.items() <= obj['metadata'].get('labels', {}).items():
            sys.exit(f'Check labels: {name}')
        for key in ('DATABASE_URL', 'REDIS_URL', 'DASHBOARD_DATABASE_URL', 'url'):
            if key in values and values[key] != data[key]:
                sys.exit(f'Check {name} key {key} before deploying')
        return data
    if not all(values.values()):
        sys.exit(f'Missing required secret: {name}')
    obj = dict(apiVersion='v1', kind='Secret', metadata=dict(name=name, labels=labels or {}),
               stringData=values)
    subprocess.run(cmd + ['create', '-f', '-'], input=json.dumps(obj).encode(),
                   stderr=subprocess.DEVNULL, check=True)
    return values


def app(fresh):
    def db(name):
        value = ensure('opspilot-' + name, {'password': password() if fresh else None})['password']
        return quote(value, safe='')

    db('postgres')
    redis, engine, reader = db('redis'), db('engine-db'), db('reader-db')
    suffix = '@opspilot-postgres:5432/opspilot'
    ensure('opspilot-dashboard', dict(DASHBOARD_DATABASE_URL=f'postgresql://ops_reader:{reader}{suffix}',
                                      DASHBOARD_PASSWORD=password(), DASHBOARD_VIEWER_PASSWORD=password()))
    ensure('dev-engine', dict(DATABASE_URL=f'postgresql://ops_engine:{engine}{suffix}',
                              REDIS_URL=f'redis://:{redis}@opspilot-redis:6379/0', ALERT_TOKEN=password()))
    ensure('dev-grafana', {'password': password()})


if __name__ == '__main__':
    if sys.argv[1] == 'repo':
        ensure('opspilot-git', dict(type='git', url='https://github.com/Vamsi9087/OpsPilot-AI.git',
                                    username='x-access-token', password=os.getenv('REPO_TOKEN')),
               'argocd', {'argocd.argoproj.io/secret-type': 'repository'})
    elif sys.argv[1] in ('app', 'fresh'):
        app(sys.argv[1] == 'fresh')
    else:
        sys.exit(2)
