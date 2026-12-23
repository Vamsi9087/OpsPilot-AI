"""Reviewed release notes. Only approved prose and allowlisted results go to Drive."""
docs=[]
def add(folder,title,a,b,c,url):
    n=len(docs)+1
    parts=[('Scope',a),('How it works',b),('Verification and limits',c),('Reference',url)]
    docs.append((folder,f'{n:02} - {title}',parts,'document'))

aws='https://docs.aws.amazon.com/'
pg='https://www.postgresql.org/docs/current/transaction-iso.html'
k8s='https://kubernetes.io/docs/concepts/workloads/controllers/deployment/'
git='https://docs.github.com/en/actions'
tf='https://developer.hashicorp.com/terraform/language/backend/s3'
ai='https://platform.openai.com/docs/guides/structured-outputs'
add(1,'Project Overview and Executive Summary',
'OpsPilot AI helps a development operator work out which service failed, what evidence exists and whether a recovery attempt worked.',
'Alertmanager sends a firing event. PostgreSQL records it and queues work in one transaction. A worker collects observations, records an investigation and prepares a report. The dashboard reads the database.',
'Local tests demonstrated intake, duplicate suppression and dashboard refresh. A simulated Kubernetes client exercised recovery. AWS, live model accuracy and operational recovery times remain unverified.',pg)
add(1,'Business Problem and Proposed Solution',
'Repeated alerts can lead two operators to repeat a restart. A green deployment alone can hide slow requests.',
'Assign one event identity, attach time-bounded observations and reserve one recovery target. Keep approval separate from diagnosis. Only close the loop after the service responds normally.',
'Measure time from fault to alert and fault to verified service. Track duplicate actions and manual interventions separately. No production savings or downtime reduction have been measured.','https://sre.google/sre-book/monitoring-distributed-systems/')
add(2,'Complete System Architecture',
'Local control plane: Node.js intake and worker, PostgreSQL, Redis and Next.js. Proposed AWS data plane: a single K3s node with checkout and inventory.',
'Checkout → inventory. Both send traces to the collector. Span metrics feed Prometheus. Alertmanager posts to intake. PostgreSQL → outbox → BullMQ → investigation audit → dashboard. A separate host writes private Google files.',
'Database commits survive queue delivery retries. The demo database is temporary. A single host cannot survive node loss. Keep the Google host and its credentials outside the cluster.','https://opentelemetry.io/docs/collector/')
add(2,'Technology Stack and Design Decisions',
'PostgreSQL holds incident truth. Redis handles delivery. The two have different failure modes.',
'An outbox closes the gap between committing an incident and scheduling work. Named BullMQ jobs limit duplicate queue items. TypeScript validates inputs at runtime through explicit checks and schemas.',
'The extra queue adds a dependency. Test replay with npm test --prefix engine. K3s reduces the lab footprint but leaves upgrades and control-plane backups with the operator.','https://docs.bullmq.io/guide/jobs/job-ids')
add(3,'AWS Infrastructure and Networking',
'Mumbai development design: one VPC, one routed subnet, one EC2 instance and a 50 GB encrypted gp3 root disk.',
'Traffic leaves over HTTPS for bootstrap and management. The node security group has no public inbound rule. Use Systems Manager for operator access. The default security group is reserved and locked down.',
'A public IPv4 address remains a finding. Price private endpoints and a private route before removing it. No live instance ID or VPC inventory is available.',aws+'systems-manager/latest/userguide/session-manager.html')
add(3,'Terraform Implementation Guide',
'Use an encrypted versioned S3 bucket in ap-south-1. Restrict the state object and its lock to the infrastructure role.',
'Set account_id, github_repository, k3s_version, monthly_usd and budget_email through protected inputs. In infra run terraform fmt -check, terraform init -backend-config="bucket=$STATE_BUCKET", terraform validate and terraform plan -out=dev.tfplan.',
'Review the saved plan and estimated charges before applying it. Never commit state or plans. The local offline test uses a mock provider and cannot detect AWS drift.',tf)
add(2,'Docker and Kubernetes Architecture',
'Checkout calls inventory over the internal Service on port 8080. Both expose /healthz. The standalone lab caps each workload at 250m CPU and 192 MiB.',
'Build from the lab context with checkout.Dockerfile and inventory.Dockerfile. Use the repository root for engine/Dockerfile. Promote immutable digests together. Check rollout and service endpoints before routing requests.',
'Non-root execution and capability removal are declared. A missing Docker socket prevented runtime image checks. Autoscaling needs measured requests and available node capacity.',k8s)
add(4,'Multi-Agent AI Architecture',
'Ten responsibilities share one event ID. The commander coordinates observability, Kubernetes, AWS, deployment, security and FinOps probes. Remediation, verification and documentation record the next steps.',
'Each role has one history record per event. Probes report missing or invalid observations explicitly. The optional model selects a candidate evidence ID. Tools own privileged actions.',
'Ten role records demonstrate deterministic coordination. They do not establish ten independent model calls. Inspect role_history and inference_results separately.',ai)
add(4,'AI Incident Investigation Workflow',
'Codex assists development. Runtime inference uses a separately authorized OpenAI API key and RCA_OPENAI=1. Keep the flag off for offline tests.',
'Only validated numeric signals and controlled evidence IDs enter selection. Reject invented IDs, tool calls and refusals. An uncertain hypothesis must never trigger a shell command.',
'Compare predictions to hidden injected causes. Track input and output tokens from responses. A lost response has unknown cost. No live API credentials were available for this run.',ai)
add(5,'GitHub Actions and CI-CD Implementation',
'Review dev.yml, infra.yml and release.yml before enabling protected environments. Keep pull request validation separate from publishing.',
'Validate code, run tests and scans, then build images. Require a reviewed main SHA for publication. Use OIDC for short-lived role sessions. Protect environment branches and restrict who can approve deployments.',
'No Git remote was configured in this checkout. No CI run, release SHA or successful image publication is claimed.',git+'/security-for-github-actions/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services')
add(5,'Argo CD and GitOps Implementation',
'Keep the approved image digest set in Git. Argo CD reconciles the development application.',
'Promote one tested release through review. Check the expected revision, application health, deployment readiness and service HTTP responses. For rollback select the previous approved release and revert the desired digests in Git.',
'Avoid direct rollout undo while automatic sync is enabled. It can restore the faulty Git revision. Verify rollback by digest and request latency. Controller execution remains pending.','https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/')
add(6,'Monitoring and Observability',
'The collector receives OTLP HTTP on 4318. Tempo stores traces, Loki receives parsed logs and Prometheus scrapes span metrics.',
'Generate checkout traffic. Match the request trace ID in logs and Tempo. Compare the alert window with service error rates and deployment revision. Inspect collector permissions if logs are missing.',
'Use helm lint observability and render before deployment. The file receiver runs as UID 10001. Validate log reads on the node. Missing traffic is not proof of health.','https://prometheus.io/docs/alerting/latest/alertmanager/')
add(7,'Security and IAM Configuration',
'Separate image publishing, node operation, infrastructure management and dashboard access. Keep personal OAuth credentials on the reporting host.',
'Use audience sts.amazonaws.com and an exact repository and environment subject. Protect main through GitHub environment rules. Rotate dev-engine and dev-grafana secrets outside Git, then restart consumers.',
'Checkov recorded 58 passes and seven findings. Review key management, public IPv4, retention, EC2 monitoring and flow logs. Image evidence remains pending.',aws+'IAM/latest/UserGuide/best-practices.html')
add(9,'Automated Remediation and Rollback',
'The bounded inventory latency reset targets the dedicated development deployment. It is not a general cluster command runner.',
'Preview the patch, inspect target identity and resource version, then validate the signed approval. Use the target lock to prevent competing attempts. Verify service recovery and retain the outcome.',
'A mock client tested state changes. If configuration drifts, stop and escalate. Do not force a rollback over a newer release. Confirm Git desired state before resuming reconciliation.',k8s)
add(8,'Testing and Failure Simulation Results',
'Local evidence includes engine tests, a mock recovery test and eight deterministic dry runs.',
'Run node simulations/dry.mjs --test. Scenarios cover crash loops, memory exhaustion, failed deployment, database outage, CPU saturation, DNS failure, invalid image and latency.',
'Dry runs validate control flow only. For each live test capture a UTC fault marker, first alert, audit commit, verified recovery and cleanup. Do not compute a mean from empty observations.','https://kubernetes.io/docs/tasks/debug/debug-application/')
add(9,'Root Cause Analysis Reports',
'Local demonstration: a synthetic checkout alert entered the intake service twice. The test expected one investigation.',
'Evidence: two accepted requests, one audit shown without reloading the dashboard, ten role records and one documentation job. This tests idempotency. No checkout outage was induced.',
'Cause of the alert was the test fixture. No production root cause, recovery time or AI prediction exists for it. For real incidents preserve event IDs, timestamps, evidence and follow-up owners.',pg)
add(10,'AWS Cost Analysis and Optimization',
'Mumbai, Linux t3a.large, two vCPUs and 8 GiB. The selection is provisional. Measure peak working set and CPU credit balance with all collectors running.',
'Hourly compute $0.0493 plus IPv4 $0.005. Monthly assumptions: 50 GB gp3 $4.56, 5 GB ECR $0.50, one GB ingested and retained $0.70, S3 0.1 GB plus 100 writes and 100 reads $0.00304. Totals $14.45 for 160 hours and $45.40 for 730.',
'Stopping saves about $30.95 at the assumed usage. Disk and images remain billable. No paid transfer, additional metrics, external AI calls, NAT or customer keys are included. Taxes and actual usage may vary. These are estimates.','https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-1/index.csv')
add(12,'Installation and Deployment Guide',
'Use a non-root Linux account with Node 24+, PostgreSQL 18 tools, Redis, Bash and OpenSSL. Keep local ports 43178 through 43180 free.',
'From the project root run npm ci --prefix engine and npm ci --prefix dashboard. Run bash local-run.sh --demo and choose a unique local password. Open http://127.0.0.1:43178/ as operator. Stop with Ctrl+C.',
'The demo database is discarded at shutdown. For AWS supply persistent PostgreSQL and Redis, migrate both schemas, configure image pulls and protected secrets, then verify the GitOps revision and health.',k8s)
add(6,'Troubleshooting and Operational Runbook',
'Start with the first failing boundary. A 401 indicates an authentication issue. A 503 after login indicates configuration or database availability.',
'For a missing incident compare the webhook timestamp with events, outbox and investigation_audit. If the event exists without a committed audit, inspect Redis connectivity and worker retries. Never replay an unknown paid AI request automatically.',
'Verify the dashboard refreshes, an audit appears exactly once and role history is present. If a rollback outcome is unknown, retain the ownership lock and escalate.','https://docs.bullmq.io/guide/retrying-failing-jobs')
add(3,'Disaster Recovery and Cleanup Guide',
'Before any destructive action identify the account, region, project tag and state key. Record the last healthy image digest and test restoring a database backup.',
'For node loss restore persistent data first, recreate the node through reviewed infrastructure and reconcile the approved Git revision. Validate checkout, inventory, alerts and evidence access.',
'For cleanup pause promotion, export required evidence and review terraform plan -destroy. Retained images may block ECR removal. Inspect volumes, public IPs, logs and versioned state separately. No teardown was performed.',tf)
add(12,'Challenges Faced and Solutions Implemented',
'The initial dashboard gateway did not provide reliable browser evidence. Local Redis binaries were also absent.',
'A loopback launcher and isolated Playwright checks verified live updates. A local package fallback supplies Redis without a system daemon. BullMQ 6 needed an explicit ioredis dependency. A delivery test detected the missing client.',
'Google Docs returned content within tabs. Reading the first tab and verifying text after writes prevented empty documents from being reported as complete. Single-row Sheets writes require a nested array.','https://developers.google.com/workspace/docs/api/how-tos/tabs')
add(12,'Final Project Completion Report',
'Status: development validation, acceptance pending. The local stack processed alerts with PostgreSQL, Redis and BullMQ. Eighteen views passed two viewport checks. The operator and viewer have different access.',
'The release package links test evidence, security findings and cost assumptions. Review the seven open Terraform checks before commissioning infrastructure. The application model was offline.',
'Outstanding acceptance gates include a real AWS plan, infrastructure approval, image scans, protected CI execution, deployed telemetry, eight controlled cluster tests and a measured AI comparison. No live SRE guarantee is implied.',git)
add(13,'Resume Project Description',
'OpsPilot AI | Vamsi Kandula | Development project',
'Built an incident processing pipeline using Node.js, PostgreSQL and BullMQ with authenticated alert intake, replay protection and audit history. Connected an 18-view Next.js dashboard and automated private Google Workspace reporting.',
'Prepared AWS Terraform, K3s and GitOps workflows. Verified local delivery and simulated recovery controls. Describe cloud deployment, model accuracy and downtime improvement only after collecting live evidence.',k8s)
questions=[
('Incident response','Why store alerts first?|A committed event survives worker restarts.','What identifies a repeat?|Environment, fingerprint and start time identify an incident.','Why keep resolutions?|They prevent stale firing notifications from reopening incidents.','What does severity represent?|Impact and urgency, separate from diagnostic confidence.','Why keep an audit?|It connects decisions to evidence and time.'),
('Queue delivery','Why use an outbox?|It commits scheduling intent with the event.','What if Redis fails?|Pending database rows remain eligible for delivery.','Why use named jobs?|A stable event ID limits duplicates.','Why back off?|Spacing retries reduces pressure on a failing dependency.','What is a lease?|A temporary claim that lets a worker process a row.'),
('Telemetry','Why p95?|It exposes slow requests hidden by an average.','Why exclude health checks?|They can dilute request latency.','What links logs and traces?|A propagated trace ID.','What does Loki store?|Log streams indexed by labels.','What does Tempo store?|Distributed traces composed of timed spans.'),
('Kubernetes','What is readiness?|A signal that a pod may receive traffic.','Why resource limits?|They bound workload resource use.','What indicates an OOM?|A termination reason of OOMKilled, checked against memory usage.','Why inspect events?|They distinguish image pull and scheduling errors.','Why a rolling update?|It replaces replicas while retaining serving capacity.'),
('AWS','Why Mumbai?|It matches the requested development region.','Why K3s?|It supports a small single-node lab.','What survives an EC2 stop?|Retained EBS data and its storage charges.','Why use SSM?|It allows managed access without opening inbound SSH.','What is a CPU credit?|A burstable instance allowance to run above baseline.'),
('Terraform','Why remote state?|Operators need one controlled infrastructure record.','Why locking?|It serializes state mutations.','Why encrypt state?|It can contain sensitive resource attributes.','What does a mock plan miss?|Account policies, quotas and real resource drift.','What precedes apply?|An actual reviewed plan, cost estimate and approval.'),
('Delivery','Why OIDC?|It gives a workflow short-lived credentials.','Why pin digests?|A digest identifies immutable image content.','Why use Argo CD?|It reconciles actual resources to reviewed Git state.','What can undo a direct rollback?|Controller reconciliation to the old desired revision.','How to verify release health?|Match revision, ready replicas and successful service requests.'),
('AI','Does Plus supply API credits?|No. Runtime inference needs separate authorization.','What is evidence grounding?|Restricting hypotheses to observed signals.','How to handle uncertain output?|Record uncertainty and request further evidence.','What if the model returns commands?|Reject them and keep execution in approved code.','Why preserve token counts?|They support cost attribution per incident.'),
('Safety','Why sign plans?|To bind approval to the reviewed plan.','Why check resource versions?|To reject stale changes after concurrent edits.','Why limit recovery targets?|To prevent impact outside the development scope.','Why three recovery samples?|A single fast response may be transient.','Why escalate unknown writes?|Repeating them can cause conflicting changes.'),
('Measurement','What is MTTD?|Average time from fault injection to detection.','What is MTTR here?|Average time from fault to verified recovery.','How is accuracy scored?|Compare each diagnosis with the injected cause.','What makes a fair baseline?|Use identical evidence windows and hidden ground truth.','How are missing values handled?|Leave them unknown and report sample counts.')]
parts=[('Contents','\n'.join(f'{i*5+1}–{i*5+5}  {q[0]}' for i,q in enumerate(questions)))]
for i,(topic,*pairs) in enumerate(questions):
    parts.append((topic,'\n\n'.join(f'{i*5+j}. '+pair.replace('|','\n') for j,pair in enumerate(pairs,1))))
