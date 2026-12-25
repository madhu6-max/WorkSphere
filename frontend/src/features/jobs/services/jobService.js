import { mapStructuredAddressToJobColumns } from '../../../shared/utils/locationUtils';
import { evaluateRecruiterVerificationSummary } from '../../verification/utils/recruiterVerification';
import { loadAllCatalogues } from '../../../i18n/catalogueLoader';
import {
  findCanonicalCategoryNamesForQuery,
  findCanonicalSkillNamesForQuery,
} from '../../../shared/utils/referenceLocalization';
import { authenticatedApiFetch } from '../../../config/api';
import {
  getActiveDemoPersona,
  getPrototypeApplicationsForRecruiter,
  getPrototypeJobById,
  getPrototypeJobs,
  getPrototypeRecruiterVerification,
  getPrototypeSavedJobIds,
  isPrototypeId,
  togglePrototypeSavedJob,
  updatePrototypeJobStatus,
  upsertPrototypeJob,
} from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';
import { analyzeJobSafetyBackend } from '../../verification/services/trustSafetyService';
import { mergeCurrencyCatalogues } from '../../../shared/utils/currencyUtils';

export const JOB_EMPLOYMENT_TYPES = [
  'FULL_TIME',
  'PART_TIME',
  'DAILY_WAGE',
  'TEMPORARY',
  'SEASONAL',
  'CONTRACT',
  'FREELANCE',
  'INTERNSHIP',
  'RECURRING',
];

export const JOB_WORK_MODES = ['ONSITE', 'REMOTE', 'HYBRID'];

export const JOB_PAYMENT_FREQUENCIES = [
  'HOURLY',
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'YEARLY',
  'PER_TASK',
];

export const RESUME_REQUIREMENTS = ['NOT_REQUIRED', 'OPTIONAL', 'MANDATORY'];

const JOB_LIST_SELECT = `
  id,
  recruiter_id,
  category_id,
  custom_category,
  title,
  description,
  requirements,
  vacancies,
  filled_vacancies,
  salary_min,
  salary_max,
  currency_code,
  payment_frequency,
  employment_type,
  work_mode,
  country_code,
  state_region,
  city,
  locality,
  postal_code,
  latitude,
  longitude,
  working_hours,
  holidays,
  experience_required,
  resume_requirement,
  urgent,
  accommodation_provided,
  relocation_support,
  work_permit_support,
  start_date,
  end_date,
  status,
  published_at,
  expires_at,
  created_at,
  updated_at,
  job_categories ( id, name ),
  job_skills (
    id,
    skill_id,
    is_required,
    skills ( id, name, category )
  ),
  job_schedules (
    id,
    day_of_week,
    start_time,
    end_time,
    is_holiday,
    notes
  )
`;

function sanitizeOrTerm(value) {
  return value.replace(/[,()%*]/g, ' ').trim();
}

function scoreRelevance(job, term) {
  if (!term) return 0;
  const q = term.toLowerCase();
  const title = (job.title || '').toLowerCase();
  const desc = (job.description || '').toLowerCase();
  const location = [job.locality, job.city, job.state_region, job.country_code]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const skillsText = (job.job_skills || [])
    .map((js) => js.skills?.name || '')
    .join(' ')
    .toLowerCase();

  let score = 0;
  if (title === q) score += 100;
  else if (title.startsWith(q)) score += 60;
  else if (title.includes(q)) score += 40;
  if (skillsText.includes(q)) score += 30;
  if (location.includes(q)) score += 20;
  if (desc.includes(q)) score += 10;
  if (job.urgent) score += 5;
  return score;
}

/**
 * Loads reference catalogues needed for job filtering, display, and creation.
 */
export async function fetchJobCatalogues() {
  const [categoriesRes, skillsRes, countriesRes, currenciesRes] = await Promise.all([
    supabase
      .from('job_categories')
      .select('id, name, description')
      .eq('is_active', true)
      .order('name', { ascending: true }),
    supabase
      .from('skills')
      .select('id, name, category')
      .order('category', { ascending: true })
      .order('name', { ascending: true }),
    supabase
      .from('countries')
      .select('country_code, country_name, default_currency')
      .eq('is_active', true)
      .order('country_name', { ascending: true }),
    supabase
      .from('currencies')
      .select('currency_code, currency_name, symbol, currency_type')
      .eq('is_active', true)
      .eq('currency_type', 'CURRENCY')
      .order('currency_code', { ascending: true }),
  ]);

  if (categoriesRes.error) throw categoriesRes.error;
  if (skillsRes.error) throw skillsRes.error;
  if (countriesRes.error) throw countriesRes.error;
  if (currenciesRes.error) throw currenciesRes.error;

  return {
    categories: categoriesRes.data ?? [],
    skills: skillsRes.data ?? [],
    countries: countriesRes.data ?? [],
    currencies: mergeCurrencyCatalogues(currenciesRes.data ?? []),
  };
}

