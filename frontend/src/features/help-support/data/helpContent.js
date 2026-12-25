/**
 * Categorized Help Center articles, Interactive Tutorials (with difficulty,
 * topic tags, and written guide fallbacks — no fabricated video embeds),
 * and FAQ items localized through `getLocalizedHelpCategories`,
 * `getLocalizedTutorials`, and `getLocalizedFaqs`.
 */

export const HELP_CATEGORIES = [
  {
    id: 'getting-started',
    title: 'Getting started',
    roles: ['ALL'],
    summary:
      'Registration, single-account dual roles, onboarding steps, and interface language.',
    articles: [
      {
        id: 'gs-account',
        title: 'Creating one WORKSPHERE account for all work',
        roles: ['ALL'],
        body: 'Register with your full name, email, and password (at least 8 characters). A single WORKSPHERE account supports seeking work, hiring talent, or holding both roles at once without creating separate logins.',
        actionLabel: 'Open Roles & Onboarding',
        actionTo: '/onboarding',
      },
      {
        id: 'gs-language',
        title: 'Changing your interface language',
        roles: ['ALL'],
        body: 'Use the globe language selector in the top bar or Settings to choose English, Telugu, Hindi, Tamil, Kannada, or Malayalam. Signed-in preferences are saved to profiles.preferred_language.',
        actionLabel: 'Open Settings',
        actionTo: '/settings',
      },
    ],
  },
  {
    id: 'worker-profile',
    title: 'Worker account and profile',
    roles: ['JOB_SEEKER', 'DUAL'],
    summary:
      'Mandatory skills and interests, availability status, location, and completion progress.',
    articles: [
      {
        id: 'wp-setup',
        title: 'Setting skills, interests, and availability',
        roles: ['JOB_SEEKER', 'DUAL'],
        body: 'Every worker profile requires at least one skill and one interest to complete onboarding. Keeping your preferred city, country, employment types, and availability status up to date improves job match scores.',
        actionLabel: 'Edit Worker Profile',
        actionTo: '/profile',
      },
      {
        id: 'wp-completion',
        title: 'How profile completion is calculated',
        roles: ['JOB_SEEKER', 'DUAL'],
        body: 'Completion is computed from your saved database records (personal info, preferred location, bio, skills, interests, and availability). Uploading a resume is NOT required to reach 100% worker profile completion.',
        actionLabel: 'View Profile Completion',
        actionTo: '/profile',
      },
    ],
  },
  {
    id: 'finding-jobs',
    title: 'Finding and applying for jobs',
    roles: ['JOB_SEEKER', 'DUAL'],
    summary:
      'Search filters, urgent jobs, smart match scoring, side-by-side comparison, and saved searches.',
    articles: [
      {
        id: 'fj-matching',
        title: 'Understanding WORKSPHERE Smart Match scores',
        roles: ['JOB_SEEKER', 'DUAL'],
        body: 'Published jobs are scored from 0–100% using M = 0.30S + 0.25L + 0.20P + 0.15T + 0.10A (Skills, Location, currency-safe Pay, Employment Type, and Availability). Salaries are never compared numerically across different currencies.',
        actionLabel: 'Browse Matched Jobs',
        actionTo: '/jobs',
      },
      {
        id: 'fj-compare',
        title: 'Comparing up to 4 jobs side by side',
        roles: ['JOB_SEEKER', 'DUAL'],
        body: 'Click Compare on any job card or job page to add up to 4 listings to your comparison board, where differences in pay, schedule, work mode, benefits, and skills are highlighted.',
        actionLabel: 'Open Job Comparison',
        actionTo: '/compare',
      },
      {
        id: 'fj-availability',
        title: 'Urgent jobs & weekly availability slots',
        roles: ['JOB_SEEKER', 'DUAL'],
        body: 'Save your weekly time slots in Worker Profile so shift-based and urgent postings match accurately. Workers without saved schedule blocks are not penalized on non-conflicting roles.',
        actionLabel: 'Update Availability',
        actionTo: '/profile',
      },
    ],
  },
  {
    id: 'payments-salary',
    title: 'Payments, salary & currencies',
    roles: ['ALL'],
    summary:
      'Pay ranges, payment frequencies, multi-currency clarity, and upfront-fee protection.',
    articles: [
      {
        id: 'ps-transparency',
        title: 'Understanding salary ranges and payment frequencies',
        roles: ['ALL'],
        body: 'Jobs list real pay ranges in their local currency (Hourly, Daily, Weekly, Monthly, Yearly, or Per Task). WORKSPHERE never converts currencies artificially without verified live exchange rates.',
        actionLabel: 'Browse Jobs by Pay',
        actionTo: '/jobs',
      },
      {
        id: 'ps-no-upfront-fees',
        title: 'Recognizing upfront-fee & payment warning signs',
        roles: ['ALL'],
        body: 'Genuine employers on WORKSPHERE must never ask job seekers for registration deposits, training fees, or bank/PIN details before hiring. Report any suspicious listing immediately.',
        actionLabel: 'Check Safety in Settings',
        actionTo: '/settings#settings-safety',
      },
    ],
  },
  {
    id: 'resume-management',
    title: 'Resume management',
    roles: ['JOB_SEEKER', 'RECRUITER', 'DUAL'],
    summary:
      'Optional vs mandatory resumes, private 5 MB Storage limits, and signed-URL access.',
    articles: [
      {
        id: 'rm-private',
        title: 'How WORKSPHERE secures your resume files',
        roles: ['JOB_SEEKER', 'DUAL'],
        body: 'Resumes are optional unless a specific job sets Resume Requirement to Mandatory. Supported formats are PDF, DOC, and DOCX up to 5 MB stored in the private resumes bucket—never via public URLs.',
        actionLabel: 'Manage Resumes',
        actionTo: '/profile',
      },
      {
        id: 'rm-recruiter',
        title: 'When recruiters can view an applicant resume',
        roles: ['RECRUITER', 'DUAL'],
        body: 'Recruiters receive short-lived signed URLs strictly for resumes attached to non-withdrawn applications on jobs they own.',
        actionLabel: 'Review Applicants',
        actionTo: '/recruiter/applications',
      },
    ],
  },
  {
    id: 'recruiter-verification',
    title: 'Recruiter account and verification',
    roles: ['RECRUITER', 'DUAL'],
    summary:
      'Individual, business, or organization profiles and verification status transparency.',
    articles: [
      {
        id: 'rv-profile',
        title: 'Recruiter profile types',
        roles: ['RECRUITER', 'DUAL'],
        body: 'Choose Individual for personal or household hiring, or Business / Organization when hiring for a company or institution. Profile completeness never falsely claims verified status.',
        actionLabel: 'Edit Recruiter Profile',
        actionTo: '/recruiter/profile',
      },
      {
        id: 'rv-status',
        title: 'Understanding verification records',
        roles: ['RECRUITER', 'DUAL'],
        body: 'Account verification statuses (Not started, Submitted, Under review, Approved, and Changes needed) are tracked cleanly based on your country and employer type.',
        actionLabel: 'Check Verification Status',
        actionTo: '/recruiter/verification',
      },
    ],
  },
  {
    id: 'creating-jobs',
    title: 'Creating and managing jobs',
    roles: ['RECRUITER', 'DUAL'],
    summary:
      'Drafts, publishing rules, schedules, salary ranges, resume rules, and translations.',
    articles: [
      {
        id: 'cj-create',
        title: 'Saving drafts vs publishing openings',
        roles: ['RECRUITER', 'DUAL'],
        body: 'Save incomplete postings as DRAFT while preparing requirements, or Publish once title, category, description, employment type, work mode, and location are valid.',
        actionLabel: 'Post a Job',
        actionTo: '/recruiter/jobs/create',
      },
      {
        id: 'cj-schedule',
        title: 'Setting job schedules and IANA time zones',
        roles: ['RECRUITER', 'DUAL'],
        body: 'Specify exact shift hours, workdays, urgency flags, and the job’s real IANA time zone so applicants across regions interpret shift times accurately.',
        actionLabel: 'Post a Job',
        actionTo: '/recruiter/jobs/create',
      },
      {
        id: 'cj-translate',
        title: 'Adding job translations cleanly',
        roles: ['RECRUITER', 'DUAL'],
        body: 'Use the Listing Language & Translations panel on a job page or Manage Jobs modal to publish translated text without modifying your original listing.',
        actionLabel: 'Manage Jobs',
        actionTo: '/recruiter/jobs',
      },
    ],
  },
  {
    id: 'applications-hiring',
    title: 'Applications and hiring',
    roles: ['JOB_SEEKER', 'RECRUITER', 'DUAL'],
    summary:
      'Applying, interview scheduling, atomic hiring offers, joining, completion, and reviews.',
    articles: [
      {
        id: 'ah-interviews',
        title: 'Scheduling interviews and tracking status',
        roles: ['JOB_SEEKER', 'RECRUITER', 'DUAL'],
        body: 'Recruiters and workers view interview times (with the selected IANA time zone), modes (Online, Phone, In-Person), meeting links, and notes directly inside Application details.',
        actionLabel: 'Open Applications',
        actionTo: '/applications',
      },
      {
        id: 'ah-offers',
        title: 'Atomic hiring offers & vacancy protection',
        roles: ['JOB_SEEKER', 'RECRUITER', 'DUAL'],
        body: 'Hiring offers use database functions (create_hiring_offer, confirm_hiring_offer, confirm_employment_joining, confirm_employment_completion) so vacancy counts update safely.',
        actionLabel: 'Review Applicants',
        actionTo: '/recruiter/applications',
      },
    ],
  },
  {
    id: 'messaging-notifications',
    title: 'Messaging and notifications',
    roles: ['ALL'],
    summary:
      'Job-scoped conversations, Realtime updates, notification inbox, and alert preferences.',
    articles: [
      {
        id: 'mn-chat',
        title: 'Using Messages safely',
        roles: ['ALL'],
        body: 'Messages connect eligible workers and recruiters per job context with Realtime updates, read timestamps, and blocking safeguards.',
        actionLabel: 'Open Messages',
        actionTo: '/messages',
      },
      {
        id: 'mn-prefs',
        title: 'Configuring notification preferences',
        roles: ['ALL'],
        body: 'Control instant/digest delivery, application alerts, urgent job alerts, and message toggles in Settings.',
        actionLabel: 'Open Settings',
        actionTo: '/settings',
      },
    ],
  },
  {
    id: 'security-privacy',
    title: 'Account security and privacy',
    roles: ['ALL'],
    summary:
      'Supabase Auth sessions, password resets, Row-Level Security, and session controls.',
    articles: [
      {
        id: 'sp-rls',
        title: 'How Row-Level Security protects your data',
        roles: ['ALL'],
        body: 'All database access enforces PostgreSQL Row-Level Security using your authenticated session. Private profiles, resumes, notifications, and messages are never exposed to unrelated accounts.',
        actionLabel: 'Review Settings',
        actionTo: '/settings',
      },
    ],
  },
  {
    id: 'trust-safety',
    title: 'Trust, safety and reporting',
    roles: ['ALL'],
    summary:
      'Reporting suspicious job listings, blocking users, and submitting employment disputes.',
    articles: [
      {
        id: 'ts-report',
        title: 'Reporting suspicious or fraudulent jobs',
        roles: ['ALL'],
        body: 'Use Report Suspicious or Inappropriate Job on any non-owned listing page. You can track the status of your submitted reports anytime in Settings.',
        actionLabel: 'View Submitted Reports',
        actionTo: '/settings#settings-safety',
      },
      {
        id: 'ts-block',
        title: 'Blocking users in Messages or Applications',
        roles: ['ALL'],
        body: 'Click Block User in Messages or Application Details to prevent new conversations or sending messages from your side while preserving existing message history. Manage blocked accounts in Settings.',
        actionLabel: 'Manage Blocked Users',
        actionTo: '/settings',
      },
    ],
  },
  {
    id: 'location-technical',
    title: 'Location, AI tools & troubleshooting',
    roles: ['ALL'],
    summary:
      'Global countries, postal codes, time zones, AI boundaries, Accessibility Mode, and diagnostics.',
    articles: [
      {
        id: 'lt-global-location',
        title: 'Using countries, postal codes, and IANA time zones',
        roles: ['ALL'],
        body: 'Locations follow ISO 3166-1 country codes and optional country-aware postal formats. Job schedules and interviews preserve exact IANA time zones rather than assuming your browser clock is UTC.',
        actionLabel: 'Update Profile Location',
        actionTo: '/profile',
      },
      {
        id: 'lt-ai-and-accessibility',
        title: 'AI assistant safeguards & Accessibility Mode',
        roles: ['ALL'],
        body: 'The floating AI assistant at the bottom-right helps with job search, drafting, and guidance without inventing qualifications or auto-publishing. Accessibility Mode lets you scale text, enable high contrast, reduce motion, and strengthen focus outlines anytime.',
        actionLabel: 'Browse Jobs',
        actionTo: '/jobs',
      },
    ],
  },
];

