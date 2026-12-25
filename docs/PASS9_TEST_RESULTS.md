# Pass 9 test results

All data and accounts are synthetic. No production credentials, database writes, provider delivery or deployment occurred.

| Test | Outcome |
|---|---|
| Frontend Node tests | 84 passed, 0 failed |
| Backend Node tests | 44 passed, 0 failed |
| Offline SQL migration application | 27 passed |
| Offline SQL/RLS assertions | 26 passed |
| Local Chromium route checks | 60 passed |
| Local Chromium interaction checks | 7 passed |
| Production Vite build with fixture settings | Passed; large chunk warning |
| Lint | Exit 0; 20 existing warnings, no errors |

Browser coverage is a route-rendering and horizontal-viewport check, plus specific onboarding/workspace interactions, not a comprehensive visual or end-to-end functional certification. Realtime delivery, actual password reset email, verification documents, live messaging/admin/provider delivery and signed URLs require staging validation. Unavailable API fixture responses are deliberately simulated to test safe rendering. The tests assert no uncaught browser page errors.

## Browser run
```
PASS route / -> / viewport 390 heading Every Skill Matters. Every Person Deserves an Opportunity.
PASS route /login -> /login viewport 390 heading Sign in to WORKSPHERE
PASS route /register -> /register viewport 390 heading Create your WORKSPHERE account
PASS route /forgot-password -> /forgot-password viewport 390 heading Reset your password
PASS route /help -> /help viewport 390 heading Help Center & Interactive Tutorials
PASS route /dashboard -> /login viewport 390 heading Sign in to WORKSPHERE
PASS route /admin -> /login viewport 390 heading Sign in to WORKSPHERE
PASS route / -> / viewport 1280 heading Every Skill Matters. Every Person Deserves an Opportunity.
PASS route /login -> /login viewport 1280 heading Sign in to WORKSPHERE
PASS route /register -> /register viewport 1280 heading Create your WORKSPHERE account
PASS route /forgot-password -> /forgot-password viewport 1280 heading Reset your password
PASS route /help -> /help viewport 1280 heading Help Center & Interactive Tutorials
PASS route /dashboard -> /login viewport 1280 heading Sign in to WORKSPHERE
PASS route /admin -> /login viewport 1280 heading Sign in to WORKSPHERE
PASS route /dashboard -> /dashboard viewport 390 heading Welcome back, Fixture Person
PASS route /profile -> /profile viewport 390 heading Worker Profile
PASS route /jobs -> /jobs viewport 390 heading Find Jobs
PASS route /applications -> /applications viewport 390 heading My Applications
PASS route /saved-jobs -> /saved-jobs viewport 390 heading Saved Jobs
PASS route /compare -> /compare viewport 390 heading Compare Jobs
PASS route /messages -> /messages viewport 390 heading Messages
PASS route /notifications -> /notifications viewport 390 heading Notifications
PASS route /settings -> /settings viewport 390 heading Settings
PASS route /analytics -> /analytics viewport 390 heading Platform Analytics & Insights
PASS route /workspace -> /workspace viewport 390 heading Choose Your Workspace
PASS route /admin -> /dashboard viewport 390 heading Welcome back, Fixture Person
PASS settings role enabling 390
PASS route /dashboard -> /dashboard viewport 1280 heading Welcome back, Fixture Person
PASS route /profile -> /profile viewport 1280 heading Worker Profile
PASS route /jobs -> /jobs viewport 1280 heading Find Jobs
PASS route /applications -> /applications viewport 1280 heading My Applications
PASS route /saved-jobs -> /saved-jobs viewport 1280 heading Saved Jobs
PASS route /compare -> /compare viewport 1280 heading Compare Jobs
PASS route /messages -> /messages viewport 1280 heading Messages
PASS route /notifications -> /notifications viewport 1280 heading Notifications
PASS route /settings -> /settings viewport 1280 heading Settings
PASS route /analytics -> /analytics viewport 1280 heading Platform Analytics & Insights
PASS route /workspace -> /workspace viewport 1280 heading Choose Your Workspace
PASS route /admin -> /dashboard viewport 1280 heading Welcome back, Fixture Person
PASS settings role enabling 1280
PASS route /recruiter/dashboard -> /recruiter/dashboard viewport 390 heading Recruiter Hub — Fixture Person
PASS route /recruiter/profile -> /recruiter/profile viewport 390 heading Recruiter Profile
PASS route /recruiter/jobs -> /recruiter/jobs viewport 390 heading Manage Jobs
PASS route /recruiter/jobs/create -> /recruiter/jobs/create viewport 390 heading Post a Job
PASS route /recruiter/applications -> /recruiter/applications viewport 390 heading Manage Applications
PASS route /recruiter/verification -> /recruiter/verification viewport 390 heading Recruiter Verification
PASS route /messages -> /messages viewport 390 heading Messages
PASS route /notifications -> /notifications viewport 390 heading Notifications
PASS route /settings -> /settings viewport 390 heading Settings
PASS route /recruiter/dashboard -> /recruiter/dashboard viewport 1280 heading Recruiter Hub — Fixture Person
PASS route /recruiter/profile -> /recruiter/profile viewport 1280 heading Recruiter Profile
PASS route /recruiter/jobs -> /recruiter/jobs viewport 1280 heading Manage Jobs
PASS route /recruiter/jobs/create -> /recruiter/jobs/create viewport 1280 heading Post a Job
PASS route /recruiter/applications -> /recruiter/applications viewport 1280 heading Manage Applications
PASS route /recruiter/verification -> /recruiter/verification viewport 1280 heading Recruiter Verification
PASS route /messages -> /messages viewport 1280 heading Messages
PASS route /notifications -> /notifications viewport 1280 heading Notifications
PASS route /settings -> /settings viewport 1280 heading Settings
PASS route /admin -> /admin viewport 390 heading Admin Console
PASS route /admin -> /admin viewport 1280 heading Admin Console
PASS route /onboarding -> /onboarding viewport 390 heading Let's Build Your Profile
PASS review step does not submit prematurely
PASS onboarding rejects failed DB write without false success
PASS onboarding completion after confirmed DB save
PASS workspace role failure remains visible, no navigation
PASS route /login -> /recruiter/dashboard viewport 1280 heading Recruiter Hub — Fixture Person
PASS workspace role creation and preference after reload
ALL BROWSER CHECKS PASSED
```

