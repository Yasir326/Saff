# Saff — Self-Registered Profiles Without AIMS

**Engineering implementation document (v1.0)**  
**Repository:** https://github.com/Yasir326/Saff  
**Reviewed revision:** `72c3fe56e9c3940dcb3a90c95499dbb410cbca5b` (main, 23 November 2026)  
**Prepared:** 1 December 2026  
**Scope:** Next.js/TypeScript, Supabase PostgreSQL, check-in, Qiadat membership, badges, reporting, admin UI, and deletion of legacy AIMS-derived data.

> **Status: implementation specification and reviewed code examples, NOT merged code or an executed migration.** All examples must be integrated, tested, and reviewed before release. A server-side random ID tied to religious attendance is still pseudonymous personal data. The National guidance supplied by the project owner requires IT Committee/data-protection review, and restricts hosting of apps collecting member data to approved IT systems. No production launch, migration of real records, or Atfal onboarding without those approvals.

## A. Decisions and non-negotiable requirements

1. **No AIMS anywhere in new member journeys:** no AIMS input, roster/Google Sheets read, AIMS hash, preloaded roster, or AIMS-based enrolment.
2. **Use existing `saff_private.members.id` UUID** as the internal Saff profile identifier. The database generates the UUID (`gen_random_uuid()`). Do **not** expose it as an authentication credential or allow a client to choose it.
3. **Member picks exactly one Qiadat** from the existing 11 authoritative Qiadats at registration. Store it in the existing effective-dated `saff_private.memberships` table. Mosque choice is separate and does **not** determine Qiadat.
4. **Cohort = `khadim` or `tifl`.** Store it on the member row and snapshot it onto each attendance row for historical reporting. Atfal registration must be **disabled by default** pending an approved parent/guardian and safeguarding flow. An attestation checkbox by itself is not proof of parental consent.
5. **One browser session = one signed-in Saff profile** initially. Use the existing opaque session token stored as a SHA-256 hash in `member_devices`, with an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Do not use localStorage UUID as the only authentication factor. A new browser/device cannot prove it belongs to the same person without recovery.
6. **Trust-based check-in stays:** the same permanent regional QR opens `/check-in`; a member chooses the mosque (remembered locally), and Saff applies that venue's configured prayer timetable. Do not require GPS, venue QR tokens or AIMS IDs for ordinary check-in.
7. **Keep streaks, badges and animations** backed by the same member UUID. Existing duplicate-per-prayer constraints remain.
8. **Honest reports:** without a comprehensive membership roster, no "percentage of all eligible Khuddam" can be calculated. Report registered Saff profiles, participating profiles and self-reported prayer credits. Distinguish Khuddam and Atfal and retain suppression.
9. **Legacy removal is a separate operation.** Expand database support and develop/testing first; purge legacy AIMS-derived data only after inspecting actual data, approving retention/deletion, verifying all application dependencies have been removed, and testing rollback/backup procedures.
10. **Pause legacy flows before migration:** disable real membership sync and AIMS enrolment immediately in the deployed app; keep new registration gated until National IT approval.

## B. Confirmed current code and schema

These findings are from the repository revision above, **not** from a live database inspection.

| Area | Existing behaviour | Required update |
|---|---|---|
| `saff_private.members` | `id uuid DEFAULT gen_random_uuid()`, `aims_digest bytea NOT NULL`, `key_version integer NOT NULL` | Keep UUID; add `cohort` and `registration_source`; later remove the AIMS columns. |
| `saff_private.memberships` | Effective-dated `member_id → qiadat`, overlap exclusion constraint | Reuse; initial row created during self-registration. |
| `saff_private.member_devices` | Member-bound hashed bearer tokens, with expiry/revocation | Reuse; support creation and recovery for new profiles. |
| `saff_private.attendance` | Member, Qiadat, session, occurrence and method | Keep; snapshot cohort; derive Qiadat from membership at **actual check-in time**. |
| `attendance_one_salat` | Unique `(member_id, salat_occurrence_id)` for Salat | Preserve. One profile cannot claim the same prayer twice, even at another mosque. |
| `src/lib/services/checkin.ts` | Calls `normalizeAimsId()`, `digestAimsHex()` and `findRosterMember()` | Replace with authenticated member UUID and active membership lookup. |
| `src/app/api/check-in/self-reported/route.ts` | POST body `{ aimsId, venueId }` | POST body `{ venueId }`; require cookie session. |
| `src/app/api/check-in/route.ts` | POST body `{ aimsId, venueId, presenceToken? }` | POST body `{ venueId, presenceToken? }`; require cookie. |
| `src/components/CheckInForm.tsx` | AIMS input and assisted device verification | Remove AIMS input; show Register/Profile and Confirm Attendance. |
| `src/lib/services/auth.ts` | Has `getVerifiedMember`, `setMemberSession`, device cookie helpers | Reuse; expose a cookie-only setter so registration can create profile, membership and device **in one DB transaction**. |
| `src/lib/store/sql.ts`, `gateway.ts`, `memory.ts`, `types.ts` | AIMS-aware member repository and demo fixtures | Add self-registration methods, remove AIMS dependencies and update synthetic path. |
| `src/lib/services/release.ts`, `admin-report.ts`, `report-export.ts` | Eligible-member denominator comes from AIMS roster memberships | Use *registered opt-in Saff profiles* and clearly change labels/definition version. |
| `src/lib/services/roster-sync.ts`, `google-sheets.ts`, `roster.ts`, `aims.ts` | Reads and hashes AIMS roster | Remove after the replacement is operational. |
| `vercel.json` | Schedules `/api/jobs/roster-sync` and `/api/jobs/release` | Remove roster-sync job; retain report job after report v2 verification. |

