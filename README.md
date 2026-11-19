# Saff

**Stronger together in Salat.**  
North West Regional Tarbiyyat congregational check-in — AIMS-only, privacy-first, Qiadat aggregates only.

Authoritative product spec: [`requirements.md`](requirements.md)  
Starter pack / reference assets: [`saff_develoer_pack/`](saff_develoer_pack/)

## Status

This repository implements Phases 1–4 of the delivery plan as a **local development application**:

- Next.js App Router (TypeScript)
- In-memory store with synthetic roster (no raw AIMS persisted)
- Check-in, device enrolment, badges, admin sessions/QR, roster sync review, released leaderboard + CSV export
- PostgreSQL reference schema at [`db/schema.sql`](db/schema.sql) for staging/production wiring

It is **not** production-ready. Open decisions in §15 of the requirements (identity workflow, release thresholds, Supabase Auth MFA, Google Sheets credentials, DPIA) still need owner approval.

## Quick start

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

| Flow | How |
| --- | --- |
| Check-in | `/check-in/v/demo-mosque` (demo venue, open Isha session) |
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
