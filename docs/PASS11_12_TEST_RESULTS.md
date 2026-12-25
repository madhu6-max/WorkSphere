# Pass 11–12 test evidence (2026-12-24)

| Test | Observed result |
|---|---|
| Live Supabase migration | Success, ledger entry 20261224111129 worksphere_reconcile_017_029 |
| Live SQL/RLS smoke test | 20 assertion groups passed; all generated account/job/message/document/notification data rolled back |
| Live REST anonymous catalogue | HTTP 200; one requested public row returned |
| Live REST anonymous profile privacy | HTTP 200, zero rows |
| Fresh disposable SQL replay | 30 active SQL files applied; 45 checks passed |
| Disposable reconciled upgrade | 48 check groups passed, including 45 core, pre-existing-record preservation, trigger EXECUTE restrictions, and the 20-check rolled-back smoke script |
| Frontend npm test | 88 passed, 0 failed |
| Backend npm test | 49 passed, 0 failed |
| Local Chromium browser regression | 60 route + 7 interaction checks passed; fixture API; mobile/desktop; no live browser credentials |
| Frontend build | Successful; existing large-chunk warning |
| Frontend lint | Exit 0; 20 existing warnings |
| Dependency audit (frontend and backend) | Both npm audit exit 0, 0 vulnerabilities reported at check time |
| Release preflight CLI | Synthetic valid public/service key formats accepted, browser-secret violation correctly rejected; does not validate credentials |
| Remote CI / actual hosted deployment | Not run; hosting access missing |
| Real Auth login, file bytes, websocket and external providers | Pending; live smoke test used synthetic database roles and storage metadata; provider calls not made |

The browser initially could not launch using a missing system binary; reran with a working temporary Chromium runtime and verified all checks. No Chromium binary, dependency directories, built dist, real environment file, private user data or actual provider credentials are included in the source ZIP.

Full verified live changes and advisor findings: PASS11_LIVE_DATABASE_REPORT.md. Deployment order and genuine blockers: PASS12_RELEASE_READINESS.md.
