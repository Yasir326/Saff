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

## Deployment

Production runs on Vercel with `SAFF_DATA_MODE=postgres` and `APP_BASE_URL` set to the https address. Use a separate Supabase project and `DATABASE_URL` from development. Copy the variables in `config/.env.example`. PostgreSQL connections verify the server certificate against `supabase/certs/prod-ca-2021.crt`. Set `DATABASE_SSL_CA_BASE64` only when a host needs an additional certificate.

- The permanent North West QR code is `APP_BASE_URL/check-in`. It has no expiry and does not change when a mosque is added. Administrators download PNG, SVG, and an A4 poster from `/admin/qr`. For a phone on the same Wi-Fi, `node scripts/regional-qr.mjs http://192.168.x.y:3000` writes a local test code. A localhost code only works on the computer running the app.
- `/check-in` is public. Do not put Vercel Deployment Protection in front of it. The member chooses an active, verified mosque, or asks for the nearest one. That choice is remembered on the device and can be changed. It does not change the member's Qiadat. Prayer times come from that mosque's timetable, and only inside its check-in window. Attendance is self-reported. The five candidate mosques stay hidden until a regional administrator verifies them.
- `SAFF_ENABLE_DEV_VENUE=true` is refused in production. A private home venue is created through the local admin form and is never written into the seed.
- Venue sessions and presence tokens remain for a later verification method. They are not required by the permanent QR code.
- Administrators sign in with Supabase email and password. Turn off public sign-ups in the Supabase Auth settings. A row in `saff_private.staff_roles` is required. MFA is mandatory before the dashboard opens. Password reset is sent from the sign-in page.
- Regional and operator roles see every Qiadat. A local role sees only `qiadat_scope`. Reports and Excel/CSV downloads are aggregates. They never include names, AIMS IDs, or a person's attendance. Downloads are audited.
- Vercel cron calls `GET /api/jobs/roster-sync` daily at 02:15 UTC and `GET /api/jobs/release` at 02:45 UTC. Both require `Authorization: Bearer $CRON_SECRET`. The roster job still holds a first import or a suspicious drop for review.
- `/dev/check-in`, `/check-in/preview`, and `/api/dev/*` are unavailable in production. Synthetic mode is rejected in production.

This repository is prepared for that deployment. Creating the production database, Auth users, and DNS remains an owner step. Do not point production at the development database.
