# Saff — Product requirements and technical design

**Version 3.1 | 18 November 2026 | North West Regional Tarbiyyat**  
**Tagline:** Stronger together in Salat.  
**Status:** Implementation specification and starter examples; not a deployed application.

This file is the authoritative specification. It supersedes the earlier Tarbiyyat design, especially any named or individual administrator reporting, Amla-specific tracking, member search, or raw-AIMS exports. If a reference screenshot or example conflicts with this file, follow this file. Read [START HERE](README.md) for the file map.

## 1. Product goals and boundaries

Saff encourages congregational Salat through a quick mosque check-in, private personal progress and shared Qiadat-level participation. It supports the Regional Tarbiyyat annual plan: congregational prayer, quarterly joint Sehat-e-Jismani (SEJ) activities, and quarterly Murabbi-led Q&A sessions.

- **Must:** QR check-in with AIMS ID as the only routine member input; automatically resolve Qiadat from the approved roster; record each distinct Salat only once across the region; show personal totals and earned badges to a verified member only; display Qiadat aggregate reports by day/week/month/year; manage sessions and securely sync the roster from Google Sheets.
- **Must:** No names, no individual administrative report, no person lookup or individual leaderboard, no raw-person CSV, no public AIMS IDs, and no ranking of individual worship. Do not import Amla role, email, telephone, birth date or any other member attributes.
- **Should:** Support activities and Q&A as separate session types, nine private badges, optional accessible celebration, shareable leaderboard, aggregate Excel/CSV export, historical comparisons and event-specific aggregate participation.
- **Later:** Additional regions, automated monthly share images, approved additional prayer types, translations and optional installable PWA. No native app, location permissions, automatic WhatsApp broadcasts or payments in MVP.
- A visit is defined as a recorded congregational Salat occurrence, not a physical entrance to the mosque or a measure of religious devotion. Two different prayers on one date are two attendance credits and one distinct prayer day. Non-Salat sessions do not increase the mosque prayer total.

## 2. Region configuration

The initial region is North West. The authoritative list is exactly these 11 Qiadats. Use stable slugs; never match through fuzzy spelling or create new Qiadats from unvalidated sheet values. The roster controls each member's Qiadat; mosque location does not determine their Qiadat.

| Slug | Display label |
| --- | --- |
| blackburn | Blackburn |
| bolton | Bolton |
| liverpool | Liverpool |
| manchester-east | Manchester East |
| manchester-north | Manchester North |
| manchester-south | Manchester South |
| manchester-west | Manchester West |
| north-wales | North Wales |
| northern-ireland | Northern Ireland |
| preston | Preston |
| stockport | Stockport |

Do not add Rochdale. Directory always lists all 11, even when reporting cells are suppressed. Use Europe/London for reporting, including Northern Ireland. Store instants as UTC `timestamptz`; store scheduled local prayer dates as `date`. Khuddam year: 1 November through 31 October; week: Monday–Sunday; calendar month; day: local date. Use half-open intervals `[start,end)` for dates and times and handle DST. Canonical prayers are `fajr`, `zuhr`, `asr`, `maghrib` and `isha`. Friday Jummah is stored as `zuhr` and may be combined with `asr`. A combined congregational time is one check-in and two credits. Never use a generic `other` bucket.

## 3. Architecture and stack

| Layer | Recommended implementation |
| --- | --- |
| Frontend | Next.js App Router, React, TypeScript strict, responsive CSS Modules or Tailwind; server components by default, client components for inputs/animations |
| Backend | Next.js Route Handlers, Zod validation, server-only domain services; Node runtime for crypto, Google API and PostgreSQL |
| Persistence | Supabase-managed PostgreSQL; private schema, migration files, pooled server connection; transactions through `pg` or equivalent; no direct browser queries to member tables |
| Authentication | Supabase Auth (staff, MFA) and server-managed opaque member device sessions after approved enrolment; distinct member and staff authorization |
| Roster | Google Sheets API v4, service account read-only, nightly scheduler plus protected manual sync |
| Hosting | Vercel or equivalent UK/approved region; Supabase region chosen with data controller; HTTPS only; separate preview/staging/prod |
| QR | `qrcode` package for SVG/PNG, signed short-lived event tokens generated server-side |
| Reports | PostgreSQL aggregation -> approved release snapshots -> read-only API; lightweight charts (Recharts optional), CSV and optional XLSX |
| Tests | Vitest, Playwright, integration tests against disposable PostgreSQL or local Supabase; CI lint/typecheck/build/test |

