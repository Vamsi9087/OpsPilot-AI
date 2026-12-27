#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $ACCOUNT =~ ^[0-9]{12}$ ]]
ns=opspilot-dev
k() { kubectl -n "$ns" "$@"; }
argo() { kubectl -n argocd "$@"; }
engine=$(awk '/name: engineImage,/ {print $5}' gitops/argo.yaml | tr -d '"}')
[[ $engine =~ ^${ACCOUNT}\.dkr\.ecr\.ap-south-1\.amazonaws\.com/opspilot-dev@sha256:[a-f0-9]{64}$ ]]
migration=(--set migration.enabled=true --set-string "migration.image=$engine"
  --set-file migration.engine=engine/schema.sql,migration.recovery=recovery/schema.sql)
helm template opspilot gitops/data -n "$ns" "${migration[@]}" >/dev/null
if [[ $1 == render ]]; then exit 0; fi
test -n "$UID_EXPECTED"
test "$(kubectl get ns kube-system -o jsonpath='{.metadata.uid}')" = "$UID_EXPECTED"
sql() { k exec opspilot-postgres-0 -- psql -XAt -v ON_ERROR_STOP=1 -U postgres -d opspilot -c "$1"; }
case "$1" in
check)
  k get deployments.apps,statefulsets.apps,jobs.batch
  app=$(argo get applications.argoproj.io opspilot-dev --ignore-not-found -o name)
  echo "Argo CD application: ${app:-absent}"
  echo "Inventory only. Deployment permissions and database migrations were not tested."
  ;;
preflight)
  for tool in helm kubectl jq python3; do command -v "$tool"; done
  helm list -n "$ns" --all
  argo get applications.argoproj.io || echo "Argo CD needs inspection or installation"
  if [[ -z $(kubectl get ns "$ns" --ignore-not-found -o name) ]]; then
    echo 'Namespace absent. Deploy will create it.'
    exit 0
  fi
  k get deployment,statefulset,job
  if k get sts opspilot-postgres -o name | grep -q .; then
    sql "SELECT coalesce(to_regclass('public.opspilot_bootstrap')::text,'bootstrap missing')"
  fi
  ;;