/**
 * Fetches published jobs with search, multi-criteria filters, sorting, and pagination.
 */
export async function searchPublishedJobs({
  q = '',
  location = '',
  categoryId = '',
  categoryName = '',
  countryCode = '',
  stateRegion = '',
  city = '',
  locality = '',
  postalCode = '',
  employmentType = '',
  workMode = '',
  remoteScope = '',
  salaryMin = '',
  salaryMax = '',
  currencyCode = '',
  disclosedSalaryOnly = false,
  paymentFrequency = '',
  urgentOnly = false,
  datePosted = '',
  experience = '',
  qualification = '',
  shift = '',
  discovery = '',
  excludeRecruiterId = '',
  excludeUnavailable = true,
  sortBy = 'newest',
  page = 1,
  pageSize = 10,
  skipPagination = false,
} = {}) {
  const safeQ = sanitizeOrTerm(q);
  const safeLocation = sanitizeOrTerm(location);

  let skillMatchedJobIds = [];
  let categoryMatchedIds = [];
  if (safeQ) {
    if (/[^\x00-\x7F]/.test(safeQ)) {
      await loadAllCatalogues();
    }
    const canonicalSkillNames = findCanonicalSkillNamesForQuery(safeQ).slice(0, 40);
    const skillQueries = [
      supabase.from('skills').select('id').ilike('name', `%${safeQ}%`).limit(40),
    ];
    if (canonicalSkillNames.length > 0) {
      skillQueries.push(
        supabase.from('skills').select('id').in('name', canonicalSkillNames).limit(40)
      );
    }

    const canonicalCategoryNames = findCanonicalCategoryNamesForQuery(safeQ).slice(0, 20);
    const catQuery =
      canonicalCategoryNames.length > 0
        ? supabase.from('job_categories').select('id').in('name', canonicalCategoryNames).limit(20)
        : supabase.from('job_categories').select('id').ilike('name', `%${safeQ}%`).limit(20);

    const [skillResults, catRes] = await Promise.all([
      Promise.all(skillQueries),
      catQuery,
    ]);

    const skillIdSet = new Set();
    for (const res of skillResults) {
      if (res.error) throw res.error;
      (res.data ?? []).forEach((s) => skillIdSet.add(s.id));
    }

    const skillIds = Array.from(skillIdSet);
    if (skillIds.length > 0) {
      const { data: matchedJobSkills, error: jsErr } = await supabase
        .from('job_skills')
        .select('job_id')
        .in('skill_id', skillIds);
      if (jsErr) throw jsErr;
      skillMatchedJobIds = Array.from(
        new Set((matchedJobSkills ?? []).map((row) => row.job_id))
      );
    }

    if (!catRes.error && Array.isArray(catRes.data)) {
      categoryMatchedIds = catRes.data.map((c) => c.id);
    }
  }

  let resolvedCategoryId = categoryId;
  if (!resolvedCategoryId && categoryName) {
    const { data: matchedCat } = await supabase
      .from('job_categories')
      .select('id')
      .ilike('name', categoryName)
      .limit(1)
      .maybeSingle();
    if (matchedCat?.id) {
      resolvedCategoryId = matchedCat.id;
    }
  }

  let query = supabase
    .from('jobs')
    .select(JOB_LIST_SELECT, { count: 'exact' })
    .eq('status', 'PUBLISHED');

  if (safeQ) {
    const orParts = [
      `title.ilike.%${safeQ}%`,
      `description.ilike.%${safeQ}%`,
      `requirements.ilike.%${safeQ}%`,
      `custom_category.ilike.%${safeQ}%`,
      `city.ilike.%${safeQ}%`,
      `state_region.ilike.%${safeQ}%`,
      `locality.ilike.%${safeQ}%`,
    ];
    if (skillMatchedJobIds.length > 0) {
      orParts.push(`id.in.(${skillMatchedJobIds.join(',')})`);
    }
    if (categoryMatchedIds.length > 0) {
      orParts.push(`category_id.in.(${categoryMatchedIds.join(',')})`);
    }
    query = query.or(orParts.join(','));
  }

  if (safeLocation) {
    query = query.or(
      [
        `city.ilike.%${safeLocation}%`,
        `state_region.ilike.%${safeLocation}%`,
        `locality.ilike.%${safeLocation}%`,
        `postal_code.ilike.%${safeLocation}%`,
        `country_code.ilike.%${safeLocation}%`,
      ].join(',')
    );
  }

  if (resolvedCategoryId) {
    query = query.eq('category_id', resolvedCategoryId);
  } else if (categoryName) {
    query = query.ilike('custom_category', `%${sanitizeOrTerm(categoryName)}%`);
  }

  if (countryCode) query = query.eq('country_code', countryCode);
  if (stateRegion.trim()) query = query.ilike('state_region', `%${stateRegion.trim()}%`);
  if (city.trim()) query = query.ilike('city', `%${city.trim()}%`);
  if (locality.trim()) query = query.ilike('locality', `%${locality.trim()}%`);
  if (postalCode.trim()) query = query.ilike('postal_code', `${sanitizeOrTerm(postalCode)}%`);
  if (employmentType) query = query.eq('employment_type', employmentType);
  if (workMode) query = query.eq('work_mode', workMode);
  if (workMode === 'REMOTE' && remoteScope) {
    if (remoteScope === 'worldwide') {
      // Honest handling: public.jobs has no structured worldwide remote eligibility field.
      // Do not infer worldwide eligibility from free-text descriptions or employer country.
      return { jobs: [], totalCount: 0 };
    } else if (remoteScope === 'country') {
      query = query.not('country_code', 'is', null);
    } else if (remoteScope === 'unspecified') {
      query = query.is('country_code', null);
    }
  }
  if (currencyCode) query = query.eq('currency_code', currencyCode);
  if (disclosedSalaryOnly) {
    query = query.or('salary_min.not.is.null,salary_max.not.is.null');
  }
  if (paymentFrequency) query = query.eq('payment_frequency', paymentFrequency);
  if (urgentOnly) query = query.eq('urgent', true);
  if (datePosted) {
    const msMap = {
      '24h': 24 * 60 * 60 * 1000,
      '7d': 7 * 24 * 60 * 60 * 1000,
      '30d': 30 * 24 * 60 * 60 * 1000,
    };
    const maxAgeMs = msMap[datePosted];
    if (maxAgeMs) {
      const cutoffIso = new Date(Date.now() - maxAgeMs).toISOString();
      query = query.or(
        `published_at.gte.${cutoffIso},and(published_at.is.null,created_at.gte.${cutoffIso})`
      );
    }
  }
  if (experience) {
    const expNorm = experience.trim().toLowerCase();
    if (expNorm === 'fresher') {
      query = query.or(
        [
          'experience_required.ilike.%fresher%',
          'experience_required.ilike.%entry%',
          'experience_required.ilike.%0 year%',
          'experience_required.ilike.%0-1%',
          'experience_required.ilike.%0–1%',
          'experience_required.ilike.%no experience%',
          'experience_required.ilike.%trainee%',
          'title.ilike.%fresher%',
          'title.ilike.%entry level%',
          'title.ilike.%trainee%',
          'requirements.ilike.%fresher%',
          'requirements.ilike.%no experience%',
          'description.ilike.%freshers welcome%',
        ].join(',')
      );
    } else {
      const safeExp = sanitizeOrTerm(experience);
      if (safeExp) {
        query = query.or(
          `experience_required.ilike.%${safeExp}%,requirements.ilike.%${safeExp}%`
        );
      }
    }
  }
  if (qualification) {
    const safeQual = sanitizeOrTerm(qualification);
    if (safeQual) {
      query = query.or(
        `requirements.ilike.%${safeQual}%,description.ilike.%${safeQual}%,title.ilike.%${safeQual}%`
      );
    }
  }
  if (shift) {
    const safeShift = sanitizeOrTerm(shift);
    if (safeShift) {
      query = query.or(
        `working_hours.ilike.%${safeShift}%,description.ilike.%${safeShift}%,title.ilike.%${safeShift}%`
      );
    }
  }
  if (discovery === 'flexible_inclusive') {
    query = query.or(
      [
        'work_mode.in.(REMOTE,HYBRID)',
        'employment_type.in.(PART_TIME,FREELANCE,CONTRACT)',
        'title.ilike.%women%',
        'title.ilike.%returnship%',
        'title.ilike.%flexible%',
        'description.ilike.%women%',
        'description.ilike.%return-to-work%',
        'description.ilike.%return to work%',
        'description.ilike.%career break%',
        'description.ilike.%returnship%',
        'description.ilike.%inclusive%',
        'requirements.ilike.%women%',
        'requirements.ilike.%return-to-work%',
        'requirements.ilike.%flexible%',
      ].join(',')
    );
  }
  if (excludeUnavailable && excludeRecruiterId && !isPrototypeId(excludeRecruiterId)) {
    query = query.neq('recruiter_id', excludeRecruiterId);
  }
  if (excludeUnavailable) {
    const nowIso = new Date().toISOString();
    query = query.or(`expires_at.is.null,expires_at.gt.${nowIso}`);
  }

  if (salaryMin !== '' && Number.isFinite(Number(salaryMin))) {
    // Match jobs whose upper or lower salary meets minimum expectation
    query = query.or(
      `salary_max.gte.${Number(salaryMin)},and(salary_max.is.null,salary_min.gte.${Number(salaryMin)})`
    );
  }
  if (salaryMax !== '' && Number.isFinite(Number(salaryMax))) {
    query = query.or(
      `salary_min.lte.${Number(salaryMax)},and(salary_min.is.null,salary_max.lte.${Number(salaryMax)})`
    );
  }

  if (sortBy === 'urgent_first') {
    query = query
      .order('urgent', { ascending: false })
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false });
  } else if (sortBy === 'salary_high') {
    query = query
      .order('salary_max', { ascending: false, nullsFirst: false })
      .order('salary_min', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false });
  } else if (sortBy === 'salary_low') {
    query = query
      .order('salary_min', { ascending: true, nullsFirst: false })
      .order('salary_max', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false });
  } else {
    query = query
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false });
  }

  if (skipPagination) {
    query = query.limit(100);
  } else {
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    query = query.range(from, to);
  }

  let data = [];
  let count = 0;
  try {
    const res = await query;
    if (res.error) throw res.error;
    data = res.data ?? [];
    count = res.count ?? 0;
  } catch (error) {
    if (!isPrototypeId(excludeRecruiterId)) throw error;
    data = [];
    count = 0;
  }

  const nowDate = new Date();
  let dbJobs = data ?? [];
  if (excludeUnavailable) {
    dbJobs = dbJobs.filter((job) => {
      if (job.status !== 'PUBLISHED') return false;
      if (excludeRecruiterId && job.recruiter_id === excludeRecruiterId) return false;
      if ((job.filled_vacancies ?? 0) >= (job.vacancies ?? 1)) return false;
      if (job.expires_at && new Date(job.expires_at) <= nowDate) return false;
      return true;
    });
  }

  let protoJobs = (isPrototypeId(excludeRecruiterId) ? getPrototypeJobs({ status: 'PUBLISHED' }) : []).filter((job) => {
    if (excludeUnavailable) {
      if (excludeRecruiterId && job.recruiter_id === excludeRecruiterId) return false;
      if ((job.filled_vacancies ?? 0) >= (job.vacancies ?? 1)) return false;
    }
    if (safeQ) {
      const hay = [
        job.title,
        job.description,
        job.requirements,
        job.recruiter_name,
        job.city,
        job.state_region,
        job.locality,
        job.job_categories?.name,
        job.custom_category,
        ...(job.job_skills || []).map((js) => js.skills?.name || ''),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(safeQ.toLowerCase())) return false;
    }
    if (safeLocation) {
      const locHay = [job.city, job.state_region, job.locality, job.country_code]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!locHay.includes(safeLocation.toLowerCase())) return false;
    }
    if (countryCode && job.country_code !== countryCode) return false;
    if (stateRegion.trim() && !(job.state_region || '').toLowerCase().includes(stateRegion.trim().toLowerCase())) return false;
    if (city.trim() && !(job.city || '').toLowerCase().includes(city.trim().toLowerCase())) return false;
    if (locality.trim() && !(job.locality || '').toLowerCase().includes(locality.trim().toLowerCase())) return false;
    if (employmentType && job.employment_type !== employmentType) return false;
    if (workMode && job.work_mode !== workMode) return false;
    if (paymentFrequency && job.payment_frequency !== paymentFrequency) return false;
    if (urgentOnly && !job.urgent) return false;
    if (datePosted) {
      const msMap = {
        '24h': 24 * 60 * 60 * 1000,
        '7d': 7 * 24 * 60 * 60 * 1000,
        '30d': 30 * 24 * 60 * 60 * 1000,
      };
      const maxAgeMs = msMap[datePosted];
      if (maxAgeMs) {
        const cutoff = Date.now() - maxAgeMs;
        const ts = new Date(job.published_at || job.created_at || 0).getTime();
        if (!Number.isFinite(ts) || ts < cutoff) return false;
      }
    }
    if (experience) {
      const expText = [job.experience_required, job.title, job.requirements, job.description]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (experience.trim().toLowerCase() === 'fresher') {
        const isFresherMatch =
          /(fresher|entry[\s-]?level|0\s*year|0[\s–-]1|no experience|trainee)/.test(expText);
        if (!isFresherMatch) return false;
      } else if (!expText.includes(experience.trim().toLowerCase())) {
        return false;
      }
    }
    if (qualification) {
      const qualText = [job.requirements, job.description, job.title]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!qualText.includes(qualification.trim().toLowerCase())) return false;
    }
    if (shift) {
      const shiftText = [job.working_hours, job.description, job.title]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!shiftText.includes(shift.trim().toLowerCase())) return false;
    }
    if (discovery === 'flexible_inclusive') {
      const text = [job.title, job.description, job.requirements]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      const matchesMode = job.work_mode === 'REMOTE' || job.work_mode === 'HYBRID';
      const matchesType =
        job.employment_type === 'PART_TIME' ||
        job.employment_type === 'FREELANCE' ||
        job.employment_type === 'CONTRACT';
      const matchesText =
        /(women|return[\s-]to[\s-]work|career break|returnship|flexible|inclusive)/.test(text);
      if (!matchesMode && !matchesType && !matchesText) return false;
    }
    if (categoryName) {
      const catLabel = (job.job_categories?.name || job.custom_category || '').toLowerCase();
      if (!catLabel.includes(categoryName.toLowerCase())) return false;
    }
    if (salaryMin !== '' && Number.isFinite(Number(salaryMin))) {
      const cap = job.salary_max ?? job.salary_min ?? 0;
      if (cap < Number(salaryMin)) return false;
    }
    if (salaryMax !== '' && Number.isFinite(Number(salaryMax))) {
      const floor = job.salary_min ?? job.salary_max ?? 0;
      if (floor > Number(salaryMax)) return false;
    }
    return true;
  });

  let jobs = page === 1 || skipPagination ? [...dbJobs, ...protoJobs] : dbJobs;

  if (sortBy === 'relevance' && safeQ) {
    jobs = [...jobs].sort((a, b) => scoreRelevance(b, safeQ) - scoreRelevance(a, safeQ));
  } else if (sortBy === 'salary_high') {
    jobs = [...jobs].sort(
      (a, b) => (b.salary_max ?? b.salary_min ?? 0) - (a.salary_max ?? a.salary_min ?? 0)
    );
  } else if (sortBy === 'salary_low') {
    jobs = [...jobs].sort(
      (a, b) => (a.salary_min ?? a.salary_max ?? 0) - (b.salary_min ?? b.salary_max ?? 0)
    );
  } else if (sortBy === 'urgent_first') {
    jobs = [...jobs].sort((a, b) => Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)));
  }

  const combinedTotal =
    (excludeUnavailable
      ? Math.min(count ?? dbJobs.length, dbJobs.length + (skipPagination ? 0 : (page - 1) * pageSize))
      : count ?? 0) + protoJobs.length;

  return {
    jobs,
    totalCount: combinedTotal,
  };
}

