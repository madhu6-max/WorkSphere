# WORKSPHERE Project Structure & Architecture

This document describes the **current** modular, feature-based structure of **WORKSPHERE** across the React frontend, Express backend, Supabase database, tests, scripts, and documentation.

> **Exclusions:** `node_modules/`, `frontend/dist/`, `.git/`, caches, test output folders, and private `.env` / `backend/.env` files are intentionally excluded from the directory tree below.

---

## 1. Current Folder Structure

```text
WorkSphere/
├── .env.example                        # Frontend env template (VITE_* placeholders only)
├── .gitattributes
├── .github/
│   └── workflows/
│       └── ci.yml                      # CI workflow configuration
├── .gitignore
├── .oxlintrc.json                      # Oxlint configuration
├── .vscode/
│   └── launch.json                     # Local debug launch config (localhost:5173)
├── PROJECT_INSTRUCTIONS.md             # Engineering rules & platform principles
├── PROJECT_STRUCTURE.md                # This architecture reference
├── README.md                           # Main project overview, setup & test results
├── START_LOCAL.cmd                     # Windows local startup helper
├── package.json                        # Root scripts (concurrently dev, build, lint, test)
├── package-lock.json
├── render.yaml                         # Render deployment template (backend/)
├── vercel.json                         # Vercel deployment template (frontend/dist)
├── WORKSPHERE_PREMIUM_UI_REPORT.md     # Premium UI enhancement report
│
├── frontend/
│   ├── index.html
│   ├── vite.config.js                  # Loads root .env via envDir; outputs frontend/dist
│   ├── public/
│   │   ├── favicon.svg
│   │   ├── worksphere-push-sw.js       # Web Push service worker
│   │   └── images/                     # Local hero, sector, city & Explore Jobs imagery
│   └── src/
│       ├── app/
│       │   ├── App.jsx, main.jsx, index.css
│       │   ├── LandingPage.jsx, NotFoundPage.jsx
│       │   └── styles/tokens.css       # Design tokens, Times New Roman + Inter + Noto stacks
│       ├── config/
│       │   ├── api.js                  # Express backend API base URL helper
│       │   └── supabase.js             # Browser Supabase client
│       ├── i18n/
│       │   ├── translations.js         # Single 6-language translation entry
│       │   ├── localeLoader.js         # Async on-demand locale loader + cache
│       │   ├── catalogueLoader.js      # Async reference catalogue loader + cache
│       │   ├── locales/                # en, hi, kn, ml, ta, te UI dictionaries
│       │   └── catalogues/             # en, hi, kn, ml, ta, te + index + catalogueKeys
│       ├── routes/
│       │   ├── AppRoutes.jsx           # Code-split routes (React.lazy + Suspense)
│       │   ├── ProtectedRoute.jsx      # Auth, onboarding & role route guard
│       │   └── PublicOnlyRoute.jsx
│       ├── features/
│       │   ├── admin/                  # AdminPage, 12 admin sections/analytics, adminService
│       │   ├── ai-agent/               # FloatingAiAgent, AiAgentContext, assistant panels, aiService, universalAgentService
│       │   ├── applications/           # ApplicationsPage, RecruiterApplicationsPage, EmploymentLifecyclePanel, ApplicationStatusBadge, applicationService, resumeService
│       │   ├── auth/                   # Login, Register, Forgot/Reset Password, AuthContext, useAuth, authService
│       │   ├── help-support/           # HelpCenterPage, ContextualHelp, TutorialModal, helpContent, supportService
│       │   ├── interviews/             # InterviewScheduleModal
│       │   ├── job-seeker/             # DashboardPage, ExploreJobsSection, SavedJobsPage, AnalyticsPage, WorkerAnalyticsPanel, analytics/dashboard services & utils
│       │   ├── jobs/
│       │   │   ├── components/
│       │   │   │   ├── JobCard.jsx, JobForm.jsx, JobSearchForm.jsx, ScheduleEditor.jsx
│       │   │   │   ├── JobLocationMapPreview.jsx, JobTranslationPanel.jsx
│       │   │   │   └── WorldwideJobMap.jsx             # Interactive world/state/city/locality/job map
│       │   │   ├── pages/
│       │   │   │   └── JobsPage.jsx, JobDetailPage.jsx, ComparePage.jsx, CreateJobPage.jsx, RecruiterJobsPage.jsx, SalaryDiscoveryPage.jsx
│       │   │   ├── services/
│       │   │   │   ├── jobService.js, matchingService.js, comparisonService.js
│       │   │   │   ├── jobTranslationService.js, savedSearchService.js
│       │   │   │   ├── recentSearchHistory.js          # Account-scoped localStorage history (max 20)
│       │   │   │   ├── worldwideMapService.js          # get_worldwide_job_map RPC + TTL cache
│       │   │   │   └── jobsRealtimeService.js          # Supabase Realtime + reconnect/focus revalidation
│       │   │   └── utils/
│       │   │       ├── countryCentroids.js             # ISO alpha-2 centroids for aggregate bubbles only
│       │   │       └── jobMatching.js, jobSafetyCheck.js, marketplaceDiscovery.js, scheduleUtils.js
│       │   ├── messaging/              # MessagesPage, messagingService
│       │   ├── nearby-jobs/
│       │   │   ├── components/
│       │   │   │   ├── GeoapifyLocationMap.jsx         # Hybrid map + red pin + radius circle + clusters
│       │   │   │   ├── LocationPicker.jsx              # Autocomplete + map picker for recruiters/nearby
│       │   │   │   └── NearbyJobsPanel.jsx             # Legacy/reusable nearby panel wrapper
│       │   │   ├── pages/
│       │   │   │   └── NearbyJobsPage.jsx              # Dedicated /jobs/nearby workspace (up to 500 km)
│       │   │   ├── services/
│       │   │   │   └── geoapifyService.js              # Autocomplete, forward/reverse geocode, fallback tiles
│       │   │   └── utils/
│       │   │       └── clusterJobs.js                  # Pure pixel-proximity Leaflet marker clustering
│       │   ├── notifications/          # NotificationsPage, notificationService, pushDeviceService, notificationUtils
│       │   ├── onboarding/             # OnboardingPage (5 steps), onboardingService
│       │   ├── profile-settings/       # ProfilePage, RoleHubPage, SettingsPage, avatar/language/profile/prototype/workspace services
│       │   ├── recruiter/              # RecruiterDashboardPage, RecruiterProfilePage, RecruiterAnalyticsPanel
│       │   ├── recruitment-contact/    # RecruitmentContactAssistant, RecruiterContactInbox, recruitmentContactService
│       │   └── verification/           # RecruiterVerificationPage, trust/safety panels & modals, trustSafetyService, contextual/recruiter verification utils
│       └── shared/
│           ├── components/
│           │   ├── accessibility/      # AccessibilityControls
│           │   ├── analytics/          # AnalyticsCharts
│           │   ├── cards/              # StatCard
│           │   └── common/             # Button, Card, EmptyState, ErrorBoundary, Input, LanguageSelector, LoadingState, Modal, PageHeader, PasswordInput, SearchBar, SearchableSelect, SearchableMultiSelect, Select, ThemeToggle, VoiceSearchControls, AccordionSection, Badge
│           ├── context/                # AccessibilityContext, LanguageContext, RoleContext, ThemeContext
│           ├── hooks/                  # useAccessibility, useDisclosure, useLanguage, useSpeechRecognition, useTheme, useWorkspaceRole
│           ├── layouts/                # AdaptiveHelpLayout, AuthLayout, BrandLogo, DashboardLayout, HubLayout, OnboardingLayout, PublicFooter, PublicLayout, PublicNavbar
│           │   └── navigation/         # MobileNavDrawer, NavItem, Sidebar (collapsible), Topbar, navigationItems
│           └── utils/
│               ├── hybridMapProvider.js                # OpenFreeMap (MapLibre GL) + Geoapify fallback controller
│               └── accessibilityPreferences, cn, currencyUtils, formatters, languageUtils, locationUtils, referenceLocalization, speechRecognition, storageValidation, themePreferences, voiceSupport
│
├── backend/
│   ├── .env.example                    # Backend server-only env template
│   ├── package.json                    # worksphere-backend (CommonJS, Express 5, Node 24)
│   ├── package-lock.json
│   └── src/
│       ├── server.js                   # Express app setup, security headers, CORS, rate limits, routes
│       ├── config/
│       │   ├── env.js                  # Loads backend/.env first, falls back to root .env
│       │   └── supabase.js             # Server-side Supabase client factories
│       ├── middleware/
│       │   ├── auth.js                 # Bearer JWT verification
│       │   └── rateLimit.js            # Bucketed in-memory rate limiters
│       ├── commands/
│       │   ├── deliverNotifications.js # Email outbox delivery CLI
│       │   └── deliverPushNotifications.js # Web Push outbox delivery CLI
│       ├── shared/
│       │   ├── auditService.js
│       │   ├── riskDuplicateService.js
│       │   └── validators.js
│       └── modules/
│           ├── admin/                  # adminRoutes.js, adminController.js
│           ├── ai/                     # aiRoutes.js, aiController.js, aiProviderService.js
│           ├── location/               # locationRoutes.js, locationController.js, locationValidators.js
│           ├── notifications/          # notificationRoutes.js, controller, notification/email/push services
│           ├── recruiter-jobs/         # recruiterJobsRoutes.js, recruiterJobsController.js
│           ├── support/                # supportRoutes.js, supportController.js
│           └── verification/           # trustRoutes.js, trustController.js, combined/recruiter verification, verificationAiService, verificationRequirements
│
├── supabase/
│   ├── migrations/                     # 34 SQL files (001–033; two 011 seed files)
│   │   ├── 001–030_*.sql               # Core schema, RLS, hiring, trust, notifications, nearby RPC
│   │   ├── 031_nearby_jobs_500km_map.sql
│   │   ├── 032_worldwide_job_map_aggregation.sql
│   │   └── 033_jobs_realtime_publication.sql
│   ├── diagnostics/                    # Read-only checks & rollback smoke SQL scripts
│   ├── offline-tests/                  # PGlite real PostgreSQL/RLS test harness (47 checks)
│   ├── reconciliation/                 # Stage reconciliation SQL scripts + live bundle builder
│   ├── retired/                        # Superseded proposal (022_original_proposal.sql)
│   └── tests/                          # SQL verification scripts (017–022)
│
├── tests/
│   ├── frontend/                       # 29 unit/integration test files + setupOfflineEnv.js
│   ├── backend/                        # 16 API/service test files + helpers/ + package.json
│   └── browser/                        # frontend_audit.py, pass13_features.py
│
├── scripts/
│   └── release-check.mjs               # Pre-release frontend/backend env format validator
│
└── docs/
    ├── INTEGRATION_REPORT.md, PASS7–PASS13 reports
    ├── pass13-evidence/                # Feature logs & fixture previews
    └── premium-ui-evidence/            # UI, i18n, sidebar, Nearby, Jobs & map screenshots
```

