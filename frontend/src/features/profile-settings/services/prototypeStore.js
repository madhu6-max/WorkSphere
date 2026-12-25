/**
 * LocalStorage-backed Prototype Data Adapter (`ws_prototype_state_v1`).
 *
 * Clearly separates frontend prototype demonstration data (demo jobs, local
 * applications, demo messages/notifications, onboarding state, and local
 * verification document previews) from live Supabase PostgreSQL + Express APIs.
 *
 * Security invariants:
 * - Never grants or persists ADMIN authorization (`ADMIN` strictly comes from
 *   authenticated Supabase `user_roles` + backend checks).
 * - Never stores real Aadhaar/PAN numbers or transmits sensitive files externally.
 */

import {
  extractSelectValue,
  normalizeIsoCurrencyCode,
} from '../../../shared/utils/currencyUtils.js';

const STORAGE_KEY = 'ws_prototype_state_v1';
const ACTIVE_DEMO_PERSONA_KEY = 'ws_active_demo_persona_v1';
const PROTO_SYNC_EVENT = 'worksphere:prototype-updated';
const CURRENT_DEMO_SEED_VERSION = 3;

function uniqueProtoId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function isPrototypeId(id) {
  return typeof id === 'string' && id.startsWith('proto-');
}

// Keep in-memory object URLs for large prototype files in the active session
const SESSION_BLOB_URLS = new Map();

export const INTEREST_CATEGORY_PRESETS = [
  { id: 'cat-it', name: 'Information Technology', category: 'Digital & IT' },
  { id: 'cat-agri', name: 'Agriculture', category: 'Primary Sector' },
  { id: 'cat-driving', name: 'Driving and Transportation', category: 'Logistics & Transport' },
  { id: 'cat-const', name: 'Construction', category: 'Trades & Building' },
  { id: 'cat-health', name: 'Healthcare', category: 'Medical & Care' },
  { id: 'cat-edu', name: 'Education', category: 'Teaching & Training' },
  { id: 'cat-retail', name: 'Retail', category: 'Sales & Storefronts' },
  { id: 'cat-hosp', name: 'Hospitality', category: 'Food & Guest Services' },
  { id: 'cat-office', name: 'Office Administration', category: 'Operations & Support' },
  { id: 'cat-mfg', name: 'Manufacturing', category: 'Production & Factory' },
  { id: 'cat-design', name: 'Design and Creative Work', category: 'Creative & Media' },
  { id: 'cat-biz', name: 'Business', category: 'Finance & Management' },
  { id: 'cat-security', name: 'Security Services', category: 'Safety & Facility' },
  { id: 'cat-domestic', name: 'Domestic and Personal Services', category: 'Home & Personal Care' },
  { id: 'cat-other', name: 'Other', category: 'General Work' },
];

export const EDUCATION_QUALIFICATIONS = [
  { value: 'NO_FORMAL_EDUCATION', label: 'No formal education / Practical trade experience' },
  { value: 'PRIMARY', label: 'Primary schooling' },
  { value: 'SECONDARY', label: 'High school / Secondary' },
  { value: 'VOCATIONAL_DIPLOMA', label: 'Vocational training / ITI / Diploma' },
  { value: 'BACHELORS', label: "Bachelor's degree" },
  { value: 'MASTERS_POSTGRAD', label: "Master's / Postgraduate degree" },
  { value: 'PREFER_NOT_TO_SAY', label: 'Prefer not to specify' },
];

export const EXPERIENCE_BANDS = [
  { value: 'FRESHER', label: 'Fresher', years: 0 },
  { value: 'UNDER_1_YEAR', label: 'Less than 1 year', years: 0.5 },
  { value: '1_TO_3_YEARS', label: '1–3 years', years: 2 },
  { value: '3_TO_5_YEARS', label: '3–5 years', years: 4 },
  { value: '5_PLUS_YEARS', label: '5+ years', years: 6 },
];

export const GENDER_OPTIONS = [
  { value: '', label: 'Prefer not to specify' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'MALE', label: 'Male' },
  { value: 'NON_BINARY', label: 'Non-binary' },
  { value: 'OTHER', label: 'Other' },
];

export const DEMO_ACCOUNT_PRESETS = {
  arjunReddy: {
    key: 'arjunReddy',
    userId: 'proto-recruiter-technova',
    email: 'arjun.reddy@technova.demo',
    role: 'RECRUITER',
    fullName: 'Arjun Reddy',
    businessName: 'TechNova Solutions',
    countryCode: 'IN',
    stateRegion: 'Telangana',
    city: 'Hyderabad',
    postalCode: '500081',
    preferredLanguage: 'en',
    phone: '+91 98490 11223',
    skills: [
      { id: 'proto-s-react', name: 'React', custom: false },
      { id: 'proto-s-js', name: 'JavaScript', custom: false },
      { id: 'proto-s-cs', name: 'Customer Support', custom: false },
    ],
    interests: [
      { id: 'cat-it', name: 'Information Technology', custom: false },
      { id: 'cat-biz', name: 'Business', custom: false },
      { id: 'cat-design', name: 'Design and Creative Work', custom: false },
    ],
    bio: 'Hiring Manager at TechNova Solutions building digital product & support teams across Hyderabad.',
  },
  priyaSharma: {
    key: 'priyaSharma',
    userId: 'proto-recruiter-greenfield',
    email: 'priya.sharma@greenfield.demo',
    role: 'RECRUITER',
    fullName: 'Priya Sharma',
    businessName: 'GreenField Services',
    countryCode: 'IN',
    stateRegion: 'Karnataka',
    city: 'Bengaluru',
    postalCode: '560038',
    preferredLanguage: 'en',
    phone: '+91 99001 44556',
    skills: [
      { id: 'proto-s-cs', name: 'Customer Support', custom: false },
      { id: 'proto-s-drv', name: 'Delivery Driving', custom: false },
      { id: 'proto-s-farm', name: 'Farm Operations', custom: false },
    ],
    interests: [
      { id: 'cat-agri', name: 'Agriculture', custom: false },
      { id: 'cat-driving', name: 'Driving and Transportation', custom: false },
      { id: 'cat-hosp', name: 'Hospitality', custom: false },
    ],
    bio: 'Operations Lead at GreenField Services connecting regional logistics, agri-supply, and field operations teams.',
  },
  rahulKumar: {
    key: 'rahulKumar',
    userId: 'proto-seeker-rahul',
    email: 'rahul.kumar@worksphere.demo',
    role: 'JOB_SEEKER',
    fullName: 'Rahul Kumar',
    businessName: '',
    countryCode: 'IN',
    stateRegion: 'Telangana',
    city: 'Hyderabad',
    postalCode: '500081',
    preferredLanguage: 'en',
    phone: '+91 97012 33445',
    skills: [
      { id: 'proto-s-react', name: 'React', custom: false },
      { id: 'proto-s-js', name: 'JavaScript', custom: false },
      { id: 'proto-s-de', name: 'Data Entry', custom: false },
      { id: 'proto-s-cs', name: 'Customer Support', custom: false },
    ],
    interests: [
      { id: 'cat-it', name: 'Information Technology', custom: false },
      { id: 'cat-office', name: 'Office Administration', custom: false },
      { id: 'cat-agri', name: 'Agriculture', custom: false },
    ],
    bio: 'Frontend support specialist & operations coordinator looking for full-time or hybrid roles.',
  },
};

export function getActiveDemoPersonaKey() {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ACTIVE_DEMO_PERSONA_KEY);
    return raw && DEMO_ACCOUNT_PRESETS[raw] ? raw : null;
  } catch {
    return null;
  }
}

export function getActiveDemoPersona() {
  const key = getActiveDemoPersonaKey();
  return key ? DEMO_ACCOUNT_PRESETS[key] : null;
}

export function setActiveDemoPersonaKey(personaKey) {
  if (typeof localStorage !== 'undefined') {
    try {
      if (personaKey && DEMO_ACCOUNT_PRESETS[personaKey]) {
        localStorage.setItem(ACTIVE_DEMO_PERSONA_KEY, personaKey);
      } else {
        localStorage.removeItem(ACTIVE_DEMO_PERSONA_KEY);
      }
    } catch {
      // Ignore storage failure
    }
  }
  const activePreset = personaKey && DEMO_ACCOUNT_PRESETS[personaKey]
    ? DEMO_ACCOUNT_PRESETS[personaKey]
    : null;
  if (activePreset) {
    safeReadState();
    ensureDemoShowcaseVerifications();
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent(PROTO_SYNC_EVENT, {
        detail: { type: 'DEMO_PERSONA_SWITCHED', personaKey: activePreset?.key || null },
      })
    );
  }
  return activePreset;
}

