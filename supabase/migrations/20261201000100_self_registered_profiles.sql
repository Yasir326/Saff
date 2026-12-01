-- Saff: EXPAND migration for self-registered profiles, based on main @ 72c3fe56.
-- DEVELOPMENT/STAGING ONLY until National IT and safeguarding approvals are in place.
-- Additive: it DOES NOT delete legacy AIMS-derived data or enable public signup.
-- Install only after all previously committed migrations are applied.
BEGIN;

ALTER TABLE saff_private.members
  ADD COLUMN registration_source text NOT NULL DEFAULT 'legacy_aims',
  ADD COLUMN cohort text,
  ADD COLUMN guardian_attested_at timestamptz,
  ADD COLUMN registration_disabled_at timestamptz;

ALTER TABLE saff_private.members
  DROP CONSTRAINT IF EXISTS members_registration_source_check;
ALTER TABLE saff_private.members
  ADD CONSTRAINT members_registration_source_check
    CHECK (registration_source IN ('legacy_aims', 'self_registered'));

ALTER TABLE saff_private.members
  DROP CONSTRAINT IF EXISTS members_cohort_check;
ALTER TABLE saff_private.members
  ADD CONSTRAINT members_cohort_check
    CHECK (cohort IN ('khadim', 'tifl'));

-- Existing AIMS columns must be nullable to allow new profiles without AIMS data.
-- They are dropped only in a later, separately approved contract migration.
ALTER TABLE saff_private.members
  ALTER COLUMN aims_digest DROP NOT NULL,
  ALTER COLUMN key_version DROP NOT NULL;

ALTER TABLE saff_private.members
  ADD CONSTRAINT self_registered_members_have_no_aims
    CHECK (
      registration_source <> 'self_registered' OR
      (aims_digest IS NULL AND key_version IS NULL AND cohort IS NOT NULL)
    );

-- Cohort snapshot for historical reports. Existing legacy rows remain NULL.
ALTER TABLE saff_private.attendance
  ADD COLUMN cohort text,
  ADD CONSTRAINT attendance_cohort_valid CHECK (cohort IN ('khadim', 'tifl'));

-- One recovery code per profile, with code rotation on successful recovery.
-- Only a SHA-256 digest of a high-entropy random code is stored.
CREATE TABLE saff_private.profile_recovery_codes (
  member_id uuid PRIMARY KEY REFERENCES saff_private.members(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  rotated_at timestamptz,
  last_recovered_at timestamptz,
  expires_at timestamptz NOT NULL
);

ALTER TABLE saff_private.profile_recovery_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE saff_private.profile_recovery_codes
  FROM PUBLIC, anon, authenticated, service_role;

-- Same enforcement as the original attendance trigger, but the effective
-- membership is now checked at the actual check-in instant. This is essential
-- when somebody registers during a post-prayer check-in window.
CREATE OR REPLACE FUNCTION saff_private.derive_attendance_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = saff_private, pg_catalog AS $$
DECLARE
  s saff_private.sessions%ROWTYPE;
  q text;
  member_cohort text;
  check_in_instant timestamptz;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (
      NEW.member_id, NEW.session_id, NEW.qiadat,
      NEW.cohort, NEW.salat_occurrence_id,
      NEW.checked_in_at, NEW.receipt
    ) IS DISTINCT FROM (
      OLD.member_id, OLD.session_id, OLD.qiadat,
      OLD.cohort, OLD.salat_occurrence_id,
      OLD.checked_in_at, OLD.receipt
    ) THEN
      RAISE EXCEPTION 'Attendance identity is immutable';
    END IF;
    RETURN NEW;
  END IF;

  check_in_instant := clock_timestamp();
  SELECT * INTO STRICT s FROM saff_private.sessions
    WHERE id = NEW.session_id FOR SHARE;
  IF s.status <> 'open'
     OR check_in_instant < s.opens_at
     OR check_in_instant >= s.closes_at THEN
    RAISE EXCEPTION 'Session unavailable';
  END IF;

  SELECT ms.qiadat INTO STRICT q
    FROM saff_private.memberships ms
   WHERE ms.member_id = NEW.member_id
     AND ms.effective_from <= check_in_instant
     AND (ms.effective_to IS NULL OR ms.effective_to > check_in_instant);

  SELECT m.cohort INTO member_cohort
    FROM saff_private.members m WHERE m.id = NEW.member_id;

  NEW.salat_occurrence_id := s.salat_occurrence_id;
  NEW.qiadat := q;
  NEW.cohort := member_cohort;
  NEW.checked_in_at := check_in_instant;
  NEW.status := 'present';
  RETURN NEW;
END
$$;

COMMIT;
