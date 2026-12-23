# Start OpsPilot dev

Use Actions → Start OpsPilot dev → Run workflow on main. Choose check for
a read-only inventory or deploy for the release already approved in Git.
Check reads the cluster identity, workload lists and the named Argo Application.
It needs no Secret reads or pod command access. An absent Application is reported.
Deploy checks Helm releases and the database marker before making changes.
Deploy also tests the engine image pull, prepares the data layer, syncs both
Argo sources without pruning and checks the deployments and HTTP endpoints.
The dashboard stays private. A green run does not test login or incident delivery.

## One-time access

1. Protect dev-setup and dev-health before applying either role. Restrict
   both environments to main with independent approval. The AWS trust checks
   the environment, so branch restrictions must be enforced in GitHub.
   Use the existing reviewed infrastructure workflow for the dedicated Mumbai
   K3s host. Keep its private API off the public internet. Configure renewable
   ECR pull credentials on K3s (kubelet ECR credential provider and node role).
   A successful AWS CLI query alone does not test kubelet access.
   Review the Terraform plan for one Session document, two tunnel roles and
   their inline policies. Stop if it replaces the node or changes the disk.
   Apply only the reviewed plan. The existing SSM agent must be online.
2. In Settings → Environments → dev-setup prevent self-review. Protect workflow changes.
   Set SETUP_KUBECONFIG to a trusted, self-contained TLS-verified dev kubeconfig
   with installation rights for Argo CD, Kyverno and the app. This is privileged
   access. Keep it out of repository secrets and logs. Set ARGO_READ_TOKEN to a
   fine-grained GitHub token with Contents read only for this repository.
   Argo stores this token in its namespace. Rotate the existing opspilot-git
   Secret separately when rotating this token. Existing credentials are preserved.
3. Set READ_ONLY_KUBECONFIG in dev-health with the reads listed in the GitOps
   guide. Both configs must allow GET of the kube-system Namespace, use inline
   CA data, a certificate or token, and server https://127.0.0.1:6443.
   The certificate must cover that address. Never disable verification.
   Set repository variable DEV_INSTANCE_ID from Terraform output instance_id.
   GitHub-hosted Ubuntu opens a private SSM session for the job. No additional
   EC2, public Kubernetes port or self-hosted runner is needed.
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