export function calculateAgeFromDob(dobString) {
  if (!dobString) return null;
  const dob = new Date(dobString);
  if (Number.isNaN(dob.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    age -= 1;
  }
  return age >= 0 && age <= 120 ? age : null;
}

export const SKILL_SUGGESTION_PRESETS = [
  'React',
  'JavaScript',
  'Customer Support',
  'Delivery Driving',
  'Heavy Vehicle Driving',
  'Electrical Wiring',
  'Plumbing',
  'Masonry',
  'Farm Operations',
  'Patient Care',
  'Classroom Tutoring',
  'Retail POS',
  'Kitchen Operations',
  'UI/UX Design',
  'Bookkeeping',
  'Data Entry',
  'Warehouse Picking',
  'Solar Installation',
];

export const WORK_PREF_TYPES = [
  { value: 'FULL_TIME', label: 'Full-time' },
  { value: 'PART_TIME', label: 'Part-time' },
  { value: 'TEMPORARY', label: 'Temporary' },
  { value: 'CONTRACT', label: 'Contract' },
  { value: 'DAILY_WAGE', label: 'Daily wage' },
  { value: 'FREELANCE', label: 'Freelance' },
];

export const WORK_PREF_AVAILABILITY = [
  { value: 'AVAILABLE', label: 'Available now' },
  { value: 'AVAILABLE_FROM_DATE', label: 'Available soon' },
  { value: 'TEMPORARILY_UNAVAILABLE', label: 'Not currently available' },
];

export const WORK_PREF_LOCATIONS = [
  { value: 'REMOTE', label: 'Remote' },
  { value: 'ONSITE', label: 'On-site' },
  { value: 'HYBRID', label: 'Hybrid' },
];

function nowIso(offsetMinutes = 0) {
  return new Date(Date.now() + offsetMinutes * 60_000).toISOString();
}

function createInitialSeedJobs() {
  return [
    {
      id: 'proto-job-101',
      recruiter_id: 'proto-recruiter-technova',
      recruiter_name: 'TechNova Solutions (Arjun Reddy)',
      title: 'Frontend Support Engineer',
      description:
        'Work with product engineers at TechNova Solutions to maintain responsive web dashboards, resolve accessibility bugs, and assist users with onboarding.',
      requirements: '1–3 years JavaScript/React experience, familiarity with semantic HTML & CSS.',
      category_id: 'proto-cat-it',
      custom_category: 'Information Technology',
      job_categories: { id: 'proto-cat-it', name: 'Information Technology' },
      employment_type: 'FULL_TIME',
      work_mode: 'HYBRID',
      country_code: 'IN',
      state_region: 'Telangana',
      city: 'Hyderabad',
      locality: 'HITEC City',
      salary_min: 45000,
      salary_max: 68000,
      currency_code: 'INR',
      payment_frequency: 'MONTHLY',
      vacancies: 2,
      filled_vacancies: 0,
      working_hours: '9:30 AM – 6:30 PM',
      experience_required: '1–3 years',
      resume_requirement: 'OPTIONAL',
      urgent: false,
      status: 'PUBLISHED',
      published_at: nowIso(-1800),
      created_at: nowIso(-1900),
      updated_at: nowIso(-1800),
      job_skills: [
        { id: 'js-1', skill_id: 'proto-s-react', is_required: true, skills: { id: 'proto-s-react', name: 'React', category: 'Information Technology' } },
        { id: 'js-2', skill_id: 'proto-s-js', is_required: true, skills: { id: 'proto-s-js', name: 'JavaScript', category: 'Information Technology' } },
      ],
      job_schedules: [],
      is_prototype: true,
    },
    {
      id: 'proto-job-102',
      recruiter_id: 'proto-recruiter-greenfield',
      recruiter_name: 'GreenField Services (Priya Sharma)',
      title: 'Agri-Supply Route & Delivery Coordinator',
      description:
        'Coordinate farm-fresh produce dispatches and regional supply routes for GreenField Services with daily mobile route tracking.',
      requirements: 'Valid commercial driving license, basic logistics & route tracking comfort.',
      category_id: 'proto-cat-agri',
      custom_category: 'Agriculture',
      job_categories: { id: 'proto-cat-agri', name: 'Agriculture' },
      employment_type: 'FULL_TIME',
      work_mode: 'ONSITE',
      country_code: 'IN',
      state_region: 'Karnataka',
      city: 'Bengaluru',
      locality: 'Indiranagar',
      salary_min: 22000,
      salary_max: 29000,
      currency_code: 'INR',
      payment_frequency: 'MONTHLY',
      vacancies: 3,
      filled_vacancies: 1,
      working_hours: '6:00 AM – 2:30 PM',
      experience_required: '1–3 years',
      resume_requirement: 'NOT_REQUIRED',
      urgent: true,
      status: 'PUBLISHED',
      published_at: nowIso(-900),
      created_at: nowIso(-1000),
      updated_at: nowIso(-900),
      job_skills: [
        { id: 'js-3', skill_id: 'proto-s-drv', is_required: true, skills: { id: 'proto-s-drv', name: 'Delivery Driving', category: 'Agriculture' } },
        { id: 'js-3b', skill_id: 'proto-s-farm', is_required: false, skills: { id: 'proto-s-farm', name: 'Farm Operations', category: 'Agriculture' } },
      ],
      job_schedules: [],
      is_prototype: true,
    },
    {
      id: 'proto-job-107',
      recruiter_id: 'proto-recruiter-technova',
      recruiter_name: 'TechNova Solutions (Arjun Reddy)',
      title: 'Backend & QA Support Analyst',
      description:
        'Assist TechNova Solutions product engineering teams with REST API verification, SQL diagnostics, regression testing, and release triage.',
      requirements: 'Comfort with JavaScript, REST APIs, and structured defect reporting.',
      category_id: 'proto-cat-it',
      custom_category: 'Information Technology',
      job_categories: { id: 'proto-cat-it', name: 'Information Technology' },
      employment_type: 'FULL_TIME',
      work_mode: 'REMOTE',
      country_code: 'IN',
      state_region: 'Telangana',
      city: 'Hyderabad',
      locality: 'HITEC City / Remote',
      salary_min: 38000,
      salary_max: 55000,
      currency_code: 'INR',
      payment_frequency: 'MONTHLY',
      vacancies: 2,
      filled_vacancies: 0,
      working_hours: '10:00 AM – 7:00 PM',
      experience_required: '1–3 years',
      resume_requirement: 'OPTIONAL',
      urgent: true,
      status: 'PUBLISHED',
      published_at: nowIso(-750),
      created_at: nowIso(-800),
      updated_at: nowIso(-750),
      job_skills: [
        { id: 'js-7a', skill_id: 'proto-s-js', is_required: true, skills: { id: 'proto-s-js', name: 'JavaScript', category: 'Information Technology' } },
        { id: 'js-7b', skill_id: 'proto-s-cs', is_required: false, skills: { id: 'proto-s-cs', name: 'Customer Support', category: 'Information Technology' } },
      ],
      job_schedules: [],
      is_prototype: true,
    },
    {
      id: 'proto-job-108',
      recruiter_id: 'proto-recruiter-greenfield',
      recruiter_name: 'GreenField Services (Priya Sharma)',
      title: 'Farm Produce Grading & Cold-Chain Operations Associate',
      description:
        'Oversee morning produce intake, quality grading, cold-storage dispatch logs, and warehouse inventory handoffs for GreenField Services.',
      requirements: 'Hands-on agricultural/warehouse operations experience and basic spreadsheet logging.',
      category_id: 'proto-cat-agri',
      custom_category: 'Agriculture',
      job_categories: { id: 'proto-cat-agri', name: 'Agriculture' },
      employment_type: 'FULL_TIME',
      work_mode: 'ONSITE',
      country_code: 'IN',
      state_region: 'Karnataka',
      city: 'Bengaluru',
      locality: 'Yeshwanthpur Agri Hub',
      salary_min: 20000,
      salary_max: 28000,
      currency_code: 'INR',
      payment_frequency: 'MONTHLY',
      vacancies: 4,
      filled_vacancies: 0,
      working_hours: '7:00 AM – 3:30 PM',
      experience_required: '0–2 years',
      resume_requirement: 'NOT_REQUIRED',
      urgent: false,
      status: 'PUBLISHED',
      published_at: nowIso(-450),
      created_at: nowIso(-500),
      updated_at: nowIso(-450),
      job_skills: [
        { id: 'js-8a', skill_id: 'proto-s-farm', is_required: true, skills: { id: 'proto-s-farm', name: 'Farm Operations', category: 'Agriculture' } },
        { id: 'js-8b', skill_id: 'proto-s-wh', is_required: false, skills: { id: 'proto-s-wh', name: 'Warehouse Picking', category: 'Agriculture' } },
      ],
      job_schedules: [],
      is_prototype: true,
    },
    {
      id: 'proto-job-103',
      recruiter_id: 'proto-recruiter-carefirst',
      recruiter_name: 'CareFirst Community Clinic',
      title: 'Home Health & Patient Care Coordinator',
      description:
        'Assist outpatient families with vitals logging, follow-up appointments, and compassionate home care support.',
      requirements: 'Nursing/paramedical certificate preferred; clear communication in local languages.',
      category_id: 'proto-cat-health',
      custom_category: 'Healthcare',
      job_categories: { id: 'proto-cat-health', name: 'Healthcare' },
      employment_type: 'PART_TIME',
      work_mode: 'ONSITE',
      country_code: 'IN',
      state_region: 'Karnataka',
      city: 'Bengaluru',
      locality: 'Indiranagar',
      salary_min: 18000,
      salary_max: 26000,
      currency_code: 'INR',
      payment_frequency: 'MONTHLY',
      vacancies: 2,
      filled_vacancies: 0,
      working_hours: '8:00 AM – 1:00 PM',
      experience_required: '1-2 years',
      resume_requirement: 'OPTIONAL',
      urgent: false,
      status: 'PUBLISHED',
      published_at: nowIso(-600),
      created_at: nowIso(-700),
      updated_at: nowIso(-600),
      job_skills: [
        { id: 'js-4', skill_id: 'proto-s-pc', is_required: true, skills: { id: 'proto-s-pc', name: 'Patient Care', category: 'Healthcare' } },
      ],
      job_schedules: [],
      is_prototype: true,
    },
    {
      id: 'proto-job-104',
      recruiter_id: 'proto-recruiter-buildright',
      recruiter_name: 'BuildRight Infra Solutions',
      title: 'Certified Site Electrician (Daily / Contract)',
      description:
        'Install conduit wiring, distribution panels, and safety grounding for commercial fit-out projects.',
      requirements: 'ITI Electrical certification and PPE compliance.',
      category_id: 'proto-cat-const',
      custom_category: 'Construction',
      job_categories: { id: 'proto-cat-const', name: 'Construction' },
      employment_type: 'CONTRACT',
      work_mode: 'ONSITE',
      country_code: 'IN',
      state_region: 'Tamil Nadu',
      city: 'Chennai',
      locality: 'Guindy',
      salary_min: 1100,
      salary_max: 1500,
      currency_code: 'INR',
      payment_frequency: 'DAILY',
      vacancies: 4,
      filled_vacancies: 1,
      working_hours: '8:30 AM – 5:30 PM',
      experience_required: '2+ years',
      resume_requirement: 'NOT_REQUIRED',
      urgent: true,
      status: 'PUBLISHED',
      published_at: nowIso(-300),
      created_at: nowIso(-320),
      updated_at: nowIso(-300),
      job_skills: [
        { id: 'js-5', skill_id: 'proto-s-elec', is_required: true, skills: { id: 'proto-s-elec', name: 'Electrical Wiring', category: 'Construction' } },
      ],
      job_schedules: [],
      is_prototype: true,
    },
    {
      id: 'proto-job-105',
      recruiter_id: 'proto-recruiter-brightleaf',
      recruiter_name: 'BrightLeaf Academy',
      title: 'Remote Curriculum & UI/UX Associate',
      description:
        'Design clean interactive learning sheets and mobile-friendly study guides for vocational trainees.',
      requirements: 'Portfolio demonstrating clear typography and Figma or visual design tools.',
      category_id: 'proto-cat-design',
      custom_category: 'Design',
      job_categories: { id: 'proto-cat-design', name: 'Design' },
      employment_type: 'FREELANCE',
      work_mode: 'REMOTE',
      country_code: 'IN',
      state_region: 'Maharashtra',
      city: 'Pune',
      locality: 'Remote / Anywhere',
      salary_min: 600,
      salary_max: 950,
      currency_code: 'INR',
      payment_frequency: 'HOURLY',
      vacancies: 1,
      filled_vacancies: 0,
      working_hours: 'Flexible 20 hrs/week',
      experience_required: '1+ year',
      resume_requirement: 'OPTIONAL',
      urgent: false,
      status: 'PUBLISHED',
      published_at: nowIso(-120),
      created_at: nowIso(-150),
      updated_at: nowIso(-120),
      job_skills: [
        { id: 'js-6', skill_id: 'proto-s-uiux', is_required: true, skills: { id: 'proto-s-uiux', name: 'UI/UX Design', category: 'Design' } },
      ],
      job_schedules: [],
      is_prototype: true,
    },
    {
      id: 'proto-job-106',
      recruiter_id: 'proto-recruiter-harbor',
      recruiter_name: 'Harbor Hospitality Group',
      title: 'Front Desk & Guest Relations Associate',
      description:
        'Welcome guests, handle check-in scheduling, coordinate room readiness, and manage hospitality inquiries.',
      requirements: 'Strong spoken courtesy, basic POS & booking tool familiarity.',
      category_id: 'proto-cat-hosp',
      custom_category: 'Hospitality',
      job_categories: { id: 'proto-cat-hosp', name: 'Hospitality' },
      employment_type: 'FULL_TIME',
      work_mode: 'ONSITE',
      country_code: 'IN',
      state_region: 'Kerala',
      city: 'Kochi',
      locality: 'Ernakulam',
      salary_min: 20000,
      salary_max: 27000,
      currency_code: 'INR',
      payment_frequency: 'MONTHLY',
      vacancies: 2,
      filled_vacancies: 0,
      working_hours: 'Rotational 8-hr shift',
      experience_required: '0-2 years',
      resume_requirement: 'OPTIONAL',
      urgent: false,
      status: 'PUBLISHED',
      published_at: nowIso(-60),
      created_at: nowIso(-90),
      updated_at: nowIso(-60),
      job_skills: [
        { id: 'js-7', skill_id: 'proto-s-cs', is_required: true, skills: { id: 'proto-s-cs', name: 'Customer Support', category: 'Hospitality' } },
      ],
      job_schedules: [],
      is_prototype: true,
    },
  ];
}

function buildDemoUserRecord(preset) {
  const now = nowIso(-2400);
  const isRecruiter = preset.role === 'RECRUITER';
  return {
    onboardingCompleted: true,
    onboardingCompletedAt: now,
    workspaceSelected: true,
    roles: [preset.role],
    activeWorkspace: preset.role,
    seededStarter: true,
    seededRecruiterStarter: isRecruiter,
    basicInfo: {
      fullName: preset.fullName,
      dateOfBirth: isRecruiter ? '1991-06-15' : '1998-04-12',
      age: isRecruiter ? 35 : 28,
      email: preset.email,
      phone: preset.phone,
      photoDataUrl: '',
      gender: '',
      countryCode: preset.countryCode,
      stateRegion: preset.stateRegion,
      city: preset.city,
      postalCode: preset.postalCode,
      preferredLanguage: preset.preferredLanguage,
    },
    skills: preset.skills,
    interests: preset.interests,
    workPreferences: {
      workTypes: ['FULL_TIME', 'HYBRID'],
      availability: 'AVAILABLE',
      workMode: preset.key === 'arjunReddy' ? 'HYBRID' : 'ONSITE',
      willingToRelocate: !isRecruiter,
      expectedPayCurrency: 'INR',
      expectedPayMin: isRecruiter ? '' : '35000',
      expectedPayMax: isRecruiter ? '' : '60000',
      expectedPayFrequency: 'MONTHLY',
    },
    profilePatch: {
      id: preset.userId,
      full_name: preset.fullName,
      phone: preset.phone,
      country_code: preset.countryCode,
      state_region: preset.stateRegion,
      city: preset.city,
      preferred_language: preset.preferredLanguage,
      onboarding_completed_at: now,
    },
    workerProfilePatch: !isRecruiter
      ? {
          user_id: preset.userId,
          preferred_country: preset.countryCode,
          preferred_city: preset.city,
          preferred_state: preset.stateRegion,
          preferred_job_types: ['FULL_TIME', 'CONTRACT'],
          availability_status: 'AVAILABLE',
          bio: preset.bio,
          experience_years: 2,
          profile_visibility: true,
        }
      : undefined,
    recruiterProfilePatch: isRecruiter
      ? {
          user_id: preset.userId,
          recruiter_type: 'BUSINESS',
          business_name: preset.businessName,
          description: preset.bio,
          country_code: preset.countryCode,
          state_region: preset.stateRegion,
          city: preset.city,
          website:
            preset.key === 'arjunReddy'
              ? 'https://technova-demo.example.com'
              : 'https://greenfield-demo.example.com',
          verification_status: preset.key === 'arjunReddy' ? 'VERIFIED' : 'PENDING',
        }
      : undefined,
  };
}

function createInitialDemoUsers() {
  return {
    [DEMO_ACCOUNT_PRESETS.arjunReddy.userId]: buildDemoUserRecord(DEMO_ACCOUNT_PRESETS.arjunReddy),
    [DEMO_ACCOUNT_PRESETS.priyaSharma.userId]: buildDemoUserRecord(DEMO_ACCOUNT_PRESETS.priyaSharma),
    [DEMO_ACCOUNT_PRESETS.rahulKumar.userId]: buildDemoUserRecord(DEMO_ACCOUNT_PRESETS.rahulKumar),
  };
}

function createInitialDemoVerifications() {
  return {
    [DEMO_ACCOUNT_PRESETS.arjunReddy.userId]: {
      userId: DEMO_ACCOUNT_PRESETS.arjunReddy.userId,
      status: 'APPROVED',
      identity: {
        fullNameAsPerId: 'Arjun Reddy',
        mockAadhaarAck: true,
        mockPanAck: true,
        mockSelfieAck: true,
        files: [
          {
            id: 'proto-file-arjun-id',
            name: 'Arjun_Reddy_ID_Sample.pdf',
            size: 124500,
            type: 'application/pdf',
            dataUrl: '',
            uploadedAt: nowIso(-2200),
            is_prototype: true,
          },
        ],
      },
      company: {
        companyName: 'TechNova Solutions',
        registrationNumber: 'CIN-U72900TG2021PTC014512',
        officialWebsite: 'https://technova-demo.example.com',
        officialCompanyEmail: 'hr@technova.demo',
        companyAddress: 'Tower B, HITEC City, Hyderabad, Telangana',
        recruiterAssociation: 'Owner / Founder / Director',
        files: [
          {
            id: 'proto-file-arjun-co',
            name: 'TechNova_Incorporation_Sample.pdf',
            size: 185200,
            type: 'application/pdf',
            dataUrl: '',
            uploadedAt: nowIso(-2200),
            is_prototype: true,
          },
        ],
      },
      physical: {
        businessAddress: 'Tower B, Cyber Gateway, HITEC City',
        city: 'Hyderabad',
        stateRegion: 'Telangana',
        postalCode: '500081',
        files: [
          {
            id: 'proto-file-arjun-office',
            name: 'TechNova_Office_Front.jpg',
            size: 215000,
            type: 'image/jpeg',
            dataUrl: '',
            uploadedAt: nowIso(-2200),
            is_prototype: true,
          },
        ],
      },
      submittedAt: nowIso(-2200),
      reviewedAt: nowIso(-2000),
      reviewNotes: 'Identity, company registration, and Hyderabad office verified.',
      history: [
        {
          id: 'hist-arjun-1',
          action: 'SUBMITTED',
          status: 'SUBMITTED',
          notes: 'Recruiter submitted combined verification application.',
          actorId: DEMO_ACCOUNT_PRESETS.arjunReddy.userId,
          timestamp: nowIso(-2200),
        },
        {
          id: 'hist-arjun-2',
          action: 'ADMIN_APPROVED',
          status: 'APPROVED',
          notes: 'Identity, company registration, and Hyderabad office verified.',
          actorId: 'admin-prototype',
          timestamp: nowIso(-2000),
        },
      ],
    },
    [DEMO_ACCOUNT_PRESETS.priyaSharma.userId]: {
      userId: DEMO_ACCOUNT_PRESETS.priyaSharma.userId,
      status: 'SUBMITTED',
      identity: {
        fullNameAsPerId: 'Priya Sharma',
        mockAadhaarAck: true,
        mockPanAck: true,
        mockSelfieAck: true,
        files: [
          {
            id: 'proto-file-priya-id',
            name: 'Priya_Sharma_ID_Sample.pdf',
            size: 118400,
            type: 'application/pdf',
            dataUrl: '',
            uploadedAt: nowIso(-360),
            is_prototype: true,
          },
        ],
      },
      company: {
        companyName: 'GreenField Services',
        registrationNumber: 'GSTIN-29AAACG4421F1Z9',
        officialWebsite: 'https://greenfield-demo.example.com',
        officialCompanyEmail: 'operations@greenfield.demo',
        companyAddress: '100 Feet Road, Indiranagar, Bengaluru, Karnataka',
        recruiterAssociation: 'Authorized HR / Operations Manager',
        files: [
          {
            id: 'proto-file-priya-co',
            name: 'GreenField_Registration_Sample.pdf',
            size: 164800,
            type: 'application/pdf',
            dataUrl: '',
            uploadedAt: nowIso(-360),
            is_prototype: true,
          },
        ],
      },
      physical: {
        businessAddress: 'Plot 42, Indiranagar Logistics Hub',
        city: 'Bengaluru',
        stateRegion: 'Karnataka',
        postalCode: '560038',
        files: [
          {
            id: 'proto-file-priya-office',
            name: 'GreenField_Warehouse_Photo.jpg',
            size: 242000,
            type: 'image/jpeg',
            dataUrl: '',
            uploadedAt: nowIso(-360),
            is_prototype: true,
          },
        ],
      },
      submittedAt: nowIso(-360),
      reviewedAt: null,
      reviewNotes: '',
      history: [
        {
          id: 'hist-priya-1',
          action: 'SUBMITTED',
          status: 'SUBMITTED',
          notes: 'Recruiter submitted combined verification application for Admin review.',
          actorId: DEMO_ACCOUNT_PRESETS.priyaSharma.userId,
          timestamp: nowIso(-360),
        },
      ],
    },
  };
}

function createEmptyState() {
  const initialJobs = createInitialSeedJobs();
  const rahulId = DEMO_ACCOUNT_PRESETS.rahulKumar.userId;

  return {
    version: 1,
    demoSeedVersion: CURRENT_DEMO_SEED_VERSION,
    users: createInitialDemoUsers(),
    jobs: initialJobs,
    savedJobIdsByUser: {
      [rahulId]: ['proto-job-107'],
    },
    comparedJobIdsByUser: {},
    resumesByUser: {
      [rahulId]: [
        {
          id: 'proto-resume-rahul-1',
          worker_id: rahulId,
          file_name: 'Rahul_Kumar_Resume.pdf',
          storage_path: `${rahulId}/Rahul_Kumar_Resume.pdf`,
          file_type: 'application/pdf',
          file_size: 142000,
          created_at: nowIso(-1500),
          is_prototype: true,
        },
      ],
    },
    applications: [],
    conversations: [],
    messages: [],
    notificationsByUser: {},
    verificationsByUser: {},
    auditLogs: [],
  };
}

export function ensureDemoShowcaseVerifications() {
  const state = safeReadState();
  const demoVerifs = createInitialDemoVerifications();
  let changed = false;
  Object.entries(demoVerifs).forEach(([uid, record]) => {
    if (!state.verificationsByUser[uid]) {
      state.verificationsByUser[uid] = record;
      changed = true;
    }
  });
  if (changed) {
    safeWriteState(state, { type: 'DEMO_VERIFICATIONS_SEEDED' });
  }
  return state.verificationsByUser;
}

function safeReadState() {
  if (typeof localStorage === 'undefined') {
    return createEmptyState();
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createEmptyState();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return createEmptyState();
    }
    const defaults = createEmptyState();
    const mergedState = {
      ...defaults,
      ...parsed,
      users: { ...defaults.users, ...(parsed.users || {}) },
      resumesByUser: { ...defaults.resumesByUser, ...(parsed.resumesByUser || {}) },
      verificationsByUser: {
        ...defaults.verificationsByUser,
        ...(parsed.verificationsByUser || {}),
      },
      notificationsByUser: {
        ...defaults.notificationsByUser,
        ...(parsed.notificationsByUser || {}),
      },
      comparedJobIdsByUser: {
        ...defaults.comparedJobIdsByUser,
        ...(parsed.comparedJobIdsByUser || {}),
      },
      jobs: Array.isArray(parsed.jobs) && parsed.jobs.length > 0 ? parsed.jobs : defaults.jobs,
    };

    // Safely backfill new demo jobs once & strip stale auto-seeded demo applicants/notifications
    if ((parsed.demoSeedVersion || 0) < CURRENT_DEMO_SEED_VERSION) {
      const existingJobIds = new Set(mergedState.jobs.map((j) => j.id));
      for (const seedJob of defaults.jobs) {
        if (!existingJobIds.has(seedJob.id)) {
          mergedState.jobs.push(seedJob);
        }
      }
      // Remove legacy auto-seeded demo starter jobs
      mergedState.jobs = mergedState.jobs.filter(
        (j) =>
          !(
            String(j?.id || '').startsWith('proto-rec-job-') &&
            j?.title === 'Operations & Customer Coordinator (Demo Listing)'
          )
      );
      // Remove fake auto-seeded Rahul Kumar demo applications
      mergedState.applications = (mergedState.applications || []).filter(
        (a) =>
          a?.id !== 'proto-app-demo-rahul-101' &&
          !String(a?.id || '').startsWith('proto-app-demo-') &&
          a?.worker_id !== 'proto-applicant-rahul'
      );
      // Remove auto-generated prototype notifications from older cached states
      const cleanedNotifs = {};
      Object.entries(mergedState.notificationsByUser || {}).forEach(([uid, list]) => {
        const filtered = (Array.isArray(list) ? list : []).filter((n) => {
          const nid = String(n?.id || '');
          const nTitle = String(n?.title || '').toLowerCase();
          if (
            nid === 'proto-notif-rahul-1' ||
            nid === 'proto-notif-arjun-1' ||
            nid === 'proto-notif-priya-1' ||
            nid.startsWith('proto-notif-welcome-')
          ) {
            return false;
          }
          if (
            nTitle.includes('level 1 verification submitted') ||
            nTitle.includes('welcome to worksphere') ||
            nTitle.includes('verification application pending review') ||
            String(n?.message || '').toLowerCase().includes('rahul kumar applied to your it listing')
          ) {
            return false;
          }
          return true;
        });
        if (filtered.length > 0) cleanedNotifs[uid] = filtered;
      });
      mergedState.notificationsByUser = cleanedNotifs;
      mergedState.conversations = Array.isArray(mergedState.conversations)
        ? mergedState.conversations
        : [];
      mergedState.messages = Array.isArray(mergedState.messages) ? mergedState.messages : [];
      mergedState.demoSeedVersion = CURRENT_DEMO_SEED_VERSION;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(mergedState));
      } catch {
        // Ignore quota failure
      }
    }

    return mergedState;
  } catch {
    return createEmptyState();
  }
}

