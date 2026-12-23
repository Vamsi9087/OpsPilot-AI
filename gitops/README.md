# Dev promotion
Protect main and workflow edits with independent reviews, stale approval
dismissal and required CI. Precreate dev-plan, dev-deploy, dev-cleanup,
dev-publish, dev-promote, dev-rollback and dev-health with required reviewers,
main only, no self-review or bypass. Keep secrets environment-only. Set
DEV_ACCOUNT, DEV_STATE_BUCKET, ECR_REPOSITORY_URL, MONTHLY_USD and K3S_VERSION.
Use distinct OIDC roles trusting only sts.amazonaws.com and the exact
repo:OWNER/OpsPilot-AI:environment:NAME subject. Terraform trusts dev-publish.
Require main-only protection before applying. Set its PUBLISHER_ROLE secret.

Set DEV_ROLE separately for plan, deploy and cleanup. Give plan BUDGET_EMAIL,
read access, state locking and exclusive write-once access under plans/dev/
in the private versioned state bucket. Grant reviewers and apply roles read
access. Encrypt and expire all plan versions within one day. Commit the provider
lockfile. Dispatch plan with the intended operation, main SHA and exact state
target. Verify the private object hash against the summary and review the full
plan with terraform show. Reject unexpected replacements or shared resources.
Back up before cleanup and verify the dedicated inventory before and after.
Dispatch apply with identical inputs and the reviewed hash. Approve only
after checking the run inputs against the plan summary.

Dispatch Dev delivery at the reviewed main SHA. Configure RELEASE_TOKEN in
dev-promote and dev-rollback for a bot with contents and PR write without
bypass. Review both pinned sources and all four digests before merging.
Provision Secret opspilot-dashboard in opspilot-dev with DASHBOARD_DATABASE_URL
(SELECT only), DASHBOARD_PASSWORD and DASHBOARD_VIEWER_PASSWORD (distinct,
at least 16 characters each). Readiness checks anonymous denial and viewer access.
Rollback uses the current SHA and a prior approved first-parent release SHA with four digests.
Review the restored manifest and any policy or migration changes separately.

Use multi-source Argo CD and Kyverno. Replace OWNER and ACCOUNT in all manifests.
Create opspilot-dev, configure ECR kubelet pulls, migrate PostgreSQL and provision
Redis and the Secrets described in the observability README. Apply the policy
as an administrator before the Argo manifests. Restrict namespace writers because
renamed containers and telemetry images fall outside the named digest check.

After each reviewed promotion reapply the Argo manifests and manually sync both
sources together. Check argocd app wait opspilot-dev --sync --health --timeout 300
and Deployment events. Port-forward both lab Services and verify /healthz,
then exercise checkout and verify telemetry and a test incident. Deployment
health alone cannot verify loopback intake or queue delivery.

Dispatch health at the merged main SHA after sync. Restrict an ephemeral
opspilot-dev runner to the protected release workflow on main. Install gh,
jq, mikefarah/yq v4 and kubectl. Configure DEV_API_SERVER and a trusted
READ_ONLY_KUBECONFIG with CA verification, Application and rollout reads
plus GET on the opspilot-dashboard Service and Endpoints
and service proxy GET for checkout and inventory. Review Actions summaries
and failed step logs. No external reporting credentials are required.

On failure stop promotion. Revert the release commit including chart changes
and all four digest parameters by reviewed PR, reapply the previous Application,
sync and repeat health checks. Retain previous ECR digests and verify database
compatibility before rollback. Pruning and automated sync are disabled.
