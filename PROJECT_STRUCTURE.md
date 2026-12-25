# WORKSPHERE Project Structure & Architecture

This document records the completed architectural reorganization of **WORKSPHERE** into a clean, modular, feature-based structure without altering application functionality, UI, API contracts, localization, authentication, or Supabase migrations.

> **Recoverable Pre-Reorganization Backup:**
> `C:\Users\MADHU V K\Documents\WorkSphere_Updated\.backup_before_reorg_20261224`
> (Excludes `node_modules`, `dist`, `.env`, and `.env.local` so secrets were never copied.)

---

## 1. Previous Folder Structure (Before Reorganization)

```text
WorkSphere/
├── index.html
├── vite.config.js
├── public/                 # Static assets & push service worker
├── src/
│   ├── main.jsx, App.jsx, App.css, index.css
│   ├── assets/
│   ├── components/         # Flat component folders (admin, ai, analytics, applications, common, jobs, layout, navigation, trust, help, forms, cards, accessibility)
│   ├── context/            # Mixed auth + global contexts
│   ├── data/               # helpContent.js
│   ├── features/           # Empty (.gitkeep only)
│   ├── hooks/              # Mixed auth + shared hooks
│   ├── i18n/               # translations.js, locales/{en,hi,kn,ml,ta,te}.js, catalogues/*
│   ├── layouts/
│   ├── pages/              # Flat page folders
│   ├── routes/
│   ├── services/           # Flat service layer (26 files including config/api.js & config/supabase.js)
│   ├── styles/             # tokens.css
│   └── utils/              # Flat utils (17 files)
├── server/
│   ├── package.json, package-lock.json, .env.example
│   ├── src/
│   │   ├── server.js
│   │   ├── config/
│   │   ├── commands/
│   │   ├── controllers/    # Flat controllers
│   │   ├── middleware/
│   │   ├── routes/         # Flat routes
│   │   ├── services/       # Flat services
│   │   └── utils/          # Flat utils/validators
│   └── tests/              # Backend tests mixed inside server/
├── supabase/               # Migrations, diagnostics, offline-tests, reconciliation, retired, tests
├── tests/                  # Frontend tests + tests/browser/
├── scripts/                # release-check.mjs
└── docs/                   # Audit & integration reports
```

---

## 2. Updated Folder Structure (After Reorganization)

