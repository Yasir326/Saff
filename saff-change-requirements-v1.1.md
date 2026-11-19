# Saff — implementation change requirements

**Version:** 1.1 · 19 November 2026  
**Repository:** [Yasir326/Saff](https://github.com/Yasir326/Saff) · `main`  
**Reviewed revision:** [`6bf0d9d8782e00bd51cc4d310028cae2aca41341`](https://github.com/Yasir326/Saff/tree/6bf0d9d8782e00bd51cc4d310028cae2aca41341)  
**Audience:** Developer / coding agent  
**Status:** Required changes to existing prototype; not an implementation or production sign-off.

## 1. Purpose and scope

Convert the existing Saff application from a synthetic, in-memory prototype into a secure, persistent congregational Salat check-in platform. Reuse the existing Next.js UI, prayer detection logic, custom badge artwork and animations. Do not rebuild the application or introduce individual attendance reports.

Read this document alongside the root `requirements.md`, `AGENTS.md`, `README.md`, `db/schema.sql`, `db/transaction.md` and the reference assets in `saff_develoer_pack/`. The root requirements remain the product baseline except where this document explicitly updates the Google Sheets structure, five-prayer scheduling, combined prayer handling, and implementation details. Update the root specification to remove conflicting historical assumptions. The older reference pack is not authoritative over these changes.

The owner has already created a Google service account with Viewer access to a private membership sheet and a Supabase project, and has been configuring local environment variables. Actual credentials, migration status and connection success have not been independently verified. Use synthetic data until all production privacy and security gates pass.

### Non-negotiable product rules

- Google Sheets is the master membership source; Supabase PostgreSQL is the persistent system of record for application data.
- Routine check-in requires only an AIMS ID as typed input, following one-time identity verification. No names, phone numbers, emails or Amla roles imported from the membership roster.
- No administrative or public individual attendance reports, member directory, individual leaderboard or raw-member exports. Personal totals and badges are restricted to the verified owner. Staff authentication records are separate from member records.
- All five prayers, current combined Zuhr/Asr and Friday Jummah/Asr must work. Duplicate credits for the same member, London prayer date and canonical prayer are prohibited across mosques.
- Public and staff reporting is limited to approved Qiadat-level aggregates, by day/week/month/Khuddam year; privacy takes precedence over live publication.
- Preserve the nine original badge PNGs, animation components and reduced-motion behavior.

## 2. Prioritised change register

P0 = block real roster import or real-data operation; P1 = block pilot of affected features; P2 = complete annual-programme functionality before regional rollout (unless explicitly deferred by owner). All are requirements unless marked proposed or deferred.

| ID | Priority | Finding at reviewed revision | Required outcome |
|---|---|---|---|
| DB-01 | P0 | `src/lib/store/memory.ts` is the application store, including seeded data | Persistent PostgreSQL repositories; production fails closed |
| DB-02 | P0 | Membership SQL outside migration directory; full reference schema overlaps | Version-controlled incremental migrations, restricted DB roles |
| SYNC-01 | P0 | `src/lib/services/roster-sync.ts` defaults to example CSV; `src/lib/roster.ts` expects 2 columns | Read actual 3-column Google Sheet server-side and filter region |
| SYNC-02 | P0 | Last-run drop guard and apply without bound reviewed snapshot | Atomic, versioned, reviewed sync; never deactivate on failure |
| AUTH-01 | P0 | `src/lib/services/auth.ts` trusts unsigned Base64 staff cookie | Supabase Auth, verified staff roles, MFA and scoped authorisation |
| SEC-01 | P0 | Predictable AIMS/presence secrets in `src/lib/config.ts`; demo routes/seed | Required production secrets, isolation, no dev bypass |
| AUTH-02 | P0 | Member enrolment is a prototype; no durable ownership checks | Approved one-time identity proof, revocable private device session |
| QR-01 | P1 | `venueCheckInView` issues token on public URL; session token not bound by check-in | Approved proof-of-presence policy and correct session-aware validation |
| SALAT-01 | P1 | Timetable logic exists; auto-created sessions use fixed 30-minute windows | Persist/version schedules, honour configured windows and closure |
| SALAT-02 | P1 | In-process lock and array insertion; no atomic DB check-in | Database-enforced unique credits, atomic combined check-in and awards |
| REP-01 | P1 | `getLeaderboard` ignores requested anchor and uses fallback releases | Exact approved period/prayer lookup, safe empty state |
| REP-02 | P1 | Small-cell checks alone; raw per-session totals in admin events | Cross-release disclosure controls and Qiadat-only reporting |
| BADGE-01 | P1 | Existing badge evaluation/animation not durable | Transactional awards, owner-only notifications and deduplication |
| EVT-01 | P2 | Event sessions exist; check-in always resolves prayer timetable | Separate SEJ/Q&A session check-in flow, keep prayer credits distinct |
| OPS-01 | P1 | Cron endpoints are stubs; no shared rate limits | Durable scheduled jobs, distributed limits, monitoring, alerts |
| QA-01 | P0/P1 | Tests exist for selected pure functions; integration not verified | Test matrix and CI gates before real-data operation |

## 3. DB-01 / DB-02 — Supabase persistence and migrations

### Current files

- `src/lib/store/memory.ts`, `src/lib/store/types.ts`: current entities and in-memory operations.
- `src/lib/services/{auth,checkin,enrol,progress,release,roster-sync,sessions}.ts`: service logic currently coupled to memory.
- `supabase/20261119000100_membership_foundation.sql`: membership foundation; currently outside the CLI migration directory.
- `db/schema.sql`: reference schema including five prayer codes, schedule slots, attendance constraints, device sessions, badges, releases and triggers. It is a fresh-schema example, not an incremental migration.
- `db/transaction.md`: reference transaction requirements; adapt to the combined prayer flow.

### Implementation

1. Check actual remote migration history and existing schemas on a disposable/staging project first (`npx supabase migration list`). Do not reset or overwrite an existing project. If the foundation was manually applied, compare definitions and reconcile migration history only after confirming equivalence.
2. Move the foundation migration to `supabase/migrations/20261119000100_membership_foundation.sql`. Generate subsequent ordered migrations for remaining tables, constraints, functions, indexes and grants. Do not execute the entire `db/schema.sql` after the foundation: it creates overlapping objects. Keep migration files immutable after application.
3. Suggested layout (adapt to existing conventions):

```text
src/lib/store/
  types.ts
  index.ts                  # server-only store selection / repository interfaces
  memory.ts                 # explicitly enabled synthetic dev/test only
  postgres.ts               # server-only connection pool and transaction helper
  repositories/
    members.ts
    attendance.ts
    timetable.ts
    sessions.ts
    devices.ts
    badges.ts
    releases.ts
    roster-sync.ts
supabase/migrations/        # ordered version-controlled SQL
```

4. Replace direct `getStore()` mutation and array reads in services, API routes and server-rendered pages with async repository methods. Await all operations; do not leak persistence objects to clients. Preserve existing DTOs where safe. Do not implement a single JSON blob database or load all member rows per request.
5. Keep raw application tables in unexposed `saff_private`; store approved publication rows in `saff_release`. No `anon`, `authenticated` or broad service-role grants to raw tables. Create dedicated least-privilege roles or narrowly scoped, reviewed routines for sync, check-in, verified owner progress, staff operations and aggregate releases. If using security-definer functions, fix search path, fully qualify sensitive objects, revoke PUBLIC execution and explicitly grant only intended roles. RLS is defence in depth, not a substitute for server authorisation (privileged roles can bypass RLS).
6. Use parameterised SQL, explicit client transactions with rollback/finally release, small connection pools, timeouts and TLS. Use session pooler for migrations/dev if needed; use a suitable runtime pooler with restricted credentials for hosting. Do not run the application as the migration/database administrator. No production fallback to seeded memory, even if DB connection fails.
7. Seed only the approved directory and badge definitions. Do not seed fake users, venues, attendance or leaderboards in real environments. Create real venues through authorised configuration after approval. Demo/test data belongs in separate projects or explicitly isolated mode.

### Required database objects and invariants

| Entity | Required behavior |
|---|---|
| `qiadats`, `members`, `memberships` | Stable member UUID; HMAC digest/version unique; non-overlapping membership intervals; one current Qiadat |
| `roster_sync_runs`, proposed sync staging | Aggregate counts, source snapshot hash, state, approval, timestamps; no raw AIMS stored |
| `venues`, `venue_prayer_slots`, `events`, `sessions` | Effective dated schedules, correct local date, controlled sessions, open/close/cancel state |
| `salat_occurrences` | Unique `(prayer_date, prayer)` across region, canonical five prayer codes |
| `attendance` | Unique member/session and member/occurrence; immutable attribution and receipt; common `check_in_group` for a combined scan (add missing column to reference SQL) |
| `member_devices`, `enrolment_tokens`, `member_preferences` | Hashed secrets, expiry, owner binding, revocation |
| `badge_definitions`, `member_badges`, `badge_notifications` | Unique member+badge; unique notification per award iteration |
| staff role mapping, `audit_events` | Verified Supabase user UUID, scoped roles, minimal audit refs; handle scheduler actors explicitly, not arbitrary strings in UUID columns |
| `saff_release.releases`, `saff_release.rows` | Exact period/filter, revision, roster cutoff/as-of, approved immutable safe cells |

**Acceptance:** migrations apply cleanly to a fresh test DB and a confirmed foundation-only DB; 11 Qiadats exist; browser roles cannot SELECT raw member/attendance data; app persists changes through restart and across two instances; connection failure does not silently switch to memory.

## 4. SYNC-01 / SYNC-02 — Google Sheets membership import

### Source and configuration (updates root spec §5)

Actual tab name is lowercase `members`. Existing columns are exactly these, in order:

| AIMS ID | Qiadat | Region |
|---|---|---|
| 000001 | Manchester West | North West |
| 000002 | Blackburn | North West |

Rows above are synthetic. Set AIMS column to Plain text before entering data. Use the actual value of `Region` from the sheet; `North West` is the default assumption pending confirmation.

```dotenv
GOOGLE_CLIENT_EMAIL=
GOOGLE_PRIVATE_KEY=
GOOGLE_SPREADSHEET_ID=
GOOGLE_SHEET_RANGE=members!A1:C
SAFF_REGION=North West
```

Create `src/lib/google-sheets.ts` using the existing `googleapis` dependency. Import `server-only`; use service-account credentials with `spreadsheets.readonly` scope. Replace escaped `\\n` in the private key with newline characters when necessary. No write access, no public sheet, no credentials or roster in Git. Explicitly reject missing config. Fetch complete controlled source, check for unexpected populated columns outside A:C (inspect full used range/header as appropriate), and request `UNFORMATTED_VALUE` to distinguish true string IDs from numeric cells. Do not assume formatted display recovers lost leading zeros. Handle timeouts, API permission errors and malformed responses without exposing raw rows.

### Starter implementation — `src/lib/google-sheets.ts`

The following server-only module uses the installed `googleapis` package. `getMembers()` returns raw spreadsheet rows (including the header) to the existing roster parser; it is **not** a public API or a client component. Retain actual cell types so numeric AIMS cells can be rejected. The current configured range `members!A1:C` identifies the source tab; deliberately fetch the full tab to detect unexpected populated columns. The parser owns region filtering, strict validation, deduplication and HMAC conversion, so those rules are not duplicated here.

```typescript
import 'server-only';
import { google } from 'googleapis';

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing configuration: ${name}`);
  return value;
}