/**
 * Fetches active, non-expired, unfilled urgent jobs for the Urgent Jobs discovery
 * section, excluding self-owned listings.
 */
export async function fetchUrgentOpenJobs({ excludeRecruiterId = '', limit = 4 } = {}) {
  const nowIso = new Date().toISOString();
  let query = supabase
    .from('jobs')
    .select(JOB_LIST_SELECT)
    .eq('status', 'PUBLISHED')
    .eq('urgent', true)
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
    .order('start_date', { ascending: true, nullsFirst: false })
    .order('published_at', { ascending: false, nullsFirst: false })
    .limit(Math.max(limit * 3, 12));

  if (excludeRecruiterId && !isPrototypeId(excludeRecruiterId)) {
    query = query.neq('recruiter_id', excludeRecruiterId);
  }

  let dbUrgent = [];
  try {
    const { data, error } = await query;
    if (!error) dbUrgent = data ?? [];
  } catch {
    dbUrgent = [];
  }

  const nowDate = new Date();
  const protoUrgent = (isPrototypeId(excludeRecruiterId) ? getPrototypeJobs({ status: 'PUBLISHED' }) : []).filter(
    (job) =>
      job.urgent &&
      (!excludeRecruiterId || job.recruiter_id !== excludeRecruiterId) &&
      (job.filled_vacancies ?? 0) < (job.vacancies ?? 1)
  );

  return [...protoUrgent, ...dbUrgent]
    .filter(
      (job) =>
        job.status === 'PUBLISHED' &&
        (!excludeRecruiterId || job.recruiter_id !== excludeRecruiterId) &&
        (job.filled_vacancies ?? 0) < (job.vacancies ?? 1) &&
        (!job.expires_at || new Date(job.expires_at) > nowDate)
    )
    .slice(0, limit);
}