function safeWriteState(nextState, detail = {}) {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
    } catch {
      // Ignore quota exceeded gracefully
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(PROTO_SYNC_EVENT, { detail }));
  }
  return nextState;
}

export function subscribeToPrototypeChanges(listener) {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }
  const handler = (e) => listener?.(e?.detail || {});
  window.addEventListener(PROTO_SYNC_EVENT, handler);
  return () => window.removeEventListener(PROTO_SYNC_EVENT, handler);
}

/**
 * Ensures demo starter notifications, conversations, and recruiter demo jobs/applicants
 * exist once per user without duplicating on refresh.
 */
export function ensurePrototypeUserSeed(userId, displayName = 'Workspace User', email = '') {
  if (!userId) return null;
  const state = safeReadState();
  const existingUser = state.users[userId] || {};
  let changed = false;

  // Match optional planned demo personas by name/email (never grants ADMIN)
  const lowerName = (displayName || '').trim().toLowerCase();
  const lowerEmail = (email || '').trim().toLowerCase();
  const matchedDemo = !existingUser.onboardingCompleted
    ? lowerName.includes('arjun reddy') || lowerEmail.includes('arjun')
      ? DEMO_ACCOUNT_PRESETS.arjunReddy
      : lowerName.includes('priya sharma') || lowerEmail.includes('priya')
        ? DEMO_ACCOUNT_PRESETS.priyaSharma
        : lowerName.includes('rahul kumar') || lowerEmail.includes('rahul')
          ? DEMO_ACCOUNT_PRESETS.rahulKumar
          : null
    : null;

  if (matchedDemo && !existingUser.demoSeedApplied) {
    changed = true;
    const now = nowIso();
    state.users[userId] = {
      ...existingUser,
      demoSeedApplied: true,
      onboardingCompleted: true,
      onboardingCompletedAt: now,
      workspaceSelected: true,
      activeWorkspace: matchedDemo.role,
      roles: [matchedDemo.role],
      basicInfo: {
        fullName: matchedDemo.fullName,
        phone: matchedDemo.phone,
        countryCode: matchedDemo.countryCode,
        stateRegion: matchedDemo.stateRegion,
        city: matchedDemo.city,
        postalCode: matchedDemo.postalCode,
        preferredLanguage: matchedDemo.preferredLanguage,
      },
      skills: matchedDemo.skills,
      interests: matchedDemo.interests,
      workPreferences: {
        workTypes: ['FULL_TIME', 'HYBRID'],
        availability: 'AVAILABLE',
        workMode: matchedDemo.role === 'RECRUITER' ? 'HYBRID' : 'ONSITE',
        willingToRelocate: false,
      },
      profilePatch: {
        full_name: matchedDemo.fullName,
        phone: matchedDemo.phone,
        country_code: matchedDemo.countryCode,
        state_region: matchedDemo.stateRegion,
        city: matchedDemo.city,
        preferred_language: matchedDemo.preferredLanguage,
        onboarding_completed_at: now,
      },
      workerProfilePatch:
        matchedDemo.role === 'JOB_SEEKER'
          ? {
              preferred_country: matchedDemo.countryCode,
              preferred_city: matchedDemo.city,
              preferred_state: matchedDemo.stateRegion,
              preferred_job_types: ['FULL_TIME'],
              availability_status: 'AVAILABLE',
              bio: matchedDemo.bio,
              experience_years: 2,
            }
          : existingUser.workerProfilePatch,
      recruiterProfilePatch:
        matchedDemo.role === 'RECRUITER'
          ? {
              recruiter_type: 'BUSINESS',
              business_name: matchedDemo.businessName,
              description: matchedDemo.bio,
              country_code: matchedDemo.countryCode,
              state_region: matchedDemo.stateRegion,
              city: matchedDemo.city,
            }
          : existingUser.recruiterProfilePatch,
    };
  }

  const currentUser = state.users[userId] || existingUser;

  if (!currentUser.seededStarter) {
    changed = true;
    const existingConvs = state.conversations.filter(
      (c) => c.worker_id === userId || c.recruiter_id === userId
    );
    if (existingConvs.length === 0) {
      const demoConvId = `proto-conv-${userId}-1`;
      state.conversations.push({
        id: demoConvId,
        job_id: 'proto-job-101',
        worker_id: userId,
        recruiter_id: 'proto-recruiter-technova',
        worker_name: currentUser.basicInfo?.fullName || displayName,
        recruiter_name: 'TechNova Solutions (Arjun Reddy)',
        jobs: {
          id: 'proto-job-101',
          title: 'Frontend Support Engineer',
          status: 'PUBLISHED',
          city: 'Hyderabad',
          country_code: 'IN',
        },
        created_at: nowIso(-180),
        is_prototype: true,
      });
      state.messages.push({
        id: `proto-msg-${userId}-1`,
        conversation_id: demoConvId,
        sender_id: 'proto-recruiter-technova',
        message_content:
          'Hello from TechNova Solutions! Feel free to reply here to test prototype messaging.',
        read_at: null,
        created_at: nowIso(-175),
        is_prototype: true,
      });
    }

    state.users[userId] = {
      ...currentUser,
      seededStarter: true,
    };
  }

  if (changed) {
    safeWriteState(state, { type: 'SEED' });
  }
  return state.users[userId];
}