export const INTERACTIVE_TUTORIALS = [
  {
    id: 'reg-onboarding',
    title: 'Registration and onboarding',
    topic: 'getting-started',
    difficulty: 'BEGINNER',
    roles: ['ALL'],
    estimatedMinutes: 3,
    description:
      'Set up your account roles, mandatory skills/interests, language, and location.',
    writtenGuide:
      'One WORKSPHERE account lets you choose Find Work, Hire Talent, or both. Complete Step 1 (roles), Step 2 (at least one skill and one interest plus preferred country), and Step 3 (availability or organization type) to unlock your workspace.',
    steps: [
      {
        title: '1. Choose how you will use WORKSPHERE',
        detail:
          'In Onboarding Step 1, select Find Work, Hire Talent, or both under one login.',
        actionLabel: 'Go to Role Setup',
        actionTo: '/onboarding',
      },
      {
        title: '2. Add at least 1 skill and 1 interest',
        detail:
          'Step 2 requires at least one real skill and interest so job matching and profile validation succeed.',
        actionLabel: 'Open Onboarding',
        actionTo: '/onboarding',
      },
      {
        title: '3. Complete role preferences & finish',
        detail:
          'Review availability (workers) or organization type (recruiters) in Step 3 to unlock your dashboard.',
        actionLabel: 'Open Dashboard',
        actionTo: '/dashboard',
      },
    ],
  },
  {
    id: 'worker-profile-setup',
    title: 'Completing worker profiles & skills',
    topic: 'worker-profile',
    difficulty: 'BEGINNER',
    roles: ['JOB_SEEKER', 'DUAL'],
    estimatedMinutes: 4,
    description:
      'Improve match quality with location, skills with proficiency, interests, and completion tracking.',
    writtenGuide:
      'Your worker completion bar reflects verified database records: personal name/contact, location, biography, skills, interests, and availability. Add skill proficiency levels honestly and update your spoken languages so local recruiters can find you.',
    steps: [
      {
        title: '1. Add your location & summary bio',
        detail:
          'Set your preferred country, city, relocation option, and brief bio in Worker Profile.',
        actionLabel: 'Open Worker Profile',
        actionTo: '/profile',
      },
      {
        title: '2. Set skill proficiency & interests',
        detail:
          'Pick proficiency levels for your skills and select relevant work interests to improve Smart Match accuracy.',
        actionLabel: 'Update Skills',
        actionTo: '/profile',
      },
      {
        title: '3. Check live profile completion',
        detail:
          'Confirm each section shows Saved. Uploading a resume remains completely optional unless a specific listing requires it.',
        actionLabel: 'View Profile Completion',
        actionTo: '/profile',
      },
    ],
  },
  {
    id: 'find-apply-jobs',
    title: 'Searching, reading salaries & applying for jobs',
    topic: 'finding-jobs',
    difficulty: 'BEGINNER',
    roles: ['JOB_SEEKER', 'DUAL'],
    estimatedMinutes: 4,
    description:
      'Filter open jobs, understand currency & pay frequency, apply safely, and track statuses.',
    writtenGuide:
      'Use Find Jobs to filter by country, city, work mode, employment type, salary floor, and Urgent Only. Before applying on a job detail page, verify the payment frequency, currency, working schedule, and resume requirement, then track status transitions in My Applications.',
    steps: [
      {
        title: '1. Filter & inspect Smart Match scores',
        detail:
          'Use search filters or Smart Match sorting on Find Jobs to locate suitable postings in your currency and area.',
        actionLabel: 'Browse Jobs',
        actionTo: '/jobs',
      },
      {
        title: '2. Review salary, schedule & requirements',
        detail:
          'Open a job listing to inspect payment frequency, vacancies, schedule, benefits, and whether a resume is required.',
        actionLabel: 'Find Jobs',
        actionTo: '/jobs',
      },
      {
        title: '3. Submit your application & track status',
        detail:
          'Click Apply Now, attach a resume if required, add an optional cover message, and track APPLIED to COMPLETED updates.',
        actionLabel: 'View My Applications',
        actionTo: '/applications',
      },
    ],
  },
  {
    id: 'save-compare-availability',
    title: 'Saving, comparing jobs & setting availability',
    topic: 'finding-jobs',
    difficulty: 'BEGINNER',
    roles: ['JOB_SEEKER', 'DUAL'],
    estimatedMinutes: 3,
    description:
      'Bookmark jobs, save reusable searches, compare up to 4 listings, and manage weekly schedules.',
    writtenGuide:
      'Save interesting postings to Saved Jobs or store complex filter combinations under Saved Searches. Add up to 4 postings to Compare Jobs to inspect differences side-by-side without misleading cross-currency math, and configure weekly availability slots so urgent or shift postings match accurately.',
    steps: [
      {
        title: '1. Save postings & reusable searches',
        detail:
          'Click Save on any job card or use Save Search on Find Jobs to quickly re-run your preferred filters later.',
        actionLabel: 'Open Saved Jobs',
        actionTo: '/saved-jobs',
      },
      {
        title: '2. Compare up to 4 listings side by side',
        detail:
          'Click Compare on multiple listings and inspect highlighted pay, schedule, work mode, and skill requirements in /compare.',
        actionLabel: 'Open Compare Jobs',
        actionTo: '/compare',
      },
      {
        title: '3. Manage weekly availability windows',
        detail:
          'Open Worker Profile to add your available weekdays and hours so schedule-sensitive and urgent roles match cleanly.',
        actionLabel: 'Manage Availability',
        actionTo: '/profile',
      },
    ],
  },
  {
    id: 'resumes-privacy-guide',
    title: 'Managing resumes and file privacy',
    topic: 'resume-management',
    difficulty: 'BEGINNER',
    roles: ['JOB_SEEKER', 'DUAL'],
    estimatedMinutes: 3,
    description:
      'Upload optional PDF/DOC/DOCX resumes safely up to 5 MB and understand signed URL access.',
    writtenGuide:
      'Resumes live in the private Supabase Storage bucket and never get public URLs. Only upload a file if you want one ready for listings marked Mandatory; otherwise you can delete your file anytime and rely on your saved profile skills.',
    steps: [
      {
        title: '1. Upload PDF, DOC, or DOCX (max 5 MB)',
        detail:
          'Open Resume Management inside Worker Profile to upload a document strictly scoped under your private user folder.',
        actionLabel: 'Manage Resumes',
        actionTo: '/profile',
      },
      {
        title: '2. Preview or delete anytime',
        detail:
          'Preview generates a temporary signed link exclusively for your active session; deleting removes both the Storage object and metadata.',
        actionLabel: 'Open Worker Profile',
        actionTo: '/profile',
      },
      {
        title: '3. Understand recruiter access boundaries',
        detail:
          'Only recruiters owning a job where you attached a resume to a non-withdrawn application can open a short-lived signed download link.',
        actionLabel: 'View My Applications',
        actionTo: '/applications',
      },
    ],
  },
  {
    id: 'posting-vacancies',
    title: 'Recruiter setup & posting vacancies',
    topic: 'creating-jobs',
    difficulty: 'INTERMEDIATE',
    roles: ['RECRUITER', 'DUAL'],
    estimatedMinutes: 5,
    description:
      'Configure your recruiter profile, create clear multi-field job listings, schedules, and drafts.',
    writtenGuide:
      'Database policies require an Individual, Business, or Organization profile in recruiter_profiles before creating jobs. Fill out job details, shift schedules, IANA time zone, accurate currency/salary range, and resume rule—then Save Draft or Publish and manage status updates in Manage Jobs.',
    steps: [
      {
        title: '1. Ensure your Recruiter Profile exists',
        detail:
          'Complete your Individual, Business, or Organization details in Recruiter Profile before posting.',
        actionLabel: 'Check Recruiter Profile',
        actionTo: '/recruiter/profile',
      },
      {
        title: '2. Structure details, schedule & time zone',
        detail:
          'Use Post a Job (and optionally the Drafting Assistant) to set required skills, pay frequency, workdays, shift times, and job time zone.',
        actionLabel: 'Open Post a Job',
        actionTo: '/recruiter/jobs/create',
      },
      {
        title: '3. Save Draft, Publish & add translations',
        detail:
          'Publish when ready, pause or close filled roles anytime, and optionally add localized job titles/descriptions in Manage Jobs.',
        actionLabel: 'Manage Jobs',
        actionTo: '/recruiter/jobs',
      },
    ],
  },
  {
    id: 'reviewing-applicants',
    title: 'Reviewing applicants & scheduling interviews',
    topic: 'applications-hiring',
    difficulty: 'INTERMEDIATE',
    roles: ['RECRUITER', 'DUAL'],
    estimatedMinutes: 4,
    description:
      'Filter candidates by job or status, open private resumes safely, and book time-zone-aware interviews.',
    writtenGuide:
      'Open Recruiter Applications to filter candidates per listing and application status. Where allowed by RLS and status rules, shortlist candidates, inspect authorized resumes via signed URLs, message applicants, and schedule Phone, Online, or In-Person interviews in the job time zone.',
    steps: [
      {
        title: '1. Filter by job & application status',
        detail:
          'Open Applicants under Recruiter Hub to view candidates grouped by your listings.',
        actionLabel: 'Open Applicants',
        actionTo: '/recruiter/applications',
      },
      {
        title: '2. Access private resumes & message applicants',
        detail:
          'Click Resume to generate a secure short-lived signed URL, or click Message to open a job-scoped conversation.',
        actionLabel: 'View Applicants',
        actionTo: '/recruiter/applications',
      },
      {
        title: '3. Schedule an interview',
        detail:
          'Click Schedule Interview to record date/time, time zone, mode (In-Person/Phone/Online), location or link, and candidate notes.',
        actionLabel: 'Open Applicants',
        actionTo: '/recruiter/applications',
      },
    ],
  },
  {
    id: 'hiring-offers',
    title: 'Hiring offers & employment lifecycle',
    topic: 'applications-hiring',
    difficulty: 'INTERMEDIATE',
    roles: ['JOB_SEEKER', 'RECRUITER', 'DUAL'],
    estimatedMinutes: 4,
    description:
      'Use atomic offer creation, joining confirmation, completion, and verified reviews.',
    writtenGuide:
      'WORKSPHERE protects vacancy counts through PostgreSQL functions: recruiters issue an offer on SHORTLISTED/INTERVIEW records, workers confirm or decline, both parties confirm joining (which decrements remaining vacancies atomically), and both confirm completion before exchanging permanent 1–5 star reviews.',
    steps: [
      {
        title: '1. Send an offer from Applicant Details',
        detail:
          'For SHORTLISTED or INTERVIEW applications, enter an optional start date and submit Send Hiring Offer.',
        actionLabel: 'Open Applicants',
        actionTo: '/recruiter/applications',
      },
      {
        title: '2. Worker confirms & both confirm joining',
        detail:
          'The worker confirms the offer, and both worker and recruiter confirm joining to update vacancies safely.',
        actionLabel: 'View Employment Records',
        actionTo: '/applications',
      },
      {
        title: '3. Confirm completion & leave a verified review',
        detail:
          'Both parties confirm completion and may submit a permanent 1–5 star review on the employment record.',
        actionLabel: 'Open Worker Profile',
        actionTo: '/profile',
      },
    ],
  },
  {
    id: 'dual-role-switching',
    title: 'Switching between Worker and Recruiter modes',
    topic: 'getting-started',
    difficulty: 'BEGINNER',
    roles: ['DUAL', 'ALL'],
    estimatedMinutes: 2,
    description:
      'Use both Find Work and Hire Talent under one WORKSPHERE login.',
    writtenGuide:
      'Dual-role users switch hubs seamlessly via the top navigation toggle without signing out. Your Messages, Notifications, Analytics, Help Center, and Settings stay unified across both modes.',
    steps: [
      {
        title: '1. Enable both roles if needed',
        detail:
          'Visit Roles & Onboarding anytime to add the Job Seeker or Recruiter role without creating another account.',
        actionLabel: 'Open Onboarding',
        actionTo: '/onboarding',
      },
      {
        title: '2. Switch views in the top bar or sidebar',
        detail:
          'Click Worker or Recruiter in the header or sidebar workspace toggle to switch navigation hubs immediately.',
        actionLabel: 'Open Dashboard',
        actionTo: '/dashboard',
      },
      {
        title: '3. Track shared Messages, Settings & Help',
        detail:
          'Messages, Notifications, Career & AI Assistant, Analytics, Help Center, and Settings remain shared across both workspaces.',
        actionLabel: 'Open Messages',
        actionTo: '/messages',
      },
    ],
  },
  {
    id: 'messaging-notifications-guide',
    title: 'Messaging & notification controls',
    topic: 'messaging-notifications',
    difficulty: 'BEGINNER',
    roles: ['ALL'],
    estimatedMinutes: 3,
    description:
      'Start authorized job conversations, use Realtime chat safely, and tune notification alerts.',
    writtenGuide:
      'Conversations link workers and recruiters strictly around valid job/application/employment relationships. Incoming messages sync via Realtime (with reliable refresh fallback), and Settings lets you choose which notification categories and frequencies (Instant or Digest) stay enabled.',
    steps: [
      {
        title: '1. Open conversations from Applications or Messages',
        detail:
          'Start or resume job-scoped threads from Applicant Details or your Messages inbox without sharing private email addresses unnecessarily.',
        actionLabel: 'Open Messages',
        actionTo: '/messages',
      },
      {
        title: '2. Review unread notifications & deep links',
        detail:
          'Use the Notifications inbox to inspect updates and jump directly to matching applications, interviews, or chats.',
        actionLabel: 'Open Notifications',
        actionTo: '/notifications',
      },
      {
        title: '3. Customize alerts in Settings',
        detail:
          'Set delivery frequency and toggle application, interview, message, hiring, and urgent-job alerts in Settings.',
        actionLabel: 'Open Settings',
        actionTo: '/settings',
      },
    ],
  },
  {
    id: 'trust-safety-reporting',
    title: 'Trust, safety, verification & reporting',
    topic: 'trust-safety',
    difficulty: 'INTERMEDIATE',
    roles: ['ALL'],
    estimatedMinutes: 4,
    description:
      'Submit verification metadata, report suspicious jobs, block abusive users, and file disputes.',
    writtenGuide:
      'Verification happens contextually during onboarding, recruiter setup, and job posting. Safety reporting, blocked users, and employment disputes are managed in Settings, Applications, and Messages.',
    steps: [
      {
        title: '1. Complete verification cleanly',
        detail:
          'Workers and recruiters see clear statuses (Not started, Submitted, Under review, Approved, Changes needed) tailored to their country and job category.',
        actionLabel: 'Open Verification',
        actionTo: '/recruiter/verification',
      },
      {
        title: '2. Report misleading or unsafe listings',
        detail:
          'Use Report Job on any non-owned job listing to flag upfront-fee scams, harassment, impersonation, or inaccurate pay.',
        actionLabel: 'View My Reports',
        actionTo: '/settings#settings-safety',
      },
      {
        title: '3. Block users & review safety controls',
        detail:
          'Block an account from Messages or Application Details to stop further messaging while keeping historical records intact.',
        actionLabel: 'Open Settings',
        actionTo: '/settings',
      },
    ],
  },
  {
    id: 'ai-assistant-guide',
    title: 'Using AI Assistant features & understanding limits',
    topic: 'location-technical',
    difficulty: 'BEGINNER',
    roles: ['ALL'],
    estimatedMinutes: 3,
    description:
      'Use drafting support, natural-language job search, and career guidance safely with transparent boundaries.',
    writtenGuide:
      'WORKSPHERE’s AI Assistant helps recruiters organize job drafts and helps workers turn plain-language goals into job filters or skill gap advice. When an external AI provider is not configured on the backend, supported tools clearly explain when rule-based fallbacks or unavailable responses are returned—never faking credentials or auto-publishing.',
    steps: [
      {
        title: '1. Always review AI-suggested text before saving',
        detail:
          'AI suggestions in the floating assistant or Post a Job never auto-publish listings or auto-submit applications—you stay in control.',
        actionLabel: 'Browse Jobs',
        actionTo: '/jobs',
      },
      {
        title: '2. Check provider status honestly',
        detail:
          'Look at the AI status indicator inside the floating assistant: if no backend model key is connected, WORKSPHERE indicates local fallback mode rather than claiming cloud AI.',
        actionLabel: 'Post a Job',
        actionTo: '/recruiter/jobs/create',
      },
      {
        title: '3. Review skill gaps against real jobs',
        detail:
          'Ask the floating assistant for skill-gap or profile tips to compare your saved skills against live published postings.',
        actionLabel: 'Open Worker Profile',
        actionTo: '/profile',
      },
    ],
  },
  {
    id: 'location-currency-timezone',
    title: 'Countries, currencies, time zones & accessibility',
    topic: 'location-technical',
    difficulty: 'BEGINNER',
    roles: ['ALL'],
    estimatedMinutes: 3,
    description:
      'Configure ISO country codes, local salary currencies, job IANA time zones, and Accessibility Mode.',
    writtenGuide:
      'Set your preferred ISO country and currency cleanly across Worker Profile, Recruiter Profile, and Job Discovery. Shift times and interviews display using the job’s IANA time zone. Use the Accessibility button in any header or Settings to enlarge text, boost contrast, reduce motion, or highlight keyboard focus.',
    steps: [
      {
        title: '1. Select your country & optional postal code',
        detail:
          'Choose from database-backed ISO countries in Profile or Search Filters; postal validation respects local optional/unusual country formats.',
        actionLabel: 'Update Profile Location',
        actionTo: '/profile',
      },
      {
        title: '2. Compare salaries within real currencies',
        detail:
          'Notice WORKSPHERE keeps USD, INR, EUR, and other salaries distinct without fake conversion guesses.',
        actionLabel: 'Browse Jobs',
        actionTo: '/jobs',
      },
      {
        title: '3. Customize Accessibility & Language',
        detail:
          'Open Settings or the top-bar Accessibility menu anytime to adjust text scale, high contrast, motion reduction, and interface language.',
        actionLabel: 'Open Settings',
        actionTo: '/settings',
      },
    ],
  },
];

