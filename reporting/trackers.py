import csv
from host import ROOT

def trackers(rca):
    jobs=[]
    def sheet(folder,title,headers,rows):
        data=[headers.split('|'),*rows]
        assert all(len(r)==len(data[0]) for r in data),title
        jobs.append((folder,f'{len(jobs)+1:02} - {title}',data,'spreadsheet'))
    sheet(1,'Project Progress Tracker','Task ID|Phase|Task Name|Assigned Agent|Priority|Status|Start Date|Completion Date|Evidence|Remarks',[
        [str(i),phase,task,role,'High',status,'','2026-12-23' if status=='Passed' else '',proof,note]
        for i,(phase,task,role,status,proof,note) in enumerate([
        ('Local','Alert delivery','Commander','Passed','local-test.sh','Ten recorded roles'),
        ('Dashboard','Mobile and desktop navigation','QA','Passed','local-check.cjs','18 views'),
        ('Incident','Latency exercise','Observability','Passed','simulations/local.py','Local harness only'),
        ('Cloud','AWS plan','AWS','Blocked','infra','Expiring AWS access required'),
        ('Release','Verify images','Security','Blocked','dev.yml','Docker socket missing'),
        ('Inference','Compare AI with baseline','Remediation','Pending','inference/rca.ts','Requires authorized provider')],1)])
    sheet(4,'AI Agent Performance','Agent Name|Assigned Tasks|Completed Tasks|Failed Tasks|Execution Duration|Token Usage|Estimated Cost|Success Rate',
        [[role,'1','','','','','',''] for role in 'Commander Observability Kubernetes AWS Deployment Security Remediation Verification FinOps Documentation'.split()])
    sheet(9,'Incident Management','Incident ID|Severity|Service|Issue|Detection Time|Root Cause|Recovery Action|Resolution Time|Status|RCA Document Link',[
        ['local-003451-1','Unknown','checkout','911 ms response','2026-12-23T00:34:56.313Z','Inventory delay 900 ms','Fixture reset to 0 ms','2026-12-23T00:34:56.943Z','Resolved',rca]])
    sheet(10,'AWS Cost Tracker','AWS Service|Resource Type|Region|Running Hours|Estimated Cost|Actual Cost|Potential Savings|Recommendation',[
        [s,t,'ap-south-1',h,v,'',saving,note] for s,t,h,v,saving,note in [
        ('EC2','t3a.large',160,7.888,28.101,'Stop outside working hours'),
        ('VPC','IPv4',160,0.8,2.85,'Release on stop'),
        ('EBS','gp3 50 GB','',4.56,'','Check utilization'),
        ('ECR','5 GB','',0.5,'','Expire unused images'),
        ('CloudWatch','1 GB in and retained','',0.7,'','Limit retention'),
        ('S3','0.1 GB and 200 requests','',0.00304,'','Review state versions'),
        ('Transfer','No paid bytes assumed','',0,'','Meter egress'),
        ('AI','Offline','',0,'','Budget separately')]])
    with (ROOT/'queue/05 Testing Results.csv').open() as f:
        rows=list(csv.DictReader(f))
    tests=[[str(i),r['Test source'],'Pass',r['Outcome'],'',r['Outcome'],r['Evidence'],r['Run ID']] for i,r in enumerate(rows,1)]
    tests.extend([['11','Dashboard expansion','18 views','18 x 2','','Passed','local-check.cjs','1100 and 375 px'],
        ['12','Latency','Three checks below 250 ms','9/4/4 ms',5.592,'Passed','simulations/local.py','Local processes']])
    sheet(8,'Testing Results','Test ID|Test Scenario|Expected Result|Actual Result|Execution Time|Status|Evidence|Remarks',tests)
    sheet(5,'Deployment History','Deployment ID|Commit SHA|Application Version|Environment|Deployment Time|Pipeline Status|Health Check|Rollback Status',[])
    sheet(7,'Security Findings','Finding ID|Component|Severity|Description|Recommended Fix|Current Status|Verification Date',[
        [code,component,'Unrated',issue,fix,'Open','2026-12-23'] for code,component,issue,fix in [
        ('CKV_AWS_297','Scheduler','Default key','Evaluate customer key'),
        ('CKV_AWS_136','ECR','No KMS selection','Review KMS encryption'),
        ('CKV_AWS_158','CloudWatch','No KMS selection','Review log key policy'),
        ('CKV_AWS_338','Logs','Seven days','Agree retention period'),
        ('CKV_AWS_88','EC2','Public address','Price private egress'),
        ('CKV_AWS_126','EC2','Basic monitoring','Price detailed metrics'),
        ('CKV2_AWS_11','VPC','No flow logs','Set flow log destination')]])
    sheet(8,'SRE Performance Metrics','Metric|Result|Sample count|Unit|Scope',[
        ['Mean time to detect',5.036,1,'s','Local polling observation'],
        ['Mean time to recover',5.592,1,'s','Local fault to third check'],
        *[[m,'',0,u,'No paired live AI trial'] for m,u in [
        ('Root cause accuracy','%'),('Remediation success rate','%'),('False alert rate','%'),
        ('AI tokens per incident','tokens'),('Manual interventions','count'),('Scripted versus AI investigation time','s')]]])
    return jobs
