import {
  calculateRatePercent,
  countByField,
  filterRowsByDateRange,
  groupSalariesByCurrency,
  buildMultiSeriesTimeline,
} from '../utils/analyticsUtils';
import { MATCH_WEIGHTS } from '../../jobs/utils/jobMatching';
import { formatEnumLabel } from '../../../shared/utils/formatters';
import { authenticatedApiFetch } from '../../../config/api';
import {
  ADMIN_RESOLVABLE_DISPUTE_STATUSES,
  APPEAL_STATUSES,
  DUPLICATE_REVIEW_STATUSES,
  JOB_STATUSES,
  REPORT_STATUSES,
  RISK_REVIEW_STATUSES,
  VERIFICATION_STATUSES,
  verifyAdminSession,
} from '../../admin/services/adminService';
import { fetchWorkerRecommendations } from '../../jobs/services/matchingService';
import { computeWorkerCompletionFromDb } from '../../profile-settings/services/profileService';
import {
  getPrototypeApplicationsForRecruiter,
  getPrototypeApplicationsForWorker,
  getPrototypeJobs,
  getPrototypeSavedJobIds,
  getPrototypeUserAccount,
  isPrototypeId,
} from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';

export const APPLICATION_STATUS_ORDER = [
  'APPLIED',
  'SHORTLISTED',
  'INTERVIEW',
  'ACCEPTED',
  'JOINED',
  'COMPLETED',
  'REJECTED',
  'WITHDRAWN',
];

export const EMPLOYMENT_STATUS_ORDER = [
  'OFFERED',
  'CONFIRMED',
  'JOINED',
  'COMPLETED',
  'CANCELLED',
];

export const INTERVIEW_STATUS_ORDER = [
  'SCHEDULED',
  'RESCHEDULED',
  'COMPLETED',
  'CANCELLED',
];

const FACTOR_FACTOR_KEYS = [
  { key: 'skills', factorKey: 'S', weight: MATCH_WEIGHTS.skills },
  { key: 'interests', factorKey: 'I', weight: MATCH_WEIGHTS.interests },
  { key: 'location', factorKey: 'L', weight: MATCH_WEIGHTS.location },
  { key: 'employmentType', factorKey: 'T', weight: MATCH_WEIGHTS.employmentType },
  { key: 'availability', factorKey: 'A', weight: MATCH_WEIGHTS.availability },
  { key: 'pay', factorKey: 'P', weight: MATCH_WEIGHTS.pay },
];

function isMissingFactorState(factor) {
  if (!factor) return true;
  if (factor.isMissingData || factor.isNeutral) return true;
  return (
    factor.status === 'UNSPECIFIED' ||
    factor.status === 'MISSING_PREFERENCE' ||
    factor.status === 'NEUTRAL_MISSING'
  );
}

/**
 * Aggregates scored recommendations into consistent weighted match averages,
 * skill gaps, and honest missing-data indicators using computeJobMatch factor keys (S, L, P, T, A).
 */