/**
 * Fetches full details for a single accessible job, including schedules and saved status.
 * Note: recruiter_profiles RLS restricts SELECT to the owner, so recruiterInfo is only
 * returned when currentUserId matches job.recruiter_id.
 */
export async function fetchJobDetail(jobId, currentUserId) {
  if (String(jobId).startsWith('proto-')) {
    if (!isPrototypeId(currentUserId)) return null;
    const protoJob = getPrototypeJobById(jobId);
    if (!protoJob) return null;
    const savedIds = getPrototypeSavedJobIds(currentUserId);
    const protoVerif = getPrototypeRecruiterVerification(protoJob.recruiter_id);
    return {
      job: protoJob,
      schedules: protoJob.job_schedules || [],
      isSaved: savedIds.includes(jobId),
      recruiterInfo: {
        business_name: protoJob.recruiter_name || 'Prototype Recruiter',
        recruiter_type: 'BUSINESS',
        country_code: protoJob.country_code || 'IN',
        city: protoJob.city || '',
        verification_status:
          protoVerif?.status === 'APPROVED'
            ? 'VERIFIED'
            : protoVerif?.status === 'REJECTED'
              ? 'REJECTED'
              : 'PENDING',
      },
    };
  }

  const { data: job, error: jobErr } = await supabase
    .from('jobs')
    .select(JOB_LIST_SELECT)
    .eq('id', jobId)
    .maybeSingle();

  if (jobErr) throw jobErr;
  if (!job) return null;

  const [schedulesRes, savedRes, publicRecruiterRes] = await Promise.all([
    supabase
      .from('job_schedules')
      .select('id, day_of_week, start_time, end_time, is_holiday, notes')
      .eq('job_id', jobId)
      .order('day_of_week', { ascending: true }),
    currentUserId
      ? supabase
          .from('saved_jobs')
          .select('id')
          .eq('worker_id', currentUserId)
          .eq('job_id', jobId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .rpc('get_public_job_recruiter_summary', { p_job_id: jobId })
      .then((res) => res)
      .catch(() => ({ data: null, error: { code: 'RPC_MISSING' } })),
  ]);

  if (schedulesRes.error) throw schedulesRes.error;
  if (savedRes.error) throw savedRes.error;

  let recruiterInfo = publicRecruiterRes?.data || null;
  if (!recruiterInfo && currentUserId && currentUserId === job.recruiter_id) {
    const { data: ownRp } = await supabase
      .from('recruiter_profiles')
      .select('recruiter_type, business_name, description, country_code, city, website, verification_status')
      .eq('user_id', job.recruiter_id)
      .maybeSingle();
    recruiterInfo = ownRp ?? null;
  }

  return {
    job,
    schedules: schedulesRes.data ?? [],
    isSaved: Boolean(savedRes.data?.id),
    recruiterInfo,
  };
}

/**
 * Fetches saved job IDs for the authenticated worker.
 */
export async function fetchSavedJobIds(workerId) {
  if (!workerId) return [];
  const protoIds = isPrototypeId(workerId) ? getPrototypeSavedJobIds(workerId) : [];
  if (isPrototypeId(workerId)) return protoIds;
  try {
    const { data, error } = await supabase
      .from('saved_jobs')
      .select('job_id')
      .eq('worker_id', workerId);
    if (error) throw error;
    return Array.from(new Set([...(data ?? []).map((row) => row.job_id), ...protoIds]));
  } catch {
    return protoIds;
  }
}

/**
 * Fetches full saved job records for /saved-jobs.
 */
export async function fetchSavedJobs(workerId) {
  const protoIds = isPrototypeId(workerId) ? getPrototypeSavedJobIds(workerId) : [];
  const protoRows = protoIds
    .map((jid) => getPrototypeJobById(jid))
    .filter(Boolean)
    .map((job) => ({
      id: `proto-saved-${job.id}`,
      saved_at: job.updated_at || job.created_at,
      job_id: job.id,
      jobs: job,
    }));

  let dbRows = [];
  if (isPrototypeId(workerId)) {
    return protoRows;
  }
  try {
    const { data, error } = await supabase
      .from('saved_jobs')
      .select(
        `
        id,
        saved_at,
        job_id,
        jobs (
          ${JOB_LIST_SELECT}
        )
      `
      )
      .eq('worker_id', workerId)
      .order('saved_at', { ascending: false });

    if (!error) {
      dbRows = (data ?? []).filter((row) => Boolean(row.jobs));
    }
  } catch {
    // Graceful prototype fallback
  }

  return [...protoRows, ...dbRows];
}

/**
 * Saves a job for the authenticated worker without creating duplicates.
 */
export async function saveJob(workerId, jobId) {
  if (isPrototypeId(workerId) !== isPrototypeId(jobId)) throw new Error('Real and demo saved jobs cannot be mixed.');
  if (String(jobId).startsWith('proto-')) {
    togglePrototypeSavedJob(workerId, jobId, true);
    return;
  }
  const { error } = await supabase
    .from('saved_jobs')
    .upsert(
      { worker_id: workerId, job_id: jobId },
      { onConflict: 'worker_id,job_id', ignoreDuplicates: true }
    );
  if (error) throw error;
}

/**
 * Removes a saved job for the authenticated worker.
 */
export async function unsaveJob(workerId, jobId) {
  if (isPrototypeId(workerId) !== isPrototypeId(jobId)) throw new Error('Real and demo saved jobs cannot be mixed.');
  if (String(jobId).startsWith('proto-')) {
    togglePrototypeSavedJob(workerId, jobId, false);
    return;
  }
  const { error } = await supabase
    .from('saved_jobs')
    .delete()
    .eq('worker_id', workerId)
    .eq('job_id', jobId);
  if (error) throw error;
}

/**
 * Fetches all jobs owned by the authenticated recruiter along with application counts.
 */
export async function fetchRecruiterJobs(recruiterId) {
  const prototypeModeEnabled = isPrototypeId(recruiterId);
  const protoJobs = prototypeModeEnabled ? getPrototypeJobs({ recruiterId }) : [];
  const protoApps = prototypeModeEnabled ? getPrototypeApplicationsForRecruiter(recruiterId) : [];
  const protoCounts = {};
  protoApps.forEach((app) => {
    protoCounts[app.job_id] = (protoCounts[app.job_id] || 0) + 1;
  });

  let dbRows = [];
  const applicationCounts = {};

  if (!isPrototypeId(recruiterId)) {
    try {
      const { data: jobs, error: jobsErr } = await supabase
        .from('jobs')
        .select(JOB_LIST_SELECT)
        .eq('recruiter_id', recruiterId)
        .order('created_at', { ascending: false });

      if (!jobsErr && Array.isArray(jobs)) {
        dbRows = jobs;
        const jobIds = dbRows
          .map((j) => j.id)
          .filter((id) => Boolean(id) && !isPrototypeId(id));
        if (jobIds.length > 0) {
          const { data: apps } = await supabase
            .from('applications')
            .select('job_id')
            .in('job_id', jobIds);
          (apps ?? []).forEach((app) => {
            applicationCounts[app.job_id] = (applicationCounts[app.job_id] || 0) + 1;
          });
        }
      }
    } catch {
      // Graceful prototype fallback
    }
  }

  return [
    ...protoJobs.map((job) => ({
      ...job,
      application_count: protoCounts[job.id] || 0,
    })),
    ...dbRows.map((job) => ({
      ...job,
      application_count: applicationCounts[job.id] || 0,
    })),
  ];
}

function buildJobWritePayload(formValues) {
  const salaryMin =
    formValues.salary_min === '' || formValues.salary_min === null
      ? null
      : Number(formValues.salary_min);
  const salaryMax =
    formValues.salary_max === '' || formValues.salary_max === null
      ? null
      : Number(formValues.salary_max);

  const mappedLocation = mapStructuredAddressToJobColumns({
    country_code: formValues.country_code,
    state_region: formValues.state_region,
    district: formValues.district,
    city: formValues.city,
    locality: formValues.locality,
    postal_code: formValues.postal_code,
    latitude: formValues.latitude,
    longitude: formValues.longitude,
  });

  return {
    category_id:
      formValues.category_id && !isPrototypeId(formValues.category_id)
        ? formValues.category_id
        : null,
    custom_category: formValues.custom_category?.trim() || null,
    title: formValues.title.trim(),
    description: formValues.description.trim(),
    requirements: formValues.requirements?.trim() || null,
    vacancies: Number(formValues.vacancies) || 1,
    salary_min: salaryMin,
    salary_max: salaryMax,
    currency_code: formValues.currency_code || null,
    payment_frequency: formValues.payment_frequency || null,
    employment_type: formValues.employment_type || null,
    work_mode: formValues.work_mode || null,
    ...mappedLocation,
    working_hours: formValues.working_hours?.trim() || null,
    holidays: formValues.holidays?.trim() || null,
    experience_required: formValues.experience_required?.trim() || null,
    resume_requirement: formValues.resume_requirement || 'OPTIONAL',
    urgent: Boolean(formValues.urgent),
    accommodation_provided: Boolean(formValues.accommodation_provided),
    relocation_support: Boolean(formValues.relocation_support),
    work_permit_support: Boolean(formValues.work_permit_support),
    start_date: formValues.start_date || null,
    end_date: formValues.end_date || null,
    expires_at: formValues.expires_at
      ? new Date(`${formValues.expires_at}T23:59:59`).toISOString()
      : null,
  };
}

/**
 * Fail-closed verification check: blocks unverified, pending, rejected, or expired
 * recruiters from creating or publishing jobs.
 */
export async function assertRecruiterVerifiedForJobAction(userId) {
  if (!userId) {
    throw new Error('Authentication required.');
  }

  const [rpRes, vrRes] = await Promise.all([
    supabase
      .from('recruiter_profiles')
      .select('verification_status')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('verification_records')
      .select('id, verification_type, verification_status, expires_at, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
  ]);

  if (rpRes.error) throw rpRes.error;
  if (vrRes.error) throw vrRes.error;

  const summary = evaluateRecruiterVerificationSummary(vrRes.data ?? []);
  if (rpRes.data?.verification_status !== 'VERIFIED' || !summary.isFullyVerified) {
    throw new Error(
      'All three recruiter verification levels (Identity, Company, and Physical Business) must be approved and unexpired before creating or publishing jobs.'
    );
  }
  return summary;
}

/**
 * Creates a new job posting (DRAFT or PUBLISHED) for the authenticated user
 * through the verification-enforced Express backend (falling back only after
 * strict fail-closed verification check when backend is offline).
 */
export async function createRecruiterJob({
  formValues,
  skillItems,
  scheduleItems = [],
  status,
}) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required to create a job.');
  }

  const builtPayload = buildJobWritePayload(formValues);
  const shouldPublish = status === 'PUBLISHED';

  try {
    const res = await authenticatedApiFetch('/api/recruiter/jobs', {
      method: 'POST',
      body: {
        formValues: builtPayload,
        skillItems,
        scheduleItems,
        status: shouldPublish ? 'PUBLISHED' : 'DRAFT',
      },
    });
    if (res?.data?.id) {
      return res.data;
    }
  } catch (err) {
    throw err;
  }
  throw new Error('Backend returned no job record. Refresh before retrying.');
}

