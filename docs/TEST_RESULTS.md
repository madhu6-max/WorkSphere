# Pass 8 test results
All runs use synthetic test data. Production credentials and provider delivery were not used.

## front
ℹ tests 84
ℹ pass 84
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0

## back
ℹ tests 44
ℹ pass 44
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0

## Offline migration and RLS regression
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
Offline SQL/RLS checks passed: 23

## Build
[plugin builtin:vite-reporter] 
(!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rolldownOptions.output.codeSplitting to improve chunking: https://rolldown.rs/reference/OutputOptions.codeSplitting
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✓ built in 1.83s

## Dependency audit (production dependencies only, registry response at test time)
Frontend {"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}
Backend {"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}

## Lint
Warnings: 20. Errors: 0. Lint exits successfully; warnings remain.

## Limitations
Offline migration and role tests are not proof of live Supabase behavior. Production build has no deployed environment. No external email delivery or browser push verified.