prepare)
  kubectl create namespace "$ns" --dry-run=client -o yaml | kubectl apply -f -
  if [[ -z $(kubectl get crd applications.argoproj.io --ignore-not-found -o name) ]]; then
    kubectl create namespace argocd --dry-run=client -o yaml | kubectl apply -f -
    kubectl apply --server-side -n argocd -f https://raw.githubusercontent.com/argoproj/argo-cd/v3.6.7/manifests/install.yaml
  fi
  argo rollout status statefulset/argocd-application-controller --timeout=180s
  if [[ -z $(kubectl get crd validatingpolicies.policies.kyverno.io --ignore-not-found -o name) ]]; then
    helm install kyverno kyverno --repo https://kyverno.github.io/kyverno/ --version 3.10.0 \
      -n kyverno --create-namespace --wait --timeout 5m
  fi
  sed "s/ACCOUNT/$ACCOUNT/g" gitops/policy.yaml | kubectl apply -f -
  probe="image-check-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
  k run "$probe" --image="$engine" --image-pull-policy=Always --restart=Never \
    --overrides='{"spec":{"automountServiceAccountToken":false,"securityContext":{"runAsNonRoot":true,"runAsUser":1000}}}' \
    --command -- node --version
  trap 'k delete pod "$probe" --ignore-not-found --wait=false' EXIT
  k wait "pod/$probe" --for=jsonpath='{.status.phase}'=Succeeded --timeout=120s || {
    k get pod "$probe"; echo 'Check node ECR credentials and image access'; exit 1;
  }
  release=$(helm list -n "$ns" --all --filter '^opspilot$' -o json)
  if [[ $(jq length <<<"$release") == 0 ]]; then
    test -z "$(k get pvc,statefulset,deployment -o name)"
    python3 gitops/credentials.py fresh
    helm install opspilot gitops/data -n "$ns" --wait
  else
    jq -e 'length==1 and .[0].chart=="data-0.1.0"' <<<"$release" >/dev/null || { echo "Unexpected data release"; exit 1; }
    case $(jq -r '.[0].status' <<<"$release") in
      deployed) ;;
      failed)
        echo "Checking failed migration before retry"
        history=$(helm history opspilot -n "$ns" --max 2 -o json)
        jq -e 'length==2 and all(.[]; .chart=="data-0.1.0") and
          .[0].status=="deployed" and .[1].status=="failed" and
          (.[1].description | contains("job is failed: opspilot-dev/opspilot-migrate-v1"))' <<<"$history" >/dev/null
        k get job opspilot-migrate-v1 -o json | jq -e '
          (.status.active // 0)==0 and any(.status.conditions[]; .type=="Failed" and .status=="True") and
          .metadata.annotations["meta.helm.sh/release-name"]=="opspilot"' >/dev/null
        previous=$(jq -r '.[0].revision' <<<"$history")
        base=$(helm get values opspilot -n "$ns" --revision "$previous" -o json)
        helm get values opspilot -n "$ns" -o json | jq -e --argjson base "$base" '
          .migration.enabled==true and ($base.migration.enabled != true) and
          del(.migration)==(($base // {}) | del(.migration))' >/dev/null
        echo "Restoring data release before retry"
        helm rollback opspilot "$previous" -n "$ns" --no-hooks --wait
        k wait --for=delete job/opspilot-migrate-v1 --timeout=90s
        ;;
      *) echo "Data release is not ready"; exit 1 ;;
    esac
  fi
  for store in postgres redis; do k rollout status "statefulset/opspilot-$store" --timeout=120s; done
  python3 gitops/credentials.py app
  if [[ $(sql "SELECT to_regclass('public.opspilot_bootstrap') IS NULL") == t ]]; then
    test -z "$(k get deployments -o name)"
    test "$(sql "SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace")" = 0
    test "$(sql "SELECT count(*) FROM pg_roles WHERE rolname IN ('ops_reader','ops_engine')")" = 0
    helm upgrade opspilot gitops/data -n "$ns" --reuse-values "${migration[@]}" --wait --wait-for-jobs --timeout 4m
  fi
  test "$(sql 'SELECT version FROM public.opspilot_bootstrap')" = 1
  values=$(helm get values opspilot -n "$ns" -o json)
  if jq -e '.migration.enabled == true' <<<"$values" >/dev/null; then
    jq 'del(.migration)' <<<"$values" |
      helm upgrade opspilot gitops/data -n "$ns" --reset-values -f - --wait
  fi
  ;;
sync)
  python3 gitops/credentials.py repo
  unset REPO_TOKEN
  argo apply -f gitops/argo.yaml
  argo annotate application opspilot-dev argocd.argoproj.io/refresh=hard --overwrite
  for i in {1..30}; do
    app=$(argo get application opspilot-dev -o json)
    if jq -e '.metadata.annotations["argocd.argoproj.io/refresh"]==null and .operation==null' <<<"$app" >/dev/null; then break; fi
    if [[ $i == 30 ]]; then echo 'Refresh or prior operation still pending'; exit 1; fi
    sleep 3
  done
  patch=$(jq -c '{metadata:{resourceVersion:.metadata.resourceVersion},operation:{initiatedBy:{username:"github-actions"},sync:{prune:false,revisions:[.spec.sources[].targetRevision]}}}' <<<"$app")
  argo patch application opspilot-dev --type merge -p "$patch"
  ;;
verify)
  for i in {1..60}; do
    app=$(argo get application opspilot-dev -o json)
    if jq -e '(.operation==null) and .status.operationState.phase=="Succeeded" and
      .status.sync.status=="Synced" and .status.health.status=="Healthy" and
      .status.sync.revisions==[.spec.sources[].targetRevision]' <<<"$app" >/dev/null; then break; fi
    if [[ $i == 60 ]]; then argo get application opspilot-dev; exit 1; fi
    sleep 5
  done
  for name in checkout inventory dev-observability opspilot-dashboard; do
    k rollout status "deployment/$name" --timeout=90s
  done
  for name in checkout inventory; do
    kubectl get --raw "/api/v1/namespaces/$ns/services/$name/proxy/healthz" >/dev/null
  done
  k get endpoints opspilot-dashboard -o json | jq -e 'any(.subsets[]?; (.addresses|length)>0 and .ports[0].port==3000)'
  ;;
*) exit 2 ;;
esac
