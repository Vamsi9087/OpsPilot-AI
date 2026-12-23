CREATE TABLE incidents (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  environment text NOT NULL,
  fingerprint text NOT NULL,
  started timestamptz NOT NULL,
  resolved timestamptz CHECK (resolved >= started),
  UNIQUE(environment, fingerprint, started)
);

CREATE TABLE events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  incident bigint NOT NULL REFERENCES incidents,
  status text NOT NULL CHECK (status IN ('firing','resolved')),
  service_name text,
  occurred timestamptz NOT NULL,
  UNIQUE(incident,status)
);

CREATE TABLE outbox (
  event bigint PRIMARY KEY REFERENCES events,
  due timestamptz NOT NULL DEFAULT now(),
  failures int NOT NULL DEFAULT 0,
  lease bigint NOT NULL DEFAULT 0,
  done timestamptz
);
CREATE INDEX pending ON outbox(due) WHERE done IS NULL AND failures < 3;

-- One statement per group. Consistent lock order across overlapping groups.
CREATE FUNCTION ingest(env text, batch jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE a record; iid bigint; eid bigint;
BEGIN
  FOR a IN SELECT * FROM jsonb_to_recordset(batch)
    AS x(labels jsonb, fingerprint text, "startsAt" timestamptz, "endsAt" timestamptz, status text)
    ORDER BY fingerprint, "startsAt", status
  LOOP
    INSERT INTO incidents(environment,fingerprint,started,resolved)
    VALUES(env,a.fingerprint,a."startsAt",CASE WHEN a.status='resolved' THEN a."endsAt" END)
    ON CONFLICT(environment,fingerprint,started) DO UPDATE SET resolved=excluded.resolved
    WHERE incidents.resolved IS NULL AND excluded.resolved IS NOT NULL
    RETURNING id INTO iid;
    IF FOUND THEN
      INSERT INTO events(incident,status,service_name,occurred)
      VALUES(iid,a.status,CASE WHEN a.labels->>'service_name' IN ('checkout','inventory')
        THEN a.labels->>'service_name' END,CASE WHEN a.status='resolved' THEN a."endsAt" ELSE a."startsAt" END)
      RETURNING id INTO eid;
      INSERT INTO outbox(event) VALUES(eid);
    END IF;
  END LOOP;
END $$;

-- Trusted local collectors supply one numeric snapshot per event and role.
CREATE TABLE observations (
  event bigint REFERENCES events,
  role text,
  value double precision NOT NULL CHECK (value BETWEEN 0 AND 1000000000),
  sampled_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(event,role)
);
CREATE TABLE investigation_audit (
  event bigint PRIMARY KEY REFERENCES events,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  report jsonb NOT NULL CHECK (octet_length(report::text)<=8192)
);
CREATE FUNCTION reject_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'append-only audit';
END $$;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON investigation_audit
FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_change();

CREATE TABLE inference_jobs (
  event bigint PRIMARY KEY REFERENCES investigation_audit,
  claimed_at timestamptz,
  finished_at timestamptz
);
CREATE INDEX inference_pending ON inference_jobs(event) WHERE finished_at IS NULL;
CREATE TABLE inference_results (
  event bigint PRIMARY KEY REFERENCES inference_jobs,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  result jsonb NOT NULL
);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON inference_results
FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_change();

CREATE TABLE role_history (
  event bigint REFERENCES investigation_audit,
  role text,
  recorded_at timestamptz DEFAULT now(),
  state text NOT NULL,
  handoff text NOT NULL,
  detail jsonb NOT NULL,
  PRIMARY KEY(event,role)
);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON role_history
FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_change();

CREATE FUNCTION coordinate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  active boolean;
  eligible boolean;
  priorities jsonb;
BEGIN
  SELECT e.status='firing' AND i.resolved IS NULL,
         i.environment='dev' AND e.service_name='inventory'
    INTO active,eligible FROM events e JOIN incidents i ON i.id=e.incident
    WHERE e.id=NEW.event FOR UPDATE OF i;

  INSERT INTO role_history(event,role,state,handoff,detail)
  SELECT NEW.event,r,coalesce(x->>'state','skipped'),'commander',coalesce(x,'{}')
  FROM unnest(ARRAY['observability','kubernetes','aws','deployment','security','finops']) r
  LEFT JOIN jsonb_array_elements(NEW.report->'evidence') x ON x->>'role'=r;

  SELECT coalesce(jsonb_agg(role ORDER BY
    CASE WHEN role='security' THEN 1 WHEN role='observability' THEN 2
         ELSE 3 END,role),'[]')
  INTO priorities FROM role_history WHERE event=NEW.event AND state='ok'
    AND (detail->>'value')::numeric>0 AND role<>'finops';

  INSERT INTO role_history(event,role,state,handoff,detail) VALUES
    (NEW.event,'commander','completed',CASE WHEN active AND eligible THEN 'remediation' ELSE 'documentation' END,
      jsonb_build_object('severity',NEW.report->>'severity','priorities',priorities)),
    (NEW.event,'remediation',CASE WHEN active AND eligible THEN 'pending' ELSE 'blocked' END,
      'verification','{"candidate":"reset-inventory-v1","requires":["active dev inventory","target validation","dry run","signed unexpired plan"]}'),
    (NEW.event,'verification','pending','documentation',
      '{"requires":"confirmed execution and fresh samples","checkoutStatus":200,"inventoryP95BelowMs":250,"samples":3,"intervalMs":1000,"timeoutMs":15000}'),
    (NEW.event,'documentation','queued','host','{"format":"markdown"}');
  RETURN NEW;
END $$;
CREATE TRIGGER coordinate AFTER INSERT ON investigation_audit
FOR EACH ROW EXECUTE FUNCTION coordinate();

-- Immutable host queue snapshots. Only numeric identifiers and controlled values leave SQL.
CREATE VIEW documentation_jobs AS
SELECT e.incident,e.id AS revision,
  format('02 Incident %s Revision %s.md',e.incident,e.id) AS filename,
  format(E'# Incident %s\nAlert %s\nSeverity %s\nRemediation %s\nVerification pending\n',
    e.incident,e.status,
    CASE WHEN c.detail->>'severity' IN ('SEV1','SEV2','SEV3') THEN c.detail->>'severity' ELSE 'unknown' END,
    CASE WHEN m.state='pending' THEN 'pending' ELSE 'blocked' END) AS markdown
FROM events e JOIN role_history c ON c.event=e.id AND c.role='commander'
JOIN role_history m ON m.event=e.id AND m.role='remediation'
JOIN role_history d ON d.event=e.id AND d.role='documentation';
