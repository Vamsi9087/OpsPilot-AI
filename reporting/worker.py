"""Host-only queue. Never check out CI code or copy a log into a report."""
import json,os,re,sqlite3,subprocess
from host import ROOT
from export import SQL,export

def enqueue(db,key,folder,title,text):
    with db:
        db.execute('insert or ignore into queue values(?,?,?,?,0)',(key,folder,title,text))

def workflow(db,run):
    number,attempt,sha,result,when=(run[x] for x in ('id','run_attempt','head_sha','conclusion','updated_at'))
    if not (type(number)==type(attempt)==int and min(number,attempt)>0 and
            re.fullmatch('[a-f0-9]{40}',sha) and re.fullmatch(r'[0-9T:Z-]{20}',when)
            and result in ('success','failure','cancelled','timed_out','skipped','action_required','neutral','stale','startup_failure')):
        raise ValueError('Invalid workflow metadata')
    key=f'CI {number} attempt {attempt}'
    enqueue(db,key,5,key,f'Commit {sha}\nWorkflow outcome {result}\nUpdated {when}\nDeployment health requires separate evidence.')

def drain(db,send):
    for key,folder,title,text in db.execute('select id,folder,title,body from queue where sent=0 order by rowid'):
        send((folder,title,[('Verified event',text)],'document'))
        with db:db.execute('update queue set sent=1 where id=?',(key,))

def open_queue(path):
    db=sqlite3.connect(path)
    db.execute('create table if not exists queue(id primary key,folder,title,body,sent)')
    return db

def collect(db):
    repo=os.environ.get('OPSPILOT_REPOSITORY')
    if repo:
        if not re.fullmatch(r'[\w.-]+/[\w.-]+',repo):raise ValueError('Unsafe repository')
        for workflow_name in ('dev','release','infra'):
            data=subprocess.check_output(['gh','api','--paginate','--slurp',
                f'repos/{repo}/actions/workflows/{workflow_name}.yml/runs?branch=main&status=completed&per_page=100'],timeout=90)
            for page in json.loads(data):
                for run in page['workflow_runs']:workflow(db,run)
    if os.getenv('OPSPILOT_INCIDENT_EXPORT')=='1':
        data=subprocess.check_output(['psql','-XwqAt','-v','ON_ERROR_STOP=1','-c',SQL],text=True,timeout=30)
        export(map(json.loads,data.splitlines()))
        for path in sorted((ROOT/'generated').glob('02 Incident * Revision *.md')):
            if path.is_symlink() or not re.fullmatch(r'02 Incident \d+ Revision \d+',path.stem):raise ValueError('Invalid report')
            enqueue(db,path.stem,9,path.stem,path.read_text())

if __name__=='__main__':
    os.umask(0o077)
    db=open_queue(ROOT/'.worker.db')
    try:
        collect(db)
    finally:
        pending=db.execute('select count(*) from queue where sent=0').fetchone()[0]
        print('Pending reports',pending)
        if pending:
            from release import publish
            drain(db,publish)