---

## 2. Module Responsibilities

### Frontend Feature Modules (`frontend/src/features/`)

| Module | Key Files / Responsibility |
| :--- | :--- |
| `admin` | Protected `/admin` console covering platform overview, job moderation, users, verification decisions, appeals, disputes, support, translations, audit logs, and analytics. |
| `ai-agent` | Shared `AiAgentContext` + `FloatingAiAgent` launcher across authenticated routes (including onboarding), `universalAgentService.js`, Gemini-backed guidance/drafting panels, and honest rule-based fallback. |
| `applications` | Worker and recruiter application queues, status badges, employment lifecycle panel, and private resume handling. |
| `auth` | Authentication pages, `AuthContext`, `useAuth`, and `authService`. |
| `help-support` | Help center, contextual help popovers, interactive tutorials, and support ticket submission. |
| `interviews` | Timezone-aware interview scheduling modal. |
| `job-seeker` | Worker dashboard, `ExploreJobsSection` (visual discovery cards), saved jobs, worker analytics panel, and analytics helpers. |
| `jobs` | Job discovery (`JobsPage`), detail view, compare view, recruiter posting/management, salary discovery, automatic `recentSearchHistory.js`, `WorldwideJobMap.jsx`, `worldwideMapService.js`, `jobsRealtimeService.js`, and `countryCentroids.js`. |
| `messaging` | Direct conversations and read receipts. |
| `nearby-jobs` | Dedicated `/jobs/nearby` page (`NearbyJobsPage.jsx`), `GeoapifyLocationMap.jsx`, `LocationPicker.jsx`, `geoapifyService.js`, and pure pixel-proximity clustering (`clusterJobs.js`). |
| `notifications` | In-app notification inbox, preferences, Realtime updates, and Web Push device registration. |
| `onboarding` | 5-step onboarding wizard (Personal Info, Location, Education & Background, Skills & Interests, Work Preferences). |
| `profile-settings` | Profile editor, workspace role hub (`/workspace`, `/hub`), settings, avatar upload, language service, and isolated prototype adapter. |
| `recruiter` | Recruiter dashboard, recruiter profile, and recruiter analytics panel. |
| `recruitment-contact` | Structured Q&A contact assistant and recruiter contact inbox. |
| `verification` | Combined and contextual recruiter verification, evidence checks, reporting, blocking, disputes, and reviews. |