export function getPrototypeUserAccount(userId) {
  if (!userId) return null;
  const state = safeReadState();
  return state.users[userId] || null;
}

export function getPrototypeOnboardingDraft(userId) {
  if (!userId) return null;
  const state = safeReadState();
  const draft = state.users[userId]?.onboardingDraft || null;
  if (!draft) return null;
  return {
    ...draft,
    countryCode: extractSelectValue(draft.countryCode, ''),
    expectedPayCurrency:
      normalizeIsoCurrencyCode(draft.expectedPayCurrency) || 'USD',
  };
}

export function savePrototypeOnboardingDraft(userId, step, draft) {
  if (!userId) return;
  const state = safeReadState();
  const prev = state.users[userId] || {};
  const cleanCountry = extractSelectValue(draft?.countryCode, '');
  const cleanCurrency = normalizeIsoCurrencyCode(draft?.expectedPayCurrency);
  state.users[userId] = {
    ...prev,
    onboardingDraft: {
      step,
      ...(draft || {}),
      ...(draft && 'countryCode' in draft ? { countryCode: cleanCountry } : {}),
      ...(draft && 'expectedPayCurrency' in draft
        ? { expectedPayCurrency: cleanCurrency || 'USD' }
        : {}),
      updatedAt: nowIso(),
    },
  };
  safeWriteState(state, { type: 'ONBOARDING_DRAFT_SAVED', userId, step });
}

export function savePrototypeOnboarding(userId, payload) {
  const state = safeReadState();
  const prev = state.users[userId] || {};
  const nextRoles = Array.isArray(prev.roles) ? [...prev.roles] : [];
  if (payload.enableWorker && !nextRoles.includes('JOB_SEEKER')) nextRoles.push('JOB_SEEKER');
  if (payload.enableRecruiter && !nextRoles.includes('RECRUITER')) nextRoles.push('RECRUITER');

  const computedAge = calculateAgeFromDob(payload.dateOfBirth);
  const expMatch = EXPERIENCE_BANDS.find((b) => b.value === payload.experienceBand);
  const experienceYears = expMatch ? expMatch.years : Number(payload.experienceYears || 0);

  const activeWorkspace =
    payload.activeWorkspace === 'RECRUITER' && nextRoles.includes('RECRUITER')
      ? 'RECRUITER'
      : nextRoles.includes('JOB_SEEKER')
        ? 'JOB_SEEKER'
        : nextRoles.includes('RECRUITER')
          ? 'RECRUITER'
          : prev.activeWorkspace || null;

  const now = nowIso();
  state.users[userId] = {
    ...prev,
    onboardingCompleted: true,
    onboardingCompletedAt: prev.onboardingCompletedAt || now,
    onboardingDraft: null,
    workspaceSelected: Boolean(
      payload.workspaceSelected ?? (prev.workspaceSelected || (nextRoles.length > 0 && payload.activeWorkspace))
    ),
    roles: nextRoles,
    activeWorkspace,
    basicInfo: {
      fullName: payload.fullName?.trim() || '',
      dateOfBirth: payload.dateOfBirth || '',
      age: computedAge,
      email: payload.email || prev.basicInfo?.email || '',
      phone: payload.phone?.trim() || '',
      photoDataUrl: payload.photoDataUrl ?? prev.basicInfo?.photoDataUrl ?? '',
      gender: payload.gender ?? prev.basicInfo?.gender ?? '',
      countryCode: extractSelectValue(payload.countryCode, ''),
      stateRegion: payload.stateRegion?.trim() || '',
      city: payload.city?.trim() || '',
      postalCode: payload.postalCode?.trim() || '',
      preferredLanguage: payload.preferredLanguage || 'en',
    },
    educationBackground: {
      educationLevel: payload.educationLevel || 'PREFER_NOT_TO_SAY',
      institutionName: payload.institutionName?.trim() || '',
      fieldOfStudy: payload.fieldOfStudy?.trim() || '',
      experienceBand: payload.experienceBand || 'FRESHER',
      experienceYears,
      bio: payload.bio?.trim() || '',
    },
    skills: Array.isArray(payload.skills) ? payload.skills : [],
    interests: Array.isArray(payload.interests) ? payload.interests : [],
    workPreferences: {
      workTypes: Array.isArray(payload.workTypes) ? payload.workTypes : ['FULL_TIME'],
      availability: payload.availability || 'AVAILABLE',
      workMode: payload.workMode || 'ONSITE',
      willingToRelocate: Boolean(payload.willingToRelocate),
      expectedPayMin: payload.expectedPayMin ?? '',
      expectedPayMax: payload.expectedPayMax ?? '',
      expectedPayCurrency:
        normalizeIsoCurrencyCode(payload.expectedPayCurrency) ||
        normalizeIsoCurrencyCode(prev.workPreferences?.expectedPayCurrency) ||
        'USD',
      expectedPayFrequency: payload.expectedPayFrequency || 'MONTHLY',
    },
    profilePatch: {
      full_name: payload.fullName?.trim() || undefined,
      phone: payload.phone?.trim() || undefined,
      country_code: payload.countryCode || undefined,
      state_region: payload.stateRegion?.trim() || undefined,
      city: payload.city?.trim() || undefined,
      avatar_url: payload.photoDataUrl || prev.profilePatch?.avatar_url || undefined,
      preferred_language: payload.preferredLanguage || undefined,
      onboarding_completed_at: prev.onboardingCompletedAt || now,
    },
    workerProfilePatch: {
      ...(prev.workerProfilePatch || {}),
      preferred_country: payload.countryCode || null,
      preferred_city: payload.city?.trim() || null,
      preferred_state: payload.stateRegion?.trim() || null,
      preferred_job_types: Array.isArray(payload.workTypes) ? payload.workTypes : ['FULL_TIME'],
      preferred_work_mode: payload.workMode || 'ONSITE',
      willing_to_relocate: Boolean(payload.willingToRelocate),
      availability_status: payload.availability || 'AVAILABLE',
      bio: payload.bio?.trim() ?? prev.workerProfilePatch?.bio ?? '',
      experience_years: experienceYears,
    },
    recruiterProfilePatch: nextRoles.includes('RECRUITER')
      ? {
          recruiter_type: payload.recruiterType || prev.recruiterProfilePatch?.recruiter_type || 'BUSINESS',
          business_name: payload.businessName?.trim() || prev.recruiterProfilePatch?.business_name || '',
          description: payload.recruiterDescription ?? prev.recruiterProfilePatch?.description ?? '',
          country_code: payload.countryCode || prev.recruiterProfilePatch?.country_code || '',
          state_region: payload.stateRegion?.trim() || prev.recruiterProfilePatch?.state_region || '',
          city: payload.city?.trim() || prev.recruiterProfilePatch?.city || '',
          website: payload.recruiterWebsite ?? prev.recruiterProfilePatch?.website ?? '',
        }
      : prev.recruiterProfilePatch,
  };

  safeWriteState(state, { type: 'ONBOARDING_SAVED', userId });
  ensurePrototypeUserSeed(userId, payload.fullName?.trim() || 'Workspace User', payload.email || '');
  return state.users[userId];
}