## C. Target flow

**First visit:** scan regional QR → `/check-in` → (if no current member session) register → choose Qiadat + cohort → submit → backend creates member UUID, membership, preference, device, recovery code transactionally → sets secure browser cookie → show recovery code **once** → choose mosque → check in during configured window.

**Later visit:** scan same QR → cookie resolves `member_id` → choose/remember mosque → confirm prayer → server uses member ID and authoritative current Qiadat → inserts attendance once → computes progress and new badges → current animations run.

**Changed/lost phone:** member enters a long random one-use recovery code → atomically rotates the recovery code and session token → revokes older sessions (policy choice) → restores the same member UUID and badges. Recovery codes are secrets; never include them in analytics, URLs or logs.

**Shared family phone:** do **not** offer a dropdown that sends arbitrary UUIDs. Until secure multi-profile support is reviewed, one browser profile holds one member. Document use of a separate browser profile or wait for a parent/guardian-controlled switch design.

## D. Database migration: EXPAND (development first)

**New file:** `supabase/migrations/20261201000100_self_registered_profiles.sql`  
**Full SQL is also included as a separate file in this kit**, and reproduced here for the implementation brief.

```sql
BEGIN;

ALTER TABLE saff_private.members
  ADD COLUMN registration_source text NOT NULL DEFAULT 'legacy_aims',
  ADD COLUMN cohort text,
  ADD COLUMN guardian_attested_at timestamptz,
  ADD COLUMN registration_disabled_at timestamptz;

ALTER TABLE saff_private.members
  ADD CONSTRAINT members_registration_source_check
    CHECK (registration_source IN ('legacy_aims', 'self_registered')),
  ADD CONSTRAINT members_cohort_check
    CHECK (cohort IN ('khadim', 'tifl'));

-- Permit new records without AIMS-derived columns. The old data is NOT deleted.
ALTER TABLE saff_private.members
  ALTER COLUMN aims_digest DROP NOT NULL,
  ALTER COLUMN key_version DROP NOT NULL;

ALTER TABLE saff_private.members
  ADD CONSTRAINT self_registered_members_have_no_aims
    CHECK (
      registration_source <> 'self_registered' OR
      (aims_digest IS NULL AND key_version IS NULL AND cohort IS NOT NULL)
    );

ALTER TABLE saff_private.attendance
  ADD COLUMN cohort text,
  ADD CONSTRAINT attendance_cohort_valid CHECK (cohort IN ('khadim', 'tifl'));

CREATE TABLE saff_private.profile_recovery_codes (
  member_id uuid PRIMARY KEY REFERENCES saff_private.members(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  rotated_at timestamptz,
  last_recovered_at timestamptz,
  expires_at timestamptz NOT NULL
);
ALTER TABLE saff_private.profile_recovery_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE saff_private.profile_recovery_codes
  FROM PUBLIC, anon, authenticated, service_role;

-- Same enforcement as the original attendance trigger, but the effective
-- membership is now checked at the actual check-in instant. This is essential
-- when somebody registers during a post-prayer check-in window.
CREATE OR REPLACE FUNCTION saff_private.derive_attendance_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = saff_private, pg_catalog AS $$
DECLARE
  s saff_private.sessions%ROWTYPE;
  q text;
  member_cohort text;
  check_in_instant timestamptz;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (
      NEW.member_id, NEW.session_id, NEW.qiadat,
      NEW.cohort, NEW.salat_occurrence_id,
      NEW.checked_in_at, NEW.receipt
    ) IS DISTINCT FROM (
      OLD.member_id, OLD.session_id, OLD.qiadat,
      OLD.cohort, OLD.salat_occurrence_id,
      OLD.checked_in_at, OLD.receipt
    ) THEN
      RAISE EXCEPTION 'Attendance identity is immutable';
    END IF;
    RETURN NEW;
  END IF;

  check_in_instant := clock_timestamp();
  SELECT * INTO STRICT s FROM saff_private.sessions
    WHERE id = NEW.session_id FOR SHARE;
  IF s.status <> 'open'
     OR check_in_instant < s.opens_at
     OR check_in_instant >= s.closes_at THEN
    RAISE EXCEPTION 'Session unavailable';
  END IF;

  SELECT ms.qiadat INTO STRICT q
    FROM saff_private.memberships ms
   WHERE ms.member_id = NEW.member_id
     AND ms.effective_from <= check_in_instant
     AND (ms.effective_to IS NULL OR ms.effective_to > check_in_instant);

  SELECT m.cohort INTO member_cohort
    FROM saff_private.members m WHERE m.id = NEW.member_id;

  NEW.salat_occurrence_id := s.salat_occurrence_id;
  NEW.qiadat := q;
  NEW.cohort := member_cohort;
  NEW.checked_in_at := check_in_instant;
  NEW.status := 'present';
  RETURN NEW;
END
$$;


COMMIT;
```

