# WORKSPHERE

**Universal Employment Creation & Discovery Platform**  
*Every Skill Matters. Every Person Deserves an Opportunity.*

---

## 1. Project Introduction

WORKSPHERE is a multilingual, AI-assisted, location-aware recruitment and job discovery platform built for **job seekers**, **recruiters**, and **administrators**. A single account supports both job-seeking and hiring workflows across full-time, part-time, temporary, daily-wage, seasonal, contract, and freelance employment.

**Core Objectives**

- **Unified Dual-Role Accounts:** Switch between Job Seeker and Recruiter workspaces within one account while protecting Admin routes separately.
- **Inclusive Employment Coverage:** Support formal roles, skilled trades, hospitality, logistics, healthcare, agriculture, internships, freelance work, and daily-wage opportunities with skills-first profiles and optional per-job resumes.
- **Transparent Recruitment:** Enforce recruiter verification gates, contextual job evidence checks, atomic vacancy management, and honest listing counts before publishing.
- **Accessible Multilingual UX:** Deliver instant UI localization across six languages—English (`en`), Hindi (`hi`), Telugu (`te`), Tamil (`ta`), Kannada (`kn`), and Malayalam (`ml`)—alongside light/dark themes, keyboard navigation, and accessibility preferences.
- **Human-in-the-Loop AI:** Route Gemini AI assistance through the authenticated Express backend so AI helps with guidance, drafting, and form filling without autonomously publishing jobs, sending messages, or making hiring decisions.

---

## 2. Problem Statement

Traditional job portals leave significant gaps for both local and global workforces:

- **Fragmented Job Discovery:** Formal corporate boards rarely coexist with trade, part-time, temporary, or daily-wage listings in one consistent search experience.
- **Difficulty Finding Nearby Employment:** Workers often lack straightforward radius-based discovery up to regional travel distances without manually deciphering coordinates.
- **Language Barriers:** Interface text, filters, onboarding steps, and career guidance are frequently restricted to English.
- **Limited Recruitment Transparency:** Job seekers struggle to assess recruiter verification status, interview steps, or disclosed pay structures before applying.
- **Inefficient Application Tracking:** Candidates and recruiters need clear lifecycle tracking, direct messaging, interview scheduling, and timely notifications.
- **Limited Geographic Exploration:** Paginated lists hide where eligible opportunities are actually concentrated across countries, states, cities, and localities.

---

## 3. Key Features

### Job Seeker

- **Explore Jobs Discovery:** Visual role/work-style discovery cards on the dashboard (freshers, work from home, part-time, flexible/return-to-work opportunities for women, full-time, internships, nearby, urgent, daily-wage, freelance, and contract) that jump directly into filtered search results.
- **Find Jobs & Advanced Filters:** Keyword/location search with filters for category, employment type, work mode, remote scope, country/state/city/locality/postal code, experience, qualification, shift, date posted, minimum match score, urgent status, payment frequency, currency, and salary range slider.
- **Automatic Recent Search History:** Account-scoped, browser-local history dropdown (up to 20 normalized unique searches, deduplicated case-insensitively, newest first, individual delete, Clear All, keyboard navigation) stored in `localStorage` without modifying `saved_searches` alerts or storing GPS coordinates.
- **Dedicated Nearby Jobs Workspace (`/jobs/nearby`):** Interactive map with address autocomplete, click-to-place or draggable red location pin, optional browser geolocation (`Use my location`), 5–500 km radius options (100 km default), visible radius circle, marker clustering, collapsible results panel, and straight-line distance estimates. Legacy `/jobs?nearby=1` links remain compatible.
- **Worldwide Interactive Job Map (inside `/jobs`):** Toggle between **List View** and **Map View** beside `Sort by` to explore eligible recruiter-posted jobs worldwide with zoom-based country, state/region, city, locality, and street-level aggregation plus an interactive side panel and map expansion control.
- **Real-Time Job Synchronization:** Supabase Realtime subscriptions combined with cache invalidation and throttled background revalidation keep Find Jobs, Worldwide Map counts, and Nearby Jobs current as listings change.
- **Saved Jobs & Job Comparison:** Bookmark listings and compare selected jobs side by side on `/compare`.
- **Application Tracking:** Track application statuses, interview schedules, offers, and employment lifecycle milestones with private resume handling.
- **Salary Discovery & Analytics:** Explore advertised pay bands grouped strictly by currency and payment frequency (no invented exchange rates) alongside worker dashboard analytics.