/**
 * Updates permitted fields of an existing job owned by the authenticated recruiter,
 * syncing job_skills and job_schedules via delete + insert under RLS before
 * finalizing any initial publish transition.
 */
export async function updateRecruiterJob({
  jobId,
  formValues,
  skillItems,
  scheduleItems = null,
  nextStatus,
  existingPublishedAt,
}) {
  const activePersona = getActiveDemoPersona();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  const effectiveUserId = user?.id || (isPrototypeId(activePersona?.userId) ? activePersona.userId : null);
  if (!effectiveUserId && (authErr || !user)) {
    throw new Error('Authentication required to update a job.');
  }

  if (String(jobId).startsWith('proto-')) {
    if (!isPrototypeId(effectiveUserId)) throw new Error('Demo-only job.');
    const existingProtoJob = getPrototypeJobById(jobId);
    if (existingProtoJob?.recruiter_id !== effectiveUserId) throw new Error('Not your job.');
    upsertPrototypeJob(existingProtoJob?.recruiter_id || effectiveUserId, {
      id: jobId,
      title: formValues.title,
      description: formValues.description,
      requirements: formValues.requirements,
      categoryId: formValues.category_id,
      categoryName: formValues.custom_category,
      employmentType: formValues.employment_type,
      workMode: formValues.work_mode,
      countryCode: formValues.country_code,
      stateRegion: formValues.state_region,
      city: formValues.city,
      locality: formValues.locality,
      salaryMin: formValues.salary_min,
      salaryMax: formValues.salary_max,
      currencyCode: formValues.currency_code,
      paymentFrequency: formValues.payment_frequency,
      vacancies: formValues.vacancies,
      workingHours: formValues.working_hours,
      experienceRequired: formValues.experience_required,
      resumeRequirement: formValues.resume_requirement,
      urgent: formValues.urgent,
      status: nextStatus || 'DRAFT',
    });
    return;
  }

  const builtPayload = buildJobWritePayload(formValues);
  try {
    const res = await authenticatedApiFetch(`/api/recruiter/jobs/${jobId}`, {
      method: 'PATCH',
      body: {
        formValues: builtPayload,
        skillItems,
        scheduleItems,
        nextStatus,
      },
    });
    if (res?.success) {
      return;
    }
  } catch (err) {
    throw err;
  }
  throw new Error('Backend returned no job record. Refresh before retrying.');
}