export function selectPrototypeWorkspace(userId, workspaceRole) {
  if (!userId || (workspaceRole !== 'JOB_SEEKER' && workspaceRole !== 'RECRUITER')) return null;
  const state = safeReadState();
  const prev = state.users[userId] || {};
  const prevRoles = Array.isArray(prev.roles) ? prev.roles : [];
  const nextRoles = prevRoles.includes(workspaceRole) ? prevRoles : [...prevRoles, workspaceRole];

  state.users[userId] = {
    ...prev,
    onboardingCompleted: true,
    workspaceSelected: true,
    roles: nextRoles,
    activeWorkspace: workspaceRole,
  };
  safeWriteState(state, { type: 'WORKSPACE_SELECTED', userId, workspaceRole });
  ensurePrototypeUserSeed(userId, prev.basicInfo?.fullName || 'Workspace User', prev.basicInfo?.email || '');
  return state.users[userId];
}

export function setPrototypeActiveWorkspace(userId, workspaceRole) {
  if (!userId) return;
  const state = safeReadState();
  const prev = state.users[userId] || {};
  const normalized =
    workspaceRole === 'RECRUITER' || workspaceRole === 'ADMIN' ? workspaceRole : 'JOB_SEEKER';
  state.users[userId] = {
    ...prev,
    workspaceSelected: true,
    activeWorkspace: normalized,
  };
  safeWriteState(state, { type: 'WORKSPACE_SWITCH', userId, workspaceRole: normalized });
}

export function enablePrototypeRole(userId, roleCode) {
  return selectPrototypeWorkspace(userId, roleCode);
}

export function savePrototypeWorkerProfile(userId, updates) {
  if (!userId) return null;
  const state = safeReadState();
  const prev = state.users[userId] || {};
  state.users[userId] = {
    ...prev,
    basicInfo: {
      ...prev.basicInfo,
      fullName: updates.fullName ?? prev.basicInfo?.fullName ?? '',
      countryCode: updates.countryCode ?? prev.basicInfo?.countryCode ?? '',
      stateRegion: updates.stateRegion ?? prev.basicInfo?.stateRegion ?? '',
      city: updates.city ?? prev.basicInfo?.city ?? '',
      phone: updates.phone ?? prev.basicInfo?.phone ?? '',
    },
    skills: Array.isArray(updates.skills) ? updates.skills : prev.skills || [],
    interests: Array.isArray(updates.interests) ? updates.interests : prev.interests || [],
    workPreferences: {
      ...prev.workPreferences,
      workTypes: updates.workTypes ?? prev.workPreferences?.workTypes ?? ['FULL_TIME'],
      availability: updates.availability ?? prev.workPreferences?.availability ?? 'AVAILABLE',
      workMode: updates.workMode ?? prev.workPreferences?.workMode ?? 'ONSITE',
      expectedPayMin:
        updates.expectedPayMin !== undefined
          ? updates.expectedPayMin
          : prev.workPreferences?.expectedPayMin ?? '',
      expectedPayMax:
        updates.expectedPayMax !== undefined
          ? updates.expectedPayMax
          : prev.workPreferences?.expectedPayMax ?? '',
      expectedPayCurrency:
        normalizeIsoCurrencyCode(updates.expectedPayCurrency) ||
        normalizeIsoCurrencyCode(prev.workPreferences?.expectedPayCurrency) ||
        'USD',
      expectedPayFrequency:
        updates.expectedPayFrequency ?? prev.workPreferences?.expectedPayFrequency ?? 'MONTHLY',
    },
    profilePatch: {
      ...prev.profilePatch,
      full_name: updates.fullName ?? prev.profilePatch?.full_name,
      phone: updates.phone ?? prev.profilePatch?.phone,
      country_code: updates.countryCode ?? prev.profilePatch?.country_code,
      state_region: updates.stateRegion ?? prev.profilePatch?.state_region,
      city: updates.city ?? prev.profilePatch?.city,
    },
    workerProfilePatch: {
      ...prev.workerProfilePatch,
      bio: updates.bio ?? prev.workerProfilePatch?.bio ?? '',
      experience_years: Number(updates.experienceYears ?? prev.workerProfilePatch?.experience_years ?? 0),
      preferred_country: updates.countryCode ?? prev.workerProfilePatch?.preferred_country,
      preferred_state: updates.stateRegion ?? prev.workerProfilePatch?.preferred_state,
      preferred_city: updates.city ?? prev.workerProfilePatch?.preferred_city,
      preferred_job_types: updates.workTypes ?? prev.workerProfilePatch?.preferred_job_types ?? ['FULL_TIME'],
      preferred_work_mode: updates.workMode ?? prev.workerProfilePatch?.preferred_work_mode ?? 'ONSITE',
      availability_status: updates.availability ?? prev.workerProfilePatch?.availability_status ?? 'AVAILABLE',
      willing_to_relocate: Boolean(updates.willingToRelocate),
    },
    resumes: Array.isArray(updates.resumes) ? updates.resumes : prev.resumes || [],
  };
  safeWriteState(state, { type: 'WORKER_PROFILE_UPDATED', userId });
  return state.users[userId];
}

export function savePrototypeRecruiterProfile(userId, updates) {
  if (!userId) return null;
  const state = safeReadState();
  const prev = state.users[userId] || {};
  state.users[userId] = {
    ...prev,
    profilePatch: {
      ...prev.profilePatch,
      full_name: updates.fullName ?? prev.profilePatch?.full_name,
      phone: updates.phone ?? prev.profilePatch?.phone,
    },
    recruiterProfilePatch: {
      ...prev.recruiterProfilePatch,
      recruiter_type: updates.recruiterType ?? prev.recruiterProfilePatch?.recruiter_type ?? 'BUSINESS',
      business_name: updates.businessName ?? prev.recruiterProfilePatch?.business_name ?? '',
      description: updates.description ?? prev.recruiterProfilePatch?.description ?? '',
      website: updates.website ?? prev.recruiterProfilePatch?.website ?? '',
      country_code: updates.countryCode ?? prev.recruiterProfilePatch?.country_code ?? '',
      state_region: updates.stateRegion ?? prev.recruiterProfilePatch?.state_region ?? '',
      city: updates.city ?? prev.recruiterProfilePatch?.city ?? '',
      phone: updates.phone ?? prev.recruiterProfilePatch?.phone ?? '',
    },
  };
  safeWriteState(state, { type: 'RECRUITER_PROFILE_UPDATED', userId });
  return state.users[userId];
}

/* ============================================================================
 * Prototype Jobs, Saved Jobs, Applications & Interviews
 * ============================================================================ */

export function getPrototypeJobs({ status = null, recruiterId = null } = {}) {
  const state = safeReadState();
  return state.jobs.filter((job) => {
    if (status && job.status !== status) return false;
    if (recruiterId && job.recruiter_id !== recruiterId) return false;
    return true;
  });
}

export function getPrototypeJobById(jobId) {
  if (!jobId) return null;
  const state = safeReadState();
  return state.jobs.find((job) => job.id === jobId) || null;
}