Pin supported versions and lockfile when scaffolding; do not assume exact package versions from this spec. No browser service-role key. No calls to Google Sheets in the check-in request path.

```mermaid
flowchart TD
  sheet[Private Google Sheet: AIMS + Qiadat] --> sync[Scheduled server sync / validation]
  sync --> db[(Private Supabase PostgreSQL)]
  qr[Mosque QR: venue/session] --> web[Mobile Next.js check-in]
  web --> api[Server: verify identity / presence / rate limit]
  api --> tx[Atomic attendance + badge transaction]
  tx --> db
  tx --> me[Private confirmation and personal stats]
  db --> agg[Aggregate release + suppression job]
  agg --> pub[Shareable Qiadat leaderboard]
  agg --> staff[Staff aggregate reports]
  staff --> exp[Aggregate export]
```

## 4. Roles and access control

| Actor | Allowed | Not allowed |
| --- | --- | --- |
| Public visitor | View released Qiadat aggregate reports | Any person records, roster or badges |
| Member (verified device) | Own check-in, own totals/badges/settings, sign out | Another member's data or roster |
| Unverified device | Generic check-in/enrolment instructions; optionally supervised generic record per approved policy | Totals, badges, identity confirmation by ID lookup |
| Local office bearer | Approved aggregates for own Qiadat and public dashboard | Individual data, individual exports, other restricted scopes |
| Regional office bearer | Approved regional aggregates, manage venues/events, request sync, aggregate exports | Member report, names/AIMS list, individual drill-down |
| Event organiser | Open/close assigned sessions, show QR, assisted enrolment under policy, receipt-scoped correction workflow | Search attendance by person, roster browsing, badge history |
| Technical operator | Exceptional audited maintenance under approved role | Routine person-level reporting |

The Google Sheet is an independently restricted administrative membership source. It must not be shared with the general region or exposed in Saff. Staff auth account details are separate operational credentials, not imported member profile attributes. Scope enforcement belongs on server and DB grants, not just hidden UI. Technical access to pseudonymous raw rows is possible for privileged maintainers; treat that access as exceptional and auditable.

## 5. Google Sheets roster and sync

### 5.1 Source structure

Private workbook shared with the service account as Viewer. The membership tab is lowercase `members` and has exactly three columns, in order: `AIMS ID`, `Qiadat`, `Region`. Column A must be formatted Plain text before paste; preserve leading zeroes. `SAFF_REGION` selects the target region (default `North West`); other regions are skipped before Qiadat lookup. Configure example IDs in [config/members.example.csv](config/members.example.csv), directory in [config/qiadats.csv](config/qiadats.csv). The server's seeded Qiadat configuration remains authoritative. Do not add names, emails, phone numbers or Amla roles to the workbook used by the app.

1. Enable Sheets API in organisation-owned Google Cloud project; create dedicated service account; share this one workbook with its email as Viewer. Do not enable broad Drive or domain-wide delegation. OAuth scope `https://www.googleapis.com/auth/spreadsheets.readonly`. Use workload identity where practical, otherwise encrypted secret JSON, never commit it.
2. Store spreadsheet ID and service-account credentials server-side (`GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SPREADSHEET_ID`, `GOOGLE_SHEET_RANGE=members!A1:C`). Fetch the full `members` tab via the values API. Request unformatted values so numeric cells can be rejected; require actual string AIMS IDs; verify the header and reject unexpected populated columns. Values read-only; do not write attendance back. A missing leading zero cannot be recovered reliably: correct at source. Never fall back to the example CSV when the sheet read fails.
3. Trim outer whitespace and normalize only according to official AIMS format; preserve leading zeroes, never parse as number. Provisional MVP validation `^[0-9]{1,32}$` until official format confirmed. Map exact trimmed display labels to stable IDs. Reject unknown Qiadat, missing cells, invalid IDs, duplicate IDs (including identical duplicates), hidden data issues if relevant. Blank rows may be ignored. Never log raw values or upload raw error files; report row number/reason only.
4. Compute versioned `HMAC-SHA256(secret, "saff:aims:v1:" + normalizedAims)` server-side; map to stable internal random UUID. A plain SHA hash is not acceptable for guessable IDs. Raw IDs exist transiently in server memory; never persist to attendance, analytics, URLs or logs. For key rotation retain previous key temporarily, match existing UUIDs via old digest during controlled full sync, write new digest, then retire old key after verification. Document emergency revocation and key backup separately.
5. Stage normalized records, compare with last successful sync, reject empty/partial source, unreasonable row count drops (proposed >10% or >20 rows; approval needed), malformed rows or unknown directory values. Show proposed aggregate changes for authorised approval; do not display IDs. First run requires review. Never deactivate on API failure or validation failure.
6. Obtain advisory transaction lock; apply validated full snapshot atomically. Existing same-Qiadat rows unchanged; new members get stable UUID/active assignment; transfer closes previous effective assignment and starts new one at `effective_at`; absent members close assignment after approved full-snapshot sync; no hard deletion on absence. Store aggregate sync counts/status, version and timestamp. All successful writes rollback if any failure. A sync may not overlap another sync. Use server transaction time for effective assignments unless approved historical effective dates exist; don't invent past memberships.
7. Schedule daily 02:00 UK (timezone-aware scheduler; otherwise explicitly UTC) or protected external cron; retry transient errors with exponential backoff and alert after repeated failures. Provide manual `POST /api/admin/roster/sync` with role + CSRF + rate limit. Cron authenticated by dedicated secret. Track last success and stale flag >48h; continue from last good roster for short outages, escalate/block if >7 days subject to approved policy. Initial load failure means no check-in acceptance. See [examples/roster.ts](examples/roster.ts) for parser and HMAC example; database staging/apply and scheduler are implementation tasks.

