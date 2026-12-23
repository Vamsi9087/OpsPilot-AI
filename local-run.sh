#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
cd "$(dirname "$0")"
root=$PWD
fail() { echo "$*" >&2; exit 1; }
[[ $# == 0 || ( $# == 1 && $1 == --demo ) ]] || fail "Usage: $0 [--demo]"
(( EUID )) || fail "Run as a non-root user."
source ./local-redis.sh
if ! command -v initdb >/dev/null && command -v pg_config >/dev/null; then
  export PATH="$(pg_config --bindir):$PATH"
fi
for cmd in initdb pg_ctl psql redis-server redis-cli node openssl setsid curl; do
  command -v "$cmd" >/dev/null || fail "Missing $cmd on PATH"
done
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' || fail "Need Node 24+"
[[ -x dashboard/node_modules/.bin/next && -d engine/node_modules/bullmq ]] || fail "Install both npm projects first."
unset DASHBOARD_PASSWORD ALERT_TOKEN REDIS_URL PGPASSWORD PGSERVICE PGHOSTADDR PROMETHEUS_URL
if [[ ${1:-} == --demo && ${OPSPILOT_RANDOM_LOGIN:-0} == 1 ]]; then
  DASHBOARD_PASSWORD=$(openssl rand -hex 20)
else
  IFS= read -rs -p "New local dashboard password (16+ characters): " DASHBOARD_PASSWORD </dev/tty
  echo
fi
(( ${#DASHBOARD_PASSWORD} >= 16 )) || fail "Password too short."

d=$(mktemp -d "${KIROCREW_SCRATCH:-${TMPDIR:-/tmp}}/pilot.XXXXXXXX")
pids=()
cleanup() {
  trap '' INT TERM HUP
  set +e
  for p in "${pids[@]}"; do kill -TERM -- "-$p" 2>/dev/null; done
  sleep 1
  for p in "${pids[@]}"; do kill -KILL -- "-$p" 2>/dev/null; done
  wait
  if [[ -f $d/db/postmaster.pid ]]; then
    pg_ctl -D "$d/db" -m fast -w stop >/dev/null || { echo "Check PostgreSQL in $d"; return; }
  fi
  rm -r -- "$d"
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
if [[ ${1:-} == --demo && ${OPSPILOT_RANDOM_LOGIN:-0} == 1 ]]; then
  printf '%s\n' "$DASHBOARD_PASSWORD" >"$d/dashboard-login"
  echo "Temporary operator login file: $d/dashboard-login"
fi
ready() {
  local pid=$1 label=$2
  shift 2
  for ((i=0;i<60;i++)); do
    kill -0 "$pid" 2>/dev/null || fail "$label exited. Check dependencies and ports."
    if "$@"; then return; fi
    sleep .5
  done
  fail "$label readiness timed out."
}

initdb -D "$d/db" -U postgres --auth-local=trust --auth-host=reject >/dev/null
[[ $d =~ ^/[a-zA-Z0-9_./-]+$ ]] || fail "Use a simple absolute temporary directory path."
pg_ctl -D "$d/db" -o "-k '$d' -h '' -p 54763" -l "$d/pg.log" -w start >/dev/null
psql -X -h "$d" -p 54763 -U postgres -d postgres -v ON_ERROR_STOP=1 -1 \
  -f engine/schema.sql -f recovery/schema.sql >/dev/null
db="postgresql://postgres@localhost/postgres?host=$(node -p 'encodeURIComponent(process.argv[1])' "$d")&port=54763"

secret=$(openssl rand -hex 32)
printf 'requirepass %s\n' "$secret" >"$d/redis.conf"
setsid redis-server "$d/redis.conf" --bind 127.0.0.1 --port 43180 --save '' --dir "$d" >"$d/redis.log" 2>&1 &
pids+=("$!")
redis_ready() { REDISCLI_AUTH="$secret" redis-cli -h 127.0.0.1 -p 43180 ping 2>/dev/null | grep -qx PONG; }
ready "$!" Redis redis_ready

token=$(openssl rand -hex 32)
DATABASE_URL="$db" REDIS_URL="redis://:$secret@127.0.0.1:43180" ALERT_TOKEN="$token" \
  PORT=43179 ALERT_ENV=local RCA_OPENAI=0 setsid node engine/main.ts >"$d/backend.log" 2>&1 &
pids+=("$!")
probe() {
  local status
  status=$(curl -q --noproxy '*' --max-time 3 -so /dev/null -w '%{http_code}' -K - "$2" "${@:3}") || return 1
  [[ $status == "$1" ]]
}
alert() {
  probe "$1" http://127.0.0.1:43179/alerts -H 'Content-Type: application/json' -d "$2" \
    <<<"header = \"Authorization: Bearer $token\""
}
ready "$!" Backend alert 400 '{}'
if [[ ${1:-} == --demo ]]; then
  alert 204 '{"alerts":[{"fingerprint":"abc","startsAt":"'$(date -u +%FT%TZ)'","status":"firing","labels":{"service_name":"demo-checkout"}}]}' || fail "Demo ingestion failed."
  echo "Demo submitted one synthetic demo-checkout alert."
fi

cp -r dashboard/{pages,data.ts,style.css,tsconfig.json,package.json} "$d/"
ln -s "$root/dashboard/node_modules" "$d/node_modules"
cd "$d"
DASHBOARD_DATABASE_URL="$db" DASHBOARD_PASSWORD="$DASHBOARD_PASSWORD" NEXT_TELEMETRY_DISABLED=1 \
  setsid node_modules/.bin/next dev --webpack -H 127.0.0.1 -p 43178 >next.log 2>&1 &
pids+=("$!")
url=http://127.0.0.1:43178/
ready "$!" Dashboard probe 401 "$url" </dev/null
auth=$(printf 'operator:%s' "$DASHBOARD_PASSWORD" | openssl base64 -A)
probe 200 "$url" <<<"header = \"Authorization: Basic $auth\"" || fail "Dashboard database or login check failed."
echo "Ready at $url (operator). Ctrl+C stops and removes local data."
wait -n || true
fail "A local service stopped."