**Why change the trigger's membership timestamp?** Today, both `recordSalatCredits()` and the `derive_attendance_identity` trigger check for a membership effective at the *scheduled prayer time*. A member who registers 15 minutes after a prayer begins could therefore fail their first check-in despite being within the allowed check-in window. The supplied migration replaces the trigger to use the actual insertion/check-in instant; the TypeScript repository must use the same rule.

**Important schema details:**

- Preserve `memberships` exclusion constraint; it prevents overlapping Qiadat memberships for one member.
- Preserve the `attendance_one_salat` index and the session/occurrence integrity triggers.
- `attendance.cohort` is nullable for legacy records, not retroactively guessed.
- New profiles have `registration_source='self_registered'`, `aims_digest=NULL`, `key_version=NULL` and a valid `cohort`.
- The existing `member_devices`, `member_preferences`, `member_badges`, `badge_notifications`, venues and prayer-slot tables stay.
- The recovery table is private; access only through server-side DB code. Existing `saff_private` schema permissions stay restricted.
- Add a feature flag `FEATURE_SELF_REGISTRATION=0` in production by default. The SQL migration creates the ability to register, not permission to launch.

## E. TypeScript changes — worked code examples

The snippets below are **implementation templates**. Wire the imports into the current modules, implement gateway/synthetic equivalents, and typecheck the full project. Do not assume replacing one function is enough to complete the migration.

### E1. `src/lib/store/types.ts`

Replace the `Member` type. `Membership` and `MemberDevice` can remain as they are.

```ts
export type MemberCohort = 'khadim' | 'tifl';
export type Member = {
  id: string; // internal UUID, not an authentication secret
  cohort: MemberCohort | null; // NULL only for unconverted legacy rows
  registrationSource: 'legacy_aims' | 'self_registered';
  createdAt: string;
};

export type SaffProfile = {
  memberId: string;
  qiadat: string;
  cohort: MemberCohort;
};
```

Remove `aimsDigestHex` and `keyVersion` **after** old code/fixtures are retired. Until the contract stage, legacy-only SQL may still reference the old columns internally.

### E2. `src/lib/store/sql.ts` — create a profile and session atomically

Your current `withTransaction()` uses a transaction-scoped `AsyncLocalStorage<PoolClient>`. Reuse it. `createDevice()` already uses the transaction-aware `db()` function, so inserting the session hash participates in the same transaction.