## 6. Check-in journey and identity

### 6.1 Session/QR creation

Staff creates event and sessions: venue, type (`salat`, `activity`, `qa`), scheduled start/end, open/close window; Salat requires canonical local date and explicit prayer. The default congregational window is 30 minutes before and 30 minutes after the configured Europe/London time, and each venue slot can change that window. All venues' sessions for the same local date and canonical prayer resolve to one regional occurrence. Do not infer prayer from phone time. A public venue link identifies the mosque and does not mint a presence credential. The organiser opens the session and displays a short-lived signed QR. A cancelled, closed or out-of-window session cannot accept new check-ins.

Generate a QR per venue pointing to `/check-in/v/{venueSlug}`. Permanent poster is a convenient way to reach the active session, not physical-presence proof. For actual presence verification, dynamic organiser display QR `/check-in?t=...` embeds a signed short-lived token (proposed 2 min with small clock skew) with random nonce, venue, session, expiry, version and audience. Shared display token may be used by multiple attendees; it is not single-use globally. A static poster flow must use approved supervised presence attestation or an additional on-site code; no extra typed field in ordinary dynamic QR flow. If multiple sessions are active, use an event-specific QR or explicit organiser selection, not guessed prayer. No raw IDs in QR URLs. QR print must show venue label, short URL, scan instructions and clear contrast; label demo QR as not live. No remote-check-in claim based solely on a shareable QR.

### 6.2 Member input and trust

Routine member UI: current mosque/session and prayer, one AIMS ID field (`inputMode=numeric`, string state, no autocomplete storage of ID), Check in button, inline error and progress. No login password, no name, no Qiadat dropdown. Identity verification is separate one-time enrolment: prefer approved organisational identity assertion if available; otherwise organiser verifies identity via existing approved means in person, issues short-lived single-use enrolment token bound to member/device, then member claims a revocable session. Never use publicly known AIMS alone as proof. No invented OTP to uncollected email/phone. Do not store identity evidence or copy names. Provide recovery/re-enrolment and revoke a lost device. Proposed device lifetime 90 days absolute/30 days inactivity; final policy approval required. Session token random 256-bit; store hash only; `__Host-saff-member` secure HttpOnly SameSite=Lax Path=/ cookie, rotate on enrolment and revoke on logout. Protect mutations with Origin/CSRF controls. Session cookie must match submitted AIMS after HMAC lookup; otherwise do not accept or display others' data and return generic instructions. Shared devices should use sign out, no persistence in localStorage.

**Default pilot policy:** require verified device or supervised organiser-assisted verification to accept a credit. Optionally allow an approved staffed generic-only unverified check-in; it must not expose whether ID exists, duplicate status, counts, Qiadat, badges or streaks, and presence/identity handling needs approval. For generic flows, valid/invalid/duplicate responses share HTTP/body shape and broadly similar timing; do not claim an invalid ID was recorded. Use generic `submitted` / “Submission received. Verify your device to see personal progress.” No personal stats until verified. Never allow unverified requests to trigger badge popups.

### 6.3 Successful check-in