export const HELP_FAQS = [
  {
    id: 'faq-1',
    category: 'getting-started',
    roles: ['ALL'],
    question: 'Do I need separate accounts to both look for work and hire workers?',
    answer:
      'No. A single WORKSPHERE account supports both Job Seeker and Recruiter roles. You can enable the second role anytime on the Roles & Onboarding page and switch hubs without signing out.',
  },
  {
    id: 'faq-2',
    category: 'resume-management',
    roles: ['JOB_SEEKER', 'DUAL'],
    question: 'Is uploading a resume mandatory to apply for jobs?',
    answer:
      'No. Jobs specify NOT_REQUIRED, OPTIONAL, or MANDATORY. You can apply without a resume whenever a listing does not mark Resume as Mandatory.',
  },
  {
    id: 'faq-3',
    category: 'resume-management',
    roles: ['JOB_SEEKER', 'RECRUITER', 'DUAL'],
    question: 'Who can open my uploaded resume file?',
    answer:
      'Only you and recruiters reviewing non-withdrawn applications that you submitted with that resume to their own job listings. Files are never shared via public URLs.',
  },
  {
    id: 'faq-4',
    category: 'payments-salary',
    roles: ['ALL'],
    question: 'Why does the comparison page warn about different currencies?',
    answer:
      'WORKSPHERE displays salaries in each listing’s real currency without pretending numeric exchange rates. Comparing raw numbers across currencies (such as USD vs INR) is misleading without live conversion.',
  },
  {
    id: 'faq-5',
    category: 'recruiter-verification',
    roles: ['RECRUITER', 'DUAL'],
    question: 'Does completing my profile make my account Verified?',
    answer:
      'No. Profile completion tracks saved fields and skills, whereas account verification (verification_records / recruiter_profiles.verification_status) requires backend/admin approval.',
  },
  {
    id: 'faq-6',
    category: 'creating-jobs',
    roles: ['RECRUITER', 'DUAL'],
    question: 'Does adding a translation replace the original job description?',
    answer:
      'No. Translations are stored separately in public.job_translations, and readers can switch cleanly between the Original Listing and available translations.',
  },
  {
    id: 'faq-7',
    category: 'trust-safety',
    roles: ['ALL'],
    question: 'What happens when I block another user?',
    answer:
      'Existing message history is preserved, while starting new conversations or sending new messages to that blocked user is disabled on your side. You can review and unblock accounts anytime in Settings.',
  },
  {
    id: 'faq-8',
    category: 'getting-started',
    roles: ['ALL'],
    question: 'Which interface languages are supported?',
    answer:
      'Full UI dictionaries support English (`en`), Telugu (`te`), Hindi (`hi`), Tamil (`ta`), Kannada (`kn`), and Malayalam (`ml`), with automatic English fallback for any missing text.',
  },
  {
    id: 'faq-9',
    category: 'finding-jobs',
    roles: ['JOB_SEEKER', 'DUAL'],
    question: 'Does skipping optional weekly availability hurt my job matches?',
    answer:
      'No. When availability or shift preferences are not provided, WORKSPHERE scores availability neutrally rather than penalizing workers.',
  },
  {
    id: 'faq-10',
    category: 'payments-salary',
    roles: ['ALL'],
    question: 'What should I do if an employer asks for an upfront fee or deposit?',
    answer:
      'Never pay registration fees or share bank credentials. Use Report Suspicious or Inappropriate Job on the listing page immediately so moderators can review it.',
  },
  {
    id: 'faq-11',
    category: 'location-technical',
    roles: ['ALL'],
    question: 'Why do job listings and interviews show an IANA time zone?',
    answer:
      'Shift times and interview slots are saved with the job’s actual region (such as Asia/Kolkata or Europe/London) so applicants in different places do not misread local start times as UTC.',
  },
  {
    id: 'faq-12',
    category: 'location-technical',
    roles: ['ALL'],
    question: 'Does WORKSPHERE fabricate AI responses when no AI key is configured?',
    answer:
      'No. When no backend AI provider is configured, AI endpoints return an unavailable status honestly and clearly distinguish any optional rule-based search helper from AI output.',
  },
  {
    id: 'faq-13',
    category: 'location-technical',
    roles: ['ALL'],
    question: 'How do I turn on larger text, high contrast, or reduced motion?',
    answer:
      'Click the Accessibility icon in the top navigation bar or visit Settings -> Accessibility & RTL Readiness. Changes apply immediately and stay saved in your browser.',
  },
  {
    id: 'faq-14',
    category: 'security-privacy',
    roles: ['ALL'],
    question: 'Can I still view Help Guides if an API or support endpoint is offline?',
    answer:
      'Yes. Help guides, interactive tutorials, FAQs, and Accessibility preferences work locally without extra server endpoints, and the Contact Support tab creates a copyable summary whenever POST /api/support is unavailable.',
  },
];

