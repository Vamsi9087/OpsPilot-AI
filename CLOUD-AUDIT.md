# OpsPilot AI | AWS development acceptance tracker

Baseline, 23 December 2026. Scope is Mumbai only. The laptop is an
administration client. Historical local checks are not cloud acceptance.

| Component | State | Evidence or next gate |
|---|---|---|
| Git | VERIFIED | Initial audit found untracked sources. Private repository Vamsi9087/OpsPilot-AI created. |
| GitHub authentication | VERIFIED | gh api user returned Vamsi9087. Private repository creation and push require approval. |
| AWS access | VERIFIED | STS confirmed IAM user access through the opspilot profile. Reuse the existing GitHub OIDC provider as a read-only data source. |
| Terraform | PARTIALLY IMPLEMENTED | Dedicated network, EC2, ECR, IAM, budget and scheduled stop defined. Review security, state, priced plan and approval before apply. |
| Containers and CI | IMPLEMENTED BUT UNTESTED | Three workflows present. Remote build, scans, image digests and release evidence outstanding. |
| K3s, database and queue | PARTIALLY IMPLEMENTED | Lab chart present. Verify remote bootstrap, persistent volumes, migrations, backup and restore in AWS. |
| Monitoring | IMPLEMENTED BUT UNTESTED | Collector, Prometheus, Alertmanager, Loki, Tempo and Grafana templates present. No cloud alert evidence. |
| Dashboard and engine | PARTIALLY IMPLEMENTED | Prior local results only. Validate private access, roles and incident history remotely. |
| AI | PARTIALLY IMPLEMENTED | OpenAI and NVIDIA adapters passed mocked tests. Authorized live inference pending. |
| Recovery | MOCKED | Prior signed recovery tests do not prove a live action. |
| Cloud experiments | PARTIALLY IMPLEMENTED | Offline preflight and evidence checks only. No live injection or cleanup. |
| Drive | VERIFIED | gwscli 1.0.24.1047115588 returned master folder metadata and owner-only ACL. Local registry has 52 rows, 34 digests. Child contents not rechecked. |
| Local timer | FAILED | systemctl --user show returned LoadState=not-found, ActiveState=failed, Result=resources. No cutover authorized yet. |
| Cloud reporting | NOT IMPLEMENTED | Verify one active writer, secure OAuth provisioning, durable queue and replay before local handover. |

## Engineering checks

Batch 6. Strict Helm lint passed. Four NIM flag cases passed and only
boolean true enabled the secret reference. Grafana JSON has four panels.
Promtool 2.53.5 accepted five rules (three recordings and two alerts).
The 12 requested fault types passed offline fixture checks, including
missing baseline, incident and alert IDs, AI attribution and timeout.
The validator relies on trusted inputs. It cannot authenticate approvals,
prove isolation, deploy the data probe or queue worker, or run experiments.

Batch 5. Strict data chart lint and the offline migration contract passed.
The Job defaults off. Both SQL payloads round-trip through base64 and
the script preserves PostgreSQL dollar quoting after argument expansion.
No database has been migrated. Six cost examples passed. Run npm run
aws:cost -- --hours 160 for the $14.45 scenario. Continuous 730 hours
costs an estimated $45.40 and idle storage $5.09 with no new logs.
These scenarios exclude tax, AI, snapshots and paid outbound transfer.

Batch 4. AWS controls passed 16 stub cases. Start and stop wait for
EC2 state. Health checks cover EC2 and SSM only. Draining requires
operator attestation. The SSM dashboard tunnel requires the EC2-only
loopback bridge on port 3000. Fixed duplicate K3s server argument.
Terraform format, validation, both mock tests and bootstrap shell syntax
passed. Review replacement risk on user data changes before any apply.
Reporting workflow YAML and shell syntax passed. The base image,
remote scan, publication and cloud handover remain unverified.

Batch 2. The development workflow builds and scans four images and
records ECR digests. Promotion initially passed only three images. Workflow
YAML and Bash syntax passed. No remote build or publisher run verified.
Added strict data chart lint and rendering to CI. Local Helm lint passed.
Parsed the rendered Services, StatefulSets and NetworkPolicies for
matching selectors, private ports, probes and 8 GiB / 2 GiB claims.
Mount permissions, policy enforcement and restoration require AWS.

Batch 3. Four digests now feed promotion and rollback. The dashboard
uses ClusterIP and probes anonymous denial and viewer access. Helm lint
and release shell syntax passed. Three offline reporting tests passed.
The 15-minute CronJob is suspended. It needs a reviewed reporting base
and worker image, encrypted-retain storage, private credentials and a
controlled state transfer. The volume lock cannot fence a laptop writer.
Verify cloud access read-only before handing over the only write lease.
No cloud delivery, rollback or reporting run has been verified.

Terraform format and validation passed. The infrastructure agent reported
two offline tests passing. Set K3S_SHA256_JSON to a JSON object with
installer and binary keys containing reviewed SHA-256 hashes matching
K3S_VERSION. The log retention change needs a fresh Checkov scan.

Strict TypeScript and three focused Node tests passed for inference and
job claims. Leave both flags off until inference approval. Choose exactly
one of RCA_NIM=1 or RCA_OPENAI=1. NIM requires RCA_MODEL in vendor/model
form and NVIDIA_API_KEY from secure runtime injection. The model must
support JSON schema output. No fallback or retry of a claimed request.
Rate limiting pauses new claims within the current process only.

## Order of work

1. Review infrastructure and provider changes independently. Run lightweight checks.
2. Validate chart and delivery contracts. Obtain temporary AWS access and repo authorization.
3. Review an authenticated plan, cost and exclusions. Wait for explicit approval.
4. Verify remote images, node, storage, private services and monitoring.
5. Verify cloud reporting and approved model access before controlled experiments.
6. Audit recovery, costs and evidence before declaring acceptance.
