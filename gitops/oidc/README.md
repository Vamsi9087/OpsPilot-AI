# Private K3s checks with GitHub OIDC

Only check and health use this login. Deploy still needs separately approved
installation credentials. Keep the existing environment approvals and main
restrictions. Never upload the K3s administrator kubeconfig.

## One-time node setup

Use a reviewed copy of this directory on the Mumbai node. Keep a working
Session Manager shell. Schedule a maintenance window for the single-node restart.
The API server must reach GitHub OIDC discovery and signing keys over HTTPS.

Check the active K3s flags, config drop-ins and systemd overrides for custom
config paths, authentication-config, oidc flags or kube-apiserver-arg overrides.
Stop if any conflict exists. Do not replace an existing authenticator.
The following assumes default configuration paths and no existing overrides.

Review the four referenced roles before binding them. They must contain only
the intended namespace identity, inventory, health and named Application reads.
The health role includes service proxy GET access. Check that these roles exist
and review the diff before applying it. A diff exit status of 1 means changes.

```bash
sudo k3s kubectl get clusterrole opspilot-cluster-identity -o yaml
sudo k3s kubectl -n opspilot-dev get role github-deploy-read github-health -o yaml
sudo k3s kubectl -n argocd get role opspilot-argo-health -o yaml
sudo k3s kubectl diff -f readers.yaml
```

Only on a clean, reviewed node, from this directory:

```bash
(
set -eu
base=/etc/rancher/k3s
auth="$base/opspilot-auth.yaml"
drop="$base/config.yaml.d/99-opspilot-auth.yaml"
sudo test ! -e "$auth"
sudo test ! -e "$drop"
sudo install -d "$base/config.yaml.d"
sudo install -m 0600 authentication.yaml "$auth"
printf '%s\n' 'kube-apiserver-arg+:' "  - authentication-config=$auth" | sudo tee "$drop" >/dev/null
sudo systemctl restart k3s
sudo k3s kubectl get --raw=/readyz
sudo k3s kubectl apply -f readers.yaml
)
```

If startup fails, move only the newly installed drop-in outside the config
directory and restart K3s. To undo the new bindings, remove only the four
oidc-prefixed bindings if newly created. Existing service accounts are separate.

Get the public cluster CA from the node:

```bash
sudo k3s kubectl -n opspilot-dev get configmap kube-root-ca.crt -o jsonpath='{.data.ca\.crt}' | base64 -w0
echo
```

Set DEV_K3S_CA_B64 under GitHub Actions repository variables to that single line.
Recheck the CA and cluster UID after rebuilding. Use Start OpsPilot dev in check
mode first after the reviewed tunnel is available. A successful inventory does
not verify deploy rights. Verify health only after the application is deployed.