### Shared Frontend Utilities & Layouts (`frontend/src/shared/`)

| Area | Responsibility |
| :--- | :--- |
| `shared/utils/hybridMapProvider.js` | Shared map base-layer controller used by interactive Leaflet maps. Dynamically imports `maplibre-gl`, its Vite worker URL, CSS, and `@maplibre/maplibre-gl-leaflet` to render OpenFreeMap vector tiles (`liberty` / `dark`) as primary, automatically falling back to Geoapify raster tiles if WebGL is unavailable or OpenFreeMap fails/times out. Never mounts both base layers simultaneously. |
| `shared/layouts/navigation/` | `Topbar.jsx` (global search removed to prevent duplication), `Sidebar.jsx` (fully collapsible across workspaces with persisted preference and reduced-motion support), `MobileNavDrawer.jsx`, `NavItem.jsx`, and `navigationItems.js` (includes dedicated **Nearby Jobs** entry between **Find Jobs** and **My Applications**). |
| `shared/components/common/` | Reusable accessible UI primitives, language selector, theme toggle, error boundary, loading/empty states, searchable selects, and voice search controls. |
| `shared/context/` & `shared/hooks/` | Theme, language, workspace role, accessibility preferences, disclosure state, and speech recognition hooks. |

### Backend Modules (`backend/src/modules/`)

