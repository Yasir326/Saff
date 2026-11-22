-- Additive production rollout: self-reported attendance and shared rate limits.
-- Does not reset or rewrite existing membership, attendance, or venue data.
BEGIN;
SET LOCAL search_path = saff_private, public, extensions;

ALTER TABLE attendance
  ADD COLUMN IF NOT EXISTS verification_method text NOT NULL DEFAULT 'self_reported';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'attendance_verification_method'
  ) THEN
    ALTER TABLE attendance
      ADD CONSTRAINT attendance_verification_method
      CHECK (verification_method IN ('self_reported', 'presence'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket text PRIMARY KEY,
  hits integer NOT NULL CHECK (hits >= 0),
  reset_at timestamptz NOT NULL
);

COMMIT;