### Recruiter

- **Recruiter Profile & Verification:** Dedicated profile page (`/recruiter/profile`) and combined/contextual verification workflow (`/recruiter/verification`) with evidence checks, review requests, and appeals.
- **Job Creation & Management:** Draft, edit, preview, publish, close, and manage postings (`/recruiter/jobs`, `/recruiter/jobs/create`) with verification gates and compact interview/recruiter transparency details.
- **Interactive Workplace Location Selection:** Hybrid map picker with Geoapify address search/geocoding, draggable red pin, and reverse geocoding to save verified worksite coordinates.
- **Application Management:** Review candidates (`/recruiter/applications`), schedule timezone-aware interviews, update hiring stages, and manage atomic vacancy counts.
- **Recruitment Contact Agent:** Structured Q&A contact assistant and Recruiter Contact Inbox for consented candidate questions.
- **Messaging & Notifications:** Direct conversations, read receipts, in-app notification inbox, notification preferences, and optional email/Web Push outbox delivery.

### Admin

- **Protected Admin Console (`/admin`):** Role-gated overview, job moderation, job listing inspection, user management, recruiter verification decisions, appeals, employment disputes, support ticket triage, translation management, audit logs, and platform analytics.

### AI and Accessibility

- **Universal AI Agent:** Single shared assistant launcher available across authenticated routes (including all five onboarding steps) with context-aware guidance, user-approved form-filling suggestions, open-ended backend Gemini conversations, and clearly labeled rule-based fallback when Gemini is unavailable.
- **Voice-Assisted Interactions:** Speech-to-text and text-to-speech controls using browser speech capabilities where supported and backend Gemini TTS/STT proxy routes when configured, with honest fallback states when a language voice is unavailable.
- **Six-Language Localization:** On-demand async loading of UI locales and reference catalogues for English (`en`), Hindi (`hi`), Telugu (`te`), Tamil (`ta`), Kannada (`kn`), and Malayalam (`ml`), preserving original user-generated content.
- **Typography, Themes & Layout:** `Times New Roman` display headings paired with `Inter` UI typography and Noto script fallbacks, light/dark themes, reduced-motion and accessibility controls, responsive mobile navigation drawer, and a fully collapsible left navigation sidebar persisted across reloads.

---

## 4. Technology Stack

| Layer | Technology (Verified in Repository) |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, React Router 7, Tailwind CSS 4, Lucide React |
| **Backend** | Node.js 24, Express 5, `cors`, `dotenv`, `web-push`, `nodemon` (dev) |
| **Database & Auth** | Supabase PostgreSQL, Supabase Auth, Row-Level Security (RLS), Supabase Storage |
| **Realtime** | Supabase Realtime (`supabase_realtime` publication on `public.jobs`) |
| **AI Integration** | Gemini API (proxied exclusively via `backend/src/modules/ai/`; optional) |
| **Interactive Mapping** | Leaflet 1.9, MapLibre GL 6, `@maplibre/maplibre-gl-leaflet`, OpenFreeMap vector tiles (primary), Geoapify (autocomplete, geocoding, reverse geocoding, fallback raster tiles) |
| **Tooling & Testing** | `concurrently`, Oxlint, Node.js built-in test runner (`node --test`), PGlite (offline PostgreSQL/RLS tests), Python Playwright scripts (`tests/browser/`) |
| **Deployment Targets** | Vercel (`frontend/dist`, configured in `vercel.json`) & Render (`backend/`, configured in `render.yaml`) — deployment currently paused |

---

## 5. System Architecture

The React frontend communicates directly with **Supabase** (Auth, Storage, Realtime, and RLS-protected PostgreSQL tables/RPCs) for standard user queries and map aggregation, while privileged, secret-bearing, or cross-entity operations route through the **Express backend API**.

