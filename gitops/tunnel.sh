#!/usr/bin/env bash
set -euo pipefail
umask 077
dir="${RUNNER_TEMP:?}/opspilot-ssm"
if [[ ${1:-} == close ]]; then
  if [[ -s $dir/pid ]]; then
    pid=$(cat "$dir/pid")
    [[ $pid =~ ^[1-9][0-9]+$ ]]
    if kill -0 "$pid" 2>/dev/null; then
      kill -INT -- "-$pid" 2>/dev/null || true
      sleep 2
      kill -TERM -- "-$pid" 2>/dev/null || true
    fi
  fi
  for file in config log pid; do
    if [[ -f $dir/$file ]]; then unlink "$dir/$file"; fi
  done
  exit 0
fi

[[ $1 == open && $GITHUB_REF == refs/heads/main ]]
[[ $INSTANCE =~ ^i-[0-9a-f]{17}$ && $ACCOUNT =~ ^[0-9]{12}$ ]]
[[ -n $UID_EXPECTED ]]
command -v session-manager-plugin >/dev/null
test "$(aws sts get-caller-identity --query Account --output text)" = "$ACCOUNT"
mkdir "$dir"
export KUBECONFIG="$dir/config"
case "$AUTH_MODE" in
  check|health)
    python3 -I gitops/oidc/client.py config > "$KUBECONFIG"
    ;;
  deploy)
    [[ -n $CONFIG ]] || { echo "::error::Missing approved deployment credential"; exit 1; }
    printf '%s' "$CONFIG" > "$KUBECONFIG"
    ;;
  *) exit 1 ;;
esac
unset CONFIG
if [[ $AUTH_MODE == deploy ]]; then
kubectl config view --minify -o json | jq -e '
  .clusters[0].cluster as $c |
  $c.server=="https://127.0.0.1:6443" and
  ($c["certificate-authority-data"] | length > 0) and
  ($c["insecure-skip-tls-verify"] != true) and
  ($c["proxy-url"] == null) and ($c["tls-server-name"] == null) and
  (.users[0].user | .exec==null and .["auth-provider"]==null)' >/dev/null
fi

setsid aws ssm start-session --region ap-south-1 --target "$INSTANCE" \
  --document-name opspilot-dev-k3s \
  --parameters '{"portNumber":["6443"],"localPortNumber":["6443"]}' \
  >"$dir/log" 2>&1 </dev/null &
pid=$!
echo "$pid" > "$dir/pid"
for attempt in {1..30}; do
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "::error::SSM session stopped. Check IAM, document, plugin and node status."
    exit 1
  fi
  if actual=$(kubectl --request-timeout=4s get namespace kube-system -o jsonpath='{.metadata.uid}' 2>/dev/null); then
    test "$actual" = "$UID_EXPECTED" || { echo "::error::Wrong cluster UID"; exit 1; }
    echo "KUBECONFIG=$KUBECONFIG" >> "$GITHUB_ENV"
    exit 0
  fi
  sleep 2
done
echo "::error::Cannot verify private K3s API. Check TLS and permission to read kube-system."
exit 1
