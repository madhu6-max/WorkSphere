# Pass 13 — Local development and new features (24 December 2026)

**Deployment paused.** This is an update to the Pass 12 source, not a published site. The original archives are preserved. The additive development schema was applied to the already-authorized Supabase project: migration 030, live ledger version `20261224152141`, name `worksphere_nearby_contact_agent_030`. Do not replay the historical 017–029 bundle or migration 030 against that same database. For a separate fresh database, apply the ordered migrations following the existing reconciliation instructions.

## Start locally (Windows)

1. Extract the archive, install Node.js 24 LTS (https://nodejs.org/), and open the extracted WorkSphere folder.
2. Double-click `START_LOCAL.cmd`. If env files are missing, the launcher copies examples and opens them in Notepad. Enter your project URL and publishable API key in both files, save, then run the launcher again. Existing environment files are never overwritten.
3. Keep both terminal windows open. Open http://localhost:5173 after the frontend is ready. Backend health: http://localhost:5000/api/health.
4. If using terminals instead: run `npm ci` and `npm --prefix server ci`, copy .env.example to .env.local and server/.env.example to server/.env, fill values, then run `npm --prefix server run dev` and `npm run dev -- --port 5173 --strictPort` in separate terminals.

Supabase dashboard: https://supabase.com/dashboard/project/karscplifbofvzlwgkpk/settings/api-keys . The project URL is https://karscplifbofvzlwgkpk.supabase.co. The publishable key is required for frontend and authenticated server requests. A server-only secret/service-role key is required for privileged admin and outbox delivery operations. Never put it in .env.local or VITE_ variables. Add http://localhost:5173 and applicable callback URLs to Supabase Auth URL configuration for signup/reset flows.

**AI free tier (optional):** https://aistudio.google.com/apikey — use a Free Tier project with billing disabled; enter `AI_PROVIDER=gemini`, `GEMINI_API_KEY=...` and `GEMINI_MODEL=gemini-3.1-flash-lite` in server/.env. Model and quotas are subject to availability. Google's pricing: https://ai.google.dev/gemini-api/docs/pricing . Do not enter private or sensitive information into the optional provider. No provider key was available for a real request in this test.

**Email (optional):** https://resend.com/api-keys ; free-tier plan limits apply, and a verified sender/domain is needed for general delivery. Configure server/.env and run the existing notification worker only after deliberately enabling it. In-app jobs alerts need no external API key. Push uses the existing Web Push/VAPID configuration, a subscribed device and worker. Leave delivery switches off for safe local preview unless intentionally testing external delivery.

## How to see the additions

- Verified recruiter: My Jobs → create/publish a suitable role with relevant skills and location. Matching alerts are inserted for appropriate opted-in seekers, not unrelated/blocked/opted-out users. Urgent jobs have a distinct alert; repeat dispatch is duplicate-safe.
- Seeker: Find Jobs → Nearby Jobs → Use my location or enter coordinates → choose up to 100 km. Uses a database query across available on-site/hybrid jobs regardless of category. Distances are straight-line estimates; remote and ungeolocated jobs excluded. No map API needed. At the live read-only check, zero published jobs had saved coordinates.
- Floating WORKSPHERE AI Agent: ask for a job search; the agent interprets the request and uses a bounded live query tool, or checks recruiter contact inbox counts. Gemini optionally interprets prompts; without it a deterministic planner still queries the database. No autonomous publishing or applying.
- Job details → Talk to Contact Agent. Answer guided questions by typing or optional browser microphone; read questions/answers aloud if the browser supports speech. Optional consented Gemini Q&A uses publicly listed job facts and no private account fields; unresolved questions go to the recruiter. Review and explicitly consent to sharing the text. Request saved only after confirmation from database; duplicate requests prevented.
- Recruiter: My Jobs → Recruitment Contact Inbox. Read consented text and copy it to a chosen channel. A link opens WhatsApp Web for manual sharing; no external transcript URL or automatic WhatsApp send. Requests are paginated, 50 per page.

The contact assistant is an **in-app, turn-by-turn voice/text prototype**, not a telephone agent, real-time duplex call, audio recording or automatic WhatsApp forwarder. Browser voice quality and availability vary. Telephone numbers, actual calls and automated WhatsApp need separate provider/configuration and consent; no paid service is enabled. The entire approved text conversation (not audio) is saved. The original frontend appearance was kept except added controls/panels and agent labeling.

## Verified results

- Live 15-check alert smoke: normal and urgent matching, preference/blocks, duplicate prevention, email queue, draft no-dispatch, rollback.
- Live 21-check extended smoke: same workflow plus nearby distance/limits, role and block checks, contact consent, duplicate and direct-write denial, participant privacy and recruiter notice. Executed in deliberately rolled-back fixture subtransaction; post-check 0 synthetic users and 0 contact records. New table RLS enabled.
- Offline reconciled PGlite: 45 existing SQL/RLS check groups plus both workflow smoke scripts.
- Frontend automated tests: 88 passed, 0 failed; backend: 49 passed, 0 failed. Local Chromium: 60 existing route checks plus 4 feature flows (radius, AI tool, consented contact, recruiter inbox). Browser tests use synthetic HTTP fixtures, not real authenticated users or live provider calls.
- Genuine blockers: provider credentials and real inbox/device delivery not tested; browser microphone and speech playback not tested on a physical device; no real WhatsApp/phone integration. Large frontend chunk build warning remains. No cloud deployment or production end-to-end claim.

### Advisor follow-up
The live Supabase security advisor returned four categories: RLS-enabled table without policies, anonymous-executable security-definer function, authenticated-executable security-definer functions, and leaked-password protection disabled. The new contact submission function is intentionally callable by authenticated seekers because it must atomically derive the identities and insert an owned notification while direct contact-table inserts are denied. Its role/consent/block/duplicate/participant checks passed live; the advisor still flags this pattern for review. Review the project-wide pre-existing warnings before deployment: https://supabase.com/dashboard/project/karscplifbofvzlwgkpk/advisors/security . See also https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable . No platform password setting was changed.

### Live SQL result
The two assertion scripts returned successfully (DO blocks return no rows); all synthetic data rolled back. Read-only verification: migration version 20261224152141, new contact table RLS true, synthetic test accounts remaining 0, contact rows 0, published geolocated jobs 0. No real notifications were sent externally.
