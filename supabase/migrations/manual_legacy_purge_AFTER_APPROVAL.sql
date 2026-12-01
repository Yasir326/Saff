-- REFERENCE ONLY -- DO NOT RUN OR PLACE IN AUTOMATIC MIGRATION PATH.
-- Requires written approval, verified database inventory, backups/retention review,
-- new app code deployed and old roster-sync jobs disabled. Run only in a
-- reviewed maintenance window after rehearsing on a production clone.
-- These statements are deliberately NOT wrapped as an auto-executing migration.

-- 1) Preflight inventory (safe SELECTs). Inspect ALL expected results.
SELECT registration_source, COUNT(*)
  FROM saff_private.members GROUP BY registration_source;
SELECT COUNT(*) AS old_aims_profiles
  FROM saff_private.members WHERE aims_digest IS NOT NULL;
SELECT COUNT(*) AS old_aims_attendance
  FROM saff_private.attendance a
  JOIN saff_private.members m ON m.id = a.member_id
 WHERE m.registration_source = 'legacy_aims';
SELECT COUNT(*) AS roster_stages FROM saff_private.roster_sync_stage;
SELECT COUNT(*) AS roster_runs FROM saff_private.roster_sync_runs;
SELECT COUNT(*) AS approved_releases FROM saff_release.releases;

-- 2) After explicit approval, perform these in a reviewed transaction:
-- BEGIN;
-- DELETE FROM saff_private.members
--   WHERE registration_source = 'legacy_aims';
--   -- Cascades to memberships, attendance, badges, devices, tokens, preferences.
--   -- Inspect audit_events, logs, reporting snapshots, and backups separately.
-- DROP TABLE saff_private.roster_sync_stage;
-- DROP TABLE saff_private.roster_sync_runs;
-- DROP TABLE saff_private.enrolment_tokens; -- ONLY after retiring its API.
-- ALTER TABLE saff_private.members DROP COLUMN aims_digest, DROP COLUMN key_version;
-- COMMIT;

-- 3) Prior approved releases may include old population counts. Apply the
--    agreed retention/deletion policy; old data is NOT removed by FK cascade.
-- 4) Delete AIMS/Google env secrets and unused code after app rollout.
-- 5) Run verification queries and document backup/restore retention.
