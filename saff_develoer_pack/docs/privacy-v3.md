# North West Tarbiyyat — privacy and personal progress change request

18 November 2026 | Revision 3

This change request supersedes all earlier requirements for named or individual administrative reports, including the v1.1 system design and starter schema. It is a specification, not an applied migration.

## Data minimisation
- Accept a roster containing only `aims_id` (normalise as an identifier/string; preserve leading zeros) and `qiadat_id`. Reject or discard all other columns before persistence. Do not import member names, emails, phone numbers or dates of birth.
- Map the normalised AIMS ID to a stable server-generated keyed HMAC (secret held server-side, never a plain hash of a guessable ID). Store the key and Qiadat, not the raw ID where possible. Keep attendance and badge data linked to that key, with appropriate retention and deletion. This is pseudonymous data, not anonymous data.
- Qiadats: Blackburn, Bolton, Liverpool, Manchester East, Manchester North, Manchester South, Manchester West, North Wales, Northern Ireland, Preston, Stockport.

## Check-in and private progress
1. Scan the mosque QR; resolve the active, time-limited prayer session. Submit only the AIMS ID to the protected check-in API. Apply rate limits and generic responses for invalid or unverified identities; use organiser checks or an approved trusted-device policy for attendance integrity.
2. Match against the roster; derive Qiadat server-side, never trust a client-supplied Qiadat. Maintain the existing unique constraints for member + event and canonical member + local prayer date + prayer type (across venues). Award attendance and badges transactionally only for a newly accepted credit. Retries and concurrency must not inflate scores.
3. Display a generic confirmation on an unverified device. After a one-time identity verification using an approved existing identity channel or organiser-assisted enrolment, issue a revocable, expiring, secure HttpOnly session bound to the member. Do not invent an authentication system that assumes knowing an AIMS ID proves identity. A different submitted AIMS ID must never return personal stats for that ID from an existing session.
4. On an authenticated check-in, show year-to-date unique congregational Salat count, Fajr/Isha breakdown, current week and month counts, and private badges/streaks. This is a count of recorded prayers, not physical entrances to a mosque. A duplicate check-in preserves the count and does not replay an unlock. Offer sign-out, device revocation and verification recovery without exposing the roster.
5. Personal progress API reads the member key only from the verified session, never a URL/member selector. No personal data in shared caches, URLs, client logs or analytics. Use no-store responses. No named or AIMS-labelled badges on the leaderboard.

## Reporting
- The public/shareable dashboard and all office-bearer reporting show only Qiadat aggregates: distinct participants, eligible roster count, verified Salat count and participation rate. Report by day, Monday–Sunday week, calendar month and Nov–Oct Khuddam year, using Europe/London prayer dates. Deduplicate participants across the entire chosen period. Preserve historical Qiadat attribution at check-in; define eligibility snapshots for fair denominators and handle transfers consistently.
- Remove individual reports, names, AIMS display, member lookup/drill-down and attendance exports at person level from the design, UI, APIs and database grants. Regional and local office bearers may access authorised aggregate scopes only. Exports must use the same aggregate privacy rules as the dashboard.
- Apply approved minimum cohort thresholds, complementary suppression and controls on overlapping filters/exports and repeated releases to reduce inference risk. Do not publish suppressed ranks, percentages or totals that allow suppressed counts to be reconstructed. Final threshold and reporting rules require organisational approval.
- Privileged technical maintenance is exceptional, least-privileged and audited; routine admin reporting must not allow access to personal attendance. If the earlier schema has already been deployed, review and remove legacy name fields, person-level routes/views/exports and grants, and securely handle historical copies and backups under an approved retention policy.

## Acceptance tests
- A member submitting a different AIMS ID cannot read that person's attendance or badges, even if they have a valid session or know the ID.
- An unverified device receives no personal attendance counts, badges or streaks, including after a duplicate scan.
- Two concurrent scans or scans at different mosques for the same member/prayer/date yield one credit and no duplicate achievements.
- A verified member sees the new total immediately after a successful check-in; repeat check-ins do not change it.
- All 11 Qiadats appear in the directory, and reporting supports all four periods without member-level rows or member search; suppressed entries are unranked.
- Regional and local administrator roles cannot call person-level reporting endpoints or read raw attendance tables. Aggregate exports contain no member identifiers. Small-cell suppression cannot be bypassed through another filter or export.

## Open launch decisions
Approve the identity verification/enrolment method, active-session verification and anti-fraud approach, minimum cohort/privacy release thresholds, data retention, and historical eligibility policy. The earlier SQL and UI templates must be revised and tested before production deployment.
