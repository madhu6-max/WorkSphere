# WORKSPHERE — Pass 8 integration checkpoint
Date: 24 December 2026

## Provenance and release status
Continued from the saved Pass 7 working tree and ZIP. The original user ZIP and Pass 7 ZIP are preserved. This is a **locally tested development candidate**, not a deployed or production-certified system. No production Supabase data, user account, website, or laptop was changed. The unavailable earlier Pass 6 package was not recovered.

## Changes in this pass

### Database / RLS
- Installed PGlite 0.6.4 in an isolated test harness; executed every active SQL migration in order on a new embedded PostgreSQL-compatible database (26 numbered migrations, including two files numbered 011, i.e. 27 files).
- Reproduced real PostgreSQL error 42P17 (infinite recursion in applications policy) when applying to a published job, due to mutually referential application/resume policies. Proposed migration 026 replaces the recursive resume-ownership branch with a narrowly scoped, authenticated, SECURITY DEFINER boolean function. This function checks only the current auth identity and does not expose other users' resume metadata. Existing job eligibility, initial status, expiry, block and required resume constraints remain intact.
- Offline SQL/RLS regression covers verification, private evidence, recruiter publish gating, application access, mandatory resume ownership, resume sharing, messages and notifications, admin private evidence review, and outbox leases. It uses stub auth and storage schemas with synthetic accounts and SQL roles; **not a live Supabase Auth/Storage API or Realtime test**. Retest against staging using real JWTs and bucket operations.
- Reconciled backend/frontend/category trigger definitions, including preventing short substring "bus" matching "business"; strict country/bucket and latest-record comparison. 024 is edited as an unshipped proposal; if applied previously, do not rewrite history; reconcile the current DB definition via a new reviewed forward migration instead.

### Verification and workflow
- Combined recruiter approval is now represented consistently in frontend job editor, backend dynamic requirements and publish checks. Removed misleading additional legacy-level requirements from live job publishing. The profile country is separately scoped from the job evidence country.
- Private single-document attachment now checks the actual uploaded bytes and file size rather than trusting browser magic-byte samples or a signed URL; commit uses compare-and-set on the unfilled path. Combined upload remains manifest-based.
- Tightened real-vs-demo comparison, saved-job and job detail paths; real recruiter dashboard returns database failures instead of pretending an empty account.
- Updated obsolete tests to exercise the new backend write path and combined record model. Added isolated fake auth and local fixture URL rather than using real credentials. No test exclusions or skipped failing tests.

### Email notifications
- Proposed migration 025 adds a private per-notification email outbox and explicit new opt-in field (old email setting defaulted to true, so this is intentionally not inferred as consent).
- DB trigger queues newly created in-app notices only for explicit instant email opt-ins. It covers notices from existing SQL triggers as well as backend insertions; no historical notification backfill.
- Service-role-only claim/finish RPCs use atomic claim, skip-locked rows, lease tokens, retry limits and expiry. Provider worker rechecks current consent, notification category and confirmed account email before submission. It sends generic text without private message/document/job contents, uses a fixed endpoint and stable idempotency header. Provider acceptance is not proof of delivered email.
- Implemented Resend transport (existing provider setting) and one-batch command; disabled by default. No live mail was sent. SMTP, Web Push, and daily/weekly digests remain unimplemented, and the settings screen says so. Retries are bounded to 20h to remain inside Resend's documented 24h idempotency window (https://resend.com/changelog/idempotency-keys).
- New email worker tests use mocked provider responses, no network deliveries.
- Operational limitations: a user can opt out while a provider request is already taking place; no guarantee of recall. Resend payload may conflict if recipient/from configuration changes across retries. Staging must verify confirmed recipient lookup, migration, actual scheduled process, billing/rate limits, and webhook/bounce handling. Outbox retention/monitoring and provider outage operations need production policy.

## Tests
See TEST_RESULTS.md for exact counts and named SQL checks. Linux dependencies restored using the original lockfile. Do not copy Windows node_modules to a Linux deploy. Production bundling passes; one >500 kB bundle warning remains. This does not mean the deployed frontend has valid runtime configuration. Static lint reports warnings.

## Staging integration and deployment
1. Back up live database and source; use a staging clone with synthetic accounts. Compare actual ledger with 001–026. The retired 022 three-level proposal remains in supabase/retired. Do not reset/replay an existing migration ledger. Resolve duplicate pending records/constraints and legacy verification approvals before applying new SQL.
2. Run read-only diagnostics and compare tables, constraints, RLS and storage. New migration files 023–026 are proposals validated on an isolated DB only. Apply reviewed differences in staging; if 024 already applied, use a new forward migration for its classification changes.
3. Install dependencies with npm ci (root and server); copy .env.example to local .env and server/.env.example to server/.env. Do not commit actual .env files. Set VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and VITE_API_URL at frontend build. Only backend receives SUPABASE_SERVICE_ROLE_KEY.
4. Run npm test, npm run lint, npm run build; inside server, npm test. Optional isolated DB regression: cd supabase/offline-tests, npm ci, npm test. It creates only a disposable embedded database.
5. In staging verify actual signup/login, worker and recruiter role switching, application submission, required resume storage signed access and withdrawal, cross-user denial, messages and realtime read state, recruiter uploads, admin review/signed URLs, publish/republish and concurrent hiring transitions. Validate notification preferences, matching, and direct REST access restrictions using real JWTs. Existing SQL scripts 017–021 in supabase/tests can also be examined and run on staging after confirming they are safe.
6. To activate email in staging only: verify a Resend sending domain and test recipient; set backend EMAIL_DELIVERY_ENABLED=true, EMAIL_PROVIDER=resend, RESEND_API_KEY, EMAIL_FROM, and server-only Supabase service role variables. Run migration 025, explicitly opt in via Settings from the synthetic account, create an eligible notice, then execute cd server && npm run notifications:deliver. Script logs aggregate results only; ACCEPTED means accepted by provider, not inbox delivery. Schedule a trusted worker command every few minutes only after verification. Leave disabled in production until checked.
7. Vercel: frontend root, npm ci, npm run build, dist output, SPA deep-link fallback, public build-time VITE values. Render: server root, npm ci, npm start, private environment, correct CORS_ORIGIN and auth redirects. Verify /api/health and deployment-specific URLs. A background worker/cron for email is a separate deployment action.
8. Remaining items before release: live Supabase Auth/Storage/Realtime integration and policy drift audit; actual admin cross-user operations and transactional decision/profile/audit/notification consistency; hiring/vacancy concurrency and browser regression; legacy recruiter conversion; Web Push and digest delivery; security/privacy/retention/anti-malware review; bundle performance and live deployment.

**Release status: local regression passed, live deployment pending.**
