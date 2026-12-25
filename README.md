> **Pass 11 / 12 checkpoint (2026-12-24):** [Live Supabase integration](docs/PASS11_LIVE_DATABASE_REPORT.md) succeeded; [release preparation](docs/PASS12_RELEASE_READINESS.md) and [test results](docs/PASS11_12_TEST_RESULTS.md) are included. Do not replay the already-applied consolidated migration. Production hosting and authenticated endpoint/device verification remain pending. This supersedes the older live-access status notes below.

> **Pass 10 checkpoint:** [Backend reliability report](docs/PASS10_BACKEND_REPORT.md) and [test results](docs/PASS10_TEST_RESULTS.md). Migrations 027–029 are locally tested and must be reconciled/applied in staging before deployment. Live integration remains unverified.

> **Pass 9 checkpoint:** [Frontend audit](docs/PASS9_FRONTEND_AUDIT.md) and [test results](docs/PASS9_TEST_RESULTS.md). Original design preserved; live deployment and provider verification remain pending.

> **Pass 8 checkpoint:** See [integration report](docs/INTEGRATION_REPORT.md) and [test results](docs/TEST_RESULTS.md) for current setup, migration ordering and remaining deployment blockers. The prior three-level verification proposal is retired; migrations 023–026 need staging reconciliation.

# WORKSPHERE

**Universal Employment Creation & Discovery Platform**  
*Every Skill Matters. Every Person Deserves an Opportunity.*

---

## Official Project Description

WORKSPHERE is an inclusive, global employment creation and discovery platform designed to connect individuals, businesses, and organizations with people across every type of work, from formal full-time roles to part-time, temporary, daily-wage, seasonal, contract, and freelance opportunities.

---

## Project Vision

WORKSPHERE envisions a world where every person—regardless of background, geography, formal credentials, or work arrangement—can discover meaningful work and create opportunities for others on equal footing. By putting skills and interests first and embracing every legitimate form of employment, WORKSPHERE bridges the gap between everyday local needs and global talent.

---

## Main Objectives

- **Unify Roles in One Account:** Allow any user to operate seamlessly as both a job seeker and a recruiter without managing separate accounts.
- **Support All Recruiter Types:** Empower individuals, small businesses, and large organizations alike to publish and manage legal opportunities.
- **Recognize Every Work Arrangement:** Support full-time, part-time, temporary, daily-wage, seasonal, contract, and freelance work, along with custom legal job titles and categories.
- **Lower Barriers to Entry:** Make skills and interests mandatory on every profile while keeping resumes optional unless a recruiter explicitly requires one for a specific role.
- **Operate Globally by Default:** Provide multi-country, multi-currency, multi-language, and multi-timezone support across workflows.
- **Protect Privacy & Data Integrity:** Safeguard personal information and resumes using server-side authorization, Supabase Row Level Security (RLS), and atomic database operations for vacancy management.
- **Keep Humans in Control of AI:** Deliver backend-powered Gemini AI assistance that never publishes jobs, sends messages, shares resumes, or makes hiring decisions without explicit user confirmation.

---

## Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React + Vite |
| **Styling** | Tailwind CSS |
| **Backend** | Node.js + Express |
| **Database & Authentication** | Supabase |
| **Realtime** | Supabase Realtime |
| **Storage** | Supabase Storage |
| **AI Integration** | Gemini API (via backend only) |
| **Version Control** | GitHub |
| **Deployment** | Vercel (Frontend) & Render (Backend) |

---

## Core Features

- **Dual-Role User Accounts:** Seamless switching between job-seeker and recruiter workflows within a single account.
- **Flexible Recruiter Entities:** Dedicated support for individuals, businesses, and organizations posting opportunities.
- **Custom Legal Job Titles & Categories:** Support for standardized and custom legal job classifications across diverse industries and trades.
- **Comprehensive Employment Types:** Full-time, part-time, temporary, daily-wage, seasonal, contract, and freelance listings.
- **Skills- & Interests-First Profiles:** Mandatory skills and interests fields for meaningful matching, with per-job optional resume requirements.
- **Global Localization:** Support for multiple countries, currencies, languages, and time zones.
- **Atomic Vacancy Management:** Concurrency-safe database operations to ensure accurate vacancy counts and fair hiring states.
- **Privacy, Security & RLS:** Protected personal details and resumes backed by Supabase Row Level Security, server-side authorization, and zero secret exposure in frontend code.
- **Real-Time Experience:** Live updates and communication powered by Supabase Realtime.
- **Confirmation-Gated AI Assistance:** Gemini API tools routed securely through the Express backend with mandatory user confirmation before any consequential action.

