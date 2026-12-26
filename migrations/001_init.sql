-- Money is stored in paisa (1 taka = 100 paisa) as bigint. Never floating point.

CREATE TABLE users (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone               text NOT NULL UNIQUE CHECK (phone ~ '^01[3-9][0-9]{8}$'),
  name                text NOT NULL CHECK (length(name) BETWEEN 2 AND 60),
  role                text NOT NULL CHECK (role IN ('user', 'agent', 'merchant', 'admin')),
  pin_hash            text NOT NULL,
  failed_pins         int NOT NULL DEFAULT 0,
  pin_locked_until    timestamptz,
  panic_locked_at     timestamptz,
  unlock_requested_at timestamptz,
  created_at          timestamptz NOT NULL
);

CREATE TABLE devices (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users,
  token_hash text NOT NULL,
  trusted_at timestamptz NOT NULL,  -- moment from which the device counts as trusted
  created_at timestamptz NOT NULL,
  UNIQUE (user_id, token_hash)
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users,
  device_id  uuid NOT NULL REFERENCES devices,
  expires_at timestamptz NOT NULL
);

-- Ledger ------------------------------------------------------------------

CREATE TABLE accounts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid REFERENCES users,
  kind           text NOT NULL CHECK (kind IN ('wallet', 'held', 'issuance', 'fees', 'biller')),
  code           text UNIQUE,
  balance_minor  bigint NOT NULL DEFAULT 0,
  CHECK ((kind IN ('wallet', 'held')) = (user_id IS NOT NULL)),
  CONSTRAINT no_overdraft CHECK (kind = 'issuance' OR balance_minor >= 0),
  UNIQUE (user_id, kind)
);

INSERT INTO accounts (kind, code) VALUES
  ('issuance', 'issuance'), ('fees', 'fees'),
  ('biller', 'gas'), ('biller', 'electricity'), ('biller', 'water'), ('biller', 'internet');

CREATE TABLE transfers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind            text NOT NULL CHECK (kind IN ('send', 'cash_in', 'cash_out', 'payment', 'bill', 'issue')),
  sender_id       uuid NOT NULL REFERENCES users,
  recipient_id    uuid REFERENCES users,
  biller          text,
  amount_minor    bigint NOT NULL CHECK (amount_minor > 0),
  fee_minor       bigint NOT NULL DEFAULT 0 CHECK (fee_minor >= 0),
  note            text NOT NULL DEFAULT '' CHECK (length(note) <= 120),
  state           text NOT NULL CHECK (state IN
                    ('awaiting_guardian', 'held', 'completed', 'cancelled', 'rejected', 'expired')),
  risk_score      int NOT NULL DEFAULT 0,
  risk_reasons    jsonb NOT NULL DEFAULT '[]',
  hold_minutes    int NOT NULL DEFAULT 0,
  release_at      timestamptz,
  expires_at      timestamptz,
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 100),
  request_hash    text NOT NULL,
  created_at      timestamptz NOT NULL,
  settled_at      timestamptz,
  UNIQUE (sender_id, idempotency_key),
  CHECK ((kind = 'bill') = (biller IS NOT NULL)),
  CHECK ((kind = 'bill') = (recipient_id IS NULL)),
  CHECK (kind = 'issue' OR recipient_id IS DISTINCT FROM sender_id),
  CHECK (state <> 'held' OR release_at IS NOT NULL),
  CHECK (state <> 'awaiting_guardian' OR expires_at IS NOT NULL)
);
CREATE INDEX ON transfers (sender_id, created_at DESC);
CREATE INDEX ON transfers (recipient_id, created_at DESC);
CREATE INDEX transfers_due ON transfers (release_at) WHERE state = 'held';
CREATE INDEX transfers_expiring ON transfers (expires_at) WHERE state = 'awaiting_guardian';

CREATE TABLE journal_entries (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transfer_id uuid NOT NULL REFERENCES transfers,
  reason      text NOT NULL,
  created_at  timestamptz NOT NULL
);
CREATE INDEX ON journal_entries (transfer_id);

CREATE TABLE postings (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entry_id     bigint NOT NULL REFERENCES journal_entries,
  account_id   uuid NOT NULL REFERENCES accounts,
  amount_minor bigint NOT NULL CHECK (amount_minor <> 0)
);
CREATE INDEX ON postings (entry_id);
CREATE INDEX ON postings (account_id);

-- Balances only move because a posting was written.
CREATE FUNCTION apply_posting() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE accounts SET balance_minor = balance_minor + NEW.amount_minor WHERE id = NEW.account_id;
  RETURN NULL;
END $$;
CREATE TRIGGER postings_apply AFTER INSERT ON postings
  FOR EACH ROW EXECUTE FUNCTION apply_posting();

-- Every entry must sum to zero when the transaction commits.
CREATE FUNCTION check_entry_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  entry bigint := CASE TG_TABLE_NAME WHEN 'postings' THEN (to_jsonb(NEW) ->> 'entry_id')::bigint ELSE NEW.id END;
  total numeric;
  parts int;
BEGIN
  SELECT coalesce(sum(amount_minor), 0), count(*) INTO total, parts FROM postings WHERE entry_id = entry;
  IF total <> 0 OR parts < 2 THEN
    RAISE EXCEPTION 'journal entry % is not balanced (sum %, postings %)', entry, total, parts
      USING ERRCODE = 'check_violation', CONSTRAINT = 'entry_balanced';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER entry_balanced AFTER INSERT ON journal_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_entry_balanced();
CREATE CONSTRAINT TRIGGER posting_balanced AFTER INSERT ON postings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_entry_balanced();

-- Scam protection ---------------------------------------------------------

CREATE TABLE guardians (
  ward_id         uuid PRIMARY KEY REFERENCES users,
  guardian_id     uuid NOT NULL REFERENCES users,
  threshold_minor bigint NOT NULL CHECK (threshold_minor > 0),
  state           text NOT NULL CHECK (state IN ('invited', 'active')),
  remove_at       timestamptz,
  created_at      timestamptz NOT NULL,
  CHECK (ward_id <> guardian_id)
);
CREATE INDEX ON guardians (guardian_id);

CREATE TABLE disputes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id  uuid NOT NULL UNIQUE REFERENCES transfers,
  opened_by    uuid NOT NULL REFERENCES users,
  against      uuid NOT NULL REFERENCES users,
  reason       text NOT NULL CHECK (reason IN ('wrong_number', 'scam')),
  details      text NOT NULL DEFAULT '' CHECK (length(details) <= 500),
  frozen_minor bigint NOT NULL CHECK (frozen_minor >= 0),
  state        text NOT NULL CHECK (state IN ('open', 'contested', 'refunded', 'dismissed')),
  reply        text NOT NULL DEFAULT '' CHECK (length(reply) <= 500),
  created_at   timestamptz NOT NULL,
  resolved_at  timestamptz
);
CREATE INDEX ON disputes (against, created_at);
CREATE INDEX ON disputes (opened_by, created_at);

CREATE TABLE audit_log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id   uuid REFERENCES users,
  action     text NOT NULL,
  subject    text NOT NULL DEFAULT '',
  data       jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL
);

-- History is append-only.
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$;
CREATE TRIGGER journal_entries_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON journal_entries
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER postings_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON postings
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