1. Scan QR; server validates venue and resolves open session. Submit AIMS ID and session/presence token over HTTPS POST body. Request is rate-limited per IP/device/hashed ID/session (example initial limits: 10 attempts/min/device, 30/min/IP with allowance for shared mosque Wi-Fi; adjust after pilot). Do not log bodies or secret tokens.
2. Validate token/window, active membership at session time and verified member identity. Recheck session and membership in DB transaction. Derive historical Qiadat server-side. Acquire per-member transaction lock to serialize badge evaluations, acquire session row lock to prevent concurrent closure. Derive canonical occurrence from session in DB, not client. Insert attendance; conflict returns existing credit with no update. See [db/schema.sql](db/schema.sql) and [db/transaction.md](db/transaction.md).
3. Only newly inserted verified present credit runs badge evaluation and creates unique award notifications; all in same transaction. On rollback no credit or badge returned. Aggregates calculated from committed rows; publish after privacy checks. Do not increment standalone counters per request.
4. On verified success show “Check-in successful”, session and own totals: recorded Salat this Khuddam year, Fajr/Isha breakdown, this week/month, optional lifetime under retention policy, badges earned and current streak if desired. Read counts after insert in transaction or committed query. Persist no raw personal summary in browser storage. On duplicate show “Already checked in for this Salat” and unchanged totals; no pop-up. Never infer badge from frontend.
5. Allow continue to `/me/badges` or dismiss. A separate own-progress screen is optional; it always uses verified session, no member selector. If connection lost, retry safely; no offline optimistic attendance. If session closed, request assistance rather than silently attributing to next prayer.

## 7. Screens and visual design

Reference [docs/solution-brief-v3.pdf](docs/solution-brief-v3.pdf), [previews/badges.png](previews/badges.png), [previews/badge-animation.gif](previews/badge-animation.gif). These are concept visuals with fictional data, not final production screenshots. Adopt Saff name/tagline. Suggested design tokens: dark green `#103D35`, teal `#168578`, gold `#E8C47F`, background `#F6F8F6`, ink `#172B25`; ensure WCAG AA contrast (gold accent not small text on white). Rounded 12–20px cards, simple typography, spacious mobile layout. Use `next/image` for badge art if compatible with modal sizing; original PNGs included. Don’t turn personal worship into competition; neutral positive copy, no shame/loss alerts.

| Route | Content |
| --- | --- |
| `/` | Brand, scan guidance, public leaderboard link; no roster access |
| `/check-in/v/[venue]`, `/check-in` | Active session, AIMS-only routine form, generic errors, enrolment route if needed |
| `/me` | Own totals by year/week/month, Fajr/Isha, badges; verified device only; no name displayed |
| `/me/badges` | Own badge collection, earned date/status, optional progress, no other member browsing |
| `/me/settings` | Celebrations toggle, device revoke/sign-out, privacy notice |
| `/leaderboard` | Public released Qiadat ranking, filters, aggregate counts, methodology, last update |
| `/admin` | Regional or local scoped aggregate reporting; no member tab or drill-down |
| `/admin/events`, `/admin/venues` | Create/open/close sessions, generate QR / print poster, aggregate attendance |
| `/admin/roster` | Last sync, aggregate changes, row-count/issues, run/approve sync; no AIMS list |

Calendar filter navigation previous/next, year selector, day/week/month/year segmented control, prayer filter All/Fajr/Zuhr/Asr/Maghrib/Isha. Previous and next use the period boundary, so 31 January moves to December or February rather than skipping a month. Explicit date range header. On mobile show cards with rank, Qiadat, safe metrics; desktop table with sorting. Public and admin displays share suppression rules; regional/local scope checks enforced before response. Qiadat directory always visible, suppressed rows show “Not published” not 0. A period with no exact approved release shows “Not published yet” and does not fall back to another period or prayer. No autocomplete, clickable individual counts, named chart or person profile. Loading skeleton, empty, stale, error and offline states. Accessible labels, focus management, keyboard controls, minimum 44px touch targets, 320px responsive width, reduced motion, no automatic audio. Avoid third-party analytics on private routes.

## 8. Badge system and animation

Exactly nine original Option A PNG assets are in `public/badges/`; each is a 512×512 illustration. Use stable keys and catalogue from [components/badgeCatalog.ts](components/badgeCatalog.ts). Achievements are optional private encouragement, not public points. Default awards lifetime within retained valid data, not reset annually; personal attendance year count resets by filter only. A correction may revoke an incorrectly earned badge. No penalties for missing a day.