export async function getMembers(): Promise<unknown[][]> {
  const spreadsheetId = requiredEnv('GOOGLE_SPREADSHEET_ID');
  const clientEmail = requiredEnv('GOOGLE_CLIENT_EMAIL');
  const privateKey = requiredEnv('GOOGLE_PRIVATE_KEY')
    .replace(/\\n/g, '\n');
  const configuredRange = process.env.GOOGLE_SHEET_RANGE ?? 'members!A1:C';

  // The current source is the controlled members tab. Read the entire
  // tab, not only A:C, so unexpected populated columns are detectable.
  if (configuredRange !== 'members!A1:C' && configuredRange !== 'members') {
    throw new Error('Unexpected membership sheet range');
  }

  const auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: clientEmail,
      private_key: privateKey,
    },
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
  });
  const sheets = google.sheets({ version: 'v4', auth });

  try {
    const response = await sheets.spreadsheets.values.get(
      {
        spreadsheetId,
        range: "'members'",
        valueRenderOption: 'UNFORMATTED_VALUE',
        majorDimension: 'ROWS',
      },
      { timeout: 15_000 },
    );
    const rows: unknown[][] = response.data.values ?? [];
    if (rows.length < 2 || !rows.every(Array.isArray)) {
      throw new Error('Empty or invalid membership sheet');
    }
    if (rows.some((row) => row.slice(3).some(
      (value) => value !== '' && value !== null && value !== undefined,
    ))) {
      throw new Error('Unexpected membership sheet columns');
    }
    return rows.map((row) => row.slice(0, 3));
  } catch {
    // Never propagate Google response contents or raw membership rows.
    throw new Error('Unable to read membership spreadsheet');
  }
}
```

### Wire the loader into the existing sync service

In `src/lib/services/roster-sync.ts`, import `getMembers` from `../google-sheets`. Replace the unconditional CSV fallback with an explicitly selected data source. For the real-source sync path, use:

```typescript
import { getMembers } from '../google-sheets';

