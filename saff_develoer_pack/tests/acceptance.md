# Acceptance and integration test matrix

Run against disposable data; do not test with actual member IDs. This is the required test plan, not a report of completed tests. `rules.test.mjs` is executable with Node 22 type-stripping enabled and covers pure examples only.

| ID | Scenario | Expected |
| --- | --- | --- |
| R01 | Seed directory | Exactly 11 correct slugs, no Rochdale |
| R02 | AIMS `000001` vs `1`, string format | Different stable digests; no numeric coercion |
| R03 | Unknown Qiadat, duplicate, extra column, numeric ID | Entire snapshot rejected; row number/reason only |
| R04 | Network failure, empty sheet, suspicious roster shrink | Last good roster remains active, no accidental removal |
| R05 | Transfer or removal, repeat identical sync | Effective dates non-overlapping; old attendance remains attributed; no duplicate membership rows |
| R06 | Concurrent sync and check-in | Transaction consistent; no partial membership changes |
| R07 | HMAC key rotation | Existing UUID and earned progress retained; no raw ID stored |
| I01 | Scan correct dynamic QR on verified device | One verified credit, accurate private stats |
| I02 | Enter different AIMS on verified device | No credit for wrong member; no foreign stats |
| I03 | Unverified device and guessed/known IDs | Generic response, no identity existence, Qiadat, stats or badges leak |
| I04 | Expired/revoked token, invalid origin, guessed token, session closed/cancelled | No attendance; generic safe response |
| I05 | Reuse enrolment token, expired token, logout, stolen device revoke | Only allowed enrolment; revoked device cannot access private data |
| I06 | Same QR 10x; 50 concurrent scans | Exactly one canonical record; no duplicate awards or 500 conflict user error |
| I07 | Same person same Isha/date different venues | One prayer credit, one original receipt |
| I08 | Fajr+Isha same day; next day Isha | Two distinct credits day one, one next day; two distinct prayer days |
| I09 | Rescan voided record | No new record or popup; correction only |
| I10 | Session/date tampering; client Qiadat injection | Rejected or derived from source; no canonical bypass |
| I11 | Retry after response timeout/DB rollback | Committed retry duplicate; rollback no false success |
| I12 | Member inactive or transferred | Membership checked at event time and now; correct Qiadat snapshot |
| B01 | First prayer / 5 Fajr / 5 Isha / 10 prayers | Correct unique milestones |
| B02 | 3 dates D..D+6; same date 3 scans | Week One only for distinct dates in window |
| B03 | 7 consecutive local dates including DST | Seven-Day Steady earned once |
| B04 | 3 separate calendar months | Month by Month once |
| B05 | SEJ activity without Salat, then same-event separate Salat | Active Together only after both |
| B06 | Same Q&A twice; two distinct Q&A | Open Mind only after two distinct sessions |
| B07 | Concurrent distinct prayers hitting same milestone | One award/notification per iteration |
| B08 | Void/reinstate qualifying record | Revocation/re-earn with audit and no stale notification |
| B09 | Duplicate check-in, unverified response, animation off | No animation; earned badge still available to verified owner |
| B10 | Multiple new badges, Escape, keyboard, screen reader, reduced motion | Dismissible, readable, queue works; no forced audio |
| D01 | Day/week/month/year boundaries in UK; Nov 1 year reset | Correct date buckets, no DST mismatch |
| D02 | Same person has 4 prayer credits in week | Participants=1, credits=4; no summed daily unique people |
| D03 | Different Qiadat sizes and rate ties | Rank by exact ratio, ties shared; stable display |
| D04 | Transfer within period | Correct eligible overlap and historical attribution; region unique dedup |
| D05 | Small count, small complement, zero cohort, overlapping releases | No unsafe values/rank; suppression consistent in every API/export |
| D06 | Public/staff direct API query or SQL via anon/authenticated | No person-level metadata or raw tables; scopes enforced |
| D07 | CSV/XLSX export | Same released snapshot and suppression; no AIMS, names or hidden source rows |
| D08 | Release job failure or corrections | Stale label or approved new release only; no raw fallback |
| P01 | Personal endpoints cache, URL, telemetry, local storage, cross-member | No data leakage; private no-store everywhere |
| P02 | Staff without scope and revoked role | No unauthorized action or reporting |
| P03 | Mobile 320px, keyboard, large text, slow network | Functional AIMS field, readable dashboard, usable badge dialog |
| P04 | Retention/deletion, backup restore and key recovery | Approved policy applied; recovery proven on synthetic data |

Before launch: run unit (example + domain), PostgreSQL integration tests (trigger/unique constraints including real concurrent connections), Playwright across mobile/desktop, security review of grants and endpoint ownership, publication inference review and governance sign-off. Smoke test production only with synthetic or explicitly approved pilot data.
