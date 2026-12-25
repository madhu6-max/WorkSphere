# Test results
Generated from the final local test runs. No credentials or raw request logs included.

## front
ℹ tests 80
ℹ pass 73
ℹ fail 7
ℹ cancelled 0
ℹ skipped 0

Failed test names:
- ✖ tests/comparisonMatchingAndFloatingAi.test.js (968.638491ms)
- ✖ tests/contextualAppealsAndVerification.test.js (790.953234ms)
- ✖ tests/demoCleanupAndApplicantsFix.test.js (1108.631605ms)
- ✖ jobService saves skills/schedules before final publish transition (3.954878ms)
- ✖ tests/phase1FunctionalVerification.test.js (443.856665ms)
- ✖ Frontend job creation/publish gates, Next lock, and proposed Migration 022 enforce verification (2.035893ms)
- ✖ tests/recommendationAndAnalyticsRedesign.test.js (394.92248ms)

## back
ℹ tests 38
ℹ pass 29
ℹ fail 9
ℹ cancelled 0
ℹ skipped 0

Failed test names:
- ✖ Admin API endpoints reject missing and invalid authentication tokens with 401 (51.549516ms)
- ✖ POST /api/location/validate enforces authentication (401) (111.745483ms)
- ✖ Notification API endpoints reject missing/invalid authentication with 401 (45.426415ms)
- ✖ Phase 4 backend gate blocks unverified, pending, rejected, and expired recruiters from creating or publishing jobs (39.818824ms)
- ✖ Phase 4 verified recruiter passes validation, saves Draft, and Publishes via backend with skills, schedules, safety & audit (1.037258ms)
- ✖ Dynamic job compliance blocks publishing without active category evidence and preserves CHANGES_REQUESTED distinct from REJECTED (1.592301ms)
- ✖ Controller integration: recruiterJobsController blocks unverified category publish, Admin enforces CHANGES_REQUESTED separation & review history (1.923655ms)
- ✖ Support API endpoints reject missing and invalid auth tokens with 401 (56.160814ms)
- ✖ Trust & Safety API endpoints enforce authentication (401) across all routes (27.523112ms)

## Production build
Blocked: archived dependencies lack @rolldown/binding-linux-x64-gnu; build was not generated.

## New tests
✔ combined start creates scoped manifest without personal filenames (2.165083ms)
✔ combined evidence rejects missing identity, unsupported mime, unconfirmed and duplicate identity (1.076575ms)
✔ completion validates actual downloaded bytes and hash (1.714978ms)
✔ latest combined record controls approval; incomplete records fail (0.60583ms)
✔ category evidence requires exact country, bucket, linked document and required expiry (1.069568ms)
ℹ tests 5
ℹ pass 5
ℹ fail 0
