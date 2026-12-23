# OpsPilot AI | Development design

Status: proposed. No cloud deployment or benchmark yet.

## Decisions

Use the [AWS investigation model](https://docs.aws.amazon.com/devopsagent/latest/userguide/working-with-devops-agent-production-operations-index.html) of linking signals to dependencies. A managed agent reduces maintenance but adds provider coupling and variable spend. Choose a Node.js coordinator with explicit evidence records for repeatable tests. Keep the coordinator outside the fault namespace.

[Alertmanager](https://prometheus.io/docs/alerting/latest/alertmanager/) groups notifications. Split every group into alerts. Authenticate the sender and derive environment from trusted routing. Store each occurrence by environment, fingerprint and start time. A resolved notification closes alert intake only. Reject stale updates. In one PostgreSQL transaction append the event and outbox job. Relay to Redis/BullMQ with stable job IDs. Follow [idempotent retry guidance](https://docs.bullmq.io/patterns/idempotent-jobs). Reconcile lost jobs from SQL. Cap reads at three attempts with jitter and a deadline. Never blindly retry a mutation.

## Incident lifecycle

Incident Commander assigns severity from measured impact and dispatches at most two readers at once. Observability joins Prometheus, Loki and Tempo via OpenTelemetry service, time and trace IDs. Kubernetes adds events and workload UID. AWS reads CloudWatch and instance state. Deployment maps Argo CD revisions to image digests. Security checks policy and provenance. FinOps records usage and price timestamps.

Expose only scoped read tools over MCP. Strip secrets and bound input size. Treat every retrieved string as hostile data. An optional [OpenAI API](https://platform.openai.com/docs/api-reference/authentication) adapter uses its own server-side API key. No developer login reuse. Require evidence IDs per hypothesis. Reject unknown IDs and mark weak findings uncertain. Meter calls and tokens. Keep deterministic investigation available offline.

Remediation proposes an allowlisted action with target UID, revision, expiry, inverse and health criteria. Default deny. Require dry run and authenticated approval bound to the plan hash unless a specific dev rule is authorized. Serialize by target with SQL fencing and Kubernetes resourceVersion checks. Reconcile unknown outcomes before releasing locks. Recovery Verification checks fresh probes and sustained metrics independently. Roll back once if safe or escalate. Documentation exports sanitized results via a host outbox keyed by incident and revision. Keep Google OAuth on host.

## Delivery and acceptance

Single EC2 K3s minimizes fixed cost but loses availability on host failure. Use EKS when control-plane availability warrants added cost. Review Terraform plan and regional prices first. Use SSM, ECR, GitHub OIDC, Trivy, Checkov and Kyverno. Promote via reviewed configuration PRs and Argo CD. Keep audit events append-only. Next.js reads SQL projections and links Grafana and private reports.

Test crash loops, OOM, failed rollout, database outage, CPU and memory pressure, network and DNS loss, bad images and latency in isolated dev only. Pair identical faults with scripted triage. Record fault, detection and verified recovery timestamps, correct causes against hidden ground truth, successful actions per attempt, interventions and actual token counts. Keep timeouts and missing data visible.
