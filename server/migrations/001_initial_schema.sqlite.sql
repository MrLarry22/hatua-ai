-- HatuaAI SQLite Schema Migration 001
-- SPDX-License-Identifier: MIT
-- Privacy by design: NO child names, caregiver names, phone numbers, raw landmarks, or videos.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('chp', 'supervisor', 'clinician', 'county_manager', 'admin')),
  county TEXT NOT NULL DEFAULT '*',
  chu TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  training_completed INTEGER NOT NULL DEFAULT 1,
  sex TEXT DEFAULT 'U',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS screenings (
  id TEXT PRIMARY KEY,
  child_id TEXT NOT NULL,
  age_months REAL NOT NULL CHECK (age_months >= 0 AND age_months <= 72),
  gestation_weeks REAL,
  assessed_age_months REAL NOT NULL,
  sex TEXT NOT NULL DEFAULT 'U' CHECK (sex IN ('F', 'M', 'U')),
  county TEXT NOT NULL DEFAULT 'Unspecified',
  location TEXT NOT NULL DEFAULT '',
  chp_id TEXT NOT NULL DEFAULT '',
  screened_at TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('GREEN', 'AMBER', 'RED', 'INCONCLUSIVE')),
  server_recomputed_tier TEXT NOT NULL,
  reasons_json TEXT NOT NULL,
  achieved_json TEXT NOT NULL,
  flags_json TEXT NOT NULL,
  risk_factors_json TEXT NOT NULL,
  joints_json TEXT,
  kinematics_json TEXT,
  fhir_observation_json TEXT NOT NULL,
  engine_version TEXT NOT NULL,
  consent INTEGER NOT NULL CHECK (consent = 1),
  data_complete INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_screenings_county_tier ON screenings(county, tier);
CREATE INDEX IF NOT EXISTS idx_screenings_screened_at ON screenings(screened_at);
CREATE INDEX IF NOT EXISTS idx_screenings_child_id ON screenings(child_id);
CREATE INDEX IF NOT EXISTS idx_screenings_chp_id ON screenings(chp_id);

CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  screening_id TEXT NOT NULL UNIQUE REFERENCES screenings(id),
  child_id TEXT NOT NULL,
  age_months REAL NOT NULL,
  assessed_age_months REAL NOT NULL,
  sex TEXT NOT NULL DEFAULT 'U',
  county TEXT NOT NULL DEFAULT 'Unspecified',
  location TEXT NOT NULL DEFAULT '',
  chp_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'referred'
    CHECK (status IN ('referred', 'attended', 'confirmed', 'not_confirmed', 'lost_to_follow_up')),
  priority TEXT NOT NULL DEFAULT 'urgent',
  referred_at TEXT NOT NULL,
  attended_at TEXT,
  outcome_at TEXT,
  facility TEXT NOT NULL DEFAULT '',
  clinician_notes TEXT NOT NULL DEFAULT '',
  fhir_service_request_json TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_referrals_county_status ON referrals(county, status);
CREATE INDEX IF NOT EXISTS idx_referrals_referred_at ON referrals(referred_at);

CREATE TABLE IF NOT EXISTS consent_events (
  id TEXT PRIMARY KEY,
  event_date TEXT NOT NULL,
  accepted INTEGER NOT NULL CHECK (accepted IN (0, 1)),
  county TEXT NOT NULL DEFAULT 'Unspecified',
  location TEXT NOT NULL DEFAULT '',
  chp_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- Append-only audit log (tamper-protected via triggers)
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  county TEXT NOT NULL DEFAULT '*',
  details_json TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS trg_audit_no_update
BEFORE UPDATE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'audit_log is append-only and cannot be modified');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete
BEFORE DELETE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'audit_log is append-only and cannot be deleted');
END;
