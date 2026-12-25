# WORKSPHERE — Project Instructions

**Full Title:** Universal Employment Creation & Discovery Platform  
**Tagline:** *Every Skill Matters. Every Person Deserves an Opportunity.*

---

## Technology Stack

- **Frontend:** React + Vite
- **Styling:** Tailwind CSS
- **Backend:** Node.js + Express
- **Database and Authentication:** Supabase
- **Realtime:** Supabase Realtime
- **Storage:** Supabase Storage
- **AI:** Gemini API through the backend
- **Version Control:** GitHub
- **Deployment:** Vercel (frontend) and Render (backend)

---

## Project Principles

1. **Dual-Role Accounts:** One user account can act as both a job seeker and a recruiter.
2. **Flexible Recruiter Entities:** Recruiters can be individuals, businesses, or organizations.
3. **Inclusive Job Taxonomy:** Support custom legal job titles and categories.
4. **Diverse Work Types:** Support full-time, part-time, temporary, daily-wage, seasonal, contract, and freelance work.
5. **Optional Resumes:** A resume must not be compulsory unless the recruiter requires it for that particular job.
6. **Mandatory Core Profile Data:** Skills and interests are mandatory profile information.
7. **Global Localization:** Support multiple countries, currencies, languages, and time zones.
8. **Privacy & Data Protection:** Protect personal information and resumes.
9. **Defense-in-Depth Authorization:** Implement server-side authorization and Supabase Row Level Security (RLS).
10. **Secret Safety:** Never expose secret API keys in frontend code.
11. **Concurrency Integrity:** Use atomic database operations for vacancy management.
12. **Human-in-the-Loop AI:** AI must not publish jobs, send messages, share resumes, or make hiring decisions without user confirmation.

---

## Development Rules

- Inspect existing files before changing them.
- Never overwrite working code unnecessarily.
- Use reusable React components.
- Keep frontend and backend code organized.
- Validate all user inputs.
- Implement loading, error, empty, and success states.
- Make the application responsive for mobile, tablet, and desktop.
- Use secure environment variables.
- Add database migrations when needed.
- Test each feature before declaring it complete.
- Do not invent successful test results.
- Do not start another module until the current module is approved.

---

## Project Plan

The project contains **24 modules**, implemented sequentially according to the agreed WORKSPHERE module plan. Each module must be tested and approved before beginning the next module.

---

## Folder Structure

### Frontend (`src/`)
- `src/components` — Reusable UI components
- `src/pages` — Route-level page components
- `src/layouts` — Shared page layouts and navigation shells
- `src/features` — Domain/feature-specific modules
- `src/services` — API clients and external service integrations
- `src/hooks` — Custom React hooks
- `src/context` — React Context providers and state management
- `src/utils` — Pure helper functions, formatters, and validators
- `src/styles` — Global styles and theme definitions

### Backend (`backend/src/`)
- `backend/src/config` — Environment, database, and client configuration
- `backend/src/middleware` — Auth and rate-limiting middleware
- `backend/src/modules` — Feature-based routes, controllers, and services (admin, ai, location, notifications, recruiter-jobs, support, verification)
- `backend/src/shared` — Shared backend helpers and validators
- `backend/src/commands` — CLI notification delivery commands
- `backend/src/server.js` — Express entry point (`http://localhost:5000`)

### Database (`supabase/`)
- `supabase/migrations` — Sequential PostgreSQL/Supabase database migrations
  - `001_initial_database_foundation.sql`
  - `002_job_management.sql`
  - `003_employment_operations.sql`