```text
WorkSphere/
├── frontend/
│   ├── index.html
│   ├── vite.config.js
│   ├── public/                         # favicon.svg, icons.svg, worksphere-push-sw.js
│   ├── dist/                           # Production build output (generated)
│   └── src/
│       ├── app/                        # Entry point (main.jsx), App.jsx, styles, LandingPage, NotFoundPage
│       ├── assets/                     # Images & SVGs (hero.png, react.svg, vite.svg)
│       ├── config/                     # api.js, supabase.js
│       ├── i18n/                       # Single 6-language translation system (en, hi, te, ta, kn, ml)
│       ├── routes/                     # AppRoutes.jsx, ProtectedRoute.jsx, PublicOnlyRoute.jsx
│       ├── features/
│       │   ├── auth/                   # Authentication pages, AuthContext, useAuth, authService
│       │   ├── onboarding/             # 5-step onboarding flow & onboardingService
│       │   ├── job-seeker/             # Worker dashboard, saved jobs, analytics & utils
│       │   ├── recruiter/              # Recruiter dashboard, profile & analytics
│       │   ├── admin/                  # Admin console page, sections, analytics & adminService
│       │   ├── jobs/                   # Listing, detail, create, manage, compare, matching & schedule utils
│       │   ├── applications/           # Worker & recruiter applications, lifecycle, resumes
│       │   ├── interviews/             # InterviewScheduleModal
│       │   ├── messaging/              # MessagesPage & messagingService
│       │   ├── notifications/          # NotificationsPage, services, push device & notificationUtils
│       │   ├── ai-agent/               # FloatingAiAgent & assistants + aiService
│       │   ├── recruitment-contact/    # RecruitmentContactAssistant, RecruiterContactInbox & service
│       │   ├── nearby-jobs/            # NearbyJobsPanel
│       │   ├── verification/           # Recruiter verification, trust/safety panels, modals & utils
│       │   ├── profile-settings/       # ProfilePage, SettingsPage, RoleHubPage, profile/avatar/workspace/language/prototype services
│       │   └── help-support/           # HelpCenterPage, ContextualHelp, TutorialModal, helpContent & supportService
│       └── shared/
│           ├── components/             # common/*, cards/*, accessibility/*, analytics/AnalyticsCharts.jsx
│           ├── layouts/                # Layouts, PublicNavbar, PublicFooter, BrandLogo, navigation/*
│           ├── context/                # Accessibility, Language, Role, Theme contexts
│           ├── hooks/                  # useAccessibility, useDisclosure, useLanguage, useSpeechRecognition, useTheme, useWorkspaceRole
│           └── utils/                  # cn, currencyUtils, formatters, languageUtils, locationUtils, referenceLocalization, speechRecognition, storageValidation, themePreferences, accessibilityPreferences
│
├── backend/
│   ├── package.json, package-lock.json, .env.example
│   ├── node_modules/                   # Preserved from server/node_modules (no reinstall needed)
│   └── src/
│       ├── server.js                   # Express app entry & route registration
│       ├── config/                     # env.js (loads root .env), supabase.js
│       ├── middleware/                 # auth.js, rateLimit.js
│       ├── commands/                   # deliverNotifications.js, deliverPushNotifications.js
│       ├── shared/                     # validators.js, auditService.js, riskDuplicateService.js
│       └── modules/
│           ├── admin/                  # adminRoutes.js, adminController.js
│           ├── ai/                     # aiRoutes.js, aiController.js, aiProviderService.js
│           ├── location/               # locationRoutes.js, locationController.js, locationValidators.js
│           ├── notifications/          # notificationRoutes.js, controller, notification/email/push services
│           ├── recruiter-jobs/         # recruiterJobsRoutes.js, recruiterJobsController.js
│           ├── support/                # supportRoutes.js, supportController.js
│           └── verification/           # trustRoutes.js, trustController.js, combinedVerification*, recruiterVerification*, verificationAiService, verificationRequirements
│
├── supabase/                           # UNCHANGED: 31 migrations (001–030), tests, diagnostics, reconciliation, offline-tests, retired
├── tests/
│   ├── frontend/                       # 20 unit/integration test suites + setupOfflineEnv.js
│   ├── backend/                        # 14 API/service test suites + helpers/ + CommonJS package.json
│   └── browser/                        # frontend_audit.py, pass13_features.py
├── scripts/
│   └── release-check.mjs               # Pre-release env format validator
├── docs/                               # Reports & pass evidence
├── .env                                # Preserved untouched at project root
├── .env.example
├── .oxlintrc.json
├── package.json                        # Root workspace scripts
├── package-lock.json
├── render.yaml                         # Updated for backend/
├── vercel.json                         # Updated for frontend/dist
├── START_LOCAL.cmd                     # Updated for backend/ & root npm scripts
├── PROJECT_INSTRUCTIONS.md
├── PROJECT_STRUCTURE.md
└── README.md
```

---

## 3. Purpose of Each Module

### Frontend Feature Modules (`frontend/src/features/`)
| Module | Purpose |
|---|---|
| `auth` | Sign-in, registration, password reset, `AuthContext`, `useAuth`, and `authService`. |
| `onboarding` | 5-step profile setup (Personal Info, Location, Education & Background, Skills & Interests, Work Preferences) + review. |
| `job-seeker` | Worker dashboard, saved jobs, worker analytics panel, and analytics calculation helpers. |
| `recruiter` | Recruiter dashboard, recruiter profile, and recruiter analytics panel. |
| `admin` | Protected admin console, overview, moderation, users, verifications, appeals, disputes, support, translations, audit logs, and platform analytics. |
| `jobs` | Job discovery, detail view, creation/editing, recruiter job management, comparison, matching, schedules, and safety checks. |
| `applications` | Job seeker and recruiter application queues, status badges, hiring/employment lifecycle, and private resume handling. |
| `interviews` | Interview scheduling modal with timezone-aware timestamps. |
| `messaging` | Direct conversations and message read receipts. |
| `notifications` | In-app notification inbox, preferences, Realtime updates, and Web Push registration. |
| `ai-agent` | Floating context-aware AI assistant + job drafting, search intent, and application readiness helpers. |
| `recruitment-contact` | Guided automated recruiter contact assistant and recruiter contact inbox. |
| `nearby-jobs` | Radius-based nearby job search panel (up to 100 km, manual or browser geolocation). |
| `verification` | Combined recruiter verification, contextual evidence checklist, review requests, reporting, blocking, disputes, and reviews. |
| `profile-settings` | User profile editor, workspace selection hub, settings, avatar uploads, language service, and local prototype adapter. |
| `help-support` | Help center, contextual help popovers, interactive tutorials, and support ticket submission. |