| Key / PNG | Display | Rule (verified, present records only) |
| --- | --- | --- |
| first_step | First Step | First distinct Salat occurrence |
| week_one | Week One | 3 distinct prayer dates within any inclusive 7-day window |
| seven_day_steady | Seven-Day Steady | 7 consecutive distinct prayer dates |
| early_riser | Early Riser | 5 distinct Fajr occurrences |
| night_light | Night Light | 5 distinct Isha occurrences |
| on_the_path | On the Path | 10 distinct Salat occurrences |
| active_together | Active Together | Activity + separately verified Salat in same SEJ event |
| open_mind | Open Mind | 2 distinct Q&A sessions |
| month_by_month | Month by Month | Salat in 3 distinct local calendar months |

Compare date-only values, not elapsed 24-hour periods, for DST-safe streaks. Use `week_one` sliding window with date delta <=6 (not calendar week). Two prayers on same day = one streak day. Rule examples in [examples/badge-rules.ts](examples/badge-rules.ts). Server upserts one award per member+badge; create one notification per award iteration in same transaction; lock per-member to serialize distinct concurrent prayer credits. Duplicate scan creates no awards/notifications. On correction recompute from valid rows, revoke no-longer-qualified award, discard stale notifications, allow re-earn with new iteration. Badge definitions versioned; don't silently change earned criteria without migration decision. Pending notifications accessible only to owner; retry/reload can show via an explicit private badge inbox; not on duplicate check-in. Acknowledge idempotently, client dedupes notification IDs; true exactly-once visual delivery across devices cannot be guaranteed (use claim/ack semantics if needed).

**Animation:** import `BadgeUnlockQueue` from [components/BadgeUnlockModal.tsx](components/BadgeUnlockModal.tsx) and [components/BadgeUnlockModal.module.css](components/BadgeUnlockModal.module.css). Use original `public/badges/*.png` paths. Modal darkened backdrop, golden halo, spring scale-in and settle, one small confetti burst, title fade, Continue/Done. Queue multiple badges; dismiss on Escape; preferences and `prefers-reduced-motion` respected; no audio, flashing or punishment. Pop up only if response verified, `status=checked_in`, server has returned new badge keys and preferences enabled. [components/CheckinIntegration.example.tsx](components/CheckinIntegration.example.tsx) demonstrates AIMS input, private summary and popup guard. `demo/index.html` is standalone animated preview, not connected to backend; open in browser. Existing animation has single-focusable-element trap; if adding controls use tested accessible dialog primitive; verify mobile/SR. GIF only for design preview, CSS is production animation starting point.

## 9. Data model, integrity and transactions

See [db/schema.sql](db/schema.sql) for a fresh-install reference schema and seeds; [db/transaction.md](db/transaction.md) for exact transaction contract. Do not apply earlier name-bearing schema. Private schema `saff_private`; `saff_release` contains approved publication rows only. Deny client roles on private schema, enable RLS deny-by-default; grant narrow backend roles via migrations. Staff application role never gets raw member/attendance read. Backend member service must enforce session ownership for own reads. Separate DB roles for sync, attendance, aggregate builder, public reader and staff management where practical; do not use owner/service role for ordinary read endpoints. Secrets held outside DB where possible.

| Table | Purpose / important keys |
| --- | --- |
| qiadats | Seeded stable slug and name |
| members | Random UUID and current keyed digest/version; no raw AIMS or names |
| memberships | Effective-dated Qiadat assignments, nonoverlapping per member; inactive if no open row |
| roster_sync_runs | Timestamp/source fingerprint, counts/status only |
| venues | Stable slug, label, active flag |
| events | Kind (`prayer`, `sej`, `tarbiyyat`), title, venue; no member metadata |
| salat_occurrences | Unique local date + prayer across region |
| sessions | Event, type, venue via event, scheduled time/window, status, occurrence FK mandatory for Salat |
| attendance | Member FK, historical Qiadat FK, session FK, canonical occurrence, present/void, timestamp, opaque receipt, all-status dedup keys |
| member_devices | Hashed session token, member FK, expiry/revoked; no raw token |
| enrolment_tokens | Hash, member, expiry, redeemed instant, no evidence copies |
| badge_definitions / member_badges / badge_notifications | Stable rule keys; member-private awards + iteration + notification uniqueness |
| member_preferences | Optional celebration toggle |
| audit_events | Structured operational actions, no AIMS, no arbitrary payload; restricted technical access |
| releases | Versioned aggregate publication rows by Qiadat, period/filter, safe suppressed flags |