```ts
import type { MemberCohort } from './types';

export type CreateSaffProfileInput = {
  qiadat: string;
  cohort: MemberCohort;
  sessionTokenHashHex: string;
  sessionExpiresAt: Date;
  recoveryTokenHashHex: string;
  recoveryExpiresAt: Date;
  guardianAttested: boolean;
};

export async function createSaffProfile(
  input: CreateSaffProfileInput,
): Promise<string> {
  return withTransaction(async () => {
    // qiadats FK prevents a made-up Qiadat;
    // route schema must also validate against the 11 known slugs.
    const created = await db().query(
      `INSERT INTO saff_private.members
         (registration_source, cohort, guardian_attested_at)
       VALUES ('self_registered', $1, CASE WHEN $2 THEN now() END)
       RETURNING id`,
      [input.cohort, input.guardianAttested],
    );
    const memberId = String(created.rows[0].id);

    await db().query(
      `INSERT INTO saff_private.memberships
         (member_id, qiadat, effective_from)
       VALUES ($1, $2, now())`,
      [memberId, input.qiadat],
    );
    await db().query(
      `INSERT INTO saff_private.member_preferences(member_id)
       VALUES ($1)`,
      [memberId],
    );
    await createDevice(
      memberId,
      input.sessionTokenHashHex,
      input.sessionExpiresAt,
    );
    await db().query(
      `INSERT INTO saff_private.profile_recovery_codes
         (member_id, token_hash, expires_at)
       VALUES ($1, decode($2, 'hex'), $3)`,
      [memberId, input.recoveryTokenHashHex,
        input.recoveryExpiresAt.toISOString()],
    );
    return memberId;
  });
}
```

Add this function to `src/lib/store/gateway.ts`. Its synthetic branch must create the same member, membership, preferences, device and recovery record in memory; never use a production DB fallback to synthetic data.

### E3. `src/lib/services/auth.ts` — secure cookie helper

Reuse `hashToken()` and `newOpaqueToken(32)` from `src/lib/config.ts`. The existing `setMemberSession()` creates a new device record and cookie. For registration, the new profile transaction **already** created the device record, so create a cookie-only helper without duplicating that insertion.

```ts
export async function setMemberCookie(
  rawToken: string,
  expiresAt: Date,
): Promise<void> {
  const jar = await cookies();
  jar.set(memberCookieName(), rawToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}
```

Keep `getVerifiedMember()` as the sole identity resolver for member endpoints. Its current `findDevice()` already filters `revoked_at IS NULL` and `expires_at > now()`; add checks that the member is not `registration_disabled_at` and has an active `self_registered` profile. Do not expose a private member ID in public reports.

### E4. New `src/app/api/me/register/route.ts`

Provide a feature-gated, rate-limited, same-origin endpoint. Use `isQiadatSlug()` from `src/lib/qiadats.ts` and the existing server-only gateway (`createSaffProfile` must be exported from it).

```ts
import { z } from 'zod';
import { isQiadatSlug } from '@/lib/qiadats';
import { hashToken, newOpaqueToken } from '@/lib/config';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { getVerifiedMember, setMemberCookie } from '@/lib/services/auth';
import { createSaffProfile } from '@/lib/store/gateway';

const schema = z.object({
  qiadat: z.string().refine(isQiadatSlug),
  cohort: z.enum(['khadim', 'tifl']),
  guardianAttested: z.boolean().optional(),
}).strict();

export async function POST(request: Request) {
  if (process.env.FEATURE_SELF_REGISTRATION !== '1') return genericError(503);
  if (!validateOrigin(request)) return genericError(403);
  if (await getVerifiedMember()) return privateJson({ registered: true });

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (!(await rateLimit(`saff-register:${ip}`, 5, 3600_000)).ok) {
    return genericError(429);
  }

  let body: unknown;
  try { body = await request.json(); }
  catch { return genericError(400); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return genericError(400);
  const { qiadat, cohort, guardianAttested } = parsed.data;

  if (cohort === 'tifl') {
    if (process.env.FEATURE_ATFAL_REGISTRATION !== '1') return genericError(403);
    if (!guardianAttested) return genericError(400);
    // Approved guardian/safeguarding workflow must run here before registration.
    // Do not treat this Boolean alone as verified consent.
  }

  const session = newOpaqueToken(32);
  const backup = newOpaqueToken(32);
  const sessionExpiresAt = new Date(Date.now() + 90 * 86400_000);
  const recoveryExpiresAt = new Date(Date.now() + 365 * 86400_000);

  await createSaffProfile({
    qiadat, cohort,
    guardianAttested: Boolean(guardianAttested),
    sessionTokenHashHex: hashToken(session).toString('hex'),
    sessionExpiresAt,
    recoveryTokenHashHex: hashToken(backup).toString('hex'),
    recoveryExpiresAt,
  });
  await setMemberCookie(session, sessionExpiresAt);

  // Show ONCE and do not log. Add secure recovery-code renewal while logged in.
  return privateJson({ registered: true, recoveryCode: backup }, { status: 201 });
}
```

