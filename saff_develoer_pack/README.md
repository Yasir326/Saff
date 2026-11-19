# Saff — developer handoff

**Start with [`requirements.md`](requirements.md).** This is the consolidated source of truth, including the latest AIMS-only privacy model. The app does not yet exist as a complete deployed service. This folder is intended to be supplied to a developer or coding agent as project context, not run as a full Next.js project.

## File map

| Path | Use |
| --- | --- |
| `requirements.md` | Complete product spec, architecture, requirements, APIs, privacy, rollout |
| `components/BadgeUnlockModal.tsx` | Reusable React badge-unlock modal and queue |
| `components/BadgeUnlockModal.module.css` | Spring, halo, confetti, fade, reduced motion CSS |
| `components/badgeCatalog.ts` | Nine approved badge keys, copy, image paths |
| `components/CheckinIntegration.example.tsx` | Updated one-field form, verified-only private summary and new-badge popup integration |
| `public/badges/` | All nine original Option A transparent PNGs, use directly |
| `demo/index.html` | Standalone clickable animation demo; no dependencies or real server |
| `previews/` | Badge design grid, animation GIF, still preview |
| `docs/solution-brief-v3.pdf` | Visual mockups of QR, AIMS entry, private progress and aggregate dashboards |
| `docs/privacy-v3.md` | Previous privacy decision record, superseded by spec where necessary |
| `docs/original-animation-readme.md` | Historical animation-only notes; use current implementation contract |
| `db/schema.sql` | Fresh-install reference PostgreSQL schema, canonical Salat, hard uniqueness, default deny RLS, 11 Qiadats, badges |
| `db/transaction.md` | Check-in transaction, correction and aggregate query implementation contract |
| `examples/roster.ts` | String-preserving roster validation and keyed HMAC, sample only |
| `examples/badge-rules.ts` | Pure badge eligibility evaluator, sample only |
| `config/qiadats.csv` | Authoritative Qiadat directory |
| `config/members.example.csv` | Fictional roster starter; import column A as plain text |
| `config/.env.example` | Secret/env names; placeholders only |
| `tests/acceptance.md` | Required functional, security and integration test scenarios |
| `tests/rules.test.mjs` | Executable tests for the pure TS examples |
| `tests/local-test-results.txt` | Local run output (not a production verification) |

## How to use the pack

1. Read `requirements.md` first and resolve the launch decisions with the organisation. The earlier named-reporting and Amla-specific tracking designs are not included in this pack. Do not reuse them.
2. Preview the badge animations: open `demo/index.html` in a browser. It is a local simulation, not a real check-in client. View the PDF for design reference.
3. Create a Next.js TypeScript App Router application. Copy the three badge component/catalogue files plus the updated integration example to `src/components/`; copy `public/badges/` into the application's `public/badges/`. Adapt the example to production Zod response validation, accessibility checks and the backend contracts. The examples in `examples/` are server-side domain starters, not client code. Implement production DB roles and migrations separately; review and run the SQL only against disposable staging first.
4. Use `config/.env.example` as a guide, not a live `.env`. Use synthetic data first. Do not upload real AIMS IDs to a public repository or coding assistant.
5. Test the pure examples from this folder using Node 22+: `node --experimental-strip-types --test tests/rules.test.mjs`. Then implement and execute the full integration matrix (database, API, auth, privacy, browser and concurrency tests).
6. Implement phases in order: roster/identity → session/QR → transactional check-in → private badges/progress → approved aggregate release → pilot. The production check-in, identity verification, Google API scheduling, safe release pipeline and deployment must still be built.

## Suggested coding agent instruction

> Build Saff in this repository following requirements.md as the source of truth. Review the supplied components, assets, DB contract and acceptance tests first. Preserve the eleven exact Qiadats and privacy boundaries. Use synthetic data only. Do not reintroduce individual administrative reports, names or raw AIMS storage. Implement Phase 1 and tests, then continue in order. Stop at any unresolved production approval and use safe development-only mocks until it is approved. Do not claim deployment or production readiness from a static demo.
