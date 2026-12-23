Single-node K3s only. Render with helm template lab . -n opspilot-dev from this directory.
Use the lab namespace, workloads and normal CRI log paths. Supply engineImage
(default opspilot/engine:dev) running the engine with migrated PostgreSQL and Redis.
Pre-create Secrets dev-engine (DATABASE_URL, REDIS_URL, whitespace-free ALERT_TOKEN)
and dev-grafana (password) outside Git. Restart the pod after rotation.
NIM is off by default. To allow external inference, add RCA_MODEL (owner/model)
and NVIDIA_API_KEY to dev-engine outside Git and set Helm --set nimEnabled=true.
Only boolean true enables NIM. Missing keys prevent engine startup when enabled.
One pod keeps intake on loopback and pins ALERT_ENV to dev. Only two alert
names per service, no webhook truncation (engine accepts 500 alerts and 1 MiB).
Grafana admin access via kubectl -n opspilot-dev port-forward deployment/dev-observability 3000:3000
on loopback. Expand a JSON log for its Tempo link.
Use sustained checkout traffic for several minutes. Span metrics count sampled
server spans including non-health routes. Sparse traffic can hide errors.
No availability probes or missing-traffic alerts. Logs start at tail.
Collector UID 10001 needs read-only access to the two lab log paths.
Verify node permissions before relying on log evidence. Do not grant root.
Restrict plaintext OTLP ingress to trusted lab pods with cluster policy.
Ephemeral storage, no Loki retention cap, no resource sizing or HA.
Use a short-lived isolated lab. Check image patches and capacity before use.