export function upsertPrototypeJob(recruiterId, jobInput, { isDraft = false, recruiterName = '' } = {}) {
  const state = safeReadState();
  const id = jobInput.id || `proto-job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const existingIdx = state.jobs.findIndex((j) => j.id === id);
  const existing = existingIdx >= 0 ? state.jobs[existingIdx] : null;
  const nextStatus = jobInput.status || (isDraft ? 'DRAFT' : 'PUBLISHED');
  const now = nowIso();

  const skillItems = (jobInput.skills || []).map((skillName, index) => {
    const label = typeof skillName === 'string' ? skillName : skillName?.name || '';
    return {
      id: `js-${id}-${index}`,
      skill_id: typeof skillName === 'string' ? `proto-skill-${label.toLowerCase()}` : skillName.id,
      is_required: true,
      skills: { id: `proto-skill-${label.toLowerCase()}`, name: label, category: jobInput.categoryName || 'General' },
    };
  });

  const record = {
    ...(existing || {}),
    id,
    recruiter_id: recruiterId,
    recruiter_name:
      recruiterName ||
      existing?.recruiter_name ||
      state.users[recruiterId]?.recruiterProfilePatch?.business_name ||
      state.users[recruiterId]?.basicInfo?.fullName ||
      'Verified Prototype Recruiter',
    title: jobInput.title?.trim() || existing?.title || 'Untitled Position',
    description: jobInput.description?.trim() ?? existing?.description ?? '',
    requirements: jobInput.requirements?.trim() ?? existing?.requirements ?? '',
    category_id: jobInput.categoryId || existing?.category_id || 'proto-cat-biz',
    custom_category: jobInput.categoryName || existing?.custom_category || 'General',
    job_categories: {
      id: jobInput.categoryId || existing?.category_id || 'proto-cat-biz',
      name: jobInput.categoryName || existing?.job_categories?.name || 'General',
    },
    employment_type: jobInput.employmentType || existing?.employment_type || 'FULL_TIME',
    work_mode: jobInput.workMode || existing?.work_mode || 'ONSITE',
    country_code: jobInput.countryCode || existing?.country_code || 'IN',
    state_region: jobInput.stateRegion ?? existing?.state_region ?? '',
    city: jobInput.city ?? existing?.city ?? '',
    locality: jobInput.locality ?? existing?.locality ?? '',
    salary_min:
      jobInput.salaryMin !== undefined && jobInput.salaryMin !== ''
        ? Number(jobInput.salaryMin)
        : existing?.salary_min ?? null,
    salary_max:
      jobInput.salaryMax !== undefined && jobInput.salaryMax !== ''
        ? Number(jobInput.salaryMax)
        : existing?.salary_max ?? null,
    currency_code: jobInput.currencyCode || existing?.currency_code || 'INR',
    payment_frequency: jobInput.paymentFrequency || existing?.payment_frequency || 'MONTHLY',
    vacancies: Number(jobInput.vacancies || existing?.vacancies || 1),
    filled_vacancies: Number(jobInput.filledVacancies ?? existing?.filled_vacancies ?? 0),
    working_hours: jobInput.workingHours ?? existing?.working_hours ?? '',
    experience_required: jobInput.experienceRequired ?? existing?.experience_required ?? '',
    resume_requirement: jobInput.resumeRequirement || existing?.resume_requirement || 'OPTIONAL',
    urgent: Boolean(jobInput.urgent ?? existing?.urgent),
    status: nextStatus,
    published_at:
      nextStatus === 'PUBLISHED' ? existing?.published_at || now : existing?.published_at || null,
    created_at: existing?.created_at || now,
    updated_at: now,
    job_skills: skillItems.length > 0 ? skillItems : existing?.job_skills || [],
    job_schedules: existing?.job_schedules || [],
    is_prototype: true,
  };

  if (existingIdx >= 0) {
    state.jobs[existingIdx] = record;
  } else {
    state.jobs.unshift(record);
  }

  safeWriteState(state, { type: 'JOB_UPSERTED', jobId: id });
  return record;
}

export function updatePrototypeJobStatus(jobId, nextStatus, filledVacancies = null) {
  const state = safeReadState();
  const idx = state.jobs.findIndex((j) => j.id === jobId);
  if (idx < 0) return null;

  const job = state.jobs[idx];
  const updated = {
    ...job,
    status: nextStatus,
    filled_vacancies:
      nextStatus === 'FILLED'
        ? Number(filledVacancies ?? job.vacancies ?? 1)
        : filledVacancies !== null
          ? Number(filledVacancies)
          : job.filled_vacancies,
    published_at: nextStatus === 'PUBLISHED' ? job.published_at || nowIso() : job.published_at,
    updated_at: nowIso(),
  };
  state.jobs[idx] = updated;
  safeWriteState(state, { type: 'JOB_STATUS_UPDATED', jobId, nextStatus });
  return updated;
}

export function getPrototypeSavedJobIds(userId) {
  if (!userId) return [];
  const state = safeReadState();
  return Array.isArray(state.savedJobIdsByUser[userId]) ? state.savedJobIdsByUser[userId] : [];
}

export function togglePrototypeSavedJob(userId, jobId, shouldSave) {
  if (!userId || !jobId) return [];
  const state = safeReadState();
  const current = new Set(state.savedJobIdsByUser[userId] || []);
  if (shouldSave) current.add(jobId);
  else current.delete(jobId);
  state.savedJobIdsByUser[userId] = Array.from(current);
  safeWriteState(state, { type: 'SAVED_JOBS_UPDATED', userId });
  return state.savedJobIdsByUser[userId];
}

export function getPrototypeComparisonJobIds(userId) {
  if (!userId) return [];
  const state = safeReadState();
  const map = state.comparedJobIdsByUser || {};
  return Array.isArray(map[userId]) ? map[userId] : [];
}

export function addPrototypeJobToComparison(userId, jobId, maxJobs = 4) {
  if (!userId || !jobId) return { alreadyAdded: false, ids: [] };
  const state = safeReadState();
  if (!state.comparedJobIdsByUser) state.comparedJobIdsByUser = {};
  const list = Array.isArray(state.comparedJobIdsByUser[userId])
    ? [...state.comparedJobIdsByUser[userId]]
    : [];
  if (list.includes(jobId)) {
    return { alreadyAdded: true, ids: list };
  }
  if (list.length >= maxJobs) {
    throw new Error(
      `You can compare up to ${maxJobs} jobs at once. Remove one before adding another.`
    );
  }
  list.push(jobId);
  state.comparedJobIdsByUser[userId] = list;
  safeWriteState(state, { type: 'COMPARISON_UPDATED', userId });
  return { alreadyAdded: false, ids: list };
}

export function removePrototypeJobFromComparison(userId, jobId) {
  if (!userId || !jobId) return [];
  const state = safeReadState();
  if (!state.comparedJobIdsByUser) return [];
  const prev = Array.isArray(state.comparedJobIdsByUser[userId])
    ? state.comparedJobIdsByUser[userId]
    : [];
  if (!prev.includes(jobId)) return prev;
  state.comparedJobIdsByUser[userId] = prev.filter((id) => id !== jobId);
  safeWriteState(state, { type: 'COMPARISON_UPDATED', userId });
  return state.comparedJobIdsByUser[userId];
}

export function clearPrototypeJobComparisons(userId) {
  if (!userId) return;
  const state = safeReadState();
  if (!state.comparedJobIdsByUser) return;
  if (!state.comparedJobIdsByUser[userId]?.length) return;
  state.comparedJobIdsByUser[userId] = [];
  safeWriteState(state, { type: 'COMPARISON_UPDATED', userId });
}

export function getPrototypeApplicationsForWorker(workerId) {
  if (!workerId) return [];
  const state = safeReadState();
  return state.applications
    .filter((app) => app.worker_id === workerId)
    .map((app) => {
      const job = state.jobs.find((j) => j.id === app.job_id) || app.jobs || null;
      return { ...app, jobs: job };
    })
    .sort((a, b) => new Date(b.applied_at).getTime() - new Date(a.applied_at).getTime());
}

export function getPrototypeApplicationsForRecruiter(recruiterId) {
  if (!recruiterId) return [];
  const state = safeReadState();
  const ownedJobIds = new Set(
    state.jobs.filter((j) => j.recruiter_id === recruiterId).map((j) => j.id)
  );
  return state.applications
    .filter((app) => ownedJobIds.has(app.job_id))
    .map((app) => {
      const job = state.jobs.find((j) => j.id === app.job_id) || app.jobs || null;
      return { ...app, jobs: job };
    })
    .sort((a, b) => new Date(b.applied_at).getTime() - new Date(a.applied_at).getTime());
}

export function submitPrototypeApplication({ workerId, job, coverMessage, resumeName, workerProfileSummary }) {
  const state = safeReadState();
  const duplicate = state.applications.find(
    (app) => app.job_id === job.id && app.worker_id === workerId
  );
  if (duplicate) {
    throw new Error('You have already applied to this job.');
  }
  if (job.recruiter_id === workerId) {
    throw new Error('You cannot apply to your own job listing.');
  }

  const now = nowIso();
  const userRecord = state.users[workerId] || {};
  const record = {
    id: uniqueProtoId('proto-app'),
    job_id: job.id,
    worker_id: workerId,
    applicant_name:
      workerProfileSummary?.full_name ||
      userRecord.basicInfo?.fullName ||
      'WORKSPHERE Applicant',
    applicant_profile: {
      full_name:
        workerProfileSummary?.full_name ||
        userRecord.basicInfo?.fullName ||
        'WORKSPHERE Applicant',
      preferred_city: userRecord.basicInfo?.city || '',
      preferred_country: userRecord.basicInfo?.countryCode || '',
      city: userRecord.basicInfo?.city || '',
      state_region: userRecord.basicInfo?.stateRegion || '',
      country_code: userRecord.basicInfo?.countryCode || '',
      experience_years: userRecord.workerProfilePatch?.experience_years ?? 1,
      availability_status: userRecord.workPreferences?.availability || 'AVAILABLE',
      bio: userRecord.workerProfilePatch?.bio || '',
      skills: (userRecord.skills || []).map((s) => ({ id: s.id || s.name, name: s.name })),
      interests: (userRecord.interests || []).map((i) => ({ id: i.id || i.name, name: i.name })),
    },
    resume_id: null,
    resume_name: resumeName || null,
    cover_message: coverMessage?.trim() || null,
    status: 'APPLIED',
    recruiter_notes: '',
    applied_at: now,
    updated_at: now,
    interviews: [],
    jobs: job,
    is_prototype: true,
  };

  state.applications.unshift(record);
  addPrototypeNotification(state, workerId, {
    notification_type: 'APPLICATION_SUBMITTED',
    title: `Application submitted: ${job.title}`,
    message: `Your prototype application to ${job.recruiter_name || 'the recruiter'} was recorded.`,
  });
  if (job.recruiter_id && job.recruiter_id !== workerId) {
    addPrototypeNotification(state, job.recruiter_id, {
      notification_type: 'APPLICATION_RECEIVED',
      title: `New applicant for ${job.title}`,
      message: `${record.applicant_name} applied to your listing.`,
    });
  }

  safeWriteState(state, { type: 'APPLICATION_CREATED', applicationId: record.id });
  return record;
}

export function updatePrototypeApplicationStatus(applicationId, nextStatus, recruiterNotes = undefined) {
  const state = safeReadState();
  const idx = state.applications.findIndex((app) => app.id === applicationId);
  if (idx < 0) return null;

  const existing = state.applications[idx];
  const updated = {
    ...existing,
    status: nextStatus,
    recruiter_notes:
      recruiterNotes !== undefined ? recruiterNotes : existing.recruiter_notes || '',
    updated_at: nowIso(),
  };
  state.applications[idx] = updated;

  const job = state.jobs.find((j) => j.id === existing.job_id);
  addPrototypeNotification(state, existing.worker_id, {
    notification_type: 'APPLICATION_STATUS',
    title: `Application updated: ${job?.title || 'Job Application'}`,
    message: `Your application status is now ${nextStatus}.`,
  });

  safeWriteState(state, { type: 'APPLICATION_UPDATED', applicationId, nextStatus });
  return updated;
}

export function schedulePrototypeInterview(applicationId, interviewInput) {
  const state = safeReadState();
  const idx = state.applications.findIndex((app) => app.id === applicationId);
  if (idx < 0) return null;

  const existing = state.applications[idx];
  const interview = {
    id: uniqueProtoId('proto-int'),
    application_id: applicationId,
    scheduled_at: interviewInput.scheduledAt,
    interview_mode: interviewInput.interviewMode || 'ONLINE',
    meeting_link: interviewInput.meetingLink || '',
    location: interviewInput.location || '',
    notes: interviewInput.notes || '',
    status: 'SCHEDULED',
    created_at: nowIso(),
  };

  state.applications[idx] = {
    ...existing,
    status: existing.status === 'APPLIED' || existing.status === 'SHORTLISTED' ? 'INTERVIEW' : existing.status,
    updated_at: nowIso(),
    interviews: [interview, ...(existing.interviews || [])],
  };

  const job = state.jobs.find((j) => j.id === existing.job_id);
  addPrototypeNotification(state, existing.worker_id, {
    notification_type: 'INTERVIEW_SCHEDULED',
    title: `Interview scheduled: ${job?.title || 'Job'}`,
    message: `${interview.interview_mode} interview scheduled for ${new Date(interview.scheduled_at).toLocaleString()}.`,
  });

  safeWriteState(state, { type: 'INTERVIEW_SCHEDULED', applicationId });
  return interview;
}

export function getPrototypeApplicationById(applicationId) {
  if (!applicationId) return null;
  const state = safeReadState();
  const app = state.applications.find((a) => a.id === applicationId);
  if (!app) return null;
  const job = state.jobs.find((j) => j.id === app.job_id) || app.jobs || null;
  return { ...app, jobs: job };
}

export function getPrototypeResumes(workerId) {
  if (!workerId) return [];
  const state = safeReadState();
  return Array.isArray(state.resumesByUser?.[workerId]) ? state.resumesByUser[workerId] : [];
}

export function addPrototypeResume(workerId, fileEntry) {
  if (!workerId || !fileEntry) throw new Error('Worker and resume file are required.');
  const state = safeReadState();
  const existing = Array.isArray(state.resumesByUser?.[workerId])
    ? state.resumesByUser[workerId]
    : [];
  const row = {
    id: `proto-resume-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    worker_id: workerId,
    file_name: fileEntry.name,
    storage_path: `${workerId}/${fileEntry.name}`,
    file_type: fileEntry.type || 'application/pdf',
    file_size: fileEntry.size || 0,
    dataUrl: fileEntry.dataUrl || '',
    previewUrl: fileEntry.previewUrl || '',
    created_at: nowIso(),
    is_prototype: true,
  };
  state.resumesByUser[workerId] = [row, ...existing];
  safeWriteState(state, { type: 'RESUME_ADDED', workerId });
  return row;
}