```mermaid
flowchart LR
    User["User (Job Seeker / Recruiter / Admin)"] --> FE["React + Vite Frontend (localhost:5173)"]

    FE -->|"Direct SDK (Auth, RLS Tables, Storage)"| SupaAuth["Supabase Auth, PostgreSQL & Storage"]
    FE -->|"Authoritative RPCs (get_worldwide_job_map, find_nearby_jobs)"| SupaRPC["Supabase Geo Aggregation RPCs"]
    SupaRT["Supabase Realtime (public.jobs)"] -->|"postgres_changes + revalidation"| FE

    FE -->|"REST + Bearer JWT (/api/*)"| BE["Express Backend API (localhost:5000)"]
    BE -->|"Service / User-scoped Clients"| SupaAuth
    BE -->|"Server-side API Key Only"| Gemini["Gemini API (Chat, Drafts, STT/TTS)"]
    BE -->|"Optional Outbox Delivery"| Delivery["Email (Resend) & Web Push"]

    FE -->|"Primary Vector Tiles (MapLibre GL via Leaflet)"| OFM["OpenFreeMap Styles (liberty / dark)"]
    FE -->|"Autocomplete, Geocoding, Reverse Geocode & Fallback Tiles"| Geo["Geoapify API"]
```

### Backend API Modules (`backend/src/server.js`)

| Prefix | Module | Responsibility |
| :--- | :--- | :--- |
| `/api/health` | Health check | Service liveness check (`GET /api/health`) |
| `/api/admin` | `admin` | Admin analytics, users, moderation, verifications, translations, audit logs |
| `/api/ai` | `ai` | Authenticated Gemini proxy (`/status`, `/chat`, `/tts`, `/stt`, `/contact-turn`, `/job-draft`, `/search-intent`, `/career-guidance`, `/application-guidance`, `/verification-inspect`) |
| `/api/location` | `location` | Country, currency, postal code, and timezone validation against DB reference data |
| `/api/notifications` | `notifications` | Notification creation, preference enforcement, email/push outbox triggers |
| `/api/recruiter/jobs` | `recruiter-jobs` | Verification-gated job creation, updates, and publishing |
| `/api/support` | `support` | Rate-limited support ticket intake |
| `/api/trust` | `verification` | Combined/contextual recruiter verification, risk signals, appeals, disputes, reporting |

---

## 6. Worldwide Job Map and Hybrid Mapping

WORKSPHERE combines free vector rendering, dedicated geocoding, database-side aggregation, and live synchronization while displaying **exclusively genuine WORKSPHERE recruiter-posted jobs** (no external job-listing APIs, scrapers, or fabricated jobs).

### Hybrid Map Provider Architecture (`frontend/src/shared/utils/hybridMapProvider.js`)

| Role | Provider | Details |
| :--- | :--- | :--- |
| **Primary background map** | **OpenFreeMap** | Free vector tiles rendered through **MapLibre GL** inside **Leaflet** via `@maplibre/maplibre-gl-leaflet` (`liberty` style for light mode, `dark` style for dark mode). MapLibre and its web worker are dynamically imported only when a map mounts. |
| **Geocoding & address search** | **Geoapify** | Powers address autocomplete, forward geocoding, reverse geocoding, and localized location lookups using `VITE_GEOAPIFY_API_KEY`. OpenFreeMap is not used for geocoding. |
| **Fallback background tiles** | **Geoapify Raster Tiles** | Loaded automatically only if WebGL is unavailable or OpenFreeMap fails/times out, preserving map center, zoom, and all Leaflet markers/circles without mounting both base layers simultaneously. |

### Authoritative Aggregation & Real-Time Updates

- **Database-Side Counts:** `public.get_worldwide_job_map` (migration `032`) aggregates eligible `PUBLISHED` jobs across the full authorized dataset before applying response caps (`p_limit`), returning exact `total_jobs`, `total_in_view`, `non_mappable_jobs`, `unlocated_matching_region`, `remote_jobs`, `total_buckets`, `returned_buckets`, and `truncated` indicators.
- **Hierarchical Zoom Levels:** Country (`z <= 3`) -> State/Region (`z <= 5`) -> City (`z <= 8`) -> Locality (`z <= 11`) -> Individual worksite pins (`z >= 12`).
- **Date Line & Coordinate Honesty:** Handles International Date Line crossing and wrapped longitudes. Country-level aggregate bubbles use static reference centroids (`countryCentroids.js`) only when a country's jobs lack coordinates; individual job pins are never invented for listings without verified worksite coordinates.
- **Real-Time Sync (`jobsRealtimeService.js`):** Subscribes to `postgres_changes` on `public.jobs` (migration `033`) with debounced cache invalidation (`clearWorldwideMapCache()`), plus reconnect, tab-focus, online-recovery, and gentle interval revalidation so RLS-hidden transitions (unpublish, close, fill, expire, delete, or newly blocked recruiter) are reliably removed.
- **Current Schema Limitation:** `public.jobs` does not currently include a `district` column or structured `remote_eligibility` column. Therefore, `district_available` is `false` (district-level aggregation is reserved as a future enhancement), and `remoteScope = 'worldwide'` returns `0` with an honest note rather than guessing from free-text descriptions.

