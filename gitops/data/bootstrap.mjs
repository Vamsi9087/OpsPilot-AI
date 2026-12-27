import pg from 'pg'
const {ADMIN, ENGINE, READER, ENGINE_SQL, RECOVERY_SQL} = process.env
const db = new pg.Client({host:'opspilot-postgres', database:'opspilot',
  user:'postgres', password:ADMIN, port:5432, connectionTimeoutMillis:8000})
const sql = text => db.query(text)
let connected = false
let stage = 'password validation'
try {
  const keys = [ADMIN, ENGINE, READER]
  // ADMIN authenticates an existing database.
  stage = 'missing ADMIN password'
  if (!ADMIN?.trim()) throw Error()
  // PostgreSQL can interpret verifier strings as already encrypted passwords.
  const invalid = Object.entries({ENGINE, READER}).filter(([, value]) =>
    !value || value.length < 32 || /[^!-~]/.test(value) ||
    /^(?:md5[0-9a-f]{32}$|SCRAM-SHA-256\$)/i.test(value))
  if (invalid.length) {
    stage = invalid.map(([name]) => name).join(' and ') + ' password format'
    throw Error()
  }
  stage = 'duplicate passwords'
  if (new Set(keys).size !== 3) throw Error()
  stage = 'Postgres connection'
  await db.connect()
  connected = true
  stage = 'transaction setup'
  await sql(`BEGIN;
    SET LOCAL search_path = public;
    SET LOCAL lock_timeout = '5s';
    SET LOCAL statement_timeout = '30s';
    SELECT pg_advisory_xact_lock(754321)`)
  if ((await sql("SELECT to_regclass('public.opspilot_bootstrap') AS marker")).rows[0].marker) {
    stage = 'bootstrap version check'
    const {rows} = await sql('SELECT version FROM public.opspilot_bootstrap')
    if (rows.length !== 1 || rows[0].version !== 1) throw Error()
    console.log('v1 recorded, skipping schema and credential changes')
  } else {
    stage = 'empty schema check'
    if ((await sql("SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace UNION ALL SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace")).rowCount) throw Error()
    stage = 'role creation'
    await sql(`REVOKE ALL ON DATABASE opspilot FROM PUBLIC;
      REVOKE ALL ON SCHEMA public FROM PUBLIC;
      CREATE ROLE ops_engine LOGIN;
      CREATE ROLE ops_reader LOGIN;
      SET LOCAL password_encryption = 'scram-sha-256'`)
    await db.query("SELECT set_config('bootstrap.engine',$1,true), set_config('bootstrap.reader',$2,true)", [ENGINE, READER])
    await sql(`DO $$ BEGIN
      EXECUTE format('ALTER ROLE ops_engine PASSWORD %L', current_setting('bootstrap.engine'));
      EXECUTE format('ALTER ROLE ops_reader PASSWORD %L', current_setting('bootstrap.reader'));
    END $$`)
    stage = 'schema installation'
    await sql(Buffer.from(ENGINE_SQL,'base64').toString('utf8'))
    await sql(Buffer.from(RECOVERY_SQL,'base64').toString('utf8'))
    await sql(`REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
      GRANT CONNECT ON DATABASE opspilot TO ops_engine, ops_reader;
      GRANT USAGE ON SCHEMA public TO ops_engine, ops_reader;
      GRANT EXECUTE ON FUNCTION ingest(text,jsonb) TO ops_engine;
      GRANT USAGE ON SEQUENCE incidents_id_seq, events_id_seq TO ops_engine;
      GRANT SELECT, INSERT ON incidents, events, outbox, investigation_audit,
        inference_jobs, inference_results, role_history, recovery_attempts TO ops_engine;
      GRANT SELECT ON observations TO ops_engine;
      GRANT UPDATE(resolved) ON incidents TO ops_engine;
      GRANT UPDATE(due, failures, lease, done) ON outbox TO ops_engine;
      GRANT UPDATE(claimed_at, finished_at) ON inference_jobs TO ops_engine;
      GRANT UPDATE(outcome) ON recovery_attempts TO ops_engine;
      GRANT SELECT(id, environment, started, resolved) ON incidents TO ops_reader;
      GRANT SELECT(id, incident, service_name, occurred, status) ON events TO ops_reader;
      GRANT SELECT(event, recorded_at, report) ON investigation_audit TO ops_reader;
      GRANT SELECT(event, failures) ON outbox TO ops_reader;
      GRANT SELECT(event, role, state, recorded_at) ON role_history TO ops_reader;
      GRANT SELECT(event, result) ON inference_results TO ops_reader;
      GRANT SELECT(event, digest, target, outcome, plan) ON recovery_attempts TO ops_reader;
      CREATE TABLE opspilot_bootstrap(version integer PRIMARY KEY);
      INSERT INTO opspilot_bootstrap VALUES (1)`)
  }
  stage = 'commit'
  await sql('COMMIT')
} catch (error) {
  if (connected) await sql('ROLLBACK').catch(() => {})
  console.error('Bootstrap failed', stage, error.code ?? 'validation or client error')
  process.exitCode = 1
} finally {
  await db.end()
}