### Backend Feature Modules (`backend/src/modules/`)
| Module | Route Prefix | Purpose |
|---|---|---|
| `admin` | `/api/admin` | Admin analytics, user management, moderation, verifications, translations, and audit logs. |
| `ai` | `/api/ai` | Authenticated proxy endpoints for Gemini AI (honest 503 when unconfigured) & contact turns. |
| `location` | `/api/location` | Country, currency, postal code, and timezone validation against DB reference rows. |
| `notifications` | `/api/notifications` | Notification creation, preference enforcement, email/push outbox delivery. |
| `recruiter-jobs` | `/api/recruiter/jobs` | Verification-gated job creation, updates, and publishing. |
| `support` | `/api/support` | Support ticket intake with rate limiting. |
| `verification` | `/api/trust` | Combined & contextual recruiter verification, evidence checks, risk signals, appeals, disputes, and reporting. |

---

## 4. Key File Relocation Mapping (271 Files Relocated)

All relative `import`, `export ... from`, dynamic `import()`, `require()`, `require.resolve()`, `path.resolve(__dirname, ...)`, and Vite SSR test paths were rewritten deterministically with **0 mapping gaps** and **0 unresolved import warnings**.

| Previous Location | New Location |
|---|---|
| `index.html`, `public/*` | `frontend/index.html`, `frontend/public/*` |
| `vite.config.js` | `frontend/vite.config.js` |
| `src/main.jsx`, `src/App.*`, `src/index.css`, `src/styles/tokens.css` | `frontend/src/app/*` |
| `src/services/api.js`, `src/services/supabase.js` | `frontend/src/config/*` |
| `src/i18n/**` | `frontend/src/i18n/**` |
| `src/routes/**` | `frontend/src/routes/**` |
| `src/pages/auth/*`, `src/context/AuthContext.jsx`, `src/hooks/useAuth.js`, `src/services/authService.js` | `frontend/src/features/auth/*` |
| `src/pages/onboarding/*`, `src/services/onboardingService.js` | `frontend/src/features/onboarding/*` |
| `src/pages/dashboard/DashboardPage.jsx`, `SavedJobsPage.jsx`, `AnalyticsPage.jsx`, `WorkerAnalyticsPanel.jsx`, `dashboardService.js`, `analyticsService.js`, `analyticsUtils.js` | `frontend/src/features/job-seeker/*` |
| `src/pages/dashboard/RecruiterDashboardPage.jsx`, `RecruiterProfilePage.jsx`, `RecruiterAnalyticsPanel.jsx` | `frontend/src/features/recruiter/*` |
| `src/pages/admin/*`, `src/components/admin/*`, `AdminAnalyticsPanel.jsx`, `adminService.js` | `frontend/src/features/admin/*` |
| `src/pages/jobs/*`, `src/components/jobs/{Job*,ScheduleEditor}*`, `JobSearchForm.jsx`, job/matching/comparison/savedSearch services & utils | `frontend/src/features/jobs/*` |
| `src/pages/applications/{ApplicationsPage,RecruiterApplicationsPage}.jsx`, `ApplicationStatusBadge.jsx`, `EmploymentLifecyclePanel.jsx`, `applicationService.js`, `resumeService.js` | `frontend/src/features/applications/*` |
| `src/components/applications/InterviewScheduleModal.jsx` | `frontend/src/features/interviews/components/` |
| `src/pages/messages/*`, `src/services/messagingService.js` | `frontend/src/features/messaging/*` |
| `src/pages/notifications/*`, notification/push services & utils | `frontend/src/features/notifications/*` |
| `src/components/ai/*`, `src/services/aiService.js` | `frontend/src/features/ai-agent/*` |
| `src/components/jobs/{RecruitmentContactAssistant,RecruiterContactInbox}.jsx`, `recruitmentContactService.js` | `frontend/src/features/recruitment-contact/*` |
| `src/components/jobs/NearbyJobsPanel.jsx` | `frontend/src/features/nearby-jobs/components/` |
| `src/pages/recruiter/RecruiterVerificationPage.jsx`, `src/components/trust/*`, `trustSafetyService.js`, verification utils | `frontend/src/features/verification/*` |
| `src/pages/{profiles/ProfilePage,settings/SettingsPage,hub/RoleHubPage}.jsx`, profile/avatar/workspace/language/prototypeStore services | `frontend/src/features/profile-settings/*` |
| `src/pages/help/*`, `src/components/help/*`, `src/data/helpContent.js`, `src/services/supportService.js` | `frontend/src/features/help-support/*` |
| `src/components/{common,cards,accessibility}/*`, `AnalyticsCharts.jsx` | `frontend/src/shared/components/*` |
| `src/layouts/*`, `src/components/{layout,navigation}/*` | `frontend/src/shared/layouts/*` |
| `src/context/{Accessibility,Language,Role,Theme}*` | `frontend/src/shared/context/*` |
| `src/hooks/*` (excluding `useAuth.js`) | `frontend/src/shared/hooks/*` |
| `src/utils/*` (shared utils) | `frontend/src/shared/utils/*` |
| `server/src/server.js`, `config/*`, `middleware/*`, `commands/*` | `backend/src/*` |
| `server/src/utils/validators.js`, `services/{auditService,riskDuplicateService}.js` | `backend/src/shared/*` |
| `server/src/{routes,controllers,services,utils}/*` (feature files) | `backend/src/modules/{admin,ai,location,notifications,recruiter-jobs,support,verification}/*` |
| `server/package*.json`, `server/.env.example`, `server/node_modules/` | `backend/*` |
| `tests/*.test.js`, `tests/setupOfflineEnv.js` | `tests/frontend/*` |
| `server/tests/**` | `tests/backend/**` (with `tests/backend/package.json` setting `"type": "commonjs"`) |