---

## 7. Installation and Local Setup

### Prerequisites

- **Node.js `24.x`** (specified in `package.json` `engines`)
- **npm**
- **Git**
- **Supabase Project** (see Database Migrations below)
- Optional: **Geoapify API key** (for address search/geocoding and fallback raster tiles) and **Gemini API key** (backend only, for live AI features)

### 1. Clone and Install

```bash
git clone https://github.com/madhu6-max/WorkSphere.git
cd WorkSphere
npm run install:all
```

`npm run install:all` installs dependencies for both the root/frontend (`node_modules/`) and `backend/` (`backend/node_modules/`).

### 2. Configure Environment Variables

Copy the templates and populate your own values. **Never commit `.env` files or place `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, or mail/push private keys in frontend `.env` files.**

```bash
# Root frontend environment (loaded by frontend/vite.config.js via envDir)
cp .env.example .env

# Backend server-only environment (loaded first by backend/src/config/env.js)
cp backend/.env.example backend/.env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env
```

| File | Variables |
| :--- | :--- |
| `.env` (frontend, `VITE_*` only) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_API_URL` (default `http://localhost:5000`), `VITE_GEOAPIFY_API_KEY` |
| `backend/.env` (server-only) | `PORT` (`5000`), `NODE_ENV`, `CORS_ORIGIN` (`http://localhost:5173`), `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `AI_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_TTS_MODEL`, `EMAIL_*`, `WEB_PUSH_*` |

> **Security Note:** Restrict `VITE_GEOAPIFY_API_KEY` by HTTP referrer/domain in the Geoapify console. Never expose or print backend `.env` contents in logs or screenshots.

### 3. Run Both Servers Locally

From the project root (`WorkSphere/`):

```bash
npm run dev
```

`concurrently` starts both servers together with labeled, color-coded logs:

- **`[FRONTEND]`** (cyan) — Vite dev server with HMR at `http://localhost:5173`
- **`[BACKEND]`** (magenta) — Express API with `nodemon` auto-restart at `http://localhost:5000` (health check: `GET /api/health`)

Press `Ctrl+C` once to stop both servers cleanly. On Windows, `START_LOCAL.cmd` is also available.

### 4. Available npm Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start frontend (`:5173`) and backend (`:5000`) together via `concurrently` |
| `npm run dev:frontend` | Start only the Vite dev server (`http://localhost:5173`) |
| `npm run dev:backend` | Start only the Express backend with `nodemon` (`http://localhost:5000`) |
| `npm run start:backend` | Start the Express backend without `nodemon` (`node src/server.js`) |
| `npm run install:all` | Install root/frontend and `backend/` dependencies |
| `npm run build` | Build production frontend bundle into `frontend/dist/` |
| `npm run preview` | Preview the built frontend locally |
| `npm run lint` | Run Oxlint across the repository |
| `npm run test` | Run frontend and backend test suites |
| `npm run test:frontend` | Run frontend tests (`tests/frontend/*.test.js`) |
| `npm run test:backend` | Run backend tests (`tests/backend/*.test.js`) |
| `npm --prefix supabase/offline-tests test` | Run offline PostgreSQL/RLS integration tests (PGlite) |
| `npm run preflight:release` | Validate frontend release environment format (`scripts/release-check.mjs`) |

---

## 8. Database Migrations

Database changes live under `supabase/migrations/` as **34 SQL migration files** numbered `001`–`033` (including both `011_seed_countries.sql` and `011_seed_currencies.sql`). Previously applied migrations are never rewritten or reordered.