| Module | Route Prefix | Responsibility |
| :--- | :--- | :--- |
| `admin` | `/api/admin` | Admin operations, moderation, verification decisions, translations, audit logs, and analytics. |
| `ai` | `/api/ai` | Authenticated Gemini proxy endpoints (chat, TTS, STT, contact turn, job draft, search intent, career/application guidance, verification inspect) with rate limiting (`30/min`) and honest unavailable responses. |
| `location` | `/api/location` | Validates countries, currencies, postal codes, and timezones against database reference tables. |
| `notifications` | `/api/notifications` | Notification creation, preference checks, and optional Resend email / Web Push outbox delivery. |
| `recruiter-jobs` | `/api/recruiter/jobs` | Verification-gated job creation, updates, and publishing. |
| `support` | `/api/support` | Rate-limited support ticket intake. |
| `verification` | `/api/trust` | Combined/contextual recruiter verification, risk signals, appeals, disputes, and reporting. |

---

## 3. Recently Added Key Files & Regression Tests

| Area | File | Purpose |
| :--- | :--- | :--- |
| **Worldwide Map UI** | `frontend/src/features/jobs/components/WorldwideJobMap.jsx` | Zoom-hierarchical interactive map inside `/jobs` (`Map View` / `List View` toggle), clickable count bubbles, side panel, and expand control. |
| **Worldwide Map Service** | `frontend/src/features/jobs/services/worldwideMapService.js` | Calls `public.get_worldwide_job_map`, normalizes filters, exposes honest totals/truncation/non-mappable metrics, and manages a bounded 60 s TTL cache. |
| **Realtime Sync** | `frontend/src/features/jobs/services/jobsRealtimeService.js` | Subscribes to `postgres_changes` on `public.jobs`, debounces cache invalidation, and performs reconnect/focus/online/interval revalidation. |
| **Country Centroids** | `frontend/src/features/jobs/utils/countryCentroids.js` | Reference coordinates for positioning country-level aggregate bubbles when published jobs lack lat/lng coordinates (never used for individual job pins). |
| **Recent Search History** | `frontend/src/features/jobs/services/recentSearchHistory.js` | Account-scoped `localStorage` search history (`worksphere_recent_searches_v1:<userId>`, max 20 entries, whitespace/case deduplication, no GPS or personal data). |
| **Hybrid Map Provider** | `frontend/src/shared/utils/hybridMapProvider.js` | Shared OpenFreeMap (MapLibre GL) primary + Geoapify raster fallback controller with lazy worker loading and theme switching. |
| **Marker Clustering** | `frontend/src/features/nearby-jobs/utils/clusterJobs.js` | Zero-dependency pixel-proximity clustering helper for geolocated job pins on Nearby Jobs. |
| **Migrations `031`–`033`** | `supabase/migrations/031_nearby_jobs_500km_map.sql`, `032_worldwide_job_map_aggregation.sql`, `033_jobs_realtime_publication.sql` | 500 km nearby RPC, worldwide aggregation RPC + indexes, and `public.jobs` Realtime publication enrollment (confirmed applied live). |
| **Regression Tests** | `tests/frontend/nearbyJobsWorkspace.test.js`, `recentSearchHistory.test.js`, `discoveryUxEnhancements.test.js`, `worldwideJobMap.test.js`, `jobsRealtimeSync.test.js`, `hybridMapProvider.test.js` | Automated unit/integration coverage for Nearby Jobs, search history, clustering/UX, worldwide aggregation contracts, Realtime invalidation, and hybrid map fallback. |