**Hard guarantee:** unique `(member_id, session_id)` for all attendance statuses and partial unique `(member_id, salat_occurrence_id) WHERE salat_occurrence_id IS NOT NULL` for all statuses. Trigger derives canonical occurrence from session (including non-Salat NULL), foreign keys, non-Salat occurrence absence, immutable session identity once attendance exists. Canonical prayer occurrence immutable. Store Qiadat snapshot at attendance time, never rewrite prior rows after transfer. `INSERT ... ON CONFLICT DO NOTHING RETURNING id`; resolve conflict in same transaction, do not change first timestamp or venue. Same Isha across two mosques same date => one; same Fajr plus Isha => two; same Isha tomorrow => new; voided original reserves key. For corrections use original random receipt with controlled authorised process, no member search or individual reporting; reactivation updates original row, audit reason code and actor. Routine staff cannot fetch raw row history. Aggregate/badge reconciliation and publication revision required. For privacy deletion, follow approved retention policy; do not claim deletion while raw backups remain.

## 10. Reporting and leaderboard

### 10.1 Metrics

- `eligible` = distinct members whose Qiadat assignment overlaps selected period up to data cutoff (snapshot from effective-dated assignments). For an event view use eligible at event start. Do not count all current roster as historical denominator.
- `participants` = distinct eligible members with >=1 present qualifying attendance attributed to Qiadat in period. Deduplicate across period and venues, not sum daily participants. `credits` = count distinct verified prayer occurrences per member (canonical dedup) in period. Non-Salat attendance totals distinct member/session only if separate report mode; never mix with prayer total. `rate = 100 * participants / eligible`, zero eligible -> not applicable. Rank on participation % (unrounded ratio), ties share rank (competition rank 1,1,3; stable alphabetical display tie), secondary display total credits not tie-break. Raw total optional sort, only released figures.
- Historical Qiadat attribution is at session scheduled time. A transfer can contribute to two Qiadats across a period if eligible in each and attended during each assignment. Regional distinct participants deduplicated directly (not summed Qiadat counts); only publish if suppression-safe. Period snapshots store roster cutoff, definition version, generation time; never fabricate pre-import history. Check denominator consistency and flag >100% rather than clamp. Include reporting date ranges for day/week/month/year; allow only approved fixed calendar windows, not arbitrary ranges in shared reports.

### 10.2 Privacy release

Religious membership and attendance are special-category/pseudonymous personal data. Aggregate rows can still reveal individuals in small cohorts. Proposed conservative pilot: fixed scheduled releases (daily after session day closes, weekly/monthly/yearly on schedule), allow minimum cohort size 10 and minimum participant/nonparticipant counts 5 for released participation/eligible/rate/credit cells; final thresholds and complementary suppression policy require approval. Do not publish a small zero or exact 100% when it reveals participation of all identifiable members. For prayer filters, credits and participant counts use safe cell review including potential differencing between All/Fajr/Isha and adjacent day/week/month/year releases, corrections, rank, other scopes and exports. Suppress additional rows/totals where needed; if no robust inference review, disable risky filters or delay/group release instead of showing raw/live values. Do not expose suppressed values in JSON, downloadable files, chart data, tooltips or rank. Never display suppressed ranks. Prefer coarse round/band reporting if approval requires. A threshold alone does not guarantee anonymity. Same approved release data for staff/public, exports; local scoped filtering does not bypass policy. Use revision-controlled immutable releases; do not allow high-frequency recomputation/differencing. Personal totals immediate after check-in; public dashboard is latest approved snapshot, not raw real-time counts. Label “Updated [timestamp]”.

**Example:** hypothetical Qiadat A 32 of 45 = 71.1%, Qiadat B 39 of 68 = 57.4%; A ranks first despite fewer attendees, assuming publication approved. Show all 11 directory labels; report fields null for suppressed entries. CSV/XLSX export rows only from released snapshot with period/prayer, metric definitions, timestamp, no hidden source sheet. Never export person IDs. Spreadsheet injection escape strings where necessary.

## 11. API contracts

JSON, same-origin HTTPS, validate with Zod, reject unknown fields on write, generic error bodies, correlation IDs unrelated to AIMS. `Cache-Control: private, no-store` for check-in, enrolment, personal/staff, sync. Public aggregate release only can cache briefly by release ID after review; never share private responses. Use `POST` for state-changing requests with Origin/CSRF validation. Member endpoints derive ID from verified device, not supplied person selector.

