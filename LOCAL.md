# Local OpsPilot
Use non-root Linux, Bash 5, setsid, curl, OpenSSL, Node 24+, npm,
PostgreSQL 18 server and client tools and Redis 7+ server and CLI on PATH.
If Redis is missing, the launcher downloads Ubuntu packages using apt-get
and extracts them in the session cache without installing a system service.
Run `npm ci --prefix engine` and `npm ci --prefix dashboard` from the repo root.
Start `bash local-run.sh` empty or use `bash local-run.sh --demo` for a synthetic
demo-checkout alert. Enter a unique 16+ character ASCII password at the hidden
prompt. Sign in at http://127.0.0.1:43178/ as operator with that password.
Keep loopback ports 43178 (Next.js), 43179 (backend), 43180 (Redis) free.
PostgreSQL uses a private Unix socket. OpenAI inference is disabled.
Press Ctrl+C to stop and discard all temporary data and logs.

## Reporting

Run npm run reports:sync from the project root on the authenticated host.
Keep the ignored SQLite registries with the host. Never commit or delete them.
The worker reads completed main workflow metadata through gh, without downloading
or executing any artifacts. It queues only run ID, attempt, SHA, time and status.
Configure OPSPILOT_REPOSITORY=owner/repo after repository approval. For incident
exports set OPSPILOT_INCIDENT_EXPORT=1 and PGSERVICE to the read-only database
service. Configure these in the host-only ~/.config/opspilot/reporting.env.
Keep personal credentials out of that file and Git. Without either source
the timer drains existing work only. Run npm run reports:worker for one pass.
Check systemctl --user status opspilot-reports.timer and journalctl --user
-u opspilot-reports.service. Stop with systemctl --user disable --now
opspilot-reports.timer. This user service depends on the host user manager.
Recheck the service PATH after changing the host Node version.

## Validation

Browser checks require playwright-core in $KIROCREW_SCRATCH/pw and the matching
Chromium headless shell. Run npm run test:browser with the demo stopped.
For npm run test:latency install lab dependencies and place Prometheus and
the upstream Alertmanager binary under $KIROCREW_SCRATCH/monitor/usr/bin
as prometheus and prometheus-alertmanager. Ports 43211 through 43215 must be free.
The fixture measures wall time for a real checkout request. It uses accelerated
scrape intervals and its own latency rule. It does not measure deployed SLOs.
