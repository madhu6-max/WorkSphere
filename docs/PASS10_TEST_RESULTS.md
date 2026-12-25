# Pass 10 — Verified local test results

Executed 2026-12-24 against this working source. All ordinary tests used disposable or mock data; no live Supabase, email or push traffic.

| Check | Result |
|---|---|
| Frontend `npm test` | 84 passed, 0 failed |
| Backend `cd server && npm test` | 49 passed, 0 failed |
| SQL/RLS `cd supabase/offline-tests && npm test` | 30 active migration files replayed; 45 assertions passed |
| Browser local regression `tests/browser/frontend_audit.py` | 60 route checks + 7 interactions passed (fixture API; Chromium desktop/mobile viewports) |
| Frontend `npm run build` | Succeeded; existing large chunk warning (~2.21 MB main minified chunk) |
| Frontend `npm run lint` | Completed; 20 existing warnings |
| Frontend and server npm audit | 0 reported vulnerabilities in both installed dependency trees at check time |

## Key coverage added
- Actual disposable SQL: duplicate-safe workspace activation; forbidden admin grant or cross-account ID; real catalogue selections required; forced late onboarding failure rolls back prior writes; anonymous RPC denial.
- Actual disposable SQL: authorization, pending status sync, direct admin status bypass denied; stale evidence and expiry validation; forced late audit failure rolls back decision and profile change; successful decision + audit + notification; retry idempotency; opt-out.
- Actual disposable SQL: push device ownership, private records, default no device means no queue, explicit consent, single claim, opt-out cancellation and device cascade. Read-only staging metadata query executed.
- Backend tests: review RPC/controller behavior, true notification creation/suppression, push config, trusted endpoint validation, mock provider delivery, opt-in and authenticated account binding.
- Browser: route rendering, onboarding review step, failed write does not falsely succeed, confirmed RPC success, failed workspace activation no navigation, successful role creation and preference persistence after reload.

## Limits
Mocks and disposable SQL do not prove managed Supabase schema parity, storage API behavior, real sign-in or cross-user sessions, production concurrency, actual email/push delivery, deployment, or provider scheduling. Browser regression did not request real push permissions. No load test, penetration test or real-device delivery test was completed. Existing lint and bundle-size warnings remain; no visual redesign was undertaken. Dependency audit is point-in-time and is not a guarantee of security.
