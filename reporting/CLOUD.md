# Remote reporting

Protect reporting-build and dev-publish with required reviewers and main-only rules.
Set reporting-build variable REPORT_BASE to a reviewed, anonymously pullable
ghcr.io/<lowercase-owner>/opspilot-reporting-base@sha256:<64 lowercase hex>.
Verify provenance, CA roots, Linux amd64, shell, Python 3 with SQLite and flock,
gh with pagination and slurp, psql and gwscli with noninteractive auth from
/auth. Require a credential-free base with no inherited volumes or ONBUILD.
Use the dev DEV_ACCOUNT, ECR_REPOSITORY_URL and PUBLISHER_ROLE with OIDC
restricted to this repository's dev-publish environment. Dispatch Reporting
image for the reviewed main SHA after dev checks pass. Record the verified
ECR digest from the artifact. Publication grants no deployment approval.

## Read-only preflight

Keep reports suspended and reporting-cutover absent. Review the digest in
the suspended manifest. Verify node pull access and an encrypted-retain CSI
class with encryption, Retain policy, snapshots and POSIX locking. Require
report-state in opspilot-reporting (2 GiB RWO), writable by 10001, with
tested restore. RWO and flock cannot fence a separate host.
Use a separate approved probe with read-only root, no service account token,
no state, no worker entrypoint and restricted egress. Mount reporting-google
read-only at /auth via secret management. Verify refresh with ephemeral HOME,
Drive folder identity and private ACL, Docs and Sheets metadata using read-only
scopes. Check reporting-github repository and Actions-read token against
dev, release and infra run listings. Log only pass/fail. Never print tokens,
copy personal profiles or run the worker as a probe. Leave incident export off
until a separate read-only PostgreSQL connection is verified.

## Manual transfer and rollback

1. Disable the host user timer opspilot-reports.timer, wait for its service
   to finish and fence manual publishers. Confirm no active cloud Jobs.
2. Back up .release.db and .worker.db together using SQLite backup while
   idle. Transfer encrypted to /state, verify integrity, registry IDs, pending
   counts and ownership. Retain the host backup. Exclude locks and secrets.
3. After explicit write approval provision folder-limited writer access and
   set reporting-cutover key owner to host-stopped-state-transferred. Run one
   manual Job while suspended. Check receipts, queue and duplicate titles.
   Require separate approval to resume scheduling.
4. To revert, suspend first, wait for all Jobs to exit, revoke cloud write
   access and remove the marker. Transfer the latest verified pair back,
   reconcile uncertain writes with Drive and only then restart the host timer.
   If state is uncertain keep both stopped. Never replay a stale backup blindly.