/**
 * Updates only the status of a recruiter-owned job (DRAFT, PUBLISHED, PAUSED, CLOSED).
 */
export async function updateRecruiterJobStatus({
  jobId,
  nextStatus,
  existingPublishedAt,
}) {
  if (!['DRAFT', 'PUBLISHED', 'PAUSED', 'FILLED', 'CLOSED'].includes(nextStatus)) {
    throw new Error('Invalid status transition.');
  }

  if (String(jobId).startsWith('proto-')) {
    updatePrototypeJobStatus(jobId, nextStatus);
    return;
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  try {
    const res = await authenticatedApiFetch(`/api/recruiter/jobs/${jobId}/status`, {
      method: 'PATCH',
      body: { status: nextStatus },
    });
    if (res?.success) {
      return;
    }
  } catch (err) {
    throw err;
  }
  throw new Error('Backend returned no job record. Refresh before retrying.');
}

/**
 * Explicitly saves or publishes a job listing in frontend Prototype Mode.
 */
export async function savePrototypeRecruiterJob({
  recruiterId,
  recruiterName = '',
  formValues,
  skillNames = [],
  categoryName = '',
  status = 'PUBLISHED',
}) {
  if (!isPrototypeId(recruiterId)) throw new Error('Demo-only job operation.');
  return upsertPrototypeJob(
    recruiterId,
    {
      id: formValues.id || null,
      title: formValues.title,
      description: formValues.description,
      requirements: formValues.requirements,
      categoryId: formValues.category_id,
      categoryName: categoryName || formValues.custom_category,
      employmentType: formValues.employment_type,
      workMode: formValues.work_mode,
      countryCode: formValues.country_code,
      stateRegion: formValues.state_region,
      city: formValues.city,
      locality: formValues.locality,
      salaryMin: formValues.salary_min,
      salaryMax: formValues.salary_max,
      currencyCode: formValues.currency_code,
      paymentFrequency: formValues.payment_frequency,
      vacancies: formValues.vacancies,
      workingHours: formValues.working_hours,
      experienceRequired: formValues.experience_required,
      resumeRequirement: formValues.resume_requirement,
      urgent: formValues.urgent,
      skills: skillNames,
      status,
    },
    { isDraft: status === 'DRAFT', recruiterName }
  );
}