---

## 24-Module Development Roadmap

WORKSPHERE is structured as a **24-module sequential build**. Each module is developed, validated across mobile, tablet, and desktop viewports, tested, and approved before moving to the next.

| Phase | Modules | Scope | Status |
| :--- | :--- | :--- | :--- |
| **Pre-Module Setup** | — | Repository documentation, `.gitignore`, and `src/` + `server/src/` folder structure | Completed |
| **Modules 1–24** | 1–24 | Core frontend architecture, Supabase Auth/RLS integration, job discovery & recruiter posting, applications & atomic hiring lifecycle, messaging & notifications, worker/recruiter profiles, admin console, smart matching & comparison, trust & safety, 6-language i18n & catalogue localization, backend-proxied AI guidance, global location system, tutorials & accessibility, complete admin dashboard, and testing/security/deployment audit | Completed (pending live integration phase) |

> Detailed engineering rules and module principles are documented in [PROJECT_INSTRUCTIONS.md](./PROJECT_INSTRUCTIONS.md).

---

## Installation and Local Development

### Prerequisites

- **Node.js** (LTS recommended)
- **npm**
- **Git**
- **Supabase Project** (with migrations `supabase/migrations/001`–`030` applied)

### 1. Clone the Repository

```bash
git clone https://github.com/madhu6-max/WorkSphere.git
cd WorkSphere
```

### 2. Install All Dependencies

Run once from the project root to install both root/frontend (`node_modules/`) and backend (`backend/node_modules/`) dependencies:

```bash
npm run install:all
```

### 3. Environment Configuration

Copy the example environment files and fill in your values (never commit `.env` files or expose service-role / Gemini keys in frontend variables):

- Root `.env` (loaded by `frontend/vite.config.js` via `envDir`): copy `.env.example` to `.env` for `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_API_URL` (default `http://localhost:5000`).
- `backend/.env` (loaded by `backend/src/config/env.js`): copy `backend/.env.example` to `backend/.env` for server-only credentials (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `CORS_ORIGIN`, `PORT=5000`).

### 4. Start Both Frontend & Backend with One Command

From the project root (`WorkSphere/`):

```bash
npm run dev
```

This uses **`concurrently`** to launch both servers together with labeled, color-coded logs:
- **`[FRONTEND]`** (cyan) — Vite dev server with HMR at **http://localhost:5173**
- **`[BACKEND]`** (magenta) — Express API with `nodemon` auto-restart at **http://localhost:5000** (health check: `GET /api/health`)

Press **`Ctrl+C`** once in the terminal to stop both servers cleanly. Works in Windows PowerShell, Command Prompt, VS Code, and Antigravity.

### 5. Available Root Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start **both** frontend (`:5173`) and backend (`:5000`) simultaneously via `concurrently` |
| `npm run dev:frontend` | Start only the Vite frontend dev server (`http://localhost:5173`) |
| `npm run dev:backend` | Start only the Express backend with `nodemon` (`http://localhost:5000`) |
| `npm run start:backend` | Start backend without `nodemon` (`node src/server.js`) |
| `npm run install:all` | Install dependencies for both root/frontend and `backend/` |
| `npm run build` | Build production frontend bundle into `frontend/dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run Oxlint checks across the codebase |
| `npm run test` | Run **both** frontend and backend test suites (142 tests total) |
| `npm run test:frontend` | Run frontend unit/integration tests (`tests/frontend/*.test.js`, 93 tests) |
| `npm run test:backend` | Run backend API/service tests (`tests/backend/*.test.js`, 49 tests) |
| `npm --prefix supabase/offline-tests test` | Run offline PostgreSQL/RLS checks (45 checks; add `WS_RECONCILE=bundle` for upgrade smoke tests) |
| `npm run preflight:release` | Validate frontend release environment configuration |

- See [PROJECT_STRUCTURE.md](./PROJECT_STRUCTURE.md) for the full modular folder layout (`frontend/`, `backend/`, `supabase/`, `tests/`, `scripts/`, `docs/`).
- Production deployment targets: **Vercel** (output directory `frontend/dist`) and **Render** (`backend/`, `npm start`, configuring `CORS_ORIGIN` to the deployed Vercel URL).

## Local preview (Pass 13)
See [local setup and feature test notes](docs/PASS13_LOCAL_FEATURES.md). Windows: run `START_LOCAL.cmd` (or `npm run dev` directly from the root). Deployment is paused.