| Method / path | Auth / behavior |
| --- | --- |
| GET `/api/check-in/context?venue=...` | public minimal open-session metadata only; token resolution may use separate POST; no roster |
| POST `/api/check-in` | member/presence controls; body `{aimsId, sessionId, presenceToken}`; no client Qiadat |
| POST `/api/me/enrol` | single-use organiser/identity proof; creates device session; no raw member data returned |
| GET `/api/me/progress` | owner only; counts, date range, badges; no query person |
| GET `/api/me/badges` | owner only; own award list |
| POST `/api/me/badge-notifications/[id]/ack` | owner only; idempotent |
| PATCH `/api/me/settings` | owner only; celebration flag |
| POST `/api/me/logout` | revoke current token, clear cookie |
| GET `/api/leaderboard?period=week&anchor=2026-11-16&prayer=all` | safe released rows; fixed canonical period normalization; invalid filters 400 |
| GET `/api/admin/reports` / `/api/admin/reports/export` | staff scoped, use same released data, aggregate only |
| POST `/api/admin/events`, `/api/admin/sessions/[id]/open` / `close` | authorised staff, scope, audit |
| POST `/api/admin/sessions/[id]/qr` | organiser scope, generate signed token/QR |
| POST `/api/admin/enrolment` | authorised organiser, approved identity check, rate-limited token issuance, no member lookup response |
| POST `/api/admin/corrections` | receipt + reason code, authorised exceptional action; generic acknowledgement; audit |
| POST `/api/admin/roster/sync` | regional sync permission, validated source, aggregate status |
| POST `/api/jobs/roster-sync`, `/api/jobs/release` | scheduler-only secret/service identity, lock/idempotent |

Verified check-in sample (fictional):

```json
{"status":"checked_in","verified":true,"progress":{"year":24,"fajr":9,"isha":15,"week":4,"month":12,"badgeCount":3},"newBadges":["week_one"],"celebrationsEnabled":true}
```

Badge key above is illustrative; compute it from actual verified attendance. Example duplicate: `{"status":"already_recorded","verified":true,"progress":{"year":24,"fajr":9,"isha":15,"week":4,"month":12,"badgeCount":3},"newBadges":[],"celebrationsEnabled":true}`. Voided status for verified self is `voided_contact_organiser`, no new award. Generic unverified: `{"status":"submitted","verified":false}`. Verified progress data is optional for voided/error only. For default verification-required flow unverified gets `{"status":"verification_required","verified":false}` regardless of AIMS lookup, with no existence leak. Reject missing/expired token generic 400/409, anonymous owned-read 401, unauthorized staff 403, rate limit 429 (Retry-After), unexpected 500 generic; no stack or DB detail. Return 200 for accepted duplicate. Use private no-store even on errors. No person ID, digest or raw AIMS in public or own-progress payload. Optional receipt must be opaque random and shown only current verified user, not published; avoid receipts in URL.

Leaderboard release row example: `{"qiadat":"blackburn","label":"Blackburn","eligible":45,"participants":32,"credits":95,"rate":71.1,"rank":1,"suppressed":false}`; suppressed row same label with all measures and rank null, `suppressed:true`. Response metadata includes period, start/end exclusive, prayer, releaseVersion, asOf, definitionVersion. No raw membership arrays.

## 12. Privacy and security requirements

Before production, controller approval for purpose, lawful basis and Article 9 condition, privacy notice, DPIA assessment, retention, vendor agreements and transfer safeguards. HMAC is pseudonymisation, not anonymisation. Avoid names, role flags and unnecessary personal fields. Participation voluntary per approved policy; provide non-digital alternative under same rules. Never judge individual spiritual practice. Document rights handling securely; only approved privacy administrators perform member data requests (not dashboard feature). Set retention policy before launch; proposed keep detailed event history for current Khuddam year plus one prior year subject to approval, expire sessions, purge ended enrolments, minimize raw operational logs, retain safe aggregate history only. Badge lifetime behavior constrained by retained data; agree whether to retain approved badge award facts after detail expiry and how correction works. Implement deletion/withdrawal and backups lifecycle; no silent data reuse. Staff MFA, secure cookie sessions, CSP, HSTS, frame denial, input validation, parameterized queries, XSS/CSRF protections, same-origin API, secret rotation, minimal logs, no session replay tools. Rate-limit invalid IDs, token sharing, login/enrolment, export and cron. Generic messages and similar responses prevent roster enumeration; do not reveal Qiadat/validity from bare AIMS. Pen-test ownership, endpoint direct access, report inference, concurrency, tokens, RLS/grants. QR does not prove physical presence; dynamic token short-lived plus supervision is recommended. Approve identity workflow before real deployment.