**Implementation details to complete:** Server gate for children (not just a checkbox); origin/CSRF tests; registration cooldown and duplicate-request handling (two concurrent anonymous tabs can create separate profiles); user-friendly recovery-code display with instructions not to share it; cookie write tests; sensible abuse limits; disabled-profile handling. Do not log registration payloads, IP addresses longer than necessary, or recovery codes. The example uses the existing rate limiter, which has a shared PostgreSQL implementation.

### E5. Change `src/app/api/check-in/self-reported/route.ts`

Remove the `aimsId` request field; authenticate first, then derive identity from the secure cookie.

```ts
const bodySchema = z.object({ venueId: z.string().uuid() }).strict();

export async function POST(request: Request) {
  if (!featureFlags().checkIn) return genericError(503);
  if (!validateOrigin(request)) return genericError(403);

  const member = await getVerifiedMember();
  if (!member) return genericError(401, 'Register or recover your profile.');

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (!(await rateLimit(`checkin:ip:${ip}`, 30, 60_000)).ok) {
    return genericError(429);
  }

  let body: unknown;
  try { body = await request.json(); }
  catch { return genericError(400); }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return genericError(400);

  if (!(await rateLimit(`checkin:member:${member.memberId}`, 10, 60_000)).ok) {
    return genericError(429);
  }

  const result = await performSelfReportedCheckin({
    memberId: member.memberId,
    venueId: parsed.data.venueId,
  });
  if ('error' in result) return genericError(result.error === 'conflict' ? 409 : 400);
  // Preserve existing response mapping for checked_in, already_recorded,
  // unavailable, progress, newBadges, celebrationsEnabled and creditsAdded.
  return privateJson(result);
}
```

In `src/lib/services/checkin.ts` replace the old lookup logic:

```diff
- import { normalizeAimsId, digestAimsHex } from '../aims';
- import { getAimsHmacKey } from '../config';
- const aims = normalizeAimsId(input.aimsId);
- const member = await findRosterMember(aims);
- if (verifiedMemberId && member && member.id !== verifiedMemberId) ...
+ // input.memberId comes only from the server-validated session cookie.
+ const memberId = input.memberId;
+ const membership = await activeMembershipAt(memberId, now.toISOString());
+ if (!membership) return { error: 'bad_request' };
```

Continue to call `withMemberTransaction(memberId, ...)`, `recordSalatCredits({ memberId, ... })`, `evaluateNewBadges(memberId)`, `awardBadges(memberId, ...)`, `computeProgress(memberId)` and `getPreferences(memberId)` as the old code already does. Keep the `resolveScheduledCheckIn()` venue-specific timetable and prayer window validation. Also update the *session-token* check-in path and its API request schema. Never accept a `memberId`, `qiadat`, or `cohort` from the client on check-in.

**Important:** In `src/lib/store/sql.ts`, change `recordSalatCredits()`'s `activeMembershipAt(input.memberId, at)` to use the **check-in instant**, consistent with the migrated database trigger. Keep prayer time `at` for session and occurrence calculations, not member identity. The trigger always derives the authoritative Qiadat/cohort; the input values should not be trusted.

### E6. New `GET /api/me/profile` and UI changes

Implement a server-only repository `getSaffProfile(memberId)` joining `members` and the currently active `memberships` row. Return only the member's own `qiadat`, `cohort`, and registration status. Example API:

```ts
export async function GET() {
  const member = await getVerifiedMember();
  if (!member) return genericError(401);
  const profile = await getSaffProfile(member.memberId);
  if (!profile) return genericError(401);
  return privateJson({
    qiadat: profile.qiadat,
    cohort: profile.cohort,
    registered: true,
  });
}
```

Frontend changes:

- `/check-in`: if no valid session, show **Create a Saff profile** and **Recover existing profile** before check-in.
- Registration form: select Qiadat from the official 11 options; choose cohort, with Atfal disabled until approved. No name, date of birth, phone number, email, or AIMS input.
- After registration: display recovery code once with copy/save guidance. Explain the code grants access to that profile.
- `src/components/CheckInForm.tsx`: remove `aimsId`, `initialAimsId`, AIMS input, `verifyLocally()` and link to staff enrolment. Change `submitCheckIn(...)` to send `{ venueId }` for self-reported and `{ venueId, presenceToken }` for organiser sessions. Keep `CheckInSuccess`, `BadgeUnlockQueue`, `progress` and duplicate responses unchanged.
- `src/components/VenueChooser.tsx`: keep stored `saff-venue-slug` only as convenience; choosing a mosque must never mutate the registered Qiadat.
- `/me`, `/me/badges`, `/me/settings`: work from cookie member ID, not a client-provided UUID. Show Qiadat and cohort privately.
- Update public help/poster instructions to "Scan QR → register once → select mosque → confirm Salat"; no AIMS mention.

