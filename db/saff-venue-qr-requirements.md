# Saff — shared regional QR, mosque addresses, timetables and local testing

**Version:** 1.0 — 21 November 2026  
**Project:** [Yasir326/Saff](https://github.com/Yasir326/Saff)  
**Code reviewed:** `ee612eb6586b8dcfee76b71214cb574f279a4132` (current `main` at review)  
**Status:** Implementation requirements, not a claim that the changes are deployed.  
**Supersedes:** The temporary-session-QR requirement for routine *Salat* check-ins in earlier plans. It does **not** replace authenticated, session-specific controls for SEJ/Q&A events.

## 1. Product decisions and scope

1. **One printable, permanent QR code for the region.** The exact encoded destination is `${APP_BASE_URL}/check-in`. The public URL does not contain a venue ID, member ID, AIMS ID, tracking parameter, signed token or expiry.
2. **Trust-based congregational Salat attendance at launch.** A QR scan is a shortcut to the app, not proof of on-site presence. Do **not** require GPS, Wi-Fi, rotating PINs or short-lived presence tokens in routine prayer check-in. Label records `self_reported` in the underlying data model and appropriate admin/report definitions.
3. **A mosque has its own address, active status and effective-dated congregational timetable** maintained by authorised admin users. A registered venue may be a mosque or Salat centre.
4. **Venue selection cannot be inferred from a common QR code.** AIMS-to-Qiadat lookup identifies the member's **home Qiadat**, not the place of worship. To use an accurate *venue-specific* timetable, the user must choose an active mosque on first use, or optionally tap **Use my location** to suggest the nearest active mosque. Remember the *chosen venue slug* (not coordinates) on that device and allow changing it on every check-in. The optional location suggestion is **not** a required verification step and must have a manual alternative. Never silently assign a Manchester venue because the member belongs to one of the Manchester Qiadats.
5. **Local development test venue:** The owner can create a private, dev-only venue using their own home address and test timetable. It must exist only in a separate dev database, or be injected by a local-only dev fixture. **Never seed the private home address into production, GitHub or production logs.** The user can also test venue selection without entering an address at all.
6. **Design for future location verification**, but do not turn it on in production without an explicit later decision, privacy review and a tested non-GPS fallback. Keep `presence_method` extensible rather than claiming a QR proves presence.
7. **Reporting remains Qiadat-level only** using existing suppression and release controls. No admin individual attendance, AIMS searches, attendee lists or per-mosque person-level reports.

## 2. Existing implementation and gaps

From the reviewed commit:

| Existing | Gap / required change |
|---|---|
| `src/components/AdminVenuesClient.tsx` creates a venue with `{slug,label}` | Add full address fields, active status, editing, archive, verified/unverified state and QR display |
| `src/app/api/admin/venues/route.ts` supports admin GET/POST | Add validation for addresses, update endpoints, authorisation and audit logs |
| `src/components/AdminTimetableClient.tsx` and `src/app/api/admin/timetable/route.ts` persist venue prayer slots | Improve edit/version flow, validation, visibility, venue timetable defaults and upcoming preview |
| `src/app/check-in/page.tsx` renders general check-in UI | Make shared `/check-in` route resolve the selected venue and its live times |
| `src/app/api/check-in/route.ts` requires `{aimsId,venueId,presenceToken}` | Provide an authenticated self-reported Salat path with no presenceToken; derive venue, prayer and timestamp on the server |
| `src/lib/services/checkin.ts` rejects absent session-specific token | Split routine Salat flow from event-specific QR flow; preserve event/session requirements |
| `src/lib/timetable.ts` handles Fajr/Zuhr/Asr/Maghrib/Isha, combined groups and London time | Reuse it, do not duplicate prayer calculation on the client |
| `src/lib/store/gateway.ts`, `src/lib/store/sql.ts`, existing Supabase migrations | Add version-controlled migrations for venue metadata and optional attendance method |
| `src/components/CheckInSuccess.tsx`, `src/components/BadgeUnlockModal.tsx` | Retain existing success and badge behaviour |

**Do not** create a separate application. Update the current Next.js/Supabase code and tests.

## 3. Initial venue register (five publicly identified locations)

These are **candidate seed records**, not confirmation that every venue has approved Saff participation or that each published address is still current. Import as `pending_verification`; a regional administrator must confirm with local Jamaat before enabling production check-ins and should supply each venue's actual congregational prayer times.

| Slug | Display name | Address | Suggested Qiadat association | Status |
|---|---|---|---|---|
| `darul-amaan-manchester` | Darul Amaan Mosque | 15 Greenheys Lane, Hulme, Manchester M15 6NQ, United Kingdom | **Unassigned** — confirm allocation among Manchester Qiadats | Pending |
| `baitul-lateef-liverpool` | Bait-ul-Lateef Mosque | 309 Breck Road, Liverpool L5 6PU, United Kingdom | Liverpool — verify | Pending |
| `baitul-rasheed-blackburn` | Baitul Rasheed Mosque | Pleasington House, Pleasington Street, Blackburn BB2 1UF, United Kingdom | Blackburn — verify | Pending |
| `baitul-aziz-bolton` | Baitul Aziz Community Centre | Jones Street, Horwich, Bolton BL6 7AJ, United Kingdom | Bolton — verify | Pending |
| `baitus-sadiq-rhyl` | Sadiq Mosque / Baitus Sadiq | 19a Warren Road, Rhyl LL18 1DP, United Kingdom | North Wales — verify | Pending |

Supporting public sources:
- North West AMA official four-mosque list: https://northwest.ahmadiyya.uk/
- Darul Amaan official UK Ahmadiyya mosque directory: https://mosques.ahmadiyya.uk/info/darul-aman-mosque-manchester/
- Liverpool, Blackburn and Rhyl address references: https://en.wikipedia.org/wiki/List_of_Ahmadiyya_buildings_and_structures
- Bolton street address: https://masjid4all.com/masjid/baitul-aziz-ahmadiyya-muslim-community-centre-bolton-ama-bolton/
- Rhyl address: https://mapcarta.com/W512110550

**No prayer times are verified by these venue records.** Do not copy the regional example timetable to the five venues and mark it verified. Do not confuse venues with Qiadats. Other Salat centres can be added later.

## 4. Data model and migrations

Extend the existing `saff_private.venues` table with suitable fields (adapt actual column names and roles to current schema):

```text
id uuid (existing, immutable)
slug text UNIQUE (existing, immutable after publication or via redirect)
label text (existing)
address_line_1 text NOT NULL
address_line_2 text NULL
city text NOT NULL
postcode text NOT NULL
country_code text NOT NULL DEFAULT 'GB'
venue_type enum/text ('mosque','salat_centre','community_centre')
qiadat_scope text NULL (optional administrative association, NOT member credit attribution)
latitude decimal NULL
longitude decimal NULL
coordinate_source text NULL
coordinate_checked_at timestamptz NULL
verification_status enum/text ('pending_verification','verified','rejected')
active boolean NOT NULL DEFAULT false
timezone text NOT NULL DEFAULT 'Europe/London'
created_at, updated_at timestamptz
created_by, updated_by uuid NULL (staff auth subject)
```

- Keep existing foreign keys, venues' UUIDs, session/event links and prayer slot relations intact. Add columns through a **new incremental Supabase migration**; never edit already-applied migrations or rerun `db/schema.sql`.
- Preserve history when a venue is archived: soft-disable it, never cascade-delete attendance, prayer slots or historical credits.
- Retain the existing `venue_prayer_slots` effective date schema and attendance uniqueness by member + London prayer date + canonical prayer **across all venues**.
- Add `attendance_method='self_reported'` (or an equivalent constrained column) at the attendance/group or audit layer. No raw member ID/AIMS ID in client logs.
- Only store coordinates for public/approved mosques. For a private dev home venue, store details in an isolated development environment with dev-only access; never place them in seed files committed to Git.
- If optional geocoding is added, never silently accept address-derived coordinates; show the pin to an admin for confirmation and store a source/confirmation timestamp. Missing coordinates are **not** a blocker for trust-based manual venue selection.
- Maintain audit metadata for address and timetable changes. Make address validation practical for Northern Ireland and North Wales; do not restrict to English counties.

## 5. Shared QR generation

### QR URL contract

- Exactly one canonical path: `${APP_BASE_URL}/check-in`.
- Stable across all venues and future venue additions. No expiring token or address in the QR.
- Publicly accessible over **HTTPS** in production and resolvable without admin login.
- QR size at least 1000px PNG for printing, plus clean SVG; sufficient quiet zone and error correction; avoid watermarks and busy central logos.
- In `/admin/qr`, regional admins can preview the destination, generate a QR PNG/SVG, download both, and print an A4 poster. Include a human-readable fallback URL beneath the QR.
- `APP_BASE_URL` is an explicit, approved canonical domain; no untrusted Host header used to construct a QR destination.
- The QR file is regenerated only if the canonical site URL changes, **not** for each venue or Salat.
- The existing `/api/admin/sessions/[id]/qr` short-lived token route remains for event-session workflows but must **not** be used for the shared Salat poster.

### QR and selected venue

```text
Scan same regional QR at any mosque
  -> GET /check-in
  -> active venues list (nearest suggestion only if user opts into geolocation)
  -> choose venue / reuse previously chosen venue after explicit confirmation
  -> server returns this venue's prayer window, no generic hardcoded fallback
  -> enter AIMS ID + verify device ownership as per current approved identity policy
  -> POST /api/check-in/self-reported { aimsId, venueId }
  -> server resolves attendance using this venue's effective-dated prayer slots
  -> atomic DB insert, unique canonical Salat credits, success + private badges
```

A user who has previously visited Manchester should be able to select Liverpool on another day. Choosing a mosque must **never** change their Qiadat membership; it only determines the venue and prayer time used for that check-in.

## 6. Trust-based Salat API and check-in logic

- Introduce a new clearly named endpoint such as `POST /api/check-in/self-reported`, or a discriminated request schema for routine Salat vs in-mosque event check-in. Do not weaken the existing event presence-token validation by ignoring missing tokens everywhere.
- Request body accepts an AIMS ID and a **selected active venue ID** only. No client-submitted prayer, Qiadat, date, attendance method, lat/lon or time.
- Server validates CSRF/origin, rate limits, active verified member/device ownership, current Google-Sheets-synced membership and venue active/verified status. AIMS ID input alone does **not** establish device identity. First-time members use the existing approved enrolment path.
- Server computes London date/time and venue's effective timetable; restrict check-ins to the configured window. If schedule is absent or conflicting, return a clear unavailable state rather than creating an invented timetable.
- Handle Fajr, Zuhr, Asr, Maghrib, Isha; combined prayers with equal time and matching combine groups; Friday Jummah display as canonical Zuhr, plus Asr only if configured. Keep counts distinct: one check-in may award two Salat credits.
- Transactional duplicate prevention must be independent of mosque. An attendance row may be credited only once per member, date and canonical prayer, even if a user changes venue or repeats the QR scan. Already-recorded results do not trigger unlock animations.
- The Qiadat attached to credited attendance comes from membership valid at the prayer time, never from the venue label, postcode, location or browser input.
- If a member attempts check-in outside the schedule, return next prayer time (if known) with no credit. If a venue is inactive, return no availability.
- Show success/badge animations only after backend confirmation. Do not display successful attendance for a rejected or unverified check-in. Visitors outside the roster may see a neutral message but must not create credit/badge or be shown as verified.
- Keep person-level data visible only to its owner. Aggregate reports continue privacy suppression and appropriate anti-differencing safeguards.
- A self-reported check-in is **not** proof of physical presence; product and admin copy should not claim otherwise.

## 7. Admin portal: venue management

### `/admin/venues`

Support list/search and create/edit/archive for venues. Required UI fields:

- Venue name, slug, type, address line 1/2, town/city, postcode, country, active state.
- Optional public coordinates and suggested Qiadat association (clearly distinguished from member Qiadat).
- Verification status: pending/verified; only verified and active venues offered on public check-in.
- Last edited by/at, and a confirmation step for reassigning or archiving an active venue.

Actions:

- **Add mosque/Salat centre:** normalised URL slug, unique, persisted to Supabase.
- **Edit address:** preserve UUID and historical records; version/audit; optionally revalidate coordinates.
- **Archive:** hide from new check-ins but preserve all historical attendance and published releases.
- **Manage times:** deep-link to `/admin/timetable?venueId=<id>`.
- **QR preview:** show same regional QR (not unique code), with explanatory copy.
- **Verification:** regional/authorised operator confirms venue before activation.

Roles: regional/operator may add/edit/activate venues. Local/organiser permissions require explicit scopes before opening create/edit rights. Check authorisation on the API and DB, not only by hiding UI controls. Do not expose internal staff-only fields in the public venue listing.

### API suggestions

```text
GET   /api/admin/venues
POST  /api/admin/venues
PATCH /api/admin/venues/:id
POST  /api/admin/venues/:id/archive
GET   /api/check-in/venues        # public safe fields only, active/verified
GET   /api/check-in/context?venue=<slug>  # timetable, no presence token
POST  /api/check-in/self-reported
GET   /api/admin/qr              # canonical URL + download URLs; authenticated
```

Use Zod, strict request schemas, prepared SQL queries, audit events and safe error messages.

## 8. Admin portal: changing Salat times

Reuse and improve `AdminTimetableClient.tsx`, `timetable.ts` and the existing `venue_prayer_slots` schema:

- Choose venue and see **effective current**, **upcoming** and **historical** schedules separately.
- Add/edit Fajr, Zuhr, Asr, Maghrib and Isha with 24-hour local HH:mm, `Europe/London` display, default ±30-minute check-in windows (editable).
- Configure Friday Jummah as Zuhr label; configure Asr combined with Zuhr/Jummah only when both share the same time and combine group.
- Support future effective dates and temporary overrides (e.g. Ramadan); explicit start/end; confirm before updating active schedules.
- Implement **Edit**, **Duplicate to next season**, **Save as future change**, and **Deactivate future row** rather than only Add/Remove.
- Validate date ranges, non-ambiguous overlapping slots, combined-group consistency, timezone/DST edge cases, midnight crossings and half-open time windows.
- No edits that retroactively change recorded prayers; updates should apply to new windows while preserving historical evidence. Use scheduled versions and controlled correction workflow for past mistakes.
- An active venue with no valid prayer slots cannot accept check-in; show clear admin warning and member-facing unavailable copy.
- Preview "What would be credited at [date/time]" for each venue, using exact same server resolver as live check-in.
- Ensure checked-in credit/prayer follows the **selected venue's** schedule rather than a global example schedule or member's home Qiadat.

## 9. Local test with a private home venue

### Development/test data isolation

- Use separate Supabase **development** project (and test AIMS roster), not the existing live roster and database. `SAFF_DATA_MODE=postgres` points to development DB; never use real membership for dev.
- Permit `SAFF_ENABLE_DEV_VENUE=true` only when `NODE_ENV !== 'production'` and allow explicit dev fixture creation via an authenticated staff-only endpoint or local seed script. Reject this flag in production.
- Let owner enter their address **privately** into a local admin form or `.env.local`; do not ask them to commit it or include it in the public seed file. Suggested label: `Home — local dev only`.
- Create realistic test timetable for the fixture, and synthetic eligible AIMS IDs and verified device enrollment within the dev DB.
- Optionally enable browser geolocation only for a dev **suggest-nearest** test; it is not mandatory or recorded as a verification factor. Never store exact phone location, put it into analytics, or return it in an error.
- Disable and delete the dev test venue from the test environment when testing is complete; have automated CI assert it is absent from production seed and production environment.

### Phone access and QR scanning

1. `npm run dev -- --hostname 0.0.0.0` exposes Next.js on the LAN; the phone and Mac must share Wi-Fi.
2. `http://localhost:3000/check-in` is accessible **only from the computer running Next.js**, not from the phone. A QR with localhost is a desktop/local preview only.
3. For an ordinary QR scan test from a phone on the LAN, generate the QR using the Mac's private IP, e.g. `http://192.168.x.y:3000/check-in`. This tests page routing, check-in form and camera scanning; it is not a public/production URL.
4. For browser geolocation from a phone, use an approved **HTTPS** development tunnel or HTTPS staging domain with a separate development backend. Insecure `http://192.168.x.y` is generally not a secure context for geolocation. Never make a local dev tunnel point to production data.
5. QR generation must accept the base URL as input and produce PNG/SVG with that exact destination. Do not hardcode the developer's home address or LAN IP.

### Suggested dev test cases

- Choose dev test venue, first check-in earns First Step badge, duplicate yields already recorded and no duplicate animation.
- Change venue in the UI and repeat same canonical prayer → no second credit.
- Change dev timetable to a valid future slot → check-in uses changed time without rebuild; old attendance remains unchanged.
- Missing/invalid venue, missing timetable, inactive venue, expired membership and mismatched verified device → safe rejection.
- Combined Zuhr+Asr → one submission, two canonical credits and correct labels.
- Friday Jummah and BST/GMT dates → exact Europe/London dates and time windows.
- If optional geolocation enabled, allow and deny permission; denial falls back to manual selection without blocking trust-based check-in.

## 10. Production/deployment and security

- Use a stable HTTPS domain; configure `APP_BASE_URL` precisely. Deploy the Next.js frontend/API to Vercel and use Supabase PostgreSQL; public `/check-in` must not be blocked by deployment-level authentication.
- Do not log AIMS IDs, full device identifiers, GPS positions, cookies, private addresses, authentication codes or raw check-in bodies. Add shared rate limiting and abuse monitoring mindful of shared mosque Wi-Fi.
- Enforce regional/local admin scopes and MFA for privileged changes. Audit venue creation/address edits/timetable changes/export actions. Maintain CSRF checks and secure cookies.
- Do not allow synthetic members, home fixture, `dev/check-in` or test-only routes/flags in production. Preserve approved report releases and Qiadat-level suppression.
- Maintain independent nonproduction and production DB credentials, OAuth/Auth redirect URLs, and secrets; do not commit `.env.local` or service account JSON.
- Validate canonical QR URL and scan with iOS Camera and Android camera before printing posters. Print a short URL under the code for accessibility and fallback.
- Address accuracy and prayer times must be confirmed locally before activating each live mosque. Only a regional admin can approve activation after verification.

## 11. Acceptance criteria / definition of done

- **QR-01:** Every printed QR has identical bytes (same URL), opens `/check-in` from iOS/Android once deployed, and remains valid after changing venue timetables.
- **QR-02:** The general check-in works in real PostgreSQL mode without a temporary QR/presence token for *Salat*, while event check-ins retain their own secure flow.
- **VEN-01:** Initial five venues can be reviewed in admin; no candidate automatically enabled without local confirmation.
- **VEN-02:** Regional admin creates, edits, verifies and archives a mosque with full address; updated details persist; archive doesn't delete history.
- **VEN-03:** Same QR can access a newly activated mosque with no QR regeneration.
- **SCHED-01:** Regional admin can edit a mosque's five prayers, combined groups, Friday Jummah and effective dates; changes take effect correctly.
- **SCHED-02:** Check-in uses the selected mosque's *current* timetable, not a default generic regional timetable.
- **PRIV-01:** Selecting a venue never reveals or changes member's Qiadat; reports remain Qiadat-level and small group suppression remains intact.
- **DUP-01:** Same member/date/canonical prayer in two mosques yields one credit only, including concurrent requests.
- **DEV-01:** Dev-only private home venue and test roster work without Docker against an isolated development Supabase project; no home address is committed/deployed.
- **DEV-02:** Mac-local QR works at `localhost`; user can regenerate a LAN or HTTPS-dev QR via script and scan on phone.
- **SEC-01:** Production rejects any dev fixture/unsafe authentication or synthetic fallback. Admin authorisation/audit and secure transport are tested.
- **QA-01:** `npm run lint`, `npm run typecheck`, `npm test`, integration check-in tests and `npm run build` pass. Test migrations on staging before applying production updates.

## 12. Implementation sequence

1. **DB / venue CRUD:** Add address/status fields with migration, admin API and UI, seed five candidates as pending. Do not touch historical attendance.
2. **Scheduling:** Add proper edit/version workflows and timetable preview. Admin confirms each mosque's actual times.
3. **Shared QR:** Add `/admin/qr`, regional QR PNG/SVG and poster, ensure public `/check-in` landing works.
4. **Self-reported check-in:** Add dedicated no-presence-token *Salat* API with current device verification and server-side venue timetable; retain event-specific flow.
5. **Dev testing:** Private dev home fixture, synthetic test members, phone QR through LAN/HTTPS test tunnel, acceptance tests.
6. **Pilot/deploy:** Verify admin roles, reporting privacy, TLS, rate limiting, monitoring and deployment. Activate confirmed venues only; print poster after production URL is fixed.

## 13. Ready-to-paste Cursor task

> Implement the requirements in `saff-venue-qr-requirements.md` against the current Saff repo. Preserve the existing Next.js UI, Supabase repositories, member enrolment, five-prayer resolver, combined Zuhr/Asr and Jummah handling, check-in animation, badges and Qiadat-level-only reporting. Use ONE permanent region-wide QR pointing to `APP_BASE_URL/check-in`. Add admin venue addresses/edit/archive/verification and full admin timetable editing. Provide an optional opt-in nearest-mosque suggestion with manual venue selection; trust-based Salat attendance must not require GPS or any rotating token. Add a dedicated self-reported Salat API instead of disabling event token security. Keep the private home-address fixture and all test data only in an isolated dev environment. Add versioned migration(s), tests, QR PNG/SVG generator and poster preview, and document deployment. Do not silently assign a venue from the member's Qiadat. Finish by reporting modified files, migrations, test results and any open approval decisions. Do not import real data or activate unverified venues.
