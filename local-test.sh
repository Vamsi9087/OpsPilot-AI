#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH=/usr/lib/postgresql/18/bin:$PATH
root=$PWD
source ./local-redis.sh
s=${KIROCREW_SCRATCH:?}
d=$(mktemp -d "$s/pilot.XXXXXX")
echo "$d"
cp -r dashboard/{pages,data.ts,style.css,tsconfig.json,package.json} "$d/"
ln -s "$root/dashboard/node_modules" "$d/node_modules"
initdb -D "$d/db" -A trust >/dev/null
pg_ctl -D "$d/db" -o "-k $d -h '' -p 54763" -l "$d/pg.log" start
pids=()
cleanup() {
  for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done
  pg_ctl -D "$d/db" stop
}
trap cleanup EXIT
psql -h "$d" -p 54763 -d postgres -v ON_ERROR_STOP=1 -1 -f engine/schema.sql -f recovery/schema.sql
export DATABASE_URL="postgresql://$USER@localhost/postgres?host=$d&port=54763"
export DASHBOARD_DATABASE_URL="$DATABASE_URL" DASHBOARD_PASSWORD="$(openssl rand -hex 20)"
export DASHBOARD_VIEWER_PASSWORD="$(openssl rand -hex 20)"
export ALERT_ENV=demo ALERT_TOKEN="$(openssl rand -hex 20)" PORT=43179 RCA_OPENAI=0
unset PROMETHEUS_URL
secret=$(openssl rand -hex 20)
export REDIS_URL="redis://:$secret@127.0.0.1:43180"
echo "requirepass $secret" >"$d/redis.conf"
redis-server "$d/redis.conf" --bind 127.0.0.1 --port 43180 --save '' --dir "$d" >"$d/redis.log" &
pids+=($!)
sleep 1
kill -0 "$!"
node engine/main.ts >"$d/engine.log" 2>&1 &
pids+=($!)
cd "$d"
NEXT_TELEMETRY_DISABLED=1 node_modules/.bin/next dev --webpack -H 127.0.0.1 -p 43178 >next.log 2>&1 &
pids+=($!)
sleep 4
if [[ ${LAB_LATENCY:-0} == 1 ]]; then
  python3 "$root/simulations/local.py"
  exit
fi
node "$root/local-check.cjs"
psql -h "$d" -p 54763 -d postgres -v ON_ERROR_STOP=1 -Atc "SELECT count(DISTINCT role),count(DISTINCT revision) FROM role_history JOIN documentation_jobs ON revision=event" |
  grep -Fx '10|1'