| Range | Purpose |
| :--- | :--- |
| `001`–`010` | Foundation schema, job management, employment operations, onboarding, atomic hiring/vacancy management, lifecycle, reviews, disputes, and admin role security |
| `011`–`015` | Country, currency, classification, country-currency mapping, and reference catalogue seed data |
| `016`–`021` | Resume storage security, DB security/integrity, application/interview/messaging/trust workflows, notifications & Realtime, storage/trust safety, and support integration |
| `022`–`029` | Verification evolution, combined recruiter verification, category publish guard, email outbox, resume RLS recursion fix, atomic account & verification RPCs, and Web Push outbox |
| `030` | Nearby jobs RPC foundation and Recruitment Contact Agent schema |
| `031_nearby_jobs_500km_map.sql` | **Applied live:** Expands `find_nearby_jobs` maximum radius from 100 km to 500 km and returns publishable worksite coordinates/metadata for map markers |
| `032_worldwide_job_map_aggregation.sql` | **Applied live:** Adds indexes and `public.get_worldwide_job_map` (`SECURITY INVOKER`, strict input/role validation, exact pre-limit totals, IDL wrapping, non-mappable job tracking, honest `district_available: false` and remote note) |
| `033_jobs_realtime_publication.sql` | **Applied live:** Safely adds `public.jobs` to the `supabase_realtime` publication without modifying schemas, triggers, or RLS policies |

> Migrations `031`, `032`, and `033` are confirmed applied to the live WorkSphere Supabase project. Do not replay already-applied consolidated migrations or older migration bundles against the live database. Additional verification and reconciliation scripts reside in `supabase/tests/`, `supabase/diagnostics/`, and `supabase/reconciliation/`.

---

## 9. Security and Privacy