### E7. Profile recovery (must be implemented before general availability)

**New `POST /api/me/recover`** receives `{ recoveryCode }` only. It should be rate-limited and validated with `validateOrigin()`. In a single DB transaction:

1. Hash the submitted high-entropy token with `hashToken()`.
2. Atomically update the matching **unexpired** `profile_recovery_codes` row to a freshly generated hash and new expiry, returning its `member_id` (the update acquires a row lock). Reject when no row matches.
3. Revoke previously active `member_devices` sessions for that member, according to your recovery policy.
4. Insert the replacement device session hash and expiry.
5. Commit. Only then issue the new `HttpOnly` cookie and return the **new** recovery code once.

**Repository function template (`src/lib/store/sql.ts`):** the code below relies on the existing transaction-aware `db()` and `createDevice()` helpers, so both rotation and session issuance happen atomically.

```ts
export async function recoverSaffProfile(input: {
  submittedHashHex: string;
  newRecoveryHashHex: string;
  newRecoveryExpiresAt: Date;
  newSessionHashHex: string;
  newSessionExpiresAt: Date;
}): Promise<string | null> {
  return withTransaction(async () => {
    const recovered = await db().query(
      `UPDATE saff_private.profile_recovery_codes
       SET token_hash = decode($2, 'hex'), rotated_at = now(),
           last_recovered_at = now(), expires_at = $3
       WHERE token_hash = decode($1, 'hex') AND expires_at > now()
       RETURNING member_id`,
      [input.submittedHashHex, input.newRecoveryHashHex,
       input.newRecoveryExpiresAt.toISOString()],
    );
    if (!recovered.rows[0]) return null;
    const memberId = String(recovered.rows[0].member_id);
    await db().query(
      `UPDATE saff_private.member_devices SET revoked_at = now()
       WHERE member_id = $1 AND revoked_at IS NULL`,
      [memberId],
    );
    await createDevice(memberId, input.newSessionHashHex,
      input.newSessionExpiresAt);
    return memberId;
  });
}
```

**Route template (`src/app/api/me/recover/route.ts`):**

```ts
import { z } from 'zod';
import { hashToken, newOpaqueToken } from '@/lib/config';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { setMemberCookie } from '@/lib/services/auth';
import { recoverSaffProfile } from '@/lib/store/gateway';

const schema = z.object({ recoveryCode: z.string().min(32).max(128) }).strict();

export async function POST(request: Request) {
  if (process.env.FEATURE_SELF_REGISTRATION !== '1') return genericError(503);
  if (!validateOrigin(request)) return genericError(403);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (!(await rateLimit(`saff-recover:${ip}`, 5, 3600_000)).ok) return genericError(429);

  let input: unknown;
  try { input = await request.json(); }
  catch { return genericError(400); }
  const parsed = schema.safeParse(input);
  if (!parsed.success) return genericError(400);

  const sessionToken = newOpaqueToken(32);
  const recoveryToken = newOpaqueToken(32);
  const sessionExpiresAt = new Date(Date.now() + 90 * 86400_000);
  const recoveryExpiresAt = new Date(Date.now() + 365 * 86400_000);
  const memberId = await recoverSaffProfile({
    submittedHashHex: hashToken(parsed.data.recoveryCode).toString('hex'),
    newRecoveryHashHex: hashToken(recoveryToken).toString('hex'),
    newRecoveryExpiresAt: recoveryExpiresAt,
    newSessionHashHex: hashToken(sessionToken).toString('hex'),
    newSessionExpiresAt: sessionExpiresAt,
  });
  if (!memberId) return genericError(400, 'Invalid or expired recovery code.');
  await setMemberCookie(sessionToken, sessionExpiresAt);
  return privateJson({ recovered: true, recoveryCode: recoveryToken });
}
```

The gateway must expose `recoverSaffProfile()` and the synthetic store must implement the corresponding test path. Handle timeouts/DB errors without leaking any token, avoid user enumeration and log only generic failure codes.

A compact transactional SQL pattern for step 2:

```sql
UPDATE saff_private.profile_recovery_codes
SET token_hash = decode($2, 'hex'),
    rotated_at = now(),
    last_recovered_at = now(),
    expires_at = $3::timestamptz
WHERE token_hash = decode($1, 'hex')
  AND expires_at > now()
RETURNING member_id;
```

Here `$1` is the submitted code hash, `$2` is the new code hash and `$3` is the next expiry. Do not generate or reveal the code via a GET query string. Add an authenticated rotation endpoint so a member whose recovery code expires can obtain a new one while they still have a valid session.