---

## 4. Cross-Layer Relationships

- **Frontend -> Supabase Direct:** Authentication, profile/onboarding reads & writes, job queries, applications, messages, notifications, storage, `find_nearby_jobs` RPC (`031`), `get_worldwide_job_map` RPC (`032`), and `public.jobs` Realtime channel (`033`).
- **Frontend -> Express Backend:** Authenticated Bearer JWT calls to `/api/*` for Gemini AI chat/drafts/STT/TTS, verification-gated recruiter publishing, trust/safety workflows, admin actions, location validation, notifications outbox triggers, and support intake.
- **Frontend -> Mapping Services:**
  - **OpenFreeMap** serves vector basemap styles (`liberty` / `dark`) directly to MapLibre GL inside Leaflet.
  - **Geoapify** serves address autocomplete, forward/reverse geocoding, and fallback raster tiles (loaded only when OpenFreeMap or WebGL fails).
- **Environment Isolation:** `frontend/vite.config.js` reads root `.env` (`envDir`) and exposes only `VITE_*` keys. `backend/src/config/env.js` loads `backend/.env` first (falling back to root `.env` with `override: false`).

---

## 5. Adding Future Features

1. **Frontend:** Add pages, components, hooks, services, and utilities inside `frontend/src/features/<feature-name>/`. Register lazy-loaded routes in `frontend/src/routes/AppRoutes.jsx` and navigation items in `frontend/src/shared/layouts/navigation/navigationItems.js`. Add UI translations across all six locale files under `frontend/src/i18n/locales/`.
2. **Backend:** Add `<feature>Routes.js`, `<feature>Controller.js`, and optional service/validator files under `backend/src/modules/<feature-name>/` and mount the router in `backend/src/server.js`.
3. **Database:** Add a new sequentially numbered migration file under `supabase/migrations/` (`034+`) without altering previously applied migrations (`001`–`033`). Add offline verification assertions to `supabase/offline-tests/integration.mjs`.
4. **Tests:** Place frontend tests in `tests/frontend/*.test.js` (ESM) and backend tests in `tests/backend/*.test.js` (CommonJS).

---

## 6. Verification Snapshot (Commit `ac6972b`)

| Check | Result |
| :--- | :--- |
| **Frontend tests** (`npm run test:frontend`) | **105 / 105 passed** (29 files) |
| **Backend tests** (`npm run test:backend`) | **56 / 56 passed** (16 files) |
| **Supabase offline SQL/RLS tests** (`npm --prefix supabase/offline-tests test`) | **47 / 47 passed** (PGlite replay of `001`–`033`) |
| **Lint** (`npm run lint`) | **0 errors, 34 warnings** |
| **Production build** (`npm run build`) | **Passed in 1.24s** (`frontend/dist/`, initial JS `239.05 kB` / `68.43 kB` gzip; lazy MapLibre chunk `1,037.01 kB` / `273.61 kB` gzip + `506.47 kB` worker asset) |

---

## 7. Known Schema Constraints & Notes

- **No `district` or `remote_eligibility` column in `public.jobs`:** Worldwide map aggregation intentionally omits district buckets (`district_available: false`) and returns `0` with an honest note for `remoteScope = 'worldwide'` rather than guessing from free text or employer country.
- **MapLibre Bundle Advisory:** Because `maplibre-gl` is dynamically imported only when a map mounts, the initial application bundle remains small (`239.05 kB`), while Vite emits its standard `>500 kB` chunk advisory for the lazy-loaded MapLibre chunk.
- **Historical Reports:** Earlier pass reports under `docs/` preserve historical paths (such as pre-reorganization `server/.env`) for traceability. The active codebase uses `backend/` and root `.env` / `backend/.env`.
- **Deployment Status:** Deployment remains paused; run locally via `npm run dev` from the repository root.
