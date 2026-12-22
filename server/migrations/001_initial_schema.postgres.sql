-- HatuaAI PostgreSQL 15+ Production Schema Migration 001
-- SPDX-License-Identifier: MIT
-- Privacy by design: NO child names, caregiver names, phone numbers, raw landmarks, or videos.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  username VARCHAR(64) NOT NULL UNIQUE,
  role VARCHAR(32) NOT NULL CHECK (role IN ('chp', 'supervisor', 'clinician', 'county_manager', 'admin')),
  county VARCHAR(80) NOT NULL DEFAULT '*',
  chu VARCHAR(120) NOT NULL DEFAULT '',
  token_hash VARCHAR(128) NOT NULL UNIQUE,
  training_completed BOOLEAN NOT NULL DEFAULT TRUE,
  sex CHAR(1) NOT NULL DEFAULT 'U',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS screenings (
  id VARCHAR(64) PRIMARY KEY,
  child_id VARCHAR(64) NOT NULL,
  age_months NUMERIC(5,2) NOT NULL CHECK (age_months >= 0 AND age_months <= 72),
  gestation_weeks NUMERIC(4,1),
  assessed_age_months NUMERIC(5,2) NOT NULL,
  sex CHAR(1) NOT NULL DEFAULT 'U' CHECK (sex IN ('F', 'M', 'U')),
  county VARCHAR(80) NOT NULL DEFAULT 'Unspecified',
  location VARCHAR(120) NOT NULL DEFAULT '',
  chp_id VARCHAR(64) NOT NULL DEFAULT '',
  screened_at TIMESTAMPTZ NOT NULL,
  tier VARCHAR(16) NOT NULL CHECK (tier IN ('GREEN', 'AMBER', 'RED', 'INCONCLUSIVE')),
  server_recomputed_tier VARCHAR(16) NOT NULL,
  reasons_json JSONB NOT NULL,
  achieved_json JSONB NOT NULL,
  flags_json JSONB NOT NULL,
  risk_factors_json JSONB NOT NULL,
  joints_json JSONB,
  kinematics_json JSONB,
  fhir_observation_json JSONB NOT NULL,
  engine_version VARCHAR(24) NOT NULL,
  consent BOOLEAN NOT NULL CHECK (consent = TRUE),
  data_complete BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_screenings_county_tier ON screenings(county, tier);
CREATE INDEX IF NOT EXISTS idx_screenings_screened_at ON screenings(screened_at);
CREATE INDEX IF NOT EXISTS idx_screenings_child_id ON screenings(child_id);
CREATE INDEX IF NOT EXISTS idx_screenings_chp_id ON screenings(chp_id);

CREATE TABLE IF NOT EXISTS referrals (
  id VARCHAR(80) PRIMARY KEY,
  screening_id VARCHAR(64) NOT NULL UNIQUE REFERENCES screenings(id),
  child_id VARCHAR(64) NOT NULL,
  age_months NUMERIC(5,2) NOT NULL,
  assessed_age_months NUMERIC(5,2) NOT NULL,
  sex CHAR(1) NOT NULL DEFAULT 'U',
  county VARCHAR(80) NOT NULL DEFAULT 'Unspecified',
  location VARCHAR(120) NOT NULL DEFAULT '',
  chp_id VARCHAR(64) NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'referred'
    CHECK (status IN ('referred', 'attended', 'confirmed', 'not_confirmed', 'lost_to_follow_up')),
  priority VARCHAR(16) NOT NULL DEFAULT 'urgent',
  referred_at TIMESTAMPTZ NOT NULL,
  attended_at TIMESTAMPTZ,
  outcome_at TIMESTAMPTZ,
  facility VARCHAR(160) NOT NULL DEFAULT '',
  clinician_notes TEXT NOT NULL DEFAULT '',
  fhir_service_request_json JSONB NOT NULL,
  updated_by VARCHAR(64) NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_referrals_county_status ON referrals(county, status);
CREATE INDEX IF NOT EXISTS idx_referrals_referred_at ON referrals(referred_at);

CREATE TABLE IF NOT EXISTS consent_events (
  id VARCHAR(64) PRIMARY KEY,
  event_date TIMESTAMPTZ NOT NULL,
  accepted BOOLEAN NOT NULL,
  county VARCHAR(80) NOT NULL DEFAULT 'Unspecified',
  location VARCHAR(120) NOT NULL DEFAULT '',
  chp_id VARCHAR(64) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  ts TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_id VARCHAR(64) NOT NULL,
  actor_role VARCHAR(32) NOT NULL,
  action VARCHAR(64) NOT NULL,
  resource_type VARCHAR(48) NOT NULL,
  resource_id VARCHAR(80) NOT NULL,
  county VARCHAR(80) NOT NULL DEFAULT '*',
  details_json JSONB NOT NULL
);

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_immutable ON audit_log;
CREATE TRIGGER trg_audit_immutable
BEFORE UPDATE OR DELETE ON audit_log
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