## Offline database run
```
PASS 001_initial_database_foundation.sql
PASS 002_job_management.sql
PASS 003_employment_operations.sql
PASS 004_supporting_infrastructure.sql
PASS 005_registration_and_onboarding.sql
PASS 006_atomic_hiring_vacancy_management.sql
PASS 007_employment_lifecycle.sql
PASS 008_employment_reviews.sql
PASS 009_employment_disputes.sql
PASS 010_admin_role_security.sql
PASS 011_seed_countries.sql
PASS 011_seed_currencies.sql
PASS 012_currency_type_classification.sql
PASS 013_complete_currency_reference_data.sql
PASS 014_country_currency_mapping.sql
PASS 015_seed_reference_catalogues.sql
PASS 016_resume_storage_security.sql
PASS 017_database_security_and_integrity.sql
PASS 018_application_interview_messaging_trust.sql
PASS 019_notifications_preferences_realtime.sql
PASS 020_storage_and_trust_safety.sql
PASS 021_remaining_integration_and_support.sql
PASS 022_three_level_recruiter_verification.sql
PASS 023_combined_recruiter_verification.sql
PASS 024_category_publish_guard.sql
PASS 025_email_notification_outbox.sql
PASS 026_application_resume_rls_recursion_fix.sql
CHECK PASS recruiter cannot self-approve
CHECK PASS unverified recruiter can save draft, cannot publish
CHECK PASS direct verification record insertion denied
CHECK PASS incomplete verification cannot be approved
CHECK PASS cross-user private verification inaccessible
CHECK PASS only exact manifest object upload allowed
CHECK PASS finalized evidence immutable even to service role
CHECK PASS admin can view attached private evidence but cannot directly change verification records
CHECK PASS approved combined verification still needs country/category evidence
CHECK PASS matching evidence allows owner publication
CHECK PASS other recruiter cannot modify published job
CHECK PASS worker can apply and only own application is visible
CHECK PASS unrelated worker cannot see application
CHECK PASS mandatory resume blocks application without evidence
CHECK PASS another worker cannot attach or inspect the private resume
CHECK PASS worker can attach their own required resume
CHECK PASS own recruiting recipient can read resume shared through application
CHECK PASS unrelated recruiter cannot access shared resume
CHECK PASS unrelated worker cannot read or send private messages
CHECK PASS worker can explicitly opt in to email, cannot query queue
CHECK PASS email outbox queues only opt-in
CHECK PASS notifications RLS hides another user
CHECK PASS outbox claims once and enforces lease token
CHECK PASS self-scoped workspace activation permits duplicate-safe recruiter role and profile
CHECK PASS workspace activation cannot grant admin or roles to other users
CHECK PASS onboarding cannot complete without real catalogue selections
Offline SQL/RLS checks passed: 26
```

## Automated test summaries
```
ℹ tests 84
ℹ suites 0
ℹ pass 84
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 17568.937132

ℹ tests 44
ℹ suites 0
ℹ pass 44
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1105.196395
```

Build output reports a bundle-size warning; no production build was deployed. The 20 existing lint warnings remain for a later maintenance pass.