docs.append((13,'24 - Interview Preparation with 50 Technical Questions and Answers',parts,'document'))
add(13,'Five-Minute Project Explanation and Demo Script',
'0:00–1:00  Describe repeated alerts and explain how one durable event prevents duplicate work. State that the demonstration uses a local test alert.',
'1:00–2:00  Show Overview and filter Live incidents. 2:00–3:00  Open Agents and Investigation. Match the audit timestamp and evidence IDs. 3:00–4:00  Explain signed recovery and why the console is read only.',
'4:00–5:00  Open Docs, show Testing Results and contrast the mock plan with deployment acceptance. End with the AWS review and live AI evaluation still required.','https://sre.google/sre-book/monitoring-distributed-systems/')
docs[15][2].insert(3,('Measured latency exercise · 23 December 2026',
    'Local incident 1 at 00:34:51.278 UTC. Inventory added 900 ms. Checkout rose from 23 ms to 911 ms. Prometheus and Alertmanager triggered intake. Database polling detected the incident after 5.036 s. Ten role records were present. The test harness removed the delay and checked 9, 4 and 4 ms. Total to verification was 5.592 s. Resolution reached PostgreSQL. No AI or cluster rollback was involved.'))
docs[21][2].append(('Release validation · 23 December 2026',
    'Local checkout latency rose from 23 ms to 911 ms after inventory injected 900 ms. First detection took 5.036 seconds. The scripted reset reached three successful checks after 5.592 seconds from injection. The accelerated local rule differs from the deployment rule. The model was offline.\n\n'
    'Browser tests covered 18 views at 1100 and 375 pixels. The server denied the viewer role access to Approvals. Signed recovery receipts are visible to operators. The console has no signing authority.\n\n'
    'Six engine tests, one mock recovery test, three reporting tests and eight dry scenarios passed. Trivy secret scanning reported no findings in the scanned source tree. No container image was scanned. A host timer checks the reporting queue every 15 minutes. Persistent PostgreSQL and a GitHub repository are still required for continuous imports.'))
