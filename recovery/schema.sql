CREATE TABLE recovery_attempts (
  digest text PRIMARY KEY,
  event bigint NOT NULL REFERENCES events,
  target text NOT NULL,
  plan jsonb NOT NULL,
  outcome text NOT NULL DEFAULT 'pending'
    CHECK (outcome IN ('pending','expired','verified','reverted','escalated'))
);
-- Unknown writes retain ownership until an operator reconciles the Deployment.
CREATE UNIQUE INDEX recovery_owner ON recovery_attempts(target)
  WHERE outcome IN ('pending','escalated');
