"""Isolated localhost latency exercise. Run only inside local-test.sh."""
import json,os,subprocess as sp,time,urllib.request as http
from pathlib import Path
from datetime import datetime,timezone
from http.server import BaseHTTPRequestHandler,HTTPServer
from threading import Thread

root=Path(__file__).resolve().parents[1]
base=Path(os.environ['KIROCREW_SCRATCH']).resolve()
if Path.cwd().parent!=base or os.environ.get('ALERT_ENV')!='demo' or not Path('db/postmaster.pid').exists():
    raise SystemExit('Use LAB_LATENCY=1 bash local-test.sh')
def now():return datetime.now(timezone.utc).isoformat()
children=[]
def start(cmd,**env):
    p=sp.Popen(cmd,env=dict(PATH=os.environ['PATH'],**env),stdout=open('lab.log','a'),stderr=sp.STDOUT)
    children.append(p)
    return p
def wait(check):
    for _ in range(60):
        try:
            value=check()
            if value:return value
        except OSError:pass
        time.sleep(.5)
    raise TimeoutError(check)
def get(port,path):
    return http.urlopen(f'http://127.0.0.1:{port}/{path}',timeout=4).read()
def query(sql):
    return sp.check_output(['psql','-X','-h',str(Path.cwd()),'-p','54763','-d','postgres','-Atc',sql],text=True).strip()
def service(name,port,delay):
    p=start(['node',root/'lab/service.cjs'],OTEL_SERVICE_NAME=name,OTEL_SDK_DISABLED='true',
        INVENTORY_URL='http://127.0.0.1:43212/inventory',HOST='127.0.0.1',PORT=str(port),LATENCY_MS=str(delay))
    wait(lambda:p.poll() is None and get(port,'healthz'))
    return p
def sample():
    global latency
    t=time.monotonic()
    assert json.loads(get(43211,'checkout'))['status']==200
    latency=round((time.monotonic()-t)*1000)
    return latency
latency=0
class Metrics(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type','text/plain; version=0.0.4')
        self.end_headers()
        self.wfile.write(f'checkout_ms{{service_name="checkout"}} {latency}\n'.encode())
    def log_message(self,*args):pass
server=HTTPServer(('127.0.0.1',43213),Metrics)
Thread(target=server.serve_forever,daemon=True).start()
try:
    Path('token').write_text(os.environ['ALERT_TOKEN'])
    Path('am.yml').write_text((root/'observability/config/alerts.yaml').read_text().replace('/auth/token',str(Path('token').resolve())).replace(':8080/',':43179/').replace('10s','1s').replace('30s','2s'))
    Path('prom.yml').write_text('''global: {scrape_interval: 1s, scrape_timeout: 800ms, evaluation_interval: 1s}
scrape_configs: [{job_name: lab, static_configs: [{targets: ["127.0.0.1:43213"]}]}]
alerting: {alertmanagers: [{static_configs: [{targets: ["127.0.0.1:43214"]}]}]}
rule_files: [rule.yml]
''')
    Path('rule.yml').write_text('groups: [{name: local, rules: [{alert: SlowCheckout, expr: "checkout_ms > 500"}]}]')
    for name,port,args in [('prometheus-alertmanager',43214,['--config.file=am.yml','--cluster.listen-address=']),('prometheus',43215,['--config.file=prom.yml'])]:
        storage='--storage.path=am-data' if port==43214 else '--storage.tsdb.path=prom-data'
        proc=start([base/'monitor/usr/bin'/name,f'--web.listen-address=127.0.0.1:{port}',storage,*args])
        wait(lambda:proc.poll() is None and get(port,'-/ready'))
    inv=service('inventory',43212,0)
    service('checkout',43211,0)
    record={'environment':'localhost demo','baseline_ms':sample()}
    assert latency<500
    inv.terminate();inv.wait(5)
    inv=service('inventory',43212,900)
    record['fault']=now()
    t=time.monotonic()
    record['slow_ms']=sample()
    assert latency>500
    record['incident']=wait(lambda:query('select id from incidents limit 1'))
    record.update(detected=now(),detection_s=round(time.monotonic()-t,3))
    record['roles']=wait(lambda:query("select count(*) from role_history having count(*)=10"))
    record['audit_seen']=now()
    record['restore_started']=now()
    inv.terminate();inv.wait(5)
    service('inventory',43212,0)
    record['checks_ms']=[sample() for _ in range(3)]
    assert max(record['checks_ms'])<250
    record.update(verified=now(),total_s=round(time.monotonic()-t,3))
    record['resolved']=wait(lambda:query('select resolved from incidents where resolved is not null'))
    print(json.dumps(record),flush=True)
finally:
    server.shutdown()
    for child in reversed(children):
        if child.poll() is None:
            child.terminate()
            try:child.wait(6)
            except sp.TimeoutExpired:child.kill();child.wait()
    Path('token').unlink(missing_ok=True)