---

## 5. Database & Localization Overview

- **Supabase (`supabase/`)**: Zero migrations were renamed, reordered, or modified. All **31 SQL migration files (`001`–`030`)**, RLS policies, RPC functions, triggers, storage security rules, and verification SQL scripts remain intact.
- **Six-Language Localization (`frontend/src/i18n/`)**: Preserved intact with strict parity across `en`, `hi`, `te`, `ta`, `kn`, and `ml` (including the final `+89` `residualUi.*` keys and `97` component replacements).
- **Environment Files**: Root `.env` was left completely untouched. `frontend/vite.config.js` loads root env files via `envDir: repoRoot` (exposing only `VITE_*` variables to the browser). `backend/src/config/env.js` loads `backend/.env` first (preferred for server-only credentials) and falls back to root `.env` with `override: false`. Zero real secret values appear in `frontend/dist/assets/` (only UI guidance strings referencing key names and Supabase client prefix checks).

---

## 6. Running the Project Locally

From the `WorkSphere/` root directory:

```bash
# Start both frontend (http://localhost:5173) and backend (http://localhost:5000) via concurrently
npm run dev

# Or start individually:
npm run dev:frontend
npm run dev:backend    # (or: npm run start:backend)

# Install all root + backend dependencies:
npm run install:all

# Run tests:
npm run test           # runs both frontend (93) and backend (49)
npm run test:frontend  # 93 tests
npm run test:backend   # 49 tests

# Lint & production build:
npm run lint
npm run build          # outputs to frontend/dist/
```

