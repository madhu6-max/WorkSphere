# Pass 9 — frontend audit and defect fixes

## Scope
Continues Pass 8 without replacing the UI or modifying the database migrations, backend server, brand assets, layout on desktop, colors, or navigation structure. The original archives remain unchanged. Only identified front-end bugs, a narrowly scoped workspace service, and test tooling were changed.

## Fixes
- Onboarding no longer claims success after failed or skipped database writes. Real users must choose genuine catalogue identifiers; the earlier arbitrary first-skill/first-interest fallback could record incorrect user choices. Catalogue-only validation applies to live accounts; prototype custom entries remain available. Live catalogue insertion requires a safe future submission/moderation workflow.
- Review Profile no longer inadvertently submits the form when the review button becomes a submit button; a step guard and separate keyed buttons protect the review transition.
- Onboarding writes full name and telephone to supported profile columns, respects both existing roles, preserves existing recruiter fields and category preferences, and confirms onboarding completion through an account refresh. Email confirmation indication uses the actual confirmed timestamp. Previously saved catalogue selections are restored.
- Role selection and Settings role activation use authenticated, self-scoped Supabase writes for JOB_SEEKER or RECRUITER, using duplicate-safe inserts without overwriting matching profile rows. Existing RLS is still the authorization boundary. ADMIN is never granted by this flow. A failed write presents an error instead of silently navigating. Role preference is stored per user for UI selection; it is not authorization.
- Responsive testing at 390px identified horizontal header overflow on workspace and onboarding. Both headers wrap only at narrow widths and the icon-only workspace sign-out control has an accessible label.

## Limitations and next phases
- Onboarding still includes supplementary local-only fields (e.g. birth date, education, gender, expected pay, work mode, region and photo). The current core database schema does not provide corresponding stable fields for all of these. Do not assume cross-device persistence of those values. Future backend schema/storage integration must define data minimization, secure persistence and migration strategy. Multi-table onboarding writes are not an atomic transaction; a backend transactional workflow with safe retries is recommended.
- Role/profile creation uses two duplicate-safe writes; retry through workspace selection if the second request fails. Cross-user/admin privileges still need staging verification. No admin key was used or included.
- Browser tests use actual Chromium, a production-built local app and synthetic HTTP responses. They are smoke/interaction tests, not proof of live database or application delivery. APIs without a fixture receive explicit 503 responses, WebSocket is mocked without live delivery, and requests outside the local app/fixture origins are blocked.
- Browser bundle size warning and pre-existing lint warnings remain. No frontend redesign was attempted.
- Phase 10: backend workflows, transactional reliability, admin operations, email/push provider integration. Phase 11: live Supabase migration/RLS/auth/storage/realtime verification and secrets configuration. Phase 12: real end-to-end user workflows, deployment checks and production release.

## Reproduce
From the project root, install dependencies with npm ci. Run npm test, npm run lint, and (cd server && npm ci && npm test). For offline SQL checks, run (cd supabase/offline-tests && npm ci && npm test).

For isolated browser tests, install Python Playwright and a compatible Chromium browser. Build with explicitly synthetic local environment values:

```sh
VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_PUBLISHABLE_KEY=local-test-only-not-real VITE_API_URL=http://127.0.0.1:54322 npm run build
npm run preview -- --host 127.0.0.1 --port 4173
# in another terminal:
CHROMIUM_PATH=/path/to/chromium python tests/browser/frontend_audit.py
```

The fixture tests do not use or modify any actual Supabase data. Do not deploy a build compiled with these fixture values. For production, use the legitimate project's public API config and server-only secrets as described in the Pass 8 integration report. See PASS9_TEST_RESULTS.md for the exact run summary.