const TUTORIAL_STORAGE_PREFIX = 'ws_tutorial_progress_';

export function readTutorialProgress(userId) {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(
      `${TUTORIAL_STORAGE_PREFIX}${userId || 'anon'}`
    );
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveTutorialProgress(userId, nextMap) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      `${TUTORIAL_STORAGE_PREFIX}${userId || 'anon'}`,
      JSON.stringify(nextMap)
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Returns Help categories & articles translated via `t` across all 6 UI languages.
 */
export function getLocalizedHelpCategories(t) {
  return HELP_CATEGORIES.map((cat) => ({
    ...cat,
    title: t(`help.categories.${cat.id}.title`, cat.title),
    summary: t(`help.categories.${cat.id}.summary`, cat.summary),
    articles: cat.articles.map((art) => ({
      ...art,
      title: t(`help.categories.${cat.id}.articles.${art.id}.title`, art.title),
      body: t(`help.categories.${cat.id}.articles.${art.id}.body`, art.body),
      actionLabel: t(
        `help.categories.${cat.id}.articles.${art.id}.actionLabel`,
        art.actionLabel
      ),
    })),
  }));
}

/**
 * Returns Interactive Tutorials & steps translated via `t` across all 6 UI languages.
 */
export function getLocalizedTutorials(t) {
  return INTERACTIVE_TUTORIALS.map((tut) => ({
    ...tut,
    title: t(`help.tutorials.${tut.id}.title`, tut.title),
    description: t(`help.tutorials.${tut.id}.description`, tut.description),
    writtenGuide: t(
      `help.tutorials.${tut.id}.writtenGuide`,
      tut.writtenGuide || tut.description
    ),
    difficultyLabel:
      tut.difficulty === 'INTERMEDIATE'
        ? t('help.difficultyIntermediate', 'Intermediate')
        : t('help.difficultyBeginner', 'Beginner'),
    steps: tut.steps.map((step, idx) => ({
      ...step,
      title: t(`help.tutorials.${tut.id}.steps.${idx}.title`, step.title),
      detail: t(`help.tutorials.${tut.id}.steps.${idx}.detail`, step.detail),
      actionLabel: t(
        `help.tutorials.${tut.id}.steps.${idx}.actionLabel`,
        step.actionLabel
      ),
    })),
  }));
}

/**
 * Returns Categorized FAQs translated via `t` across all 6 UI languages.
 */
export function getLocalizedFaqs(t) {
  return HELP_FAQS.map((faq) => ({
    ...faq,
    question: t(`help.faqs.${faq.id}.question`, faq.question),
    answer: t(`help.faqs.${faq.id}.answer`, faq.answer),
  }));
}
