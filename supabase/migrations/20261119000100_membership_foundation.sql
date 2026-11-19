-- Saff migration 001: private membership foundation (fresh database only).
-- Run once in a disposable/development project first. No member records are seeded.
-- Save as supabase/migrations/20261119000100_membership_foundation.sql in the app repository.
BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SCHEMA saff_private;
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
CREATE INDEX membership_qiadat ON memberships(qiadat,effective_from,effective_to);
ALTER TABLE qiadats ENABLE ROW LEVEL SECURITY;
ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE roster_sync_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SCHEMA saff_private FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA saff_private FROM PUBLIC, anon, authenticated, service_role;
-- No client policies or runtime grants yet. Add dedicated least-privilege sync
-- role or reviewed RPCs in the next migration, not blanket access.
COMMIT;