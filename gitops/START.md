# Start OpsPilot dev

Use Actions → Start OpsPilot dev → Run workflow on main. Choose check for
a read-only inventory or deploy for the release already approved in Git.
The check reads cluster identity, Helm releases, workloads and the database marker.
Deploy also tests the engine image pull, prepares the data layer, syncs both
Argo sources without pruning and checks the deployments and HTTP endpoints.
The dashboard stays private. A green run does not test login or incident delivery.

## One-time access

1. Use the existing reviewed infrastructure workflow for the dedicated Mumbai
   K3s host. Keep its private API off the public internet. Configure renewable
   ECR pull credentials on K3s (kubelet ECR credential provider and node role).
   A successful AWS CLI query alone does not test kubelet access.
2. In Settings → Environments create dev-setup. Restrict deployments to main,
   require independent review and prevent self-review. Protect workflow changes.
   Set SETUP_KUBECONFIG to a trusted, self-contained TLS-verified dev kubeconfig
   with installation rights for Argo CD, Kyverno and the app. This is privileged
   access. Keep it out of repository secrets and logs. Set ARGO_READ_TOKEN to a
   fine-grained GitHub token with Contents read only for this repository.
   Argo stores this token in its namespace. Rotate the existing opspilot-git
   Secret separately when rotating this token. Existing credentials are preserved.
3. Under Settings → Actions → Runners use a dedicated ephemeral Linux runner
   with label opspilot-setup and private access to K3s. Restrict the runner group
   to this workflow on main. Do not expose it to pull requests. Install Bash,
   Git, gh, jq, Python 3, Helm 3 and compatible kubectl. Provide no ambient
   cloud or cluster credentials. Provision a fresh runner for each job.
4. Set repository variable DEV_CLUSTER_UID to the output of
   `sudo k3s kubectl get ns kube-system -o jsonpath='{.metadata.uid}'`
   on the intended server. Verify DEV_ACCOUNT. Repeat identity verification
   after rebuilding the cluster. Keep the variable unset until access is ready.

## Safe reruns

Only deploy to a fresh dedicated database or the initialized v1 release.
Back up existing stores before changes. Never run against a restore or while
another operator is changing the cluster. Existing Helm data values are reused.
A failed Helm upgrade, partial schema, mismatched credentials or an unknown
release requires inspection before retrying. Check the migration Job and Helm
history. A failed run can leave installed components or migration access in place.
Do not delete the data volumes. After correcting the cause, rerun deploy.
Check the paired backup and restore procedure in the data guide.

For new code, run Dev delivery with the reviewed main commit, review and merge
the promotion PR, then deploy. Start OpsPilot dev never publishes unreviewed
images, merges changes, provisions EC2, or destroys resources. Use Dev release
operations for a reviewed rollback and deploy the approved revision again.
