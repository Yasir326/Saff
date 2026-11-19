-- Saff fresh-install reference. Do not execute this file after
-- supabase/migrations/20261119000100_membership_foundation.sql: the objects overlap.
-- Apply supabase/migrations in order on a disposable database instead.
BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SCHEMA saff_private;
CREATE SCHEMA saff_release;
SET LOCAL search_path = saff_private, public, extensions;
CREATE TABLE qiadats (slug text PRIMARY KEY, label text NOT NULL UNIQUE);
INSERT INTO qiadats VALUES
 ('blackburn','Blackburn'),('bolton','Bolton'),('liverpool','Liverpool'),
 ('manchester-east','Manchester East'),('manchester-north','Manchester North'),
 ('manchester-south','Manchester South'),('manchester-west','Manchester West'),
 ('north-wales','North Wales'),('northern-ireland','Northern Ireland'),
 ('preston','Preston'),('stockport','Stockport');
CREATE TABLE members (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), aims_digest bytea NOT NULL CHECK(octet_length(aims_digest)=32),
 key_version integer NOT NULL CHECK(key_version>0), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(key_version, aims_digest)
);
CREATE TABLE memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid NOT NULL REFERENCES members ON DELETE CASCADE,
 qiadat text NOT NULL REFERENCES qiadats, effective_from timestamptz NOT NULL, effective_to timestamptz,
 CHECK(effective_to IS NULL OR effective_to>effective_from),
 EXCLUDE USING gist (member_id WITH =, tstzrange(effective_from,effective_to,'[)') WITH &&)
);
CREATE TABLE roster_sync_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
 status text NOT NULL CHECK(status IN ('running','review','applied','failed')),
 row_count integer, added integer, transferred integer, deactivated integer, error_count integer
);
CREATE TABLE venues (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text NOT NULL UNIQUE, label text NOT NULL, active boolean NOT NULL DEFAULT true);
CREATE TABLE events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), venue_id uuid NOT NULL REFERENCES venues,
 kind text NOT NULL CHECK(kind IN ('prayer','sej','tarbiyyat')), title text NOT NULL
);
CREATE TABLE salat_occurrences (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), prayer_date date NOT NULL,
 prayer text NOT NULL CHECK(prayer IN ('fajr','zuhr','asr','maghrib','isha')), UNIQUE(prayer_date,prayer)
);
CREATE TABLE sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES events,
 kind text NOT NULL CHECK(kind IN ('salat','activity','qa')),
 salat_occurrence_id uuid REFERENCES salat_occurrences,
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 opens_at timestamptz NOT NULL, closes_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','open','closed','cancelled')),
 CHECK(ends_at>=starts_at AND closes_at>opens_at),
 CHECK((kind='salat')=(salat_occurrence_id IS NOT NULL))
);
CREATE TABLE attendance (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), receipt uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 member_id uuid NOT NULL REFERENCES members ON DELETE CASCADE, session_id uuid NOT NULL REFERENCES sessions,
 qiadat text NOT NULL REFERENCES qiadats, salat_occurrence_id uuid REFERENCES salat_occurrences,
 status text NOT NULL DEFAULT 'present' CHECK(status IN ('present','void')),
 checked_in_at timestamptz NOT NULL DEFAULT now(), check_in_group uuid, UNIQUE(member_id,session_id)
);
-- One credit per member, prayer date and prayer type, including across mosques.
-- salat_occurrences is unique on (prayer_date, prayer); this index binds the member to that occurrence.
CREATE UNIQUE INDEX attendance_one_salat ON attendance(member_id,salat_occurrence_id) WHERE salat_occurrence_id IS NOT NULL;
CREATE TABLE venue_prayer_slots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), venue_id uuid NOT NULL REFERENCES venues ON DELETE CASCADE,
 effective_from date NOT NULL, effective_to date,
 day_kind text NOT NULL CHECK(day_kind IN ('daily','friday')),
 prayer text NOT NULL CHECK(prayer IN ('fajr','zuhr','asr','maghrib','isha')),
 label text, congregational_time time NOT NULL,
 window_before_min integer NOT NULL CHECK(window_before_min BETWEEN 0 AND 180),
 window_after_min integer NOT NULL CHECK(window_after_min BETWEEN 0 AND 180),
 combine_group text, override boolean NOT NULL DEFAULT false,
 CHECK(effective_to IS NULL OR effective_to > effective_from)
);
-- Friday Jummah is stored as zuhr so a later Zuhr check-in cannot add a second credit.
CREATE INDEX attendance_report ON attendance(qiadat,salat_occurrence_id) WHERE status='present';
CREATE INDEX attendance_own ON attendance(member_id,checked_in_at);
CREATE INDEX membership_qiadat ON memberships(qiadat,effective_from,effective_to);
CREATE FUNCTION derive_attendance_identity() RETURNS trigger LANGUAGE plpgsql SET search_path=saff_private,pg_catalog AS $$
DECLARE s sessions%ROWTYPE; q text;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF (NEW.member_id,NEW.session_id,NEW.qiadat,NEW.salat_occurrence_id,NEW.checked_in_at,NEW.receipt)
    IS DISTINCT FROM (OLD.member_id,OLD.session_id,OLD.qiadat,OLD.salat_occurrence_id,OLD.checked_in_at,OLD.receipt) THEN
   RAISE EXCEPTION 'Attendance identity is immutable';
  END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO STRICT s FROM sessions WHERE id=NEW.session_id FOR SHARE;
 IF s.status<>'open' OR clock_timestamp()<s.opens_at OR clock_timestamp()>=s.closes_at THEN RAISE EXCEPTION 'Session unavailable'; END IF;
 SELECT qiadat INTO STRICT q FROM memberships WHERE member_id=NEW.member_id AND effective_from<=s.starts_at AND (effective_to IS NULL OR effective_to>s.starts_at);
 -- Canonical identity and historical Qiadat cannot be selected by client.
 NEW.salat_occurrence_id:=s.salat_occurrence_id; NEW.qiadat:=q; NEW.checked_in_at:=clock_timestamp(); NEW.status:='present';
 RETURN NEW;
