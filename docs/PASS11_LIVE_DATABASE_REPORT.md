# WORKSPHERE — Pass 11: Actual Supabase integration

Date: 2026-12-24. Based on Pass 10. The source remains visually unchanged; no user records or secrets are included in this report.

## Actual migration
The connected project named WorkSphere was inspected read-only. It had 38 public tables, 76 public policies, an empty managed migration ledger, only the resumes bucket, and missing later RPCs. All expected 001–016 baseline columns matched the disposable database schema. Zero preflight conflicts were found (invalid verification status, missing/self report target, duplicate matching notifications, invalid avatar URLs and invalid vacancy counts).

The existing non-destructive reconciliation scripts 017–021 were composed with active migrations 023–029 and a trigger-function/grant hardening step into a single transactional upgrade. Migration 022 is a retired no-op. No original baseline migration was replayed against the existing project.

Applied through Supabase: **20261224111129 — worksphere_reconcile_017_029**.
Exact applied SQL: `supabase/reconciliation/07_live_forward_017_029.sql` (SHA-256 534c944510e07a71ee4292fb35a641a19b491c6590ebbdc08dd3ccae685b2062).
The live ledger records this consolidated upgrade, not each numbered original migration. Do NOT replay the bundle or blindly run a CLI migration push on this existing project. Review/reconcile the ledger before any future migration. Preserve this applied file unchanged. For a fresh database, review and run 001–029 in order, then `06_post_reconciliation_hardening.sql`; do not run the one-time bundle on a fully migrated fresh database.

## Verified live results

| Item | Before | After |
|---|---:|---:|
| Public tables | 38 | 42 |
| Public tables with RLS disabled | 0 | 0 |
| Public policies | 76 | 82 |
| Public functions | 19 | 58 |
| Auth users and profiles | 3 / 3 | 3 / 3 |
| Storage buckets | 1 | 3 |
| Realtime publication tables | none | messages and notifications |
| Checked new RPCs installed | 0/5 | 5/5 |

Counts of all 38 original public tables plus Auth users and storage metadata were unchanged following the migration. The newly created tables are support requests, email outbox, push-device registrations and push outbox. Resumes and verification documents are private; avatars are public by design. Verification-document bucket supports the configured MIME types and 5 MiB file limit. All 5 sampled privileged RPCs are unavailable to browser roles.

Migration executed in one transaction with bounded lock and statement timeouts; the local replay included preservation of a pre-existing synthetic profile/auth/role record. The project connector did not provide a physical backup operation. No physical backup or point-in-time recovery restoration was taken/tested by this pass; schema metadata and counts were inspected, not private row contents.

## Actual database smoke test
`supabase/diagnostics/11_live_rollback_workflow_smoke.sql` executed successfully on the real Supabase PostgreSQL instance. Its 20 assertion groups use random synthetic accounts and a guaranteed subtransaction rollback, not real user identities or passwords. It exercises signup-trigger creation, atomic onboarding retry, invalid identity/role rejection, self-verification prevention, draft/publication gates, pending/approved verification status, nonadmin/incomplete review rejection, manifest-scoped storage-object RLS, idempotent admin audit and notification, required-resume gating, cross-user privacy, messaging/read acknowledgement, private email/push records and consent/opt-out, and anonymous denial. All fixtures were rolled back, and a separate query confirmed 0 synthetic auth users, jobs, messages, applications, verification records, storage objects and queue entries, with 3 original accounts/profiles preserved.

The earlier smoke-test failure in the disposable database was a false expectation: an uploaded object should not be readable until attached to a verification record. The test was corrected to assert the protected behavior; no relaxation of the policy was made.

Actual HTTPS/PostgREST read tests using the project's publishable key: job_categories HTTP 200 (one requested result), profiles HTTP 200 (zero rows for anon). No private data was returned. Real authenticated browser sign-in, actual storage byte upload/download and Realtime websocket delivery were not performed; the live test uses synthetic SQL-role/JWT-claim simulation and storage metadata only. The backend's real server key was not retrieved or configured.

## Security and performance advisors after upgrade
- Health: no reported findings; this is not a full security certification.
- Search-path warning and general trigger entry-point exposure removed. Five intentionally no-client-policy tables remain RLS-denied (two job trust tables and three private delivery tables).
- One anonymous and 21 authenticated SECURITY DEFINER function notices remain; public job summary is intentionally exposed, and application/lifecycle/admin/helper RPCs are purpose-built. Review individual authorization and negative cases before declaring a comprehensive security audit complete. Do not blanket revoke legitimate API functions. See [anonymous definer warning](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable) and [authenticated definer warning](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable).
- [Leaked-password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) is reported disabled. Auth settings/plan eligibility were not changed.
- Performance: 23 unindexed foreign-key INFO, 13 auth RLS initplan WARN, 16 unused-index INFO, 7 multiple-permissive-policy WARN. These deserve workload-based review; no indexes/policies were mechanically removed or merged. [Index guidance](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys), [RLS initplan guidance](https://supabase.com/docs/guides/database/database-linter?lint=0003_auth_rls_initplan), [multiple-policy guidance](https://supabase.com/docs/guides/database/database-linter?lint=0006_multiple_permissive_policies).

**Outcome:** Database migration and tested live SQL workflows are complete. Deployment and external providers are not yet validated. No actual service-role credential, live Auth token, user files, production hosting credential, or real email/push delivery was used.