export function deletePrototypeResume(workerId, resumeId) {
  if (!workerId || !resumeId) return;
  const state = safeReadState();
  const existing = Array.isArray(state.resumesByUser?.[workerId])
    ? state.resumesByUser[workerId]
    : [];
  state.resumesByUser[workerId] = existing.filter((r) => r.id !== resumeId);
  safeWriteState(state, { type: 'RESUME_DELETED', workerId });
}

export function updatePrototypeInterview(interviewId, updates = {}) {
  if (!interviewId) return null;
  const state = safeReadState();
  let updatedInterview = null;
  let workerIdToNotify = null;
  let jobTitle = 'Job';

  state.applications = (state.applications || []).map((app) => {
    const ints = Array.isArray(app.interviews) ? app.interviews : [];
    const idx = ints.findIndex((item) => item.id === interviewId);
    if (idx < 0) return app;

    const current = ints[idx];
    const next = {
      ...current,
      ...updates,
      status: String(updates.status || current.status || 'RESCHEDULED').toUpperCase(),
      updated_at: nowIso(),
    };
    updatedInterview = next;
    workerIdToNotify = app.worker_id;
    const job = state.jobs.find((j) => j.id === app.job_id);
    jobTitle = job?.title || app.jobs?.title || 'Job';

    const nextInts = [...ints];
    nextInts[idx] = next;
    return {
      ...app,
      updated_at: nowIso(),
      interviews: nextInts,
    };
  });

  if (updatedInterview && workerIdToNotify) {
    addPrototypeNotification(state, workerIdToNotify, {
      notification_type: 'INTERVIEW_UPDATED',
      title: `Interview ${updatedInterview.status.toLowerCase()}: ${jobTitle}`,
      message:
        updatedInterview.status === 'CANCELLED'
          ? 'The recruiter cancelled the scheduled interview.'
          : `Interview updated to ${new Date(updatedInterview.scheduled_at).toLocaleString()}.`,
    });
    safeWriteState(state, { type: 'INTERVIEW_UPDATED', interviewId });
  }
  return updatedInterview;
}

export function createPrototypeHiringOffer(applicationId, expectedStartDate = null) {
  if (!applicationId) throw new Error('Application ID is required.');
  const state = safeReadState();
  const idx = state.applications.findIndex((app) => app.id === applicationId);
  if (idx < 0) throw new Error('Application not found.');
  const existing = state.applications[idx];
  const job = state.jobs.find((j) => j.id === existing.job_id) || existing.jobs;
  const now = nowIso();
  const empRecord = {
    id: uniqueProtoId('proto-emp'),
    application_id: applicationId,
    job_id: existing.job_id,
    worker_id: existing.worker_id,
    recruiter_id: job?.recruiter_id || '',
    employment_status: 'OFFERED',
    agreed_salary: job?.salary_max || job?.salary_min || null,
    currency_code: job?.currency_code || 'INR',
    payment_frequency: job?.payment_frequency || 'MONTHLY',
    expected_start_date: expectedStartDate || null,
    worker_confirmed: false,
    recruiter_confirmed: true,
    created_at: now,
    updated_at: now,
    is_prototype: true,
  };

  state.applications[idx] = {
    ...existing,
    status: 'ACCEPTED',
    employment_records: [empRecord],
    updated_at: now,
  };

  addPrototypeNotification(state, existing.worker_id, {
    notification_type: 'HIRING_OFFER',
    title: `Hiring offer received: ${job?.title || 'Job Opportunity'}`,
    message: 'A recruiter extended a job offer for your application.',
    related_job_id: existing.job_id,
  });

  safeWriteState(state, { type: 'HIRING_OFFER_CREATED', applicationId });
  return empRecord;
}

export function markPrototypeConversationMessagesRead(conversationId, readerId) {
  if (!conversationId || !readerId) return 0;
  const state = safeReadState();
  const now = nowIso();
  let updatedCount = 0;
  state.messages = (state.messages || []).map((msg) => {
    if (msg.conversation_id === conversationId && msg.sender_id !== readerId && !msg.read_at) {
      updatedCount += 1;
      return { ...msg, read_at: now };
    }
    return msg;
  });
  if (updatedCount > 0) {
    safeWriteState(state, { type: 'MESSAGES_READ', conversationId, readerId });
  }
  return updatedCount;
}

export function getPrototypeEligibleConversationTargets(userId) {
  if (!userId) return [];
  const state = safeReadState();
  const targets = [];

  (state.applications || []).forEach((app) => {
    const job = state.jobs.find((j) => j.id === app.job_id) || app.jobs;
    if (!job) return;
    if (app.worker_id === userId && job.recruiter_id && job.recruiter_id !== userId) {
      targets.push({
        key: `proto-w-${app.job_id}-${job.recruiter_id}`,
        jobId: app.job_id,
        jobTitle: job.title,
        workerId: userId,
        recruiterId: job.recruiter_id,
        roleLabel: `Message Recruiter (${job.recruiter_name || 'Recruiter'})`,
        otherParticipantId: job.recruiter_id,
      });
    } else if (job.recruiter_id === userId && app.worker_id && app.worker_id !== userId) {
      targets.push({
        key: `proto-r-${app.job_id}-${app.worker_id}`,
        jobId: app.job_id,
        jobTitle: job.title,
        workerId: app.worker_id,
        recruiterId: userId,
        roleLabel: `Message Applicant (${app.applicant_name || 'Candidate'})`,
        otherParticipantId: app.worker_id,
      });
    }
  });

  return targets;
}

/* ============================================================================
 * Prototype Conversations & Messages
 * ============================================================================ */

export function getPrototypeConversations(userId) {
  if (!userId) return [];
  const state = safeReadState();
  return state.conversations
    .filter((c) => c.worker_id === userId || c.recruiter_id === userId)
    .map((conv) => {
      const convMsgs = state.messages
        .filter((m) => m.conversation_id === conv.id)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      return {
        ...conv,
        latest_message: convMsgs[0] || null,
      };
    })
    .sort((a, b) => {
      const ta = new Date(a.latest_message?.created_at || a.created_at).getTime();
      const tb = new Date(b.latest_message?.created_at || b.created_at).getTime();
      return tb - ta;
    });
}

export function getPrototypeMessages(conversationId) {
  if (!conversationId) return [];
  const state = safeReadState();
  return state.messages
    .filter((m) => m.conversation_id === conversationId)
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
}

export function sendPrototypeMessage(conversationId, senderId, content) {
  const trimmed = (content || '').trim();
  if (!trimmed) throw new Error('Message cannot be empty.');
  const state = safeReadState();
  const msg = {
    id: `proto-msg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    conversation_id: conversationId,
    sender_id: senderId,
    message_content: trimmed,
    read_at: null,
    created_at: nowIso(),
    is_prototype: true,
  };
  state.messages.push(msg);

  const conv = state.conversations.find((c) => c.id === conversationId);
  const recipientId =
    conv && (conv.worker_id === senderId ? conv.recruiter_id : conv.worker_id);
  if (recipientId) {
    addPrototypeNotification(state, recipientId, {
      notification_type: 'MESSAGE_RECEIVED',
      title: 'New message received',
      message: 'You received a new prototype message in your inbox.',
    });
  }

  safeWriteState(state, { type: 'MESSAGE_SENT', conversationId });
  return msg;
}

export function findOrCreatePrototypeConversation({
  workerId,
  recruiterId,
  jobId = null,
  jobTitle = 'Direct Conversation',
  workerName = '',
  recruiterName = '',
}) {
  const state = safeReadState();
  const existing = state.conversations.find(
    (c) =>
      c.worker_id === workerId &&
      c.recruiter_id === recruiterId &&
      (!jobId || c.job_id === jobId)
  );
  if (existing) return existing;

  const resolvedWorkerName =
    workerName ||
    state.users[workerId]?.basicInfo?.fullName ||
    state.users[workerId]?.profilePatch?.full_name ||
    'Candidate';
  const resolvedRecruiterName =
    recruiterName ||
    state.users[recruiterId]?.recruiterProfilePatch?.business_name ||
    state.users[recruiterId]?.basicInfo?.fullName ||
    'Recruiter';

  const conv = {
    id: uniqueProtoId('proto-conv'),
    job_id: jobId,
    worker_id: workerId,
    recruiter_id: recruiterId,
    worker_name: resolvedWorkerName,
    recruiter_name: resolvedRecruiterName,
    jobs: jobId ? { id: jobId, title: jobTitle, status: 'PUBLISHED' } : null,
    created_at: nowIso(),
    is_prototype: true,
  };
  state.conversations.unshift(conv);
  safeWriteState(state, { type: 'CONVERSATION_CREATED', conversationId: conv.id });
  return conv;
}

/* ============================================================================
 * Prototype Notifications
 * ============================================================================ */

function addPrototypeNotification(state, userId, notif) {
  if (!userId) return;
  const list = state.notificationsByUser[userId] || [];
  list.unshift({
    id: `proto-notif-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    user_id: userId,
    notification_type: notif.notification_type || 'GENERAL',
    title: notif.title || 'Update',
    message: notif.message || '',
    related_job_id: notif.related_job_id || null,
    is_read: false,
    created_at: nowIso(),
    is_prototype: true,
  });
  state.notificationsByUser[userId] = list.slice(0, 40);
}

export function getPrototypeNotifications(userId) {
  if (!userId) return [];
  const state = safeReadState();
  return state.notificationsByUser[userId] || [];
}

export function markPrototypeNotificationRead(userId, notificationId) {
  if (!userId || !notificationId) return;
  const state = safeReadState();
  const list = state.notificationsByUser[userId] || [];
  state.notificationsByUser[userId] = list.map((n) =>
    n.id === notificationId ? { ...n, is_read: true } : n
  );
  safeWriteState(state, { type: 'NOTIFICATION_READ', userId });
}

export function markAllPrototypeNotificationsRead(userId) {
  if (!userId) return;
  const state = safeReadState();
  const list = state.notificationsByUser[userId] || [];
  state.notificationsByUser[userId] = list.map((n) => ({ ...n, is_read: true }));
  safeWriteState(state, { type: 'NOTIFICATIONS_ALL_READ', userId });
}

/* ============================================================================
 * Prototype Combined Recruiter Verification & Admin Review
 * Combines Identity Verification, Company Verification, and Physical Business
 * Verification into ONE application with statuses:
 * Not Submitted, Submitted, Under Review, Approved, Rejected, Changes Requested.
 * ============================================================================ */

export const PROTOTYPE_VERIFICATION_STATUS = {
  NOT_SUBMITTED: 'NOT_SUBMITTED',
  SUBMITTED: 'SUBMITTED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CHANGES_REQUESTED: 'CHANGES_REQUESTED',
};

