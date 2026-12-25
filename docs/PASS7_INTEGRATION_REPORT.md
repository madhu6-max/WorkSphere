# WORKSPHERE — reconciled Pass 7 candidate
Date: 24 December 2026

## Provenance
Recovered the original WorkSphere.zip (52,266,761 bytes) from ChatGPT Library. No separate Pass 6 archive was recoverable. The second historical attachment could not be materialized. This candidate is a new integration branch from the verified original; it is not a byte-for-byte continuation of the unavailable package. The original Library file has not been changed. No live database, account, storage bucket, production website, or user laptop has been modified.

## Implemented locally
- Corrected observed server schema mismatches in recruiter job, admin audit and moderation queries; missing bearer tokens now return 401 even if auth is unconfigured.
- Reduced demo/localStorage contamination of real authentication, profile, application, messaging, dashboard, job and notification operations. Real job mutations now require the authenticated backend instead of silently falling back to client writes. This does not establish full cross-user isolation; browser and SQL tests remain required.
- Combined recruiter verification: backend-owned pending application, scoped manifest, SHA-256 and size/content-signature checks against actual downloaded private evidence, completion/cancellation, guarded reviews, latest-record gate, real frontend file uploads. Human admin decision, not a live identity-provider integration. Business/organization applications require identity, registration, and one to six workplace photos; individual requires identity. File signature checks are not malware scanning.
- Proposed migrations 023 and 024: extended statuses, immutable completed evidence, private scoped storage, pending uniqueness, recruiter and category/country publication guard, preserve vacancy release behavior by pausing noncompliant reopened jobs. Not executed or validated in PostgreSQL.
- Added read-only catalog diagnostics and five behavioral tests.

## Important behavioral decisions and unresolved risks
- Original 022 proposed three-level migration is retained at supabase/retired/022_original_proposal.sql. The active 022 file is a no-op on a fresh database; **do not rewrite or reset an existing migration history**. If 022 has already run in production, preserve its ledger and inspect schema/policies before applying 023. Audit 023 against the live state first. The proposed gate requires a completed combined record; previously approved legacy-only recruiters will need a verified data reconciliation or re-verification before publishing. Existing jobs are not bulk updated. Do not apply this candidate blindly.
- Category scope is exact country + category bucket; historical generic or unattached records no longer satisfy it. Category mappings are application rules, not validated legal requirements. Regulation-specific requirements and privacy retention need review. Legacy evidence upload routes and storage policies require additional audit, including orphan objects, signed links, and direct REST attempts.
- Admin review profile synchronization is not yet an atomic transaction with decision/audit/notification. Combined upload cancellation can leave orphan objects if deletion fails. No malware scanning, automatic document authenticity check, or live KYC provider.
- Application, messaging, employment transitions, in-app notification and admin features require full authenticated multi-account browser and SQL integration tests. Email/push still require provider configuration and delivery implementation/verification. Some existing UI and test assertions refer to old level workflow. No production deployment or full UI regression performed.

## Local tests (Node 24.24.0)
| Suite | Baseline | Candidate |
|---|---:|---:|
| Original frontend node tests | 75/80 | 73/80 |
| Backend node tests | 25/33 | 29/38 |
| New combined/category behavioral tests (included in backend) | n/a | 5/5 |
| JavaScript syntax (node --check on .js) | not measured | passed |
| Vite production build | not measured | blocked: missing Linux native Rolldown binding in archived Windows dependencies |

Legacy failed tests were NOT removed or falsely marked passing. Frontend: five test files cannot load the native Rolldown binding; two static tests refer to removed browser mutation/retired migration. Backend: five auth tests expect 401 for invalid token without configured auth; actual result 503 (missing token now 401); four older gate/compliance tests use missing catalogue mocks, old verification records and scope assumptions. See TEST_RESULTS.md for exact failure names. None of these results certify RLS, external services or deployment.

## Staging and deployment sequence
1. Keep a separate backup of the database and production package; use a staging clone with synthetic users. Inspect the original preflight and reconciliation scripts before running; also run the new read-only diagnostic 023_024_read_only_check.sql. Compare 001–021, including both 011 files and the migration ledger; never blindly replay old migrations.
2. Treat 023–024 as proposed SQL pending review. Check existing statuses, constraints, pending duplicate rows, RLS grants, bucket policies, functions and legacy records. Resolve conflicts and decide legacy migration policy before executing. On a fresh staging database, apply reviewed earlier migrations in order, then 023 and 024. Do not apply retired proposal.
3. Restore deps on the deployment OS with npm ci at root and server; provide local .env files from the examples. Never put service-role or AI/provider keys in VITE_ variables, git, or browser bundles.
4. Run npm test at root and server; fix/redesign outdated assertions using actual new behavioral tests (not suppression). Run npm run build and npm run lint; inspect affected pages in browser. Confirm backend health and CORS with the real staging origin, verify real authentication and roles.
5. Use recruiter A, recruiter B, worker A, worker B, admin, anon. Test RLS with each actual JWT: own/cross-user resumes, private evidence, messages, application, notification read/mark, job draft/publish, category mismatch, expired record, hiring/cancellation, admin decisions, storage upload/overwrite/delete, direct REST, concurrency. Verify cancellation/cleanup, duplicate prevention and signed URLs. Verify original SQL tests 017–021 and new inventory; inventory alone cannot prove isolation.
6. Configure email and push providers only after delivery implementation, with test recipients and retry/idempotency policy. Validate job matching and preferences, then enable notifications. Exercise admin audit logging and cross-user writes only through trusted server.
7. Render backend: server root, npm ci, npm start, private env. Vercel frontend: project root, npm ci, npm run build, dist output, public VITE variables. Confirm routing fallback and HTTPS, auth callback URLs and health. Release only after staging checks and all required tests pass; roll back on failure.

**Release status: not production-ready.** This ZIP is a working development candidate and handoff, not a completed live integration.
