import {
  classifyRecommendationTier,
  computeJobMatch,
  isJobEligibleForRecommendation,
} from '../utils/jobMatching';
import {
  getPrototypeApplicationsForWorker,
  getPrototypeJobs,
  getPrototypeUserAccount,
  isPrototypeId,
} from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';

const RECOMMENDED_JOB_SELECT = `
  id,
  recruiter_id,
  category_id,
  custom_category,
  title,
  description,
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
  urgent,
  relocation_support,
  start_date,
  end_date,
  working_hours,
  status,
  published_at,
  expires_at,
  created_at,
  job_categories ( id, name ),
  job_skills (
    id,
    skill_id,
    is_required,
    skills ( id, name )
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

/**
 * Loads the authenticated worker's matching context from existing tables:
 * profiles, worker_profiles, worker_availability, user_skills, and countries.
 */
export async function fetchWorkerMatchingContext(userId) {
  if (!userId) return null;

  if (isPrototypeId(userId)) {
    const protoUser = getPrototypeUserAccount(userId);
    const protoApps = getPrototypeApplicationsForWorker(userId);
    const appliedJobStatusMap = {};
    protoApps.forEach((app) => {
      if (app.job_id) appliedJobStatusMap[app.job_id] = app.status;
    });
    const [{ data: countriesData }, { data: currenciesData }] = await Promise.all([
      supabase
        .from('countries')
        .select('country_code, country_name, default_currency')
        .eq('is_active', true),
      supabase
        .from('currencies')
        .select('currency_code, symbol')
        .eq('is_active', true),
    ]).catch(() => [{ data: [] }, { data: [] }]);

    const currencyMap = {};
    (Array.isArray(currenciesData) ? currenciesData : []).forEach((c) => {
      currencyMap[c.currency_code] = c;
    });
    const workerCountry =
      protoUser?.workerProfilePatch?.preferred_country || protoUser?.basicInfo?.countryCode || 'IN';
    const matchedCountry = (Array.isArray(countriesData) ? countriesData : []).find(
      (c) => c.country_code === workerCountry
    );

    return {
      userId,
      profile: protoUser?.profilePatch || null,
      workerProfile: protoUser?.workerProfilePatch || null,
      availability: protoUser?.workPreferences?.availability
        ? { availability_status: protoUser.workPreferences.availability }
        : null,
      workerSkillIds: new Set((protoUser?.skills || []).map((s) => s.id || s.name)),
      workerSkillNames: new Set(
        (protoUser?.skills || []).map((s) => (s.name || '').trim().toLowerCase()).filter(Boolean)
      ),
      workerSkillList: protoUser?.skills || [],
      workerInterests: protoUser?.interests || [],
      appliedJobIds: new Set(Object.keys(appliedJobStatusMap)),
      appliedJobStatusMap,
      workerCurrency:
        protoUser?.workPreferences?.expectedPayCurrency ||
        matchedCountry?.default_currency ||
        'INR',
      targetMinSalary: protoUser?.workPreferences?.expectedPayMin || '',
      targetCurrency: protoUser?.workPreferences?.expectedPayCurrency || '',
      preferredWorkMode: protoUser?.workPreferences?.workMode || '',
      currencyMap,
    };
  }

  const [
    profileRes,
    workerRes,
    availRes,
    skillsRes,
    interestsRes,
    appsRes,
    countriesRes,
    currenciesRes,
  ] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, full_name, phone, country_code, preferred_language')
      .eq('id', userId)
      .maybeSingle(),
    supabase
      .from('worker_profiles')
      .select(
        'user_id, experience_years, preferred_job_types, preferred_country, preferred_city, willing_to_relocate, availability_status'
      )
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('worker_availability')
      .select('id, availability_status, available_from, available_until, preferred_days, preferred_hours')
      .eq('worker_id', userId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('user_skills')
      .select('skill_id, skill_level, years_experience, skills ( id, name, category )')
      .eq('user_id', userId),
    supabase
      .from('user_interests')
      .select('interest_id, interests ( id, name, category )')
      .eq('user_id', userId),
    supabase
      .from('applications')
      .select('job_id, status')
      .eq('worker_id', userId),
    supabase
      .from('countries')
      .select('country_code, country_name, default_currency')
      .eq('is_active', true),
    supabase
      .from('currencies')
      .select('currency_code, symbol')
      .eq('is_active', true),
  ]);

  if (profileRes.error) throw profileRes.error;
  if (workerRes.error) throw workerRes.error;
  if (availRes.error) throw availRes.error;
  if (skillsRes.error) throw skillsRes.error;
  if (interestsRes.error) throw interestsRes.error;
  if (appsRes.error) throw appsRes.error;
  if (countriesRes.error) throw countriesRes.error;
  if (currenciesRes.error) throw currenciesRes.error;

  const profile = profileRes.data ?? null;
  const workerProfile = workerRes.data ?? null;
  const workerCountry =
    workerProfile?.preferred_country || profile?.country_code || '';

  const matchedCountry = (countriesRes.data ?? []).find(
    (c) => c.country_code === workerCountry
  );
  const currencyMap = {};
  (currenciesRes.data ?? []).forEach((c) => {
    currencyMap[c.currency_code] = c;
  });

  const workerSkillList = (skillsRes.data ?? []).map((row) => ({
    id: row.skill_id,
    name: row.skills?.name || '',
    category: row.skills?.category || '',
    skill_level: row.skill_level || 'INTERMEDIATE',
    years_experience: row.years_experience ?? 0,
  }));

  const workerInterests = (interestsRes.data ?? []).map((row) => ({
    id: row.interest_id,
    name: row.interests?.name || '',
    category: row.interests?.category || '',
  }));

  const appliedJobStatusMap = {};
  (appsRes.data ?? []).forEach((app) => {
    if (app.job_id) appliedJobStatusMap[app.job_id] = app.status;
  });

  return {
    userId,
    profile,
    workerProfile,
    availability: availRes.data ?? null,
    workerSkillIds: new Set((skillsRes.data ?? []).map((s) => s.skill_id)),
    workerSkillNames: new Set(
      workerSkillList.map((s) => (s.name || '').trim().toLowerCase()).filter(Boolean)
    ),
    workerSkillList,
    workerInterests,
    appliedJobIds: new Set(Object.keys(appliedJobStatusMap)),
    appliedJobStatusMap,
    workerCurrency: matchedCountry?.default_currency || '',
    preferredWorkMode: '',
    currencyMap,
  };
}

/**
 * Fetches eligible published jobs and scores them for the Worker Dashboard
 * recommendations panel.
 */
export async function fetchWorkerRecommendations(
  userId,
  limit = 6,
  { includeApplied = false } = {}
) {
  const context = await fetchWorkerMatchingContext(userId);
  const nowIso = new Date().toISOString();

  let jobs = [];
  if (isPrototypeId(userId)) {
    let dbJobs = [];
    try {
      const { data } = await supabase
        .from('jobs')
        .select(RECOMMENDED_JOB_SELECT)
        .eq('status', 'PUBLISHED')
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .order('published_at', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(40);
      dbJobs = data ?? [];
    } catch {
      dbJobs = [];
    }
    jobs = [...getPrototypeJobs({ status: 'PUBLISHED' }), ...dbJobs];
  } else {
    const { data, error } = await supabase
      .from('jobs')
      .select(RECOMMENDED_JOB_SELECT)
      .eq('status', 'PUBLISHED')
      .neq('recruiter_id', userId)
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(60);

    if (error) throw error;
    jobs = [...(data ?? []), ...getPrototypeJobs({ status: 'PUBLISHED' })];
  }

  const nowDate = new Date();
  const eligible = (jobs ?? []).filter((job) => {
    if (!isJobEligibleForRecommendation(job, userId, nowDate)) return false;
    if (!includeApplied && context?.appliedJobIds?.has(job.id)) return false;
    return true;
  });

  const scored = eligible
    .map((job) => {
      const match = computeJobMatch(job, context);
      return {
        job: {
          ...job,
          is_prototype: Boolean(job.is_prototype || isPrototypeId(job.id)),
        },
        match,
        tier: classifyRecommendationTier(match),
        existingApplicationStatus: context?.appliedJobStatusMap?.[job.id] || null,
      };
    })
    .sort((a, b) => {
      if (b.match.totalScore !== a.match.totalScore) {
        return b.match.totalScore - a.match.totalScore;
      }
      if ((b.match.factors?.S?.score || 0) !== (a.match.factors?.S?.score || 0)) {
        return (b.match.factors?.S?.score || 0) - (a.match.factors?.S?.score || 0);
      }
      if ((b.match.matchedInterests?.length || 0) !== (a.match.matchedInterests?.length || 0)) {
        return (b.match.matchedInterests?.length || 0) - (a.match.matchedInterests?.length || 0);
      }
      if (Boolean(b.job.urgent) !== Boolean(a.job.urgent)) {
        return b.job.urgent ? 1 : -1;
      }
      return (
        new Date(b.job.published_at || b.job.created_at).getTime() -
        new Date(a.job.published_at || a.job.created_at).getTime()
      );
    });

  const bestMatches = scored.filter((item) => item.tier === 'BEST').slice(0, limit);
  const otherOpportunities = scored.filter((item) => item.tier === 'OTHER').slice(0, limit);

  return {
    context,
    recommendations: scored.slice(0, limit),
    bestMatches,
    otherOpportunities,
    allScored: scored,
    totalEvaluated: eligible.length,
  };
}