### E8. Qiadat changes

Keep Qiadat effective-dated. Implement a checked, rate-limited `PATCH /api/me/profile` to request a Qiadat change only under a documented policy (for example, a reasonable cooldown plus confirmation). Do **not** overwrite past `memberships` or change `attendance.qiadat`. A transaction should close the prior membership at a single timestamp and open a new membership at that timestamp, preserving the exclusion constraint. Consider preventing rapid transfers intended to manipulate the leaderboard.

The member's selected Qiadat is **self-declared** and must be labelled as such in reports. It is not verified membership in the national Jama'at register.

## F. Reports, leaderboard and exports — definition v2

**Current issue:** `src/lib/services/release.ts` and `admin-report.ts` calculate `eligible` from AIMS-derived roster membership. That is no longer a valid measure once roster sync is removed.

For the first iteration, retain the internal `eligible`, `participants` and `rate` SQL columns **for compatibility**, but redefine and relabel them in all API/UI/export outputs as follows:

| Existing internal column | New definition and public label |
|---|---|
| `eligible` | **Registered Saff profiles** for the selected cohort/Qiadat during the reporting period; not all eligible Khuddam. |
| `participants` | **Active registered profiles** with at least one self-reported Salat in that period. |
| `credits` | **Self-reported Salat credits** (Zuhr/Asr combined = 2 credits under existing rule). |
| `rate` | **Registered-profile participation (%)** = active profiles / registered profiles, not overall Qiadat participation. |
| `rank` | Rank based on the newly defined approved aggregate metric, not legacy roster rates. |

- Change `buildAndApproveRelease()` to write `definitionVersion: 2` and update release retrieval (`findExactRelease`) to require that definition version. This prevents version-1 legacy releases from silently appearing in the new dashboard.
- Filter the `reportSource()` membership and attendance queries through `saff_private.members` with `registration_source='self_registered'`. Exclude disabled profiles. For attendance, use `attendance.cohort` when filtering historical cohorts, not the member's current cohort.
- Keep the existing suppression thresholds as a **baseline**, but review adjacent periods, cohort filters, small Qiadats and differencing before publishing any report. Don't show identifying rows or individual histories in admin UI/export.
- Add a `cohort` filter for Khuddam / Atfal, subject to approval. If Atfal's groups are too small for safe disclosure, suppress those aggregates entirely.
- Update `src/lib/services/report-export.ts` headers and worksheet labels: replace every **"Eligible Khuddam"** with **"Registered Saff profiles"**, and replace **"Participation percent"** with **"Registered-profile participation %"**. Clearly note that reporting is self-reported and Qiadat/cohort are self-selected.
- Admin role scope continues to apply server-side in `/api/admin/reports` and export endpoints.
- Unregister the roster sync cron and suspend release generation until this definition change is deployed and checked.
- If you prefer to rename database columns (e.g., `eligible` → `registered_profiles`), do that as a **separate contract migration** after all consumers have changed; PostgreSQL checks, selects, exports and tests must all change together.

## G. Legacy AIMS removal — separate, controlled CONTRACT stage

**Never automatically drop AIMS data in the same migration that first introduces self-registration.** Confirm whether the live DB contains AIMS-derived rows, and agree what must be retained/deleted with National IT and the data controller.

The kit includes `manual_legacy_purge_AFTER_APPROVAL.sql`, deliberately outside `supabase/migrations/`. It provides **read-only inventory queries** and commented-out example destruction commands to be reviewed, not run as part of deployment.

After approval and full cutover, remove these code paths:

```text
src/lib/aims.ts
src/lib/roster.ts
src/lib/roster-plan.ts
src/lib/google-sheets.ts
src/lib/services/roster-sync.ts
src/lib/services/enrol.ts  (replace with recovery service)
src/components/AdminRosterClient.tsx
src/components/EnrolForm.tsx
src/app/admin/roster/
src/app/api/admin/roster/
src/app/api/jobs/roster-sync/
src/app/api/admin/enrolment/
src/app/api/me/enrol/
```

Also remove/replace the AIMS-related development routes, demo roster fixtures, imports, methods and tests in `gateway.ts`, `memory.ts`, `sql.ts`, `config.ts`, `db/requirements.md`, posters and README. Remove `GOOGLE_*`, `AIMS_HMAC_KEY_BASE64` and `AIMS_HMAC_KEY_VERSION` from Vercel after the code no longer references them; do not remove any other required keys (such as the session/presence signing and cron secrets).

