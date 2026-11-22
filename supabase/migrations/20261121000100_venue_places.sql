-- Venue addresses and verification. Does not enable the candidate mosques.
BEGIN;
SET LOCAL search_path = saff_private, public, extensions;

ALTER TABLE venues
  ADD COLUMN IF NOT EXISTS address_line_1 text,
  ADD COLUMN IF NOT EXISTS address_line_2 text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS postcode text,
  ADD COLUMN IF NOT EXISTS country_code text,
  ADD COLUMN IF NOT EXISTS venue_type text,
  ADD COLUMN IF NOT EXISTS qiadat_scope text,
  ADD COLUMN IF NOT EXISTS latitude numeric(9, 6),
  ADD COLUMN IF NOT EXISTS longitude numeric(9, 6),
  ADD COLUMN IF NOT EXISTS coordinate_source text,
  ADD COLUMN IF NOT EXISTS coordinate_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS verification_status text,
  ADD COLUMN IF NOT EXISTS timezone text,
  ADD COLUMN IF NOT EXISTS created_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_by uuid,
  ADD COLUMN IF NOT EXISTS updated_by uuid;

UPDATE venues
SET address_line_1 = COALESCE(address_line_1, 'Address not recorded'),
    city = COALESCE(city, 'Unlisted'),
    postcode = COALESCE(postcode, 'M1 1AE'),
    country_code = COALESCE(country_code, 'GB'),
    venue_type = COALESCE(venue_type, 'mosque'),
    verification_status = COALESCE(verification_status, 'pending_verification'),
    timezone = COALESCE(timezone, 'Europe/London'),
    created_at = COALESCE(created_at, now()),
    updated_at = COALESCE(updated_at, now());

ALTER TABLE venues
  ALTER COLUMN address_line_1 SET NOT NULL,
  ALTER COLUMN city SET NOT NULL,
  ALTER COLUMN postcode SET NOT NULL,
  ALTER COLUMN country_code SET DEFAULT 'GB',
  ALTER COLUMN country_code SET NOT NULL,
  ALTER COLUMN venue_type SET DEFAULT 'mosque',
  ALTER COLUMN venue_type SET NOT NULL,
  ALTER COLUMN verification_status SET DEFAULT 'pending_verification',
  ALTER COLUMN verification_status SET NOT NULL,
  ALTER COLUMN timezone SET DEFAULT 'Europe/London',
  ALTER COLUMN timezone SET NOT NULL,
  ALTER COLUMN created_at SET DEFAULT now(),
  ALTER COLUMN created_at SET NOT NULL,
  ALTER COLUMN updated_at SET DEFAULT now(),
  ALTER COLUMN updated_at SET NOT NULL;

ALTER TABLE venues DROP CONSTRAINT IF EXISTS venues_venue_type;
ALTER TABLE venues
  ADD CONSTRAINT venues_venue_type
  CHECK (venue_type IN ('mosque', 'salat_centre', 'community_centre'));

ALTER TABLE venues DROP CONSTRAINT IF EXISTS venues_verification_status;
ALTER TABLE venues
  ADD CONSTRAINT venues_verification_status
  CHECK (verification_status IN ('pending_verification', 'verified', 'rejected'));

ALTER TABLE venues DROP CONSTRAINT IF EXISTS venues_qiadat_scope;
ALTER TABLE venues
  ADD CONSTRAINT venues_qiadat_scope
  FOREIGN KEY (qiadat_scope) REFERENCES qiadats (slug);

INSERT INTO venues (
  slug, label, address_line_1, city, postcode, country_code, venue_type,
  qiadat_scope, verification_status, active
) VALUES
  ('darul-amaan-manchester', 'Darul Amaan Mosque', '15 Greenheys Lane, Hulme', 'Manchester', 'M15 6NQ', 'GB', 'mosque', NULL, 'pending_verification', false),
  ('baitul-lateef-liverpool', 'Bait-ul-Lateef Mosque', '309 Breck Road', 'Liverpool', 'L5 6PU', 'GB', 'mosque', 'liverpool', 'pending_verification', false),
  ('baitul-rasheed-blackburn', 'Baitul Rasheed Mosque', 'Pleasington House, Pleasington Street', 'Blackburn', 'BB2 1UF', 'GB', 'mosque', 'blackburn', 'pending_verification', false),
  ('baitul-aziz-bolton', 'Baitul Aziz Community Centre', 'Jones Street, Horwich', 'Bolton', 'BL6 7AJ', 'GB', 'community_centre', 'bolton', 'pending_verification', false),
  ('baitus-sadiq-rhyl', 'Sadiq Mosque / Baitus Sadiq', '19a Warren Road', 'Rhyl', 'LL18 1DP', 'GB', 'mosque', 'north-wales', 'pending_verification', false)
ON CONFLICT (slug) DO NOTHING;

COMMIT;