- **Row-Level Security & Authorization:** Database tables and map/nearby RPCs (`SECURITY INVOKER`, `SET search_path = ''`) enforce authenticated role checks, existing RLS policies, and user blocking rules.
- **Secret Separation:** Service-role keys, Gemini API keys, and email/push private keys exist only in `backend/.env`. Only `VITE_*` variables are exposed to the browser bundle.
- **Backend Hardening:** `backend/src/server.js` sets `X-Content-Type-Options`, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`, disables `x-powered-by`, enforces explicit CORS allowlisting, applies global (`120/min`) and AI (`30/min`) rate limiters, enforces a `64 KB` JSON limit (`2.5 MB` scoped strictly to `/api/ai/stt`), and returns sanitized error messages.
- **Recruiter & Candidate Privacy:** Private drafts, blocked records, unpublished listings, and confidential recruiter contact details are never exposed via public queries or Realtime broadcasts.
- **Location Privacy:** Browser geolocation runs only on explicit `Use my location` click; job seekers' personal coordinates are not continuously tracked or permanently stored. Recent search history stores only normalized keyword/location text locally in the browser.
- **Honest AI & Verification Controls:** AI actions remain user-confirmed; verification requirements and candidate protection rules cannot be bypassed on genuine Supabase-backed accounts.

---

## 10. Testing and Performance

### Automated Verification Results (Latest Commit `ac6972b`)

| Check | Command | Result |
| :--- | :--- | :--- |
| **Frontend tests** | `npm run test:frontend` | **105 / 105 passed** (29 test files, 0 failed) |
| **Backend tests** | `npm run test:backend` | **56 / 56 passed** (16 test files, 0 failed) |
| **Supabase offline SQL/RLS tests** | `npm --prefix supabase/offline-tests test` | **47 / 47 passed** (PGlite real PostgreSQL verifying `001`–`033`) |
| **Total automated tests** | — | **208 / 208 passed** |
| **Lint** | `npm run lint` (`oxlint`) | **0 errors, 34 warnings** |
| **Production build** | `npm run build` (`vite v8.4.3`) | **Passed in 1.24s** (`frontend/dist/`) |

### Production Bundle & Performance Optimizations

| Optimization | Verified Detail |
| :--- | :--- |
| **Initial JS bundle** | `index-DQB7-Anj.js`: **239.05 kB** (`68.43 kB` gzip) — unchanged after adding MapLibre |
| **Route-level code splitting** | All authenticated and public pages are lazy-loaded via `React.lazy` + `Suspense` in `AppRoutes.jsx` |
| **Lazy-loaded mapping stack** | `leaflet-src` (`148.48 kB` / `43.24 kB` gzip), `leaflet-maplibre-gl` (`5.52 kB` / `1.78 kB` gzip), `maplibre-gl` (`1,037.01 kB` / `273.61 kB` gzip — lazy chunk triggering Vite's default `>500 kB` advisory; limit intentionally not raised), `maplibre-gl-worker` (`506.47 kB` worker asset), `maplibre-gl.css` (`71.20 kB` / `10.24 kB` gzip) |
| **Async localization & catalogues** | `localeLoader.js` and `catalogueLoader.js` load active language dictionaries and reference catalogues on demand instead of statically bundling all six languages |
| **Optimized media & caching** | Local imagery under `frontend/public/images/` and bounded client-side caching (`worldwideMapService.js` TTL cache, invalidated on Realtime events) |

### Verification Scope & Honest Limitations

- **Offline / Mocked vs. Live Testing:** The 208/208 automated tests include unit tests, mocked API/provider tests, and real PostgreSQL/RLS replay inside PGlite (covering migration `032` >200-group truncation, viewport accuracy, IDL wrapping, remote honesty, salary filters, and migration `033` publish -> relocate -> fill -> close -> unpublish -> delete lifecycles).
- **Live External Providers:** Hybrid OpenFreeMap-to-Geoapify fallback behavior was verified via unit tests and isolated browser tests where external map tiles were blocked. Live browser verification of OpenFreeMap vector tile rendering (requiring WebGL + CDN access), full live two-account Realtime synchronization across separate authenticated browser sessions, and end-to-end live Gemini voice playback across all six languages depend on live network/provider availability and configured API keys.

---

## 11. Screenshots

Curated screenshots from isolated browser verification sessions (no private user data or secrets):

| View | Preview | Notes |
| :--- | :--- | :--- |
| **Landing Page** | ![WORKSPHERE Landing Page](docs/premium-ui-evidence/typography-landing-desktop-light.png) | Times New Roman hero typography, Inter UI, search entry, workforce photography |
| **Explore Jobs (Dashboard)** | ![Explore Jobs Categories](docs/premium-ui-evidence/explore-jobs-desktop-light.png) | Visual discovery cards linking directly to pre-filtered Find Jobs / Nearby views |
| **Recent Search History** | ![Find Jobs Recent Searches](docs/premium-ui-evidence/jobs_after_dropdown.png) | Automatic account-scoped dropdown under main search bar (isolated test session) |
| **Advanced Filters & Salary Slider** | ![Find Jobs Expanded Filters](docs/premium-ui-evidence/ux_jobs_filters_light.png) | Remote scope, currency/period-aware salary slider, and multi-facet filtering (isolated test session) |
| **Dedicated Nearby Jobs (500 km)** | ![Nearby Jobs Workspace](docs/premium-ui-evidence/ux_nearby_desktop_expanded.png) | 500 km radius controls, address search, collapsible results panel (external basemap tiles blocked in sandbox) |
| **Worldwide Map — Countries** | ![Worldwide Map Country Level](docs/premium-ui-evidence/world_map_01_countries.png) | **Controlled mock RPC data** in isolated browser test (external basemap tiles unavailable in sandbox) |
| **Worldwide Map — State Drilldown** | ![Worldwide Map State Level](docs/premium-ui-evidence/world_map_02_states.png) | **Controlled mock RPC data** illustrating state-level aggregation drilldown |

---

## 12. Future Enhancements

- **Verified District-Level Job Aggregation:** Add a nullable, verified `district` column (and/or structured `remote_eligibility` column) via a new incremental Supabase migration (`034+`) to enable accurate district drilldown and worldwide remote eligibility filtering.
- **Full Live Two-Account Realtime Smoke Test:** Run end-to-end browser verification with separate live recruiter and job-seeker accounts publishing, moving, filling, closing, unpublishing, and deleting an isolated test job, and confirm live OpenFreeMap vector tiles render smoothly with WebGL enabled.
- **Performance & Accessibility Polish:** Investigate reducing the remaining `34` `oxlint` warnings, monitor lazy MapLibre chunk caching/compression in production hosting, and continue auditing screen-reader flows across all six languages.
- **Production Hosting Readiness:** When deployment is resumed, verify Vercel (`frontend/dist`) and Render (`backend/`) environment settings, domain-restricted Geoapify keys, email/Web Push delivery flags, and CORS allowlists.

> Deployment is currently paused by project requirement. WORKSPHERE will continue to display exclusively genuine recruiter-posted jobs—no external job-listing APIs are planned.

---

*Additional documentation: [PROJECT_STRUCTURE.md](./PROJECT_STRUCTURE.md) · [PROJECT_INSTRUCTIONS.md](./PROJECT_INSTRUCTIONS.md) · Historical pass reports in [docs/](./docs/)*
