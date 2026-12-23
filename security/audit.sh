#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
for app in dashboard engine lab; do
  echo "$app"
  (cd "$app" && npm audit --ignore-scripts --fetch-retries=0 --fetch-timeout=12000 --json) |
    python3 -c 'import json,sys
d=json.load(sys.stdin)
print(d.get("metadata",{}).get("vulnerabilities",d.get("error",d.get("message","unknown"))))
for name,v in d.get("vulnerabilities",{}).items(): print(name,v["severity"])'
  echo "npm exit ${PIPESTATUS[0]}"
done
if command -v checkov; then
  checkov -d infra --framework terraform --skip-download --compact --quiet || echo "Review Checkov exit $?"
else echo "Checkov unavailable"; fi
command -v trivy || echo "Trivy unavailable"
command -v docker || echo "Docker CLI unavailable"
if test -S /var/run/docker.sock; then
  docker --host unix:///var/run/docker.sock version --format '{{.Server.Version}}' || echo "Local daemon inaccessible"
else echo "Default socket missing"; fi
git check-ignore .env dashboard/.env infra/terraform.tfstate || true
python3 security/pods.py