export function buildWorkerMatchInsights(recommendations = [], totalEvaluatedJobs = 0, workerSkills = []) {
  const count = recommendations.length;
  const avgMatchScore =
    count > 0
      ? Math.round(
          recommendations.reduce((sum, item) => sum + (item.match?.totalScore || 0), 0) / count
        )
      : null;
  const strongMatchesCount = recommendations.filter((r) => (r.match?.totalScore || 0) >= 70).length;

  const missingSkillFrequency = new Map();
  const matchedSkillFrequency = new Map();
  recommendations.forEach((item) => {
    const skillFactor = item.match?.factors?.S;
    (skillFactor?.missingSkills || []).forEach((s) => {
      missingSkillFrequency.set(s.name, (missingSkillFrequency.get(s.name) || 0) + 1);
    });
    (skillFactor?.matchedSkills || []).forEach((s) => {
      matchedSkillFrequency.set(s.name, (matchedSkillFrequency.get(s.name) || 0) + 1);
    });
  });

  let factorAverages = null;
  if (count > 0) {
    factorAverages = {};
    FACTOR_FACTOR_KEYS.forEach(({ key, factorKey, weight }) => {
      let rawSum = 0;
      let evaluatedSum = 0;
      let evaluatedCount = 0;
      let neutralCount = 0;

      recommendations.forEach((rec) => {
        const factor = rec.match?.factors?.[factorKey];
        const rawScore = Number(factor?.score ?? 0);
        rawSum += rawScore;

        if (isMissingFactorState(factor)) {
          if (factor?.isNeutral) neutralCount += 1;
        } else {
          evaluatedCount += 1;
          evaluatedSum += rawScore;
        }
      });

      const rawAverage = Math.round(rawSum / count);
      const hasData = evaluatedCount > 0;

      factorAverages[key] = {
        score: hasData ? rawAverage : null,
        rawAverage,
        evaluatedScore: hasData ? Math.round(evaluatedSum / evaluatedCount) : null,
        hasData,
        isNeutralOnly: !hasData && neutralCount === count,
        evaluatedCount,
        missingCount: count - evaluatedCount,
        totalCount: count,
        weight,
      };
    });
  }

  return {
    totalEvaluatedJobs,
    avgMatchScore,
    strongMatchesCount,
    factorAverages,
    workerSkills,
    topMatchedSkills: Array.from(matchedSkillFrequency.entries())
      .map(([name, cnt]) => ({ name, count: cnt }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    topMissingSkills: Array.from(missingSkillFrequency.entries())
      .map(([name, cnt]) => ({ name, count: cnt }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    topJobs: recommendations.slice(0, 8).map((item) => ({
      id: item.job.id,
      title: item.job.title,
      score: item.match?.totalScore ?? 0,
      city: item.job.city,
      country_code: item.job.country_code,
      tier: item.tier || item.match?.tier || 'EXPLORE',
      reasons: item.match?.reasons || [],
      is_prototype: Boolean(item.job.is_prototype),
    })),
  };
}

/**
 * Fetches live Worker Analytics from Supabase (or prototype store when using a prototype ID):
 * applications, interviews, employment offers, saved jobs, completion checklist,
 * skill & job-match insights, and time-series activity.
 */
export async function fetchWorkerAnalytics(userId, dateRange) {
  if (!userId) throw new Error('Authenticated worker session required.');

  if (isPrototypeId(userId)) {
    const protoUser = getPrototypeUserAccount(userId);
    const allApps = getPrototypeApplicationsForWorker(userId);
    const allInterviews = allApps.flatMap((a) => a.interviews || []);
    const allEmployments = allApps.filter((a) => a.employment_record).map((a) => a.employment_record);
    const savedIds = getPrototypeSavedJobIds(userId);
    const savedRows = savedIds.map((jid) => ({ id: `proto-saved-${jid}`, job_id: jid, saved_at: new Date().toISOString() }));
    const recResult = await fetchWorkerRecommendations(userId, 20);

    const appsInRange = filterRowsByDateRange(allApps, 'applied_at', dateRange);
    const interviewsInRange = filterRowsByDateRange(allInterviews, 'created_at', dateRange);
    const employmentsInRange = filterRowsByDateRange(allEmployments, 'created_at', dateRange);
    const savedJobsInRange = filterRowsByDateRange(savedRows, 'saved_at', dateRange);

    const workerSkills = (protoUser?.skills || []).map((s) => ({
      id: s.id || s.name,
      name: s.name || 'Skill',
      level: s.skill_level || 'INTERMEDIATE',
    }));
    const completion = computeWorkerCompletionFromDb({
      profile: protoUser?.profilePatch || null,
      workerProfile: protoUser?.workerProfilePatch || null,
      availability: protoUser?.workPreferences?.availability
        ? { availability_status: protoUser.workPreferences.availability }
        : null,
      skillCount: workerSkills.length,
      interestCount: (protoUser?.interests || []).length,
    });

    const matchInsights = buildWorkerMatchInsights(
      recResult?.recommendations ?? [],
      recResult?.totalEvaluated ?? 0,
      workerSkills
    );

    const activitySeries = buildMultiSeriesTimeline(
      [
        { name: 'applications', rows: allApps, dateField: 'applied_at' },
        { name: 'interviews', rows: allInterviews, dateField: 'created_at' },
        { name: 'offers', rows: allEmployments, dateField: 'created_at' },
      ],
      dateRange
    );

    return {
      scope: 'WORKER_OWN',
      totals: {
        applicationsInRange: appsInRange.length,
        applicationsAllTime: allApps.length,
        interviewsInRange: interviewsInRange.length,
        interviewsAllTime: allInterviews.length,
        offersInRange: employmentsInRange.length,
        offersAllTime: allEmployments.length,
        savedJobsInRange: savedJobsInRange.length,
        savedJobsAllTime: savedRows.length,
        skillsCount: workerSkills.length,
        interestsCount: (protoUser?.interests || []).length,
      },
      applicationsByStatus: countByField(appsInRange, 'status', APPLICATION_STATUS_ORDER),
      interviewsByStatus: countByField(interviewsInRange, 'status', INTERVIEW_STATUS_ORDER),
      interviewsByMode: countByField(interviewsInRange, 'interview_mode', ['ONLINE', 'PHONE', 'IN_PERSON']),
      employmentsByStatus: countByField(employmentsInRange, 'employment_status', EMPLOYMENT_STATUS_ORDER),
      offerSalaryByCurrency: groupSalariesByCurrency(employmentsInRange),
      completion,
      matchInsights,
      activitySeries,
      recentApplications: appsInRange.slice(0, 12).map((a) => ({
        id: a.id,
        job_id: a.job_id,
        jobTitle: a.jobs?.title || 'Job Application',
        status: a.status,
        applied_at: a.applied_at,
      })),
      recentInterviews: interviewsInRange.slice(0, 12).map((i) => ({
        id: i.id,
        application_id: i.application_id,
        interview_mode: i.interview_mode,
        status: i.status,
        scheduled_at: i.scheduled_at,
      })),
      recentOffers: employmentsInRange.slice(0, 12),
      recentSavedJobs: savedJobsInRange.slice(0, 12),
    };
  }

  const [
    profileRes,
    workerRes,
    availRes,
    userSkillsRes,
    userInterestsRes,
    applicationsRes,
    employmentsRes,
    savedJobsRes,
    recResult,
  ] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, full_name, phone, country_code, preferred_language')
      .eq('id', userId)
      .maybeSingle(),
    supabase
      .from('worker_profiles')
      .select(
        'user_id, bio, experience_years, preferred_job_types, preferred_country, preferred_city, availability_status'
      )
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('worker_availability')
      .select('id, availability_status')
      .eq('worker_id', userId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('user_skills')
      .select('skill_id, skill_level, skills ( id, name )')
      .eq('user_id', userId),
    supabase
      .from('user_interests')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId),
    supabase
      .from('applications')
      .select('id, job_id, status, applied_at, updated_at')
      .eq('worker_id', userId)
      .order('applied_at', { ascending: false }),
    supabase
      .from('employment_records')
      .select(
        'id, application_id, job_id, employment_status, agreed_salary, currency_code, payment_frequency, worker_confirmed, recruiter_confirmed, created_at, updated_at'
      )
      .eq('worker_id', userId)
      .order('created_at', { ascending: false }),
    supabase
      .from('saved_jobs')
      .select('id, job_id, saved_at')
      .eq('worker_id', userId)
      .order('saved_at', { ascending: false }),
    fetchWorkerRecommendations(userId, 20),
  ]);

  const errors = [
    profileRes.error,
    workerRes.error,
    availRes.error,
    userSkillsRes.error,
    userInterestsRes.error,
    applicationsRes.error,
    employmentsRes.error,
    savedJobsRes.error,
  ].filter(Boolean);
  if (errors.length > 0) throw errors[0];

  const allApps = applicationsRes.data ?? [];
  const allAppIds = allApps.map((a) => a.id);

  let allInterviews = [];
  if (allAppIds.length > 0) {
    const interviewsRes = await supabase
      .from('interviews')
      .select('id, application_id, interview_mode, status, scheduled_at, created_at')
      .in('application_id', allAppIds)
      .order('scheduled_at', { ascending: false });
    if (interviewsRes.error) throw interviewsRes.error;
    allInterviews = interviewsRes.data ?? [];
  }

  const appsInRange = filterRowsByDateRange(allApps, 'applied_at', dateRange);
  const interviewsInRange = filterRowsByDateRange(allInterviews, 'created_at', dateRange);
  const employmentsInRange = filterRowsByDateRange(
    employmentsRes.data ?? [],
    'created_at',
    dateRange
  );
  const savedJobsInRange = filterRowsByDateRange(savedJobsRes.data ?? [], 'saved_at', dateRange);

  const workerSkills = (userSkillsRes.data ?? []).map((row) => ({
    id: row.skill_id,
    name: row.skills?.name || 'Skill',
    level: row.skill_level || 'UNSPECIFIED',
  }));

  const completion = computeWorkerCompletionFromDb({
    profile: profileRes.data ?? null,
    workerProfile: workerRes.data ?? null,
    availability: availRes.data ?? null,
    skillCount: workerSkills.length,
    interestCount: userInterestsRes.count ?? 0,
  });

  // Match insights from evaluated job compatibility factors (S, L, P, T, A)
  const recommendations = recResult?.recommendations ?? [];
  const matchInsights = buildWorkerMatchInsights(
    recommendations,
    recResult?.totalEvaluated ?? 0,
    workerSkills
  );

  const activitySeries = buildMultiSeriesTimeline(
    [
      { name: 'applications', rows: allApps, dateField: 'applied_at' },
      { name: 'interviews', rows: allInterviews, dateField: 'created_at' },
      { name: 'offers', rows: employmentsRes.data ?? [], dateField: 'created_at' },
    ],
    dateRange
  );

  return {
    scope: 'WORKER_OWN',
    totals: {
      applicationsInRange: appsInRange.length,
      applicationsAllTime: allApps.length,
      interviewsInRange: interviewsInRange.length,
      interviewsAllTime: allInterviews.length,
      offersInRange: employmentsInRange.length,
      offersAllTime: (employmentsRes.data ?? []).length,
      savedJobsInRange: savedJobsInRange.length,
      savedJobsAllTime: (savedJobsRes.data ?? []).length,
      skillsCount: workerSkills.length,
      interestsCount: userInterestsRes.count ?? 0,
    },
    applicationsByStatus: countByField(appsInRange, 'status', APPLICATION_STATUS_ORDER),
    interviewsByStatus: countByField(interviewsInRange, 'status', INTERVIEW_STATUS_ORDER),
    interviewsByMode: countByField(interviewsInRange, 'interview_mode', [
      'ONLINE',
      'PHONE',
      'IN_PERSON',
    ]),
    employmentsByStatus: countByField(
      employmentsInRange,
      'employment_status',
      EMPLOYMENT_STATUS_ORDER
    ),
    offerSalaryByCurrency: groupSalariesByCurrency(employmentsInRange),
    completion,
    matchInsights,
    activitySeries,
    recentApplications: appsInRange.slice(0, 12).map((a) => ({
      id: a.id,
      job_id: a.job_id,
      jobTitle: a.jobs?.title || 'Job Application',
      status: a.status,
      applied_at: a.applied_at,
    })),
    recentInterviews: interviewsInRange.slice(0, 12),
    recentOffers: employmentsInRange.slice(0, 12),
    recentSavedJobs: savedJobsInRange.slice(0, 12),
  };
}

/**
 * Fetches live Recruiter Analytics from Supabase (or prototype store when using a prototype ID):
 * owned jobs, vacancies, applications received, status funnel, conversion rates,
 * per-job performance, and recruitment timeline.
 */
export async function fetchRecruiterAnalytics(userId, dateRange) {
  if (!userId) throw new Error('Authenticated recruiter session required.');

  let allJobs = [];
  let allApps = [];
  let allEmployments = [];
  let allInterviews = [];
  const categoryNameMap = new Map();

  if (isPrototypeId(userId)) {
    allJobs = getPrototypeJobs({ recruiterId: userId });
    allApps = getPrototypeApplicationsForRecruiter(userId);
    allInterviews = allApps.flatMap((a) => a.interviews || []);
    allEmployments = allApps.filter((a) => a.employment_record).map((a) => a.employment_record);
  } else {
    const [jobsRes, employmentsRes, categoriesRes] = await Promise.all([
      supabase
        .from('jobs')
        .select(
          'id, title, category_id, custom_category, status, vacancies, filled_vacancies, employment_type, work_mode, country_code, city, published_at, expires_at, created_at'
        )
        .eq('recruiter_id', userId)
        .order('created_at', { ascending: false }),
      supabase
        .from('employment_records')
        .select(
          'id, application_id, job_id, employment_status, agreed_salary, currency_code, payment_frequency, created_at, updated_at'
        )
        .eq('recruiter_id', userId)
        .order('created_at', { ascending: false }),
      supabase.from('job_categories').select('id, name'),
    ]);

    if (jobsRes.error) throw jobsRes.error;
    if (employmentsRes.error) throw employmentsRes.error;
    if (categoriesRes.error) throw categoriesRes.error;

    allJobs = jobsRes.data ?? [];
    const allJobIds = allJobs.map((j) => j.id);
    allEmployments = employmentsRes.data ?? [];
    (categoriesRes.data ?? []).forEach((c) => categoryNameMap.set(c.id, c.name));

    if (allJobIds.length > 0) {
      const appsRes = await supabase
        .from('applications')
        .select('id, job_id, status, applied_at, updated_at')
        .in('job_id', allJobIds)
        .order('applied_at', { ascending: false });
      if (appsRes.error) throw appsRes.error;
      allApps = appsRes.data ?? [];

      const appIds = allApps.map((a) => a.id);
      if (appIds.length > 0) {
        const interviewsRes = await supabase
          .from('interviews')
          .select('id, application_id, interview_mode, status, scheduled_at, created_at')
          .in('application_id', appIds);
        if (interviewsRes.error) throw interviewsRes.error;
        allInterviews = interviewsRes.data ?? [];
      }
    }
  }

  const jobsInRange = filterRowsByDateRange(allJobs, 'created_at', dateRange);
  const appsInRange = filterRowsByDateRange(allApps, 'applied_at', dateRange);
  const interviewsInRange = filterRowsByDateRange(allInterviews, 'created_at', dateRange);
  const employmentsInRange = filterRowsByDateRange(allEmployments, 'created_at', dateRange);

  const activeVacancies = allJobs
    .filter((j) => j.status === 'PUBLISHED')
    .reduce((sum, j) => sum + Math.max(0, (j.vacancies || 0) - (j.filled_vacancies || 0)), 0);
  const totalVacancies = allJobs.reduce((sum, j) => sum + (j.vacancies || 0), 0);
  const filledVacancies = allJobs.reduce((sum, j) => sum + (j.filled_vacancies || 0), 0);

  // Interview & hiring conversion rates over filtered period
  const interviewAppIdSet = new Set(interviewsInRange.map((i) => i.application_id));
  const interviewedOrBeyondCount = appsInRange.filter(
    (a) =>
      interviewAppIdSet.has(a.id) ||
      ['SHORTLISTED', 'INTERVIEW', 'ACCEPTED', 'JOINED', 'COMPLETED'].includes(a.status)
  ).length;
  const offerCountInRange = employmentsInRange.length;
  const joinedOrCompletedCount = employmentsInRange.filter((e) =>
    ['CONFIRMED', 'JOINED', 'COMPLETED'].includes(e.employment_status)
  ).length;

  const jobPerformance = allJobs.map((job) => {
    const jobApps = appsInRange.filter((a) => a.job_id === job.id);
    const jobAppIdSet = new Set(jobApps.map((a) => a.id));
    const jobInterviews = interviewsInRange.filter((i) => jobAppIdSet.has(i.application_id));
    const jobOffers = employmentsInRange.filter((e) => e.job_id === job.id);
    const jobHires = jobOffers.filter((e) =>
      ['JOINED', 'COMPLETED', 'CONFIRMED'].includes(e.employment_status)
    );
    return {
      id: job.id,
      title: job.title,
      status: job.status,
      category:
        (job.category_id && categoryNameMap.get(job.category_id)) ||
        job.custom_category ||
        formatEnumLabel(job.employment_type || ''),
      vacancies: job.vacancies || 0,
      filledVacancies: job.filled_vacancies || 0,
      applicationsCount: jobApps.length,
      interviewsCount: jobInterviews.length,
      offersCount: jobOffers.length,
      hiresCount: jobHires.length,
      createdAt: job.created_at,
    };
  });

  const activitySeries = buildMultiSeriesTimeline(
    [
      { name: 'applications', rows: allApps, dateField: 'applied_at' },
      { name: 'jobsCreated', rows: allJobs, dateField: 'created_at' },
      { name: 'offers', rows: allEmployments, dateField: 'created_at' },
    ],
    dateRange
  );

  return {
    scope: 'RECRUITER_OWN',
    totals: {
      jobsAllTime: allJobs.length,
      jobsInRange: jobsInRange.length,
      publishedJobsCount: allJobs.filter((j) => j.status === 'PUBLISHED').length,
      activeVacancies,
      filledVacancies,
      totalVacancies,
      vacancyFillRatePct: calculateRatePercent(filledVacancies, totalVacancies),
      applicationsInRange: appsInRange.length,
      applicationsAllTime: allApps.length,
      interviewsInRange: interviewsInRange.length,
      offersInRange: offerCountInRange,
      joinedOrCompletedInRange: joinedOrCompletedCount,
    },
    conversionRates: {
      screenOrInterviewPct: calculateRatePercent(interviewedOrBeyondCount, appsInRange.length),
      offerFromApplicationPct: calculateRatePercent(offerCountInRange, appsInRange.length),
      hireAcceptancePct: calculateRatePercent(joinedOrCompletedCount, offerCountInRange),
      denominators: {
        applications: appsInRange.length,
        offers: offerCountInRange,
      },
    },
    jobsByStatus: countByField(allJobs, 'status', JOB_STATUSES),
    applicationsByStatus: countByField(appsInRange, 'status', APPLICATION_STATUS_ORDER),
    interviewsByStatus: countByField(interviewsInRange, 'status', INTERVIEW_STATUS_ORDER),
    interviewsByMode: countByField(interviewsInRange, 'interview_mode', [
      'ONLINE',
      'PHONE',
      'IN_PERSON',
    ]),
    employmentsByStatus: countByField(
      employmentsInRange,
      'employment_status',
      EMPLOYMENT_STATUS_ORDER
    ),
    offerSalaryByCurrency: groupSalariesByCurrency(employmentsInRange),
    jobPerformance,
    activitySeries,
    recentInterviews: interviewsInRange.slice(0, 12),
  };
}

/**
 * Fetches Platform Admin Analytics. Uses `/api/admin/analytics` when Express +
 * SUPABASE_SERVICE_ROLE_KEY are available; otherwise falls back honestly to
 * RLS-scoped client queries with explicit scope disclosure.
 */
export async function fetchAdminAnalytics(dateRange) {
  await verifyAdminSession();

  const params = new URLSearchParams();
  params.set('preset', dateRange?.preset || '30d');
  if (dateRange?.fromDate) params.set('from', dateRange.fromDate);
  if (dateRange?.toDate) params.set('to', dateRange.toDate);

  try {
    const res = await authenticatedApiFetch(`/api/admin/analytics?${params.toString()}`);
    if (res?.data) {
      const payload = res.data;
      const activitySeries = buildMultiSeriesTimeline(
        [
          { name: 'registrations', rows: payload.profilesDatedRows ?? [], dateField: 'created_at' },
          { name: 'applications', rows: payload.applications?.rowsInRange ?? [], dateField: 'applied_at' },
          { name: 'jobsCreated', rows: payload.jobsDatedRows ?? [], dateField: 'created_at' },
          { name: 'employments', rows: payload.employments?.rowsInRange ?? [], dateField: 'created_at' },
        ],
        dateRange
      );

      return {
        ...payload,
        employments: {
          ...payload.employments,
          byCurrency: groupSalariesByCurrency(payload.employments?.rowsInRange ?? []),
        },
        activitySeries,
      };
    }
  } catch (err) {
    const canFallback =
      err?.status === 503 ||
      err?.name === 'TypeError' ||
      err?.message?.includes('Failed to fetch');
    if (!canFallback) {
      throw err;
    }
  }

  // Honest RLS-scoped client fallback
  const [
    profilesRes,
    rolesRes,
    jobsRes,
    countriesRes,
    categoriesRes,
    applicationsRes,
    interviewsRes,
    employmentsRes,
    reportsRes,
    verificationsRes,
    disputesRes,
    appealsRes,
    riskRes,
    duplicateRes,
  ] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, country_code, onboarding_completed_at, created_at'),
    supabase.from('user_roles').select('user_id, role, created_at'),
    supabase
      .from('jobs')
      .select(
        'id, category_id, custom_category, status, vacancies, filled_vacancies, country_code, employment_type, work_mode, created_at, published_at'
      ),
    supabase.from('countries').select('country_code, country_name'),
    supabase.from('job_categories').select('id, name'),
    supabase.from('applications').select('id, job_id, status, applied_at'),
    supabase
      .from('interviews')
      .select('id, application_id, interview_mode, status, scheduled_at, created_at'),
    supabase
      .from('employment_records')
      .select('id, employment_status, agreed_salary, currency_code, payment_frequency, created_at'),
    supabase.from('job_reports').select('id, report_status, reason, created_at'),
    supabase.from('verification_records').select('id, verification_status, created_at'),
    supabase.from('employment_disputes').select('id, status, category, created_at'),
    supabase.from('moderation_appeals').select('id, status, created_at'),
    supabase.from('job_risk_assessments').select('id, risk_level, review_status, created_at'),
    supabase.from('job_duplicate_checks').select('id, review_status, created_at'),
  ]);

  const errors = [
    profilesRes.error,
    rolesRes.error,
    jobsRes.error,
    countriesRes.error,
    categoriesRes.error,
    applicationsRes.error,
    interviewsRes.error,
    employmentsRes.error,
    reportsRes.error,
    verificationsRes.error,
    disputesRes.error,
    appealsRes.error,
    riskRes.error,
    duplicateRes.error,
  ].filter(Boolean);
  if (errors.length > 0) throw errors[0];

  const profiles = profilesRes.data ?? [];
  const roles = rolesRes.data ?? [];
  const jobs = jobsRes.data ?? [];
  const countries = countriesRes.data ?? [];
  const categories = categoriesRes.data ?? [];
  const applications = applicationsRes.data ?? [];
  const interviews = interviewsRes.data ?? [];
  const employments = employmentsRes.data ?? [];
  const reports = reportsRes.data ?? [];
  const verifications = verificationsRes.data ?? [];
  const disputes = disputesRes.data ?? [];
  const appeals = appealsRes.data ?? [];
  const risks = riskRes.data ?? [];
  const duplicates = duplicateRes.data ?? [];

  const countryNameMap = new Map(countries.map((c) => [c.country_code, c.country_name]));
  const categoryNameMap = new Map(categories.map((c) => [c.id, c.name]));

  const workerIds = new Set(roles.filter((r) => r.role === 'JOB_SEEKER').map((r) => r.user_id));
  const recruiterIds = new Set(roles.filter((r) => r.role === 'RECRUITER').map((r) => r.user_id));
  const adminIds = new Set(roles.filter((r) => r.role === 'ADMIN').map((r) => r.user_id));

  const jobsInRange = filterRowsByDateRange(jobs, 'created_at', dateRange);
  const appsInRange = filterRowsByDateRange(applications, 'applied_at', dateRange);
  const interviewsInRange = filterRowsByDateRange(interviews, 'created_at', dateRange);
  const employmentsInRange = filterRowsByDateRange(employments, 'created_at', dateRange);
  const reportsInRange = filterRowsByDateRange(reports, 'created_at', dateRange);

  const countryCounts = new Map();
  jobsInRange.forEach((j) => {
    const code = j.country_code || 'UNSPECIFIED';
    const label = countryNameMap.get(code) || code;
    const entry = countryCounts.get(code) || { label, countryCode: j.country_code || '', count: 0 };
    entry.count += 1;
    countryCounts.set(code, entry);
  });

  const categoryCounts = new Map();
  jobsInRange.forEach((j) => {
    const mapKey = j.category_id || (j.custom_category ? `custom:${j.custom_category}` : 'uncategorized');
    const label =
      (j.category_id && categoryNameMap.get(j.category_id)) ||
      j.custom_category ||
      'Uncategorized';
    const existing = categoryCounts.get(mapKey) || {
      label,
      categoryObj: j.category_id
        ? { id: j.category_id, name: categoryNameMap.get(j.category_id) || label }
        : null,
      count: 0,
    };
    existing.count += 1;
    categoryCounts.set(mapKey, existing);
  });

  return {
    scope: 'RLS_SCOPED',
    users: {
      totalRegistered: profiles.length,
      onboardedCount: profiles.filter((p) => Boolean(p.onboarding_completed_at)).length,
      newInRange: filterRowsByDateRange(profiles, 'created_at', dateRange).length,
      workers: workerIds.size,
      recruiters: recruiterIds.size,
      admins: adminIds.size,
      dualRoleUsers: [...workerIds].filter((id) => recruiterIds.has(id)).length,
    },
    jobs: {
      total: jobs.length,
      inRange: jobsInRange.length,
      byStatus: countByField(jobs, 'status', JOB_STATUSES),
      byStatusInRange: countByField(jobsInRange, 'status', JOB_STATUSES),
      activeVacancies: jobs
        .filter((j) => j.status === 'PUBLISHED')
        .reduce((sum, j) => sum + Math.max(0, (j.vacancies || 0) - (j.filled_vacancies || 0)), 0),
      filledVacancies: jobs.reduce((sum, j) => sum + (j.filled_vacancies || 0), 0),
      totalVacancies: jobs.reduce((sum, j) => sum + (j.vacancies || 0), 0),
    },
    applications: {
      total: applications.length,
      inRange: appsInRange.length,
      byStatus: countByField(appsInRange, 'status', APPLICATION_STATUS_ORDER),
    },
    interviews: {
      total: interviews.length,
      inRange: interviewsInRange.length,
      byStatus: countByField(interviewsInRange, 'status', INTERVIEW_STATUS_ORDER),
      byMode: countByField(interviewsInRange, 'interview_mode', ['ONLINE', 'PHONE', 'IN_PERSON']),
    },
    employments: {
      total: employments.length,
      inRange: employmentsInRange.length,
      byStatus: countByField(employmentsInRange, 'employment_status', EMPLOYMENT_STATUS_ORDER),
      byCurrency: groupSalariesByCurrency(employmentsInRange),
    },
    moderation: {
      reportsByStatus: countByField(reports, 'report_status', REPORT_STATUSES),
      reportsInRange: reportsInRange.length,
      verificationsByStatus: countByField(verifications, 'verification_status', VERIFICATION_STATUSES),
      verificationsInRange: filterRowsByDateRange(verifications, 'created_at', dateRange).length,
      disputesByStatus: countByField(disputes, 'status', [
        'OPEN',
        ...ADMIN_RESOLVABLE_DISPUTE_STATUSES,
        'WITHDRAWN',
      ]),
      appealsByStatus: countByField(appeals, 'status', APPEAL_STATUSES),
      appealsInRange: filterRowsByDateRange(appeals, 'created_at', dateRange).length,
      riskByStatus: countByField(risks, 'review_status', RISK_REVIEW_STATUSES),
      duplicatesByStatus: countByField(duplicates, 'review_status', DUPLICATE_REVIEW_STATUSES),
    },
    countryDistribution: Array.from(countryCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    categoryDistribution: Array.from(categoryCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    activitySeries: buildMultiSeriesTimeline(
      [
        { name: 'registrations', rows: filterRowsByDateRange(profiles, 'created_at', dateRange), dateField: 'created_at' },
        { name: 'applications', rows: appsInRange, dateField: 'applied_at' },
        { name: 'jobsCreated', rows: jobsInRange, dateField: 'created_at' },
        { name: 'employments', rows: employmentsInRange, dateField: 'created_at' },
      ],
      dateRange
    ),
  };
}
