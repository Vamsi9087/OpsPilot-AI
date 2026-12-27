# OpsPilot data on single-node K3s

Offline checks from this directory

    helm lint --strict .
    helm template opspilot . -n opspilot-dev

Use release opspilot in opspilot-dev. Keep one replica per store.
Use encrypted EBS beneath K3s local-path and monitor actual disk use.
Claims survive normal StatefulSet removal but node or disk loss can lose both stores.
Verify writable mounts for the configured IDs and pin tested Alpine image digests before rollout.
Require NetworkPolicy enforcement and restrict pod label and exec permissions.
Check overlapping policies. Clients need DNS and outbound access to the ports below.
Traffic is plaintext inside the cluster. Use a trusted private network.

## Client contract

Provision separate Secrets opspilot-postgres and opspilot-redis outside Helm.
Each needs key password with an independent random 48-character alphanumeric value.
Postgres initializes its admin password only on first boot. Keep the existing
admin password even if its format differs. Postgres verifies it at login.
If rotating it, update both SQL and the Secret.
Restart Redis and affected clients after synchronizing credential changes.

Bootstrap only a fresh dedicated instance after Postgres is ready. Keep clients stopped.
Provision password keys as above in opspilot-engine-db (ops_engine) and
opspilot-reader-db (ops_reader). Match ENGINE and READER below to those logins.
Existing random role passwords may use 32 or more visible ASCII characters,
including punctuation. Do not use spaces or PostgreSQL password verifiers.
New passwords still use 48 random letters and digits.
Disable parameter logging and protect server logs. Verify kube-system DNS uses
k8s-app=kube-dns. Only the enabled Job needs app=opspilot-migrate.
Preview offline with an approved engine digest in ENGINE_IMAGE from this directory.

    helm template opspilot . -n opspilot-dev --set migration.enabled=true \
      --set-string migration.image="$ENGINE_IMAGE" \
      --set-file migration.engine=../../engine/schema.sql,migration.recovery=../../recovery/schema.sql

Use these flags for one controlled upgrade with --wait --wait-for-jobs.
Verify completion before disabling migration and clearing the migration values
to remove the Job and access. Re-enable only after checking failures.
The v1 marker skips reapplication. It cannot repair drift or rotate credentials.
Review schema hash changes as a new migration. Never bootstrap over a restore.

- Same namespace app=dev-observability uses Secret dev-engine, retaining ALERT_TOKEN.
  DATABASE_URL=postgresql://ENGINE:PASSWORD@opspilot-postgres:5432/opspilot
  REDIS_URL=redis://:PASSWORD@opspilot-redis:6379/0
- Same namespace app=opspilot-dashboard gets only
  DASHBOARD_DATABASE_URL=postgresql://READER:PASSWORD@opspilot-postgres:5432/opspilot

## Paired backup and restore

Pause writers and consumers. From a protected backup directory run

    kubectl -n opspilot-dev exec opspilot-postgres-0 -- pg_dump -U postgres -Fc opspilot > db.dump
    kubectl -n opspilot-dev exec opspilot-redis-0 -- redis-cli --rdb /tmp/export.rdb
    kubectl -n opspilot-dev exec opspilot-redis-0 -- cat /tmp/export.rdb > queue.rdb

Check exit codes, validate with pg_restore -l and redis-check-rdb, checksum
and encrypt both files off-node together. Remove the temporary pod copy.
Keep role definitions separately. Resume clients after backup verification.

Restore into isolated fresh volumes with clients stopped. Recreate database roles
and restore the schema and data into the empty database without running migrations.

    kubectl -n opspilot-dev exec -i opspilot-postgres-0 -- pg_restore -U postgres -d opspilot --exit-on-error < db.dump

For Redis, mount a fresh data-opspilot-redis-0 claim in a maintenance pod
while the StatefulSet is scaled to zero. Place queue.rdb as dump.rdb at
the claim root owned by UID 999. Start isolated Redis there with AOF disabled
and no network exposure. Verify DBSIZE and queue lengths, run CONFIG SET
appendonly yes and wait for INFO persistence to show aof_rewrite_in_progress:0
and aof_last_bgrewrite_status:ok. Stop cleanly and detach before scaling up.
Existing AOF files take precedence over RDB. Never overlay a live claim.
Verify grants, event counts and queue IDs against the backup before resuming.
