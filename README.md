# Saff

**Stronger together in Salat.**  
North West Regional Tarbiyyat congregational check-in — AIMS-only, privacy-first, Qiadat aggregates only.

Authoritative product spec: [`requirements.md`](requirements.md)  
Starter pack / reference assets: [`saff_develoer_pack/`](saff_develoer_pack/)

## Status

This repository is a local synthetic application moving onto PostgreSQL. It is **not** production-ready.

- Next.js App Router (TypeScript), five-prayer timetable, badge artwork and private progress
- `SAFF_DATA_MODE=synthetic` (the local default) uses the in-memory store and `config/members.example.csv`
- `SAFF_DATA_MODE=postgres` requires real secrets and refuses the memory store. Application repositories for that mode are not connected yet, so postgres mode fails closed instead of serving demo data
- Membership import is review-then-apply. The scheduled job does not auto-apply a first import or a suspicious drop
- A public venue page shows the timetable. Check-in requires the organiser's short-lived session QR
- Leaderboards return only an approved release for the exact period and prayer

Do not import a real roster or apply migrations to the linked Supabase project until the owner approves that step. Open decisions in §15 (identity workflow, release thresholds, Supabase Auth MFA, DPIA) still need owner approval.

## Quick start

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

| Flow | How |
| --- | --- |
| Check-in | Open a session in admin, then scan its QR. `/check-in/v/demo-mosque` shows the time only |
| Staff admin | `/admin` → token `saff-dev-staff` |
| Enrol a device | Admin → Events → Assisted enrolment with synthetic AIMS e.g. `000001` → claim at `/me/enrol` |
| Leaderboard | `/leaderboard` (seeded released snapshot + suppression) |

Synthetic AIMS IDs live only in `config/members.example.csv` for local sync demos. Never commit real membership data.

## Scripts

- `npm run dev` — development server
- `npm run build` / `npm start` — production build
- `npm test` — Vitest unit tests (qiadats, roster, badges, periods)
- `npm run typecheck` — TypeScript

## Architecture notes

- Member sessions use HttpOnly cookies (`saff-member` locally; `__Host-saff-member` in production)
- AIMS IDs are HMAC-SHA256 digested server-side; digests never leave the server response payloads
- Default check-in policy requires a verified device (`verification_required` otherwise)
- Public/admin reports use the same released snapshot + suppression rules
- Cron stubs: `POST /api/jobs/roster-sync` and `POST /api/jobs/release` with `Authorization: Bearer $CRON_SECRET`

## Production follow-ups

1. Apply `db/schema.sql` on disposable Supabase/Postgres and replace the in-memory store with `pg` transactions per `db/transaction.md`
2. Wire Google Sheets read-only sync + Supabase Auth (staff MFA)
3. Run the acceptance matrix in `saff_develoer_pack/tests/acceptance.md`
4. Complete privacy / DPIA gates before any real roster