function defaultCombinedVerificationRecord(userId) {
  return {
    userId,
    status: PROTOTYPE_VERIFICATION_STATUS.NOT_SUBMITTED,
    identity: {
      fullNameAsPerId: '',
      mockAadhaarAck: false,
      mockPanAck: false,
      mockSelfieAck: false,
      files: [],
    },
    company: {
      companyName: '',
      registrationNumber: '',
      officialWebsite: '',
      officialCompanyEmail: '',
      companyAddress: '',
      recruiterAssociation: 'Owner / Founder / Director',
      files: [],
    },
    physical: {
      businessAddress: '',
      city: '',
      stateRegion: '',
      postalCode: '',
      files: [],
    },
    submittedAt: null,
    reviewedAt: null,
    reviewNotes: '',
    history: [],
  };
}

function serializeProtoFiles(files = []) {
  return (files || []).map((f) => ({
    id: f.id,
    name: f.name,
    size: f.size,
    type: f.type,
    dataUrl: f.dataUrl || '',
    uploadedAt: f.uploadedAt || nowIso(),
    is_prototype: true,
  }));
}

/**
 * Prepares a safe local file reference with temporary browser preview URL.
 * Reads small image/PDF files as data URLs (<= 450 KB) so previews even survive reload;
 * uses in-memory Object URL for larger valid files (up to 5 MB) during the session.
 */
export async function buildPrototypeFilePreview(file) {
  if (!file) throw new Error('No file selected.');
  const maxBytes = 5 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error('File exceeds the 5 MB prototype limit.');
  }
  const allowedMimes = [
    'application/pdf',
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
  ];
  if (!allowedMimes.includes((file.type || '').toLowerCase())) {
    throw new Error('Accepted formats: PDF, JPG, PNG, or WEBP.');
  }

  let previewUrl = '';
  let persistedDataUrl = '';
  if (file.size <= 450 * 1024 && typeof FileReader !== 'undefined') {
    persistedDataUrl = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
    previewUrl = persistedDataUrl;
  } else if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    previewUrl = URL.createObjectURL(file);
  }

  const fileId = `proto-file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  if (previewUrl) {
    SESSION_BLOB_URLS.set(fileId, previewUrl);
  }

  return {
    id: fileId,
    name: file.name,
    size: file.size,
    type: file.type,
    dataUrl: persistedDataUrl,
    previewUrl,
    uploadedAt: nowIso(),
    is_prototype: true,
  };
}

export function resolvePrototypeFilePreviewUrl(fileEntry) {
  if (!fileEntry) return '';
  if (fileEntry.dataUrl) return fileEntry.dataUrl;
  if (fileEntry.id && SESSION_BLOB_URLS.has(fileEntry.id)) {
    return SESSION_BLOB_URLS.get(fileEntry.id);
  }
  return fileEntry.previewUrl || '';
}

export function getPrototypeRecruiterVerification(userId) {
  if (!userId) return defaultCombinedVerificationRecord('anonymous');
  const state = safeReadState();
  const base = defaultCombinedVerificationRecord(userId);
  const existing = state.verificationsByUser[userId];
  if (!existing) return base;

  // Migrate smoothly if legacy per-level shape existed in localStorage
  if (existing.levels && !existing.identity) {
    const l1 = existing.levels[1] || {};
    const l2 = existing.levels[2] || {};
    const l3 = existing.levels[3] || {};
    return {
      ...base,
      status: l3.status || l2.status || l1.status || PROTOTYPE_VERIFICATION_STATUS.NOT_SUBMITTED,
      identity: { ...base.identity, ...(l1.form || {}), files: l1.files || [] },
      company: { ...base.company, ...(l2.form || {}), files: l2.files || [] },
      physical: { ...base.physical, ...(l3.form || {}), files: l3.files || [] },
      submittedAt: l3.submittedAt || l2.submittedAt || l1.submittedAt || null,
      reviewedAt: l3.reviewedAt || l2.reviewedAt || l1.reviewedAt || null,
      reviewNotes: l3.reviewNotes || l2.reviewNotes || l1.reviewNotes || '',
      history: existing.history || [],
    };
  }

  return {
    ...base,
    ...existing,
    identity: { ...base.identity, ...(existing.identity || {}) },
    company: { ...base.company, ...(existing.company || {}) },
    physical: { ...base.physical, ...(existing.physical || {}) },
    history: Array.isArray(existing.history) ? existing.history : [],
  };
}

export function submitPrototypeCombinedVerification(userId, { identity, company, physical }) {
  const state = safeReadState();
  const current = getPrototypeRecruiterVerification(userId);
  const now = nowIso();
  const isResubmission =
    current.status === PROTOTYPE_VERIFICATION_STATUS.REJECTED ||
    current.status === PROTOTYPE_VERIFICATION_STATUS.CHANGES_REQUESTED ||
    current.history.length > 0;

  const updated = {
    ...current,
    userId,
    status: PROTOTYPE_VERIFICATION_STATUS.SUBMITTED,
    identity: {
      ...current.identity,
      ...(identity || {}),
      files: serializeProtoFiles(identity?.files || current.identity.files),
    },
    company: {
      ...current.company,
      ...(company || {}),
      files: serializeProtoFiles(company?.files || current.company.files),
    },
    physical: {
      ...current.physical,
      ...(physical || {}),
      files: serializeProtoFiles(physical?.files || current.physical.files),
    },
    submittedAt: now,
    history: [
      ...(current.history || []),
      {
        id: uniqueProtoId('hist'),
        action: isResubmission ? 'RESUBMITTED' : 'SUBMITTED',
        status: PROTOTYPE_VERIFICATION_STATUS.SUBMITTED,
        notes: isResubmission ? 'Recruiter updated and resubmitted combined application.' : 'Recruiter submitted combined verification application.',
        actorId: userId,
        timestamp: now,
      },
    ],
  };

  state.verificationsByUser[userId] = updated;
  if (isPrototypeId(userId) || Boolean(getActiveDemoPersonaKey())) {
    addPrototypeNotification(state, userId, {
      notification_type: 'VERIFICATION_SUBMITTED',
      title: isResubmission ? 'Verification application resubmitted' : 'Verification application submitted',
      message: 'Your combined verification application is queued for Administrator review.',
    });
  }
  safeWriteState(state, { type: 'VERIFICATION_SUBMITTED', userId });
  return updated;
}

export function getAllPrototypeVerifications() {
  const state = safeReadState();
  const results = [];
  Object.entries(state.verificationsByUser).forEach(([userId, rawRecord]) => {
    const entry = getPrototypeRecruiterVerification(userId);
    if (!rawRecord || entry.status === PROTOTYPE_VERIFICATION_STATUS.NOT_SUBMITTED) return;

    const userObj = state.users[userId] || {};
    const recruiterName =
      entry.company?.companyName ||
      userObj.recruiterProfilePatch?.business_name ||
      userObj.basicInfo?.fullName ||
      entry.identity?.fullNameAsPerId ||
      `User ${userId.slice(0, 8)}`;

    results.push({
      id: `proto-verif-${userId}`,
      user_id: userId,
      verification_type: 'COMBINED_RECRUITER_VERIFICATION',
      prototype_status: entry.status,
      verification_status:
        entry.status === PROTOTYPE_VERIFICATION_STATUS.APPROVED
          ? 'VERIFIED'
          : entry.status === PROTOTYPE_VERIFICATION_STATUS.REJECTED
            ? 'REJECTED'
            : 'PENDING',
      recruiter_name: recruiterName,
      identity: entry.identity,
      company: entry.company,
      physical: entry.physical,
      files: [
        ...(entry.identity?.files || []).map((f) => ({ ...f, sectionLabel: 'Identity Verification' })),
        ...(entry.company?.files || []).map((f) => ({ ...f, sectionLabel: 'Company Verification' })),
        ...(entry.physical?.files || []).map((f) => ({ ...f, sectionLabel: 'Physical Business Photo' })),
      ],
      submitted_at: entry.submittedAt,
      reviewed_at: entry.reviewedAt,
      notes: entry.reviewNotes || '',
      history: entry.history || [],
      created_at: entry.submittedAt || nowIso(),
      is_prototype: true,
    });
  });

  return results.sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );
}

export function adminReviewPrototypeVerification({ userId, nextStatus, notes = '', adminId = '' }) {
  const state = safeReadState();
  const current = getPrototypeRecruiterVerification(userId);
  if (current.status === PROTOTYPE_VERIFICATION_STATUS.NOT_SUBMITTED) {
    throw new Error('Verification submission not found.');
  }

  const trimmedNotes = notes.trim();
  if (
    (nextStatus === PROTOTYPE_VERIFICATION_STATUS.REJECTED ||
      nextStatus === PROTOTYPE_VERIFICATION_STATUS.CHANGES_REQUESTED) &&
    !trimmedNotes
  ) {
    throw new Error(
      nextStatus === PROTOTYPE_VERIFICATION_STATUS.REJECTED
        ? 'Please provide a rejection reason.'
        : 'Please specify what corrections or documents are requested.'
    );
  }

  const now = nowIso();
  const updated = {
    ...current,
    status: nextStatus,
    reviewedAt: now,
    reviewNotes: trimmedNotes,
    history: [
      ...(current.history || []),
      {
        id: uniqueProtoId('hist'),
        action: `ADMIN_${nextStatus}`,
        status: nextStatus,
        notes: trimmedNotes || `Application marked ${nextStatus.replace('_', ' ')}`,
        actorId: adminId || 'admin-prototype',
        timestamp: now,
      },
    ],
  };

  state.verificationsByUser[userId] = updated;

  const prevUser = state.users[userId] || {};
  state.users[userId] = {
    ...prevUser,
    recruiterProfilePatch: {
      ...prevUser.recruiterProfilePatch,
      verification_status:
        nextStatus === PROTOTYPE_VERIFICATION_STATUS.APPROVED
          ? 'VERIFIED'
          : nextStatus === PROTOTYPE_VERIFICATION_STATUS.REJECTED
            ? 'REJECTED'
            : 'PENDING',
    },
  };

  state.auditLogs.unshift({
    id: uniqueProtoId('proto-audit'),
    actor_id: adminId || 'admin-prototype',
    target_user_id: userId,
    action: `PROTOTYPE_VERIFICATION_${nextStatus}`,
    details: trimmedNotes || `Combined verification marked ${nextStatus.replace('_', ' ')}`,
    created_at: now,
    is_prototype: true,
  });

  const statusReadable = nextStatus.replace('_', ' ');
  addPrototypeNotification(state, userId, {
    notification_type: 'VERIFICATION_REVIEWED',
    title:
      nextStatus === PROTOTYPE_VERIFICATION_STATUS.APPROVED
        ? 'Recruiter Verified'
        : `Verification update: ${statusReadable}`,
    message:
      trimmedNotes ||
      (nextStatus === PROTOTYPE_VERIFICATION_STATUS.APPROVED
        ? 'Your recruiter verification application was approved.'
        : `Status updated to ${statusReadable}.`),
  });

  safeWriteState(state, { type: 'VERIFICATION_REVIEWED', userId, nextStatus });
  return updated;
}

export function getPrototypeAuditLogs() {
  const state = safeReadState();
  return state.auditLogs || [];
}

/**
 * Resets all prototype demo data (jobs, applications, messages, notifications,
 * saved jobs, local verification drafts) cleanly without modifying real Supabase auth.
 */
export function resetPrototypeDemoData(userId = null, preserveOnboarding = false) {
  const prev = safeReadState();
  const next = createEmptyState();
  if (preserveOnboarding && userId && prev.users[userId]) {
    next.users[userId] = {
      ...prev.users[userId],
      seededStarter: false,
      seededRecruiterStarter: false,
    };
  }
  SESSION_BLOB_URLS.clear();
  safeWriteState(next, { type: 'DEMO_RESET' });
  if (preserveOnboarding && userId) {
    ensurePrototypeUserSeed(userId, next.users[userId]?.basicInfo?.fullName || 'Workspace User');
  }
  return next;
}