**Before irreversible deletion** inventory: legacy member records, membership history, attendance, badges, member devices, enrolment codes, roster staging and run tables, audit event references, old aggregate releases, logs, exports, copies and database backups. Deleting a member cascades several direct FK records but **does not automatically clean every secondary data store or aggregate**. Record what is deleted, what is retained, and its approved retention period. Rehearse on a development clone and verify monitoring and rollback.

## H. Implementation order and rollout gates

### Phase 0 — Containment / National guidance

- Set production `FEATURE_CHECKIN=0` and stop live AIMS enrolment and roster sync while guidance is being resolved.
- Remove the roster-sync cron before the next production deployment. Confirm it is actually absent from the Vercel deployment settings.
- Keep staff Auth, mosque management and non-sensitive UI available if authorised.
- Obtain IT Committee review for Supabase/Vercel architecture and processing of pseudonymous religious-attendance data. Seek separate safeguarding/parental workflow approval before Atfal signup.

### Phase 1 — Development database

- Create a separate Supabase development project/clone, confirm all six historical migrations are applied in order, and run `20261201000100_self_registered_profiles.sql` there.
- Implement the gateway/sql/memory layer, registration and recovery APIs, front-end onboarding, session-only check-in and test fixtures.
- Use fictional test profiles and a private dev venue. Never seed real AIMS members.

### Phase 2 — Reporting compatibility

- Upgrade report-source filtering, aggregation definitions, suppression tests, dashboard and Excel/CSV labels. New reports use `definitionVersion=2`; old releases are not served.
- Update the session QR path too, so no legacy AIMS endpoint remains usable.

### Phase 3 — Approved production cutover

- After signoff: back up and inventory; deploy compatible app and migration with registration initially **disabled**; smoke-test; enable Khuddam registration by flag; monitor.
- After retention/deletion approval and code cutover: execute reviewed AIMS-data purge and drop old schema in a separate contract migration. Verify results.
- Enable Atfal only once an approved guardian/safeguarding and family-device policy exists.

## I. Tests and acceptance criteria

**Automated and integration tests:**

1. Register Khadim with every one of 11 valid Qiadats; reject invalid slugs and unknown cohort.
2. No AIMS ID required or accepted by any public check-in/register/recovery API.
3. First signup creates exactly one member, membership, preferences, device and recovery record in one DB transaction; forced failures roll back all records.
4. `HttpOnly` cookie resolves the member; arbitrary UUID from request body never authenticates.
5. New user registering within the post-prayer check-in window can record that prayer. Membership and attendance Qiadat match at actual check-in time.
6. Existing member can check in on a later day without re-registering.
7. Duplicate check-in (including at two mosques) records zero new credits for an already recorded prayer.
8. Combined Zuhr/Asr yields two correct prayer credits; Jummah follows existing configured rules.
9. Newly earned badge opens the existing animation once; duplicate attendance never unlocks it again.
10. Recover with correct code, rotate code and sessions atomically; reject reuse, expired, guessed and rate-limited codes; reject stolen/revoked session.
11. Qiadat change affects only future attendance; historical reports keep old attendance Qiadat/cohort snapshot.
12. Local and regional admin report permissions remain enforced; CSV/XLSX contain no member identifiers or individual histories.
13. Report version 1 is never mistaken for version 2; percentage names explicitly say **registered-profile participation**.
14. Under-threshold and cross-filter counts remain suppressed, particularly for children.
15. Synthetic mode runs without Google credentials/AIMS fixtures; production refuses synthetic fallback and dev routes.
16. Shared regional QR still points to `APP_BASE_URL/check-in` and works after adding venues or updating Salat times.
17. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, and DB integration tests pass.
18. Live data removal and irreversible schema cleanup have their own approval, audit record, backup and verification evidence.

## J. Cursor task — one-message implementation request

> Review `SAFF_SELF_REGISTRATION_IMPLEMENTATION.md` and the supplied SQL migration against the current repo. Implement Phases 1 and 2 on a new branch. Use the SQL migration as a reviewed **starting point**, not as authority to modify production. Preserve secure cookie auth, staff MFA, mosque QR URL, prayer time engine, badge animation and Qiadat-only reporting. Complete all noted repository integration points and tests. Do not run destructive scripts, connect to real membership data, enable public registration in production, or auto-enrol Atfal. Produce a file-by-file change summary, migration commands for the isolated dev database, and test output. Stop before production activation pending approval.

---

**Bottom line:** The database already generates the member ID. The real work is securely registering and recovering that identity, removing AIMS from every request and background job, and ensuring Qiadat reporting remains accurate about what it can and cannot measure.