## 13. Operations and deployment

- Create private repository and Next.js project with `src/app`; copy packaged components and assets as mapped in README. Keep examples out of production bundle unless adapted. Use `server-only` on secret modules; fail fast secret validation. Config template [config/.env.example](config/.env.example). Use distinct service accounts/secrets and synthetic data for dev/staging. No production roster in Git, tickets, screenshots, logs or AI input.
- Use migration review, disposable local/staging database, least privilege DB roles + RLS, no public exposure of `saff_private` via PostgREST. Apply directory seed, schema, functions and separate role grants reviewed for exact environment. Run test matrix before promotion. Vercel runtime Node, connection pool/transaction mode compatible with driver; set timeouts and avoid long transactions.
- CI typecheck/lint, unit/integration/Playwright tests; dependency secret scan + security review. Deployment approval on production migrations; versioned backup and tested restore, rollback plan for app and forward-only DB fix. Feature flags for check-in, badges, release, export; emergency stop for suspected leak/fraud.
- Health monitoring: availability and latency, sync age/failure, aggregate job failure, check-in success/duplicate counts (aggregate only), invalid attempts, DB conflicts, badge evaluator errors, session expiry; no identifiers in logs. Target p95 check-in <2s on normal load excluding enrolment; test >=50 simultaneous submissions including one repeated member. Aim 99.5% during active event windows as pilot target, not guaranteed SLA. Retry safe 5xx/network; no offline claims. Daily encrypted backups per approved provider settings, restore drill; alert owner if failed sync or failed release. Keep release dashboard stale banner instead of raw fallback.

## 14. Delivery plan and acceptance criteria

| Phase | Deliverables / exit |
| --- | --- |
| 0 — approvals | Confirm AIMS format, roster owner, controller policy, verification workflow, retention, release thresholds, mosque logistics; synthetic prototype approved |
| 1 — foundation | Next.js project, DB migrations, 11 Qiadats, staff auth, read-only sync, member enrolment, venue/session admin; no names/raw ID persistent |
| 2 — check-in | QR poster and dynamic token, one-field form, verified personal total, atomic duplicate prevention, error handling, receipt correction; concurrency tests green |
| 3 — badges | Server rule evaluator, transactional awards/notifications, all 9 icons, CSS unlock queue and reduced motion, own progress privacy |
| 4 — reporting | Safe release pipeline, Qiadat leaderboard day/week/month/year, filter policy, CSV/XLSX export, scoped admin and local view; inference tests pass |
| 5 — pilot/release | Pilot one mosque/Qiadat, load + security review, go/no-go approval then region rollout, support/runbook |

Proposed effort 2–4 development weeks for experienced developer, depending on verification, release policy, tests and approvals; not a committed delivery date. See [tests/acceptance.md](tests/acceptance.md) for test scenarios. Do not launch with real data until all must-have, privacy and identity gates pass. Existing components and SQL are starter examples, not a complete application or validated deployment.

## 15. Open decisions requiring owner approval

- Official AIMS string format and source owner; handling transferred/inactive members, eligibility changes and sync removal approval.
- Approved one-time identity verification, device lifetime/recovery, static QR supervision and dynamic QR availability; default verification-required policy.
- Minimum publication thresholds, complementary suppression, fixed-release cadence, allowed prayer/event filters, rank eligibility and aggregate export policy. Privacy is more important than live leaderboard.
- Retention/deletion and badge historical retention; governance, access owner, vendor region and deployment budget.
- Whether to extend to all five prayers or only Fajr/Isha; no names or Amla tracking unless separately approved and design changed.
- Branding/domain/trademark checks, final UI wording, pilot mosque venue names and actual schedule.

## 16. Technical references

- [Google Sheets API scopes](https://developers.google.com/workspace/sheets/api/scopes) and [read cell values](https://developers.google.com/workspace/sheets/api/guides/values)
- [PostgreSQL INSERT / ON CONFLICT](https://www.postgresql.org/docs/current/sql-insert.html), [row-level security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- [Next.js cookies](https://nextjs.org/docs/app/api-reference/functions/cookies), [Supabase server-side Auth](https://supabase.com/docs/guides/auth/server-side/creating-a-client?framework=nextjs)
- [ICO special category data guidance](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/special-category-data/)

See the local [README](README.md) for implementation files and source-of-truth precedence. No live credentials, actual membership IDs or production data are bundled.
