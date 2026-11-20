-- Staff role map for Supabase Auth, plus safe sync diagnostics (row numbers only).
BEGIN;
SET LOCAL search_path = saff_private, public, extensions;

CREATE TABLE staff_roles (
  user_id uuid PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('regional', 'operator', 'local', 'organiser')),
  qiadat_scope text REFERENCES qiadats,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE roster_sync_runs
  ADD COLUMN error_notes jsonb;

ALTER TABLE staff_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE staff_roles FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