// Inside the real-source sync workflow, under its safe failure handling:
const rows = await getMembers();
const parsed = parseRoster(rows, secret, version);
```

Update `parseRoster` to the three-column contract below before enabling this path (and supply the configured `SAFF_REGION` via its validated configuration). The current parser rejects three columns. Keep `loadExampleRosterRows()` and injected test fixtures exclusively for explicitly isolated synthetic mode; never fall back to the CSV if Google fails. Capture fetch errors as failed aggregate sync runs and leave existing memberships unchanged. Once the Postgres repository and staff authentication are ready, persist the successful reviewed import transactionally. Do not create a public endpoint that returns raw rows. This is starter code for integration and review, not a tested live connection.

### Validation and region filtering

Modify `src/lib/roster.ts` to accept exactly the new three-column layout for real-source import. Trim header whitespace; require the expected ordered header names, no unexpected populated columns. Update `config/members.example.csv` and tests to three columns. Ignore genuinely blank rows. Reject missing/invalid region for populated rows; filter known non-target region rows before Qiadat lookup. Normalise region with trim and case-insensitive comparison; Qiadat labels use approved exact mapping after trim. Validate target rows for string numeric AIMS format, preserved leading zeros, known Qiadat, duplicate IDs, missing data. Reject a conflicting AIMS mapped to different regions/Qiadats rather than silently transferring. Confirm official format with roster owner; existing 1–32 digit validation is provisional.

Use existing `digestAims` HMAC-SHA256 with separate server-held key and version; use 32-byte `bytea` digest or consistent hex conversion. Never persist raw AIMS, include them in error output, log sheet responses, or use an ordinary unkeyed hash. Key rotation needs a controlled dual-version/re-key procedure that preserves stable member UUIDs, memberships and attendance. Do not change key casually after sync.

Directory must be exactly: Blackburn, Bolton, Liverpool, Manchester East, Manchester North, Manchester South, Manchester West, North Wales, Northern Ireland, Preston, Stockport. Use `src/lib/qiadats.ts` as the existing mapping reference. No Rochdale. Never create Qiadats automatically from sheet text.

### Transactional sync protocol

Update `src/lib/services/roster-sync.ts`, `src/app/api/admin/roster/sync/route.ts`, `src/components/AdminRosterClient.tsx` and `src/app/api/jobs/roster-sync/route.ts`.

- Fetch and validate first. If any target row invalid, fetch incomplete, no target members, or source fails: record aggregate failure and keep last good snapshot unchanged. No empty import/deactivation. Return safe reasons and counts, not raw values (row numbers only if approved for diagnostics).
- Stage normalized pseudonymous rows with a deterministic hash of sorted records/config and base successful roster version. First import requires review. Preview added/reactivated, unchanged, transferred, deactivated and invalid counts. Preview must not mutate active membership.
- Use most recent **successfully applied** run, not simply latest run. Existing proposed threshold: drop >20 rows OR >10%; final threshold subject to approval. Also guard abnormal removals even if new additions hide the net drop, and detect sharp per-Qiadat changes. A suspicious change requires explicit approval; repeated preview must not bypass review.
- Bind apply to a reviewed `runId` and snapshot hash (and base roster version); apply exactly reviewed staged rows or reject source/version change and request new review. No blind refetch-and-apply. Expire staging. Use a database-wide roster lock; transactionally upsert member, maintain old intervals and open new ones on transfer/reactivation; deactivate missing target memberships only on authorised complete snapshot. Never rewrite historical attendance Qiadat. Audit aggregate changes. Re-running same applied snapshot must do nothing.
- Cron: daily, proposed 02:00 Europe/London (or documented UTC equivalent), with protected scheduler identity, retry backoff, failure alert, single-run lock and same review safeguards. Do not auto-apply suspicious snapshots or first import. Show last successful sync, status and staleness; proposed warning >48h, block/escalate >7 days subject to owner approval. Initial sync absent = no live check-ins.

**Acceptance:** import synthetic real-format sheet including non-target region; preserve `000001`; reject numeric cells, duplicate/conflicting ID, unknown Qiadat and empty/malformed roster; no invalid rows leak; repeat import is idempotent; transfer preserves history; source failure never deletes rows; stale/changed reviewed snapshot cannot be applied; two concurrent jobs cannot race; verify aggregate count against source with no raw-person export.

## 5. AUTH-01 / AUTH-02 / SEC-01 — identity, access and privacy

### Staff authentication

`src/lib/services/auth.ts:69–98` decodes a Base64 JSON cookie and trusts role/id; it is neither signed nor verified. Treat as critical. Replace production and any real-data environment staff login with Supabase Auth using `@supabase/ssr` and server-verified session/user claims. Map the verified user UUID to server-controlled staff roles and Qiadat/venue scopes; enforce on every route and server page, not just UI. Require MFA per policy for privileged staff. Reject forged cookie and removed/expired roles. Remove `STAFF_DEV_TOKEN` authority in deployed environments; demo login only with explicit isolated synthetic mode.

Roles: regional and operator may perform assigned regional operations; local role receives approved own-Qiadat aggregates; organiser only authorised venues/sessions and assisted enrolment. No role can obtain a person's attendance via the admin UI/API. Technically privileged database maintainers are exceptional, audited access, not ordinary staff.

### Member ownership

Retain existing one-time device enrolment and private `/me` features. Approve identity verification by an existing organisational identity assertion or in-person organiser verification using approved means; no invented email/SMS OTP (not collected). Issuance only after identity confirmed, scoped to organiser authority; no member directory or lookup response. Do not treat a valid AIMS ID as proof. One-time random token hash, short expiry (proposed 15 min), atomic consume + device creation. Store random device secret hash, rotate/revoke, absolute 90-day/idle 30-day proposed policy. Cookie `__Host-saff-member`, secure, HttpOnly, SameSite=Lax, Path=/ in production. Requests for personal totals/badges must infer member UUID from trusted session and confirm submitted AIMS matches. No client-provided target member IDs. Support logout/revoke and lost-device recovery. Ensure inactive/withdrawn memberships obey approved access policy. Do not store IDs or personal totals in localStorage, analytics, URLs or logs. No caching of member APIs/pages; clear private UI on logout/shared-device navigation.

Default pilot stays verification-required, as existing code does. If owner later approves generic supervised unverified submissions, create separate privacy-safe flow with identical valid/invalid/duplicate responses and no personal progress. Do not silently enable it. `src/app/api/dev/enrol/route.ts` must only work with explicitly isolated synthetic mode, not merely NODE_ENV on a real-data development server.

### Secrets and operational safeguards

`src/lib/config.ts` currently generates predictable fallback keys for AIMS and presence signing. Fail at startup in real-data/deployed modes if keys are absent, invalid or insufficient length; explicitly separate demo secrets. Require independent random keys; no `SAFF_ALLOW_DEV_SECRETS` production bypass. Validate `APP_BASE_URL`, HTTPS and exact allowed Origin for mutations, CSRF, secure cookies, input schemas, CSP, HSTS and frame denial as appropriate. Use shared rate limiting for login/enrol/check-in/export/jobs (not process-local `Map`); use trusted proxy IP and device/verified identity plus private identifier limits, accommodate mosque shared Wi-Fi. Minimise logs, no request bodies/QR tokens/cookies in telemetry. Use generic errors and avoid roster enumeration including enrolment success/invalid response and timing in unauthorised flows.

Public repo: expand `.gitignore` for credential JSON and real roster export locations; provide safe `.env.example`; scan full Git history and CI for secrets. If any secret ever committed, revoke/rotate and remediate. No evidence of the three specifically checked paths in history is not a full secret audit.

**Production gate:** organisational approval for processing religious membership/attendance, lawful basis and special-category condition, privacy notice, DPIA assessment, vendor/region approval, retention/deletion/backup policy and data rights/support workflow. HMAC data is pseudonymous, not anonymous. Do not use real roster before approval and passing access-control tests.

**Acceptance:** forged staff cookie, unauthenticated/expired/revoked sessions, arbitrary role claims, out-of-scope organiser operations, AIMS guessing and member-A/device-B request all denied; no raw member fields or individual attendance via public/admin response; dev routes unavailable in real-data mode; missing secrets fail closed; personal verified owner sees own stats only.

## 6. QR-01 / SALAT-01 / SALAT-02 — Prayer scheduling and check-in

### Timetable requirements (updates root spec §§2, 6, 9)

Keep `src/lib/timetable.ts`, `src/lib/periods.ts`, `src/lib/timetable.test.ts` and the existing admin timetable UI. The current pure resolver supports all five prayers and combined groups. Persist `venue_prayer_slots` in PostgreSQL; manage via `src/app/api/admin/timetable/route.ts` and `src/components/AdminTimetableClient.tsx`.

| Prayer | Current congregational time | Credits |
|---|---|---:|
| Fajr | 06:30 | 1 |
| Zuhr + Asr, Mon–Thu and Sat–Sun | 13:30 | 2 |
| Friday Jummah + Asr | 13:30 | 2 |
| Maghrib | 16:30 | 1 |
| Isha | 20:00 | 1 |

These are the current mosque times, not universal defaults for every venue. Confirm actual timetable for each venue before enabling check-in. Friday Jummah uses canonical `zuhr` with display label `Jummah`; credit `asr` as well only when the venue is configured to combine them. Allow future independent prayer times or combined groups, temporary overrides and effective date ranges without deployments. All calculations use server time, `Europe/London`, UTC instants and explicit local prayer dates. Half-open windows `[open,close)`; default in current implementation is 30 min before and after, configurable subject to owner approval. If outside window, display next prayer and time, no check-in. Reject ambiguous schedules, overlapping unrelated sessions (or require explicit organiser resolution), inconsistent combined groups, invalid calendar dates, and impossible/ambiguous DST local times; handle overnight window dates explicitly. Resolve day-specific slots consistently so a weekday timetable change does not accidentally leave unrelated Friday times stale.

### QR and session semantics

Current `src/lib/services/sessions.ts:84–104` generates a presence token for any request to a public venue URL. `src/app/api/check-in/context/route.ts` can replace a session-specific token with a fresh venue token. `src/lib/services/checkin.ts` verifies venue only and resolves schedule; it does not bind the check-in to a specific open session. `src/lib/store/memory.ts:313–342` auto-creates sessions with hardcoded 30-minute windows. These behaviors cannot be carried forward as proof of attendance.

- Keep permanent venue QR poster linking to `/check-in/v/[venue]`. It identifies mosque only, not physical presence. Do not put AIMS IDs or personal data in QR links.
- Recommended policy for owner approval: organiser opens a real prayer/session; display rotating short-lived signed QR or a short code in the mosque. Venue page may show times publicly but cannot mint accepted presence credentials to remote users. Use dynamic in-mosque QR to preserve AIMS-only typed input, or an optional additional onsite code if logistics require. If owner chooses static QR only, explicitly accept weaker remote check-in assurance and apply supervision; do not pretend the QR proves location. No GPS collection proposed.
- Signed payload must have audience, venue, session/group identifier, expiry, nonce and version. Verify signature, expiry, venue/session binding and active state at submission; avoid logging tokens; no acceptance after close/cancel. Token refresh requires same approved onsite flow. Tokens may be shared while valid; rotating codes reduce but do not eliminate misuse. Do not impose a global single-use token (many attendees scan one code).
- Model a combined prayer check-in as one group referencing two canonical prayer occurrences / session rows. Session-specific QR and event routes must reference the intended group or exact event session, not silently fall back to the timetable. Use resolved slot windows, not hardcoded values; administrative closure or cancellation overrides schedule detection. Preserve historical scheduled identity, prohibit editing it after attendance, create exceptions by explicit future version or approved correction.
- Update `CheckInForm.tsx`, check-in page/API/context and admin session routes so the displayed active prayers and actual credited prayers match. Refresh on window change; handle stale QR, offline/error, already recorded and partial pre-existing credits. On combined check-in, report exactly newly recorded prayers and credits, not always two.

### Transaction contract

Adapt `db/transaction.md`, `db/schema.sql`, `src/lib/services/checkin.ts` and `src/lib/store/memory.ts:345–391` into durable repository/service methods. A single server transaction must:

1. Validate input/rate limits, trusted device and AIMS match, active venue, presence token and eligible session. Derive canonical date/prayer and historical Qiadat on server; never trust client timestamps/Qiadat. Recheck authoritative membership and session state in DB transaction.
2. Acquire per-member database transaction lock and consistent ordered session locks. Keep concurrent session closure and roster changes safe. Upsert canonical occurrence on `(prayer_date, prayer)` and ensure durable session identity (unique venue/occurrence or an explicit session identity key as appropriate).
3. Insert one attendance row per missing eligible canonical prayer, same `check_in_group` for combined scan. Preserve `UNIQUE(member_id, session_id)` and unique `(member_id, salat_occurrence_id)` where occurrence is non-null for all statuses. DB trigger derives occurrence/Qiadat and validates actual window/eligibility. Use conflict-safe inserts; leave originals unchanged. An existing voided row reserves its uniqueness key until a controlled reinstatement.
4. Compute eligible badges from persisted verified facts; insert only new awards and notifications in the same transaction. If any unexpected DB error, roll back all credits and awards. Valid already-existing credits are not an error: if only Asr is missing, insert only Asr and report one new credit. If none missing, return `already_recorded` (or controlled voided status) and no new badge.
5. Return own committed progress only to verified owner; send generic errors to unverified devices. UI failure/retry must not create a second credit or repeat celebration. No attendance ID or member ref in public responses. If a member-initiated correction flow uses a receipt, expose only the opaque receipt to that owner, never individual admin lookup/report.

Distinguish prayer credits from unique attendees and distinct prayer days. A combined Zuhr/Asr scan = two prayer credits, one participant and one distinct day. If a physical visit metric is desired later, define separately; current personal total is recorded congregational Salat, not entries through the mosque door.

**Acceptance:** Fajr, Zuhr, Asr, Maghrib, Isha and Friday labels resolve; at 13:30 combined gets two credits; repeat or different-mosque scan adds zero; prior Zuhr then combined adds only Asr; next date adds new credit; session closed/cancelled/outside window denies; 50 concurrent scans cannot create duplicates; simulated second-insert failure rolls back first insert and badges; window override works; BST/GMT, midnight and effective-date tests pass; public URL alone cannot mint accepted presence proof under the recommended dynamic policy.

## 7. REP-01 / REP-02 — Qiadat leaderboard and dashboard

`src/lib/services/release.ts:15–22` filters latest by period and prayer but ignores anchor; fallback can return different period/prayer. `src/app/leaderboard/page.tsx` displays rows by directory order even when ranks exist, and month navigation can skip a month on dates such as 31 January. `listSessions()` exposes exact session attendance aggregates to admin event routes, which can be unsafe for small groups and is not Qiadat-level reporting.

### Reporting logic

- Derive requested fixed period with `periodRange(period, anchor)`: day = London local date; week Monday–Sunday; calendar month; Khuddam year 1 Nov–31 Oct; use exclusive end. Validate real calendar dates. For membership interval comparisons use UTC instants converted from London local midnight, not string-appended UTC midnight (BST bug in current release builder).
- Query latest **approved revision matching period, start, end and prayer exactly**; if none, show requested dates and “Not published yet”. No fallback to latest unrelated data. Public and staff API/page/CSV use the same release service and scopes. Month/year previous/next derives from period boundaries, not mutable current day; display inclusive end for users while retaining exclusive bounds internally.
- Per Qiadat: eligible distinct members whose approved membership overlaps allowed reporting period/cutoff; participants = distinct eligible members with present prayer credits attributed to this Qiadat at scheduled time; credits = count of distinct member/canonical occurrence rows; participation % = 100 × participants / eligible. Capture membership snapshot/cutoff and precise denominator policy, never fabricate prior periods. Transfers preserve historical attribution; regional unique total if ever approved is distinct across Qiadats, not sum. Flag inconsistent counts rather than clamping.
- Rank by unrounded participation ratio descending, equal ratios share rank, stable tie order. Sort visible rows by rank, then suppressed/unavailable Qiadats alphabetically. Secondary total credits view optional if approved. Include all 11 Qiadats. Search/filter by Qiadat only; do not support AIMS/name/individual search.
- Filters: day/week/month/year, previous/next and current period, All/Fajr/Zuhr/Asr/Maghrib/Isha; enable prayer-specific releases only after inference review. Jummah counts in Zuhr. Day/week/month/year data present only when an approved release exists, not fabricated or live raw rows.
- Responsive leaderboard, clear period labels, updated timestamp, stale/loading/empty states, aggregate-only charts and CSV/Excel export (CSV acceptable MVP). No raw per-session/venue counts in admin event dashboard, unless transformed into separately approved and suppression-safe Qiadat aggregates; management views may show session schedule/state without attendance counts.

### Privacy release controls

Maintain approved fixed schedules and revisions. Proposed pilot thresholds: eligible >=10, participants >=5, nonparticipants >=5, plus complementary suppression and cross-release inference checks. Thresholds alone are insufficient: comparing day/week/month/year, prayer subsets vs All, previous/corrected snapshots, totals and ranks can reveal an individual. Review the full intended release family together, suppress additional cells or coarsen/delay/disable risky filters. No suppressed values in JSON, CSV, charts, tooltips, ranks or cache. Label withheld cells “Not published”, not zero. Release jobs must not publish arbitrary anchors or rapid revisions without approval. Store immutable safe releases; public and staff see same approved safe metrics. If robust review is not implemented yet, keep affected reports unpublished. Personal verified progress updates immediately independently of public release cadence.

**Acceptance:** requests for each date and prayer return only exact matching releases; missing period never returns another period; Jan 31 navigation correct; sorted rankings and ties correct; transfers and BST period edges correct; suppression applies to API/page/export and ranks; no exact session/individual counts in admin responses; no disclosure through overlapping release tests; historical release revisions controlled, synthetic data never shown in production.

## 8. BADGE-01 / EVT-01 — badges, personal progress and joint events

Reuse `src/lib/badges.ts`, `src/lib/services/progress.ts`, `src/components/BadgeUnlockModal.tsx`, `src/components/BadgeUnlockModal.module.css`, `src/components/badgeCatalog.ts`, `src/components/CheckInForm.tsx` and all `public/badges/*.png`. Keep `/me`, `/me/badges`, `/me/settings` private. No redesign required.

| Badge code | Original asset | Eligibility (existing rule to preserve) |
|---|---|---|
| first_step | first_step.png | 1 verified Salat credit |
| week_one | week_one.png | 3 distinct prayer dates in any inclusive 7-day window |
| seven_day_steady | seven_day_steady.png | 7 consecutive distinct prayer dates |
| early_riser | early_riser.png | 5 Fajr credits |
| night_light | night_light.png | 5 Isha credits |
| on_the_path | on_the_path.png | 10 distinct Salat credits |
| active_together | active_together.png | Verified SEJ activity and Salat for the same SEJ event |
| open_mind | open_mind.png | 2 distinct Q&A sessions |
| month_by_month | month_by_month.png | Prayer attendance in 3 distinct calendar months |

- Badge calculations use canonical, non-void verified facts, never client claims; streaks use distinct London calendar dates. Do not reset annual totals and lifetime badge facts interchangeably. Confirm badge retention/qualification period with owner (existing rules evaluate all retained facts); version any rule changes.
- Persist award and notification in attendance transaction; unique member+badge and unique notification per iteration. Acknowledge notification owner-only and idempotently using the existing `/api/me/badge-notifications/[id]/ack` interface. Connect UI queue to durable notification IDs and acknowledgement/retry; duplicates return no new notifications. Exactly-once visual delivery across devices is not guaranteed; use durable dedup/claim if needed. No repeat popup on ordinary duplicate or reload without pending notification policy. Sequential popups, reduced motion, accessible focus/keyboard, silent default and member celebration preference.
- Personal check-in confirmation: successful/already recorded status, current year credits, distinct days, five prayer breakdown, week/month, badge count and optionally approved streak. Only verified owner, no raw IDs in response or public/admin pages. Use true persisted counts after commit.
- Complete SEJ and Q&A event check-in for explicitly opened `activity`/`qa` sessions. Current `performCheckin` only resolves Salat; therefore these event badges cannot be reliably earned through the normal flow. Create explicit event-session path and validate the session token. Unique member/session for each non-Salat attendance; do not count as prayer. Link existing/new canonical Salat attendance to a verified SEJ event participation fact under the approved event rules, without creating extra prayer credit or relying solely on attendance being first recorded via an SEJ session. Preserve event linkage for Active Together even if an existing prayer credit is reused through a valid event attendance association. Do not claim remote/nonverified attendance. Keep separate event attendance reports Qiadat-only and subject to same release policy.
- Receipt-based corrections: retain controlled correction endpoint if approved, with scope, reason and audit, no receipt search or individual report. Transactionally void/reinstate original credit, recompute badges, revoke invalid awards, cancel pending notifications, create new iteration if legitimately re-earned; trigger controlled aggregate revision. No silent deletion or duplicate credit after correction.

**Acceptance:** each badge qualifies at correct boundary; same-date combined prayer doesn't increase streak days twice; repeated scan/no new credit doesn't re-award; progress persists across restart; personal badges cannot be read via another device; lost response retry can recover approved pending notification without new award; void/reinstate behavior correct; SEJ event and Q&A earn badges through end-to-end flows without inflating Salat totals.

## 9. OPS-01 — configuration, jobs and deployment

Update `README.md`, root `requirements.md`, `.gitignore`, safe `.env.example`, and deployment documentation. Existing package dependencies already include Google API, Supabase JS/SSR, pg and qrcode; do not duplicate installs unnecessarily. Check lockfile and runtime compatibility by running actual build/tests. Keep reference folder as reference, not application imports; avoid duplicate spec drift (folder is currently spelled `saff_develoer_pack`).

### Environment contract (names are suggested where new)

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase Auth/public client configuration only |
| `DATABASE_URL` | Restricted server runtime connection; never NEXT_PUBLIC |
| `MIGRATION_DATABASE_URL` | Separate privileged migration connection; local/CI only |
| `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SPREADSHEET_ID` | Private read-only Sheets credentials |
| `GOOGLE_SHEET_RANGE`, `SAFF_REGION` | `members!A1:C`, configured region label |
| `AIMS_HMAC_KEY_BASE64`, `AIMS_HMAC_KEY_VERSION` | Stable keyed identifier secret/version |
| `PRESENCE_TOKEN_SIGNING_KEY_BASE64` | Independent secret for onsite/session tokens |
| `CRON_SECRET` | Independent scheduler authentication secret |
| `APP_BASE_URL` | Approved HTTPS application origin |
| `SAFF_DATA_MODE` | Proposed explicit `synthetic` or `postgres`; production requires `postgres` |
| `FEATURE_CHECKIN`, `FEATURE_BADGES`, `FEATURE_RELEASE`, `FEATURE_EXPORT` | Emergency disable controls; safe defaults |

No actual values included. Validate configuration on startup for selected environment. Consider separate restricted DSNs for sync/check-in/report service functions; migration credentials must not be deployed to runtime.

- Schedule roster-sync and release jobs; existing routes accept POST. Match actual hosting scheduler method and authentication (e.g. if hosting scheduler sends GET, provide a protected compatible entrypoint or use external POST scheduler). Do not assume defining an API route schedules it. Use durable job locks, status, retries, idempotency, timeouts and alerts. Schedule approved calendar releases only, not arbitrary immediate public recomputation. Review actual hosting scheduling limits before choosing cadence.
- Isolate local, preview, staging and production data/credentials. Deploy HTTPS only; use approved data regions and agreements. Run migrations through reviewed CI/staging first. Record health/aggregate operational metrics, no raw IDs or personal histories in logs. Monitor sync freshness, check-in success/failure rate, DB conflicts, notification failures, job status. Backups/restore drill and emergency disable plan. Target from baseline: p95 check-in under 2s on normal load (excluding first enrolment), test at least 50 simultaneous submissions; targets not guarantees.

## 10. Delivery phases and acceptance gates

| Phase | Deliverables | Exit gate |
|---|---|---|
| A — secure foundation | DB-01/02, SEC-01, AUTH-01/02 | Migrations, persistent data, restricted roles and synthetic auth/privacy tests pass |
| B — membership | SYNC-01/02 | Synthetic Google Sheet import, snapshot review, transfers, failure and concurrency tests pass |
| C — prayer check-in | QR-01, SALAT-01/02, personal progress, BADGE-01 | End-to-end verified check-in, combined prayer atomicity, cross-mosque uniqueness and badge animation tests pass |
| D — reports | REP-01/02 | Exact filters, correct ranking, safe release/CSV and inference tests pass; owner approves release policy |
| E — events and deployment | EVT-01, OPS-01, QA-01, documentation | Event badge tests, scheduler, monitoring, backup, security review and approved pilot |

Use one small PR per coherent phase. Do not import real roster or enable live attendance after Phase B alone. All relevant security, data-protection and operational gates must pass first. Pilot one mosque with a controlled approved roster before regional rollout. If event features are deferred, explicitly mark affected badges unavailable and seek owner approval; no simulated awards in production.

### Minimum test matrix

| Test ID | Required assertion |
|---|---|
| T01 | Fresh and foundation-only migrations succeed; 11 correct Qiadats; no raw table access to browser roles |
| T02 | Missing/invalid production secrets and connection failure fail closed; synthetic mode isolated |
| T03 | Three-column Sheets parser, lowercase tab, region filtering, leading zeros, numeric rejection, invalid/duplicate/conflict handling |
| T04 | Roster repeat, transfer, reactivation, empty/partial/error source, removal threshold, stale approval, simultaneous sync jobs |
| T05 | Forged/expired staff auth and cross-scope access denied; no member lookup or individual attendance report |
| T06 | Device enrolment token expiry, single-use/concurrency/revocation; mismatch AIMS and trusted session denied |
| T07 | Five prayer windows, combined group, Jummah maps to Zuhr + Asr, separate future times, temporary override |
| T08 | London calendar boundaries, BST/GMT, invalid dates and overlap/overnight handling |
| T09 | Same prayer twice, cross-mosque duplicate, partial combined duplicate, voided original, next date credit |
| T10 | 50 parallel submissions, simultaneous close, partial insert failure; no extra credit/award |
| T11 | Stale token, wrong venue/session, cancelled/closed prayer, remote static link under dynamic policy |
| T12 | All nine badge thresholds, distinct-day streak, lost response, pending/ack, correction, reduced motion/mobile |
| T13 | Exact day/week/month/year/prayer reports, missing release, Jan 31 navigation, rank/tie, transfer and BST |
| T14 | Same suppression in public/admin/CSV, no raw session counts or individual fields, differencing review |
| T15 | SEJ/Q&A event check-ins, duplicate event session, valid shared event link, no prayer inflation |
| T16 | Durable state across restart/multiple instances; authorised cron only; retry/idempotent release; restore drill |

Run and record evidence: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. Add integration tests against disposable PostgreSQL/Supabase, mocked Sheets tests plus controlled synthetic real sheet, Playwright mobile and desktop end-to-end checks; include role/ownership and direct API abuse tests. Existing timetable/qiadat tests are useful, but not proof of production behavior. Never delete tests just to get green builds. CI must run checks on every PR and prevent real credentials/data from entering fixtures.

## 11. Decisions still requiring owner approval

1. Actual region string and official AIMS string format; roster owner and membership removal/review thresholds.
2. First-use identity verification and lost-device support; device lifetime; whether generic supervised check-in is permitted.
3. Permanent QR plus rotating in-mosque QR/code vs supervised static QR; acceptable remote check-in risk and who opens/closes sessions.
4. Venue-specific prayer times, combined prayer policy and default check-in window (30/30 minutes proposed, configurable).
5. Aggregate reporting denominator/cutoff, publication cadence, complementary suppression, prayer/event filters, export and rank policy.
6. Governance approval, hosting/data region, retention/deletion, badge history and real-data pilot approval.

These are not missing-code excuses: build configurable safe defaults with synthetic data, and keep real-data features disabled until the decisions are approved.

## 12. Source references and coding-agent handoff

The findings above are grounded in static review of the repository at the specified revision. Relevant file links are pinned below; the proposed architecture and acceptance gates are recommendations to implement, not claims that code already exists.

- [README — development status](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/README.md#L9-L18) and [root requirements](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/requirements.md)
- [Memory store](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/src/lib/store/memory.ts), [SQL reference](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/db/schema.sql), [foundation migration](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/supabase/20261119000100_membership_foundation.sql)
- [Roster parser](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/src/lib/roster.ts#L7-L56), [roster sync](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/src/lib/services/roster-sync.ts#L23-L77)
- [Staff auth](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/src/lib/services/auth.ts#L69-L98), [key configuration](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/src/lib/config.ts#L4-L39)
- [Timetable](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/src/lib/timetable.ts), [check-in service](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/src/lib/services/checkin.ts), [session token creation](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/src/lib/services/sessions.ts#L84-L105)
- [Release service](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/src/lib/services/release.ts#L15-L22), [leaderboard page](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/src/app/leaderboard/page.tsx), [badge rules](https://github.com/Yasir326/Saff/blob/6bf0d9d8782e00bd51cc4d310028cae2aca41341/src/lib/badges.ts)

### Instruction for coding agent

> Read `saff-change-requirements.md`, root `requirements.md` and `AGENTS.md`. Verify the findings against the current branch and report any changes since the reviewed commit. Implement the phases in §10 incrementally, starting with DB-01/02, AUTH-01 and SEC-01. Preserve existing UI, custom icons, animation and prayer timetable logic. Update root requirements to reflect all five prayers and the actual `members` sheet with AIMS ID, Qiadat and Region. Add tests for every affected acceptance criterion. Use only synthetic fixtures and an isolated test database. Never expose individual reports or raw membership data, and never apply destructive migrations or real roster sync without the owner’s approval. Report modified files, migrations, test results, outstanding requirements and any assumptions in each PR. Do not declare production readiness without the required approvals and verification evidence.

**Review limitation:** No application runtime, test suite, actual Google Sheet, Supabase instance, production deployment or full secret history was executed/verified in the repository review. This document changes no code and does not apply migrations. Revalidate against the latest branch before implementation.