END $$;
CREATE TRIGGER attendance_identity BEFORE INSERT OR UPDATE ON attendance FOR EACH ROW EXECUTE FUNCTION derive_attendance_identity();
CREATE FUNCTION guard_session_identity() RETURNS trigger LANGUAGE plpgsql SET search_path=saff_private,pg_catalog AS $$
BEGIN
 IF NEW.kind='salat' AND NOT EXISTS (SELECT 1 FROM salat_occurrences o WHERE o.id=NEW.salat_occurrence_id AND o.prayer_date=(NEW.starts_at AT TIME ZONE 'Europe/London')::date) THEN
  RAISE EXCEPTION 'Session local date does not match canonical Salat';
 END IF;
 IF TG_OP='UPDATE' AND (NEW.event_id,NEW.kind,NEW.salat_occurrence_id,NEW.starts_at) IS DISTINCT FROM (OLD.event_id,OLD.kind,OLD.salat_occurrence_id,OLD.starts_at)
 AND EXISTS(SELECT 1 FROM attendance WHERE session_id=OLD.id) THEN RAISE EXCEPTION 'Session identity immutable after attendance'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER session_identity BEFORE INSERT OR UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION guard_session_identity();
CREATE FUNCTION reject_occurrence_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Canonical occurrence is immutable'; END $$;
CREATE TRIGGER occurrence_identity BEFORE UPDATE ON salat_occurrences FOR EACH ROW EXECUTE FUNCTION reject_occurrence_update();
CREATE TABLE member_devices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid NOT NULL REFERENCES members ON DELETE CASCADE,
 token_hash bytea NOT NULL UNIQUE CHECK(octet_length(token_hash)=32), created_at timestamptz NOT NULL DEFAULT now(),
 last_seen_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, revoked_at timestamptz
);
CREATE TABLE enrolment_tokens (
 token_hash bytea PRIMARY KEY CHECK(octet_length(token_hash)=32), member_id uuid NOT NULL REFERENCES members ON DELETE CASCADE,
 expires_at timestamptz NOT NULL, redeemed_at timestamptz, issued_by uuid NOT NULL
);
CREATE TABLE badge_definitions (code text PRIMARY KEY, label text NOT NULL, rule_version integer NOT NULL DEFAULT 1, active boolean NOT NULL DEFAULT true);
INSERT INTO badge_definitions(code,label) VALUES ('first_step','First Step'),('week_one','Week One'),('seven_day_steady','Seven-Day Steady'),('early_riser','Early Riser'),('night_light','Night Light'),('on_the_path','On the Path'),('active_together','Active Together'),('open_mind','Open Mind'),('month_by_month','Month by Month');
CREATE TABLE member_badges (
 member_id uuid NOT NULL REFERENCES members ON DELETE CASCADE, badge_code text NOT NULL REFERENCES badge_definitions,
 earned_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz, iteration integer NOT NULL DEFAULT 1 CHECK(iteration>0), rule_version integer NOT NULL,
 PRIMARY KEY(member_id,badge_code)
);
CREATE TABLE badge_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid NOT NULL, badge_code text NOT NULL, iteration integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), acknowledged_at timestamptz, cancelled_at timestamptz,
 FOREIGN KEY(member_id,badge_code) REFERENCES member_badges ON DELETE CASCADE, UNIQUE(member_id,badge_code,iteration)
);
CREATE TABLE member_preferences (member_id uuid PRIMARY KEY REFERENCES members ON DELETE CASCADE, celebrations_enabled boolean NOT NULL DEFAULT true);
CREATE TABLE audit_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid, action text NOT NULL, reason_code text, object_ref uuid, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE saff_release.releases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), period text NOT NULL CHECK(period IN ('day','week','month','year','event')),
 start_date date NOT NULL, end_date date NOT NULL CHECK(end_date>start_date), prayer_filter text NOT NULL CHECK(prayer_filter IN ('all','fajr','zuhr','asr','maghrib','isha')),
 as_of timestamptz NOT NULL, definition_version integer NOT NULL, revision integer NOT NULL, approved_at timestamptz NOT NULL
);
CREATE TABLE saff_release.rows (
 release_id uuid NOT NULL REFERENCES saff_release.releases ON DELETE CASCADE, qiadat text NOT NULL REFERENCES qiadats,
 suppressed boolean NOT NULL, eligible integer, participants integer, credits integer, rate numeric(5,2), rank integer,
 PRIMARY KEY(release_id,qiadat),
 CHECK(CASE WHEN suppressed THEN eligible IS NULL AND participants IS NULL AND credits IS NULL AND rate IS NULL AND rank IS NULL
 ELSE eligible IS NOT NULL AND participants IS NOT NULL AND credits IS NOT NULL AND eligible>=participants AND participants>=0 AND credits>=participants AND (rate IS NULL OR rate BETWEEN 0 AND 100) END)
);
-- No policies by default. Supplement with reviewed service roles and restricted RPCs.
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('saff_private','saff_release') LOOP
  EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',r.schemaname,r.tablename);
 END LOOP;
END $$;
REVOKE ALL ON SCHEMA saff_private,saff_release FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA saff_private,saff_release FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA saff_private FROM PUBLIC;
-- Supabase standard browser roles; no default client-level grants.
DO $$ DECLARE role_name text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('REVOKE ALL ON SCHEMA saff_private,saff_release FROM %I',role_name);
   EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA saff_private,saff_release FROM %I',role_name);
   EXECUTE format('REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA saff_private FROM %I',role_name);
  END IF;
 END LOOP;
END $$;
COMMIT;
