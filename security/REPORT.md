# Local review 2026-12-23

Trivy 0.77.0 scanned the local project for secrets excluding node_modules,
.next and .terraform. It reported no secret findings. Docker is unavailable.
Keep the host reporting registries and all OAuth material out of build contexts.
Viewer access to Approvals returned HTTP 403. Recovery now requires an
inventory event in development. The signed receipt is kept with the claim.
Cluster execution and identity binding remain untested outside the fixture.

The engine now uses BullMQ 6.9.0 and its explicit ioredis dependency.
All three npm audits reported zero findings. Six engine tests passed with
Redis 8.0.5. Do not mix old and new workers on a live queue without testing.
Both Helm charts passed lint. All 11 rendered containers require non-root
execution, drop capabilities and forbid escalation. All still use mutable
tags in default manifests. Verify collector log access as UID 10001.
Only the three required engine secret keys are injected. Git ignores root .env.

Checkov 3.4.15 scanned 23 Terraform resources. 58 checks passed and 7 failed.
Open checks cover scheduler, ECR and logs key management (297, 136, 158),
seven-day log retention (338), public IPv4 (88), detailed monitoring (126)
and VPC flow logs (CKV2_AWS_11). Review network design, retention and added
costs before deployment. No check was suppressed. No images were scanned.

## Mumbai Terraform follow-up
The seven findings above are historical. Checkov unavailable for rescan.
CKV_AWS_338 now has 365 days of bootstrap logs. Longer exposure and storage
cost apply. At the existing estimate add $0.03 per extra GB-month retained.
CKV_AWS_297/136/158 retain service defaults for Scheduler, ECR and Logs.
Customer key control remains absent. No new key fees or services.
CKV_AWS_88 retains public IPv4 for outbound HTTPS without NAT. No ingress
rules, but destinations remain unrestricted on 443. CKV_AWS_126 keeps basic
metrics. CKV2_AWS_11 remains open without flow logs. Short spikes and network
activity may be missed. No suppressions.
Terraform fmt -check and validate passed. Offline mock plans passed 2/2
including invalid digest rejection. Bootstrap passed bash -n only.
Verify both release digests independently before planning. AMI and package
updates remain mutable. Back up local data before node replacement.

## Historical baseline 2026-12-22
Run bash security/audit.sh from repo root with npm 12, Git, Helm and PyYAML.
Review each result independently. npm sends dependency metadata to registry.
Locked all three projects. Clean npm ci installs passed with scripts disabled.
Lab and dashboard audits found zero vulnerabilities. Both lab images use npm ci.
Engine dropped from three to two moderate entries after overriding BullMQ semver
7.8.5 to 7.8.6. BullMQ 5.81.6 pins cron-parser 4.9.0 (GHSA-r9w7-75q6-r884).
No engine cron scheduling found. Keep untrusted cron expressions out of queues.
Review BullMQ 6.9.0 migration separately. Avoid forcing incompatible parser v5.
Node 26.2.0 sequential checks passed in clean scratch installs. Four engine tests
passed including Redis delivery. Dashboard typecheck passed. Both lab health
checks returned ok with telemetry disabled. Container builds were outside scope.
All 11 dev containers inherit disabled service account automount but use tags.
Pin digests. Collector requests UID 0. Fix volume ownership and run non-root.
Both standalone lab and six remaining observability containers need explicit
non-root enforcement, escalation prevention and capability drop ALL.
Observability lines 35/68 reference all dev-engine keys and dev-grafana password.
Scope keys, provision outside Git and restart after rotation. Git ignores
dashboard .env and infra state but misses root .env. Add exclusion and
secret scanning. Values, history and live permissions were outside scope.
Checkov absent. Terraform declares backend and disk encryption, immutable
ECR and push scanning. Review public node IP and unrestricted IPv4 HTTPS
egress (dev.tf 54–58,147). Prefer private networking and scoped egress.
Docker CLI present but default socket missing. Trivy unavailable.
Run Checkov and scan release images with Trivy in equipped CI.