Windows users can also launch both windows via `START_LOCAL.cmd` (updated to reference `backend\`).

---

## 7. Adding Future Features

1. **Frontend feature**: Create `frontend/src/features/<feature-name>/` with subfolders `pages/`, `components/`, `hooks/`, `services/`, and `utils/` as needed. Register routes in `frontend/src/routes/AppRoutes.jsx` and navigation links in `frontend/src/shared/layouts/navigation/navigationItems.js`. Put new UI copy in all six locale files under `frontend/src/i18n/locales/`.
2. **Backend feature**: Create `backend/src/modules/<feature-name>/` with `<feature>Routes.js`, `<feature>Controller.js`, `<feature>Service.js`, and optional `<feature>Validators.js`. Mount the router in `backend/src/server.js`.
3. **Database changes**: Add a new sequentially numbered SQL file under `supabase/migrations/` without editing already-applied migrations.
4. **Tests**: Add frontend tests to `tests/frontend/*.test.js` (ESM) and backend tests to `tests/backend/*.test.js` (CommonJS).

---

## 8. Test Results (Baseline vs. Post-Reorganization)

| Check | Baseline (Before) | Final Verified Result |
|---|---|---|
| **Frontend tests** (`npm run test:frontend`) | 93 / 93 passed | **93 / 93 passed** (18.4s) |
| **Backend tests** (`npm run test:backend`) | 49 / 49 passed | **49 / 49 passed** (2.6s) |
| **Lint** (`npm run lint`) | 0 errors, 25 warnings | **0 errors, 24 warnings** (674ms) |
| **Production build** (`npm run build`) | Passed (1.69s, `dist/`) | **Passed (2.29s, `frontend/dist/`)** |
| **Supabase offline DB & RLS tests** (`npm --prefix supabase/offline-tests test`) | Not run in baseline | **45 / 45 passed** (`001`–`030` clean replay) |
| **Supabase bundle reconciliation** (`WS_RECONCILE=bundle`) | Not run in baseline | **45 / 45 passed** (`07_live_forward_017_029.sql` + `030` + 20-check & 21-check smoke scripts) |
| **Live read-only Supabase connectivity** | Not run in baseline | **Auth `/auth/v1/settings`: HTTP 200** (`email_enabled: true`); **REST `countries` & `jobs`: HTTP 200**; **REST `notifications` (anon RLS): HTTP 200, 0 rows** |
| **Live browser click-through** | Unavailable (no Chrome DevTools port) | **Not run** (Chrome/Edge `DevToolsActivePort` absent; Python Playwright unavailable in shell) |

---

## 9. Remaining Genuine Issues & Notes

1. **Empty Legacy `server/` Directory Handle Lock**: Verified recursively empty (`0` items). All files and `node_modules` were moved to `backend/`. Deletion returned Windows `EBUSY` ("being used by another process"). Once the external process/editor holding the handle closes, remove empty `server/` safely.
2. **Backend Secrets (`backend/.env`) Not Yet Created**: Root `.env` contains only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (no `VITE_API_URL`; frontend defaults to `http://localhost:5000`). `backend/.env` does not exist yet (`backend/.env.example` provides the template). Copy `backend/.env.example` to `backend/.env` and supply real `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and optional `GEMINI_API_KEY` to enable privileged admin operations, authenticated AI endpoints, and live email/push delivery.
3. **Browser End-to-End Verification Blocked**: Both Chrome and Edge `DevToolsActivePort` files are absent and `python` is unavailable in the sandboxed shell, so automated live browser click-through across all 6 languages / light & dark / mobile & desktop could not be executed in this session.
4. **Unreferenced Legacy Files Preserved**: `frontend/src/shared/components/cards/FeatureCard.jsx` and `frontend/src/features/verification/components/VerificationRequestForm.jsx` appear unused in runtime rendering (`VerificationRequestForm.jsx` is referenced by `migration020StorageTrust.test.js`). Both were preserved safely per strict no-deletion rules.
5. **Pre-existing `oxlint` Warnings**: 24 pre-existing warnings remain (down from 25 after resolving the `react(purity)` warning in `ContextualVerificationPanel.jsx`); zero errors.
6. **Residual Scanner Tokens**: `scan_hardcoded_detail.mjs` now reports only 9 literal code/enum badges (`RESOLVED`, `REJECTED`, `GET /api/admin/analytics`, `SHORTLISTED`, `INTERVIEW`, `RECRUITER`, `ADMIN`) intentionally displayed inside `<code>` or role-badge elements. Historical pass reports under `docs/` still mention `server/.env` as historical context, while runtime error messages now reference `backend/.env`.
