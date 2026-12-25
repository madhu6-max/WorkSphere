import {
  classifyRecommendationTier,
  computeJobMatch,
  isJobEligibleForRecommendation,
} from '../../jobs/utils/jobMatching';
import { fetchWorkerMatchingContext } from '../../jobs/services/matchingService';
import {
  getActiveDemoPersona,
  getPrototypeApplicationsForRecruiter,
  getPrototypeApplicationsForWorker,
  getPrototypeConversations,
  getPrototypeJobs,
  getPrototypeSavedJobIds,
  getPrototypeUserAccount,
  isPrototypeId,
} from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';

/**
 * Computes profile completion percentage and checklist from verified database
 * fields plus prototype onboarding profile fields.
 */
export function computeWorkerProfileCompletion({
  profile,
  workerProfile,
  skillCount,
  interestCount,
}) {
  const checks = [
    { label: 'Full name added', done: Boolean(profile?.full_name?.trim()) },
    { label: 'At least 1 skill selected', done: skillCount > 0 },
    { label: 'At least 1 interest selected', done: interestCount > 0 },
    {
      label: 'Preferred location or country set',
      done: Boolean(workerProfile?.preferred_country || workerProfile?.preferred_city),
    },
    {
      label: 'Employment types selected',
      done:
        Array.isArray(workerProfile?.preferred_job_types) &&
        workerProfile.preferred_job_types.length > 0,
    },
    { label: 'Short introduction (bio) added', done: Boolean(workerProfile?.bio?.trim()) },
  ];

  const completedCount = checks.filter((c) => c.done).length;
  const percentage = Math.round((completedCount / checks.length) * 100);
  return { percentage, completedCount, totalChecks: checks.length, checks };
}

function buildProtoMatchContextFallback(protoUser) {
  if (!protoUser) return null;
  const skills = protoUser.skills || [];
  return {
    profile: protoUser.profilePatch || null,
    workerProfile: protoUser.workerProfilePatch || null,
    availability: protoUser.workPreferences?.availability
      ? { availability_status: protoUser.workPreferences.availability }
      : null,
    workerSkillIds: new Set(skills.map((s) => s.id || s.name)),
    workerSkillNames: new Set(
      skills.map((s) => (s.name || '').trim().toLowerCase()).filter(Boolean)
    ),
    workerSkillList: skills,
    workerInterests: protoUser.interests || [],
    workerCurrency: protoUser.workPreferences?.expectedPayCurrency || '',
    preferredWorkMode: protoUser.workPreferences?.workMode || '',
  };
}

/**
 * Loads Worker Dashboard summary counts and recommended/recent opportunities
 * combining live Supabase data with persistent local prototype state.
 *
 * @param {string} userId
 */
export async function fetchWorkerDashboardData(userId) {
  const protoUser = isPrototypeId(userId) ? getPrototypeUserAccount(userId) : null;
  const prototypeModeEnabled = isPrototypeId(userId);
  const protoJobs = (prototypeModeEnabled ? getPrototypeJobs({ status: 'PUBLISHED' }) : []).filter(
    (j) => j.recruiter_id !== userId
  );
  const protoApps = prototypeModeEnabled ? getPrototypeApplicationsForWorker(userId) : [];
  const protoSavedIds = prototypeModeEnabled ? getPrototypeSavedJobIds(userId) : [];
  const protoConvs = prototypeModeEnabled ? getPrototypeConversations(userId) : [];

  let dbSummary = {
    skillCount: 0,
    interestCount: 0,
    applicationCount: 0,
    savedJobCount: 0,
    conversationCount: 0,
    jobs: [],
    applications: [],
  };

  if (!isPrototypeId(userId)) {
    try {
      const [
        skillsCountRes,
        interestsCountRes,
        applicationsRes,
        savedJobsCountRes,
        conversationsCountRes,
        jobsRes,
      ] = await Promise.all([
        supabase.from('user_skills').select('id', { count: 'exact', head: true }).eq('user_id', userId),
        supabase.from('user_interests').select('id', { count: 'exact', head: true }).eq('user_id', userId),
        supabase
          .from('applications')
          .select('id, job_id, status, applied_at, jobs ( id, title )', { count: 'exact' })
          .eq('worker_id', userId)
          .order('applied_at', { ascending: false })
          .limit(5),
        supabase.from('saved_jobs').select('id', { count: 'exact', head: true }).eq('worker_id', userId),
        supabase.from('conversations').select('id', { count: 'exact', head: true }).eq('worker_id', userId),
        supabase
          .from('jobs')
          .select(
            'id, recruiter_id, category_id, custom_category, title, description, employment_type, work_mode, city, state_region, country_code, locality, salary_min, salary_max, currency_code, payment_frequency, urgent, status, published_at, expires_at, created_at, job_categories(id, name), job_skills(id, skill_id, is_required, skills(id, name, category))'
          )
          .eq('status', 'PUBLISHED')
          .order('published_at', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false })
          .limit(20),
      ]);

      const failure = [skillsCountRes, interestsCountRes, applicationsRes, savedJobsCountRes, conversationsCountRes, jobsRes].find(r => r.error);
      if (failure) throw failure.error;
      dbSummary = {
        skillCount: skillsCountRes.count ?? 0,
        interestCount: interestsCountRes.count ?? 0,
        applicationCount: applicationsRes.count ?? (applicationsRes.data?.length ?? 0),
        savedJobCount: savedJobsCountRes.count ?? 0,
        conversationCount: conversationsCountRes.count ?? 0,
        jobs: jobsRes.data ?? [],
        applications: applicationsRes.data ?? [],
      };
    } catch (error) {
      throw error;
    }
  }

  const matchingContext = isPrototypeId(userId) ? buildProtoMatchContextFallback(protoUser) : await fetchWorkerMatchingContext(userId);
  const nowDate = new Date();
  const combinedJobs = [...dbSummary.jobs, ...protoJobs].map((job) => ({
    ...job,
    is_prototype: Boolean(job.is_prototype || isPrototypeId(job.id)),
  }));
  const scoredRecommended = combinedJobs
    .filter((job) => isJobEligibleForRecommendation(job, userId, nowDate))
    .map((job) => {
      const match = matchingContext ? computeJobMatch(job, matchingContext) : null;
      return {
        ...job,
        match,
        matchScore: match?.totalScore ?? 0,
        recommendationTier: match ? classifyRecommendationTier(match) : 'EXPLORE',
      };
    })
    .sort((a, b) => {
      if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
      return (b.match?.factors?.S?.score || 0) - (a.match?.factors?.S?.score || 0);
    });

  const bestMatches = scoredRecommended.filter((j) => j.recommendationTier === 'BEST');
  const otherOpportunities = scoredRecommended.filter((j) => j.recommendationTier === 'OTHER');

  const recentJobs = [...combinedJobs].sort(
    (a, b) =>
      new Date(b.published_at || b.created_at || 0).getTime() -
      new Date(a.published_at || a.created_at || 0).getTime()
  );

  const savedJobsList = combinedJobs.filter((j) => protoSavedIds.includes(j.id));

  return {
    skillCount: Math.max(
      dbSummary.skillCount,
      matchingContext?.workerSkillList?.length || protoUser?.skills?.length || 0
    ),
    interestCount: Math.max(
      dbSummary.interestCount,
      matchingContext?.workerInterests?.length || protoUser?.interests?.length || 0
    ),
    applicationCount: dbSummary.applicationCount + protoApps.length,
    savedJobCount: dbSummary.savedJobCount + protoSavedIds.length,
    conversationCount: dbSummary.conversationCount + protoConvs.length,
    recommendedJobs: scoredRecommended.slice(0, 8),
    bestMatches: bestMatches.slice(0, 5),
    otherOpportunities: otherOpportunities.slice(0, 5),
    recentJobs: recentJobs.slice(0, 6),
    applications: [...dbSummary.applications, ...protoApps].slice(0, 5),
    savedJobs: savedJobsList.slice(0, 4),
  };
}

/**
 * Loads Recruiter Dashboard jobs, vacancy totals, pending/total applicants,
 * and recent applications from live Supabase + persistent prototype state.
 *
 * @param {string} userId
 */
export async function fetchRecruiterDashboardData(userId) {
  if (!userId) {
    return {
      jobs: [],
      totalJobs: 0,
      publishedCount: 0,
      openVacancies: 0,
      filledVacancies: 0,
      applicationCount: 0,
      pendingApplicationCount: 0,
      recentApplications: [],
      conversationCount: 0,
    };
  }

  const prototypeModeEnabled = isPrototypeId(userId);
  const protoJobs = prototypeModeEnabled ? getPrototypeJobs({ recruiterId: userId }) : [];
  const protoApps = prototypeModeEnabled ? getPrototypeApplicationsForRecruiter(userId) : [];
  const protoConvs = prototypeModeEnabled ? getPrototypeConversations(userId) : [];

  let dbJobs = [];
  let dbAppsCount = 0;
  let dbPendingAppsCount = 0;
  let dbRecentApps = [];
  let dbConvCount = 0;

  if (!isPrototypeId(userId)) {
    try {
      const [jobsRes, conversationsCountRes] = await Promise.all([
        supabase
          .from('jobs')
          .select(
            'id, title, status, vacancies, filled_vacancies, employment_type, work_mode, city, country_code, created_at'
          )
          .eq('recruiter_id', userId)
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('conversations')
          .select('id', { count: 'exact', head: true })
          .eq('recruiter_id', userId),
      ]);

      if (jobsRes.error) throw jobsRes.error;
      if (conversationsCountRes.error) throw conversationsCountRes.error;
      dbJobs = jobsRes.data ?? [];
      dbConvCount = conversationsCountRes.count ?? 0;

      const dbJobIds = dbJobs
        .map((j) => j.id)
        .filter((id) => Boolean(id) && !isPrototypeId(id));

      if (dbJobIds.length > 0) {
        const appsRes = await supabase
          .from('applications')
          .select('id, job_id, worker_id, status, applied_at, jobs ( id, title )')
          .in('job_id', dbJobIds)
          .order('applied_at', { ascending: false });

        if (appsRes.error) throw appsRes.error;
        if (Array.isArray(appsRes.data)) {
          dbAppsCount = appsRes.data.length;
          dbPendingAppsCount = appsRes.data.filter(
            (a) => a.status === 'APPLIED' || a.status === 'SHORTLISTED'
          ).length;

          const topApps = appsRes.data.slice(0, 6);
          const summaryByAppId = new Map();
          if (topApps.length > 0) {
            try {
              const { data: summaries } = await supabase.rpc(
                'get_recruiter_applicants_summary',
                { p_job_ids: dbJobIds }
              );
              if (Array.isArray(summaries)) {
                summaries.forEach((s) => {
                  if (s?.application_id) summaryByAppId.set(s.application_id, s);
                });
              }
            } catch {
              // Migration 021 RPC may not exist yet
            }
          }

          dbRecentApps = topApps.map((app) => ({
            ...app,
            applicant_profile: summaryByAppId.get(app.id) || null,
          }));
        }
      }
    } catch (error) {
      throw error;
    }
  }

  const jobs = [...dbJobs, ...protoJobs];
  const publishedCount = jobs.filter((j) => j.status === 'PUBLISHED').length;
  const openVacancies = jobs.reduce(
    (sum, j) => sum + Math.max(0, (j.vacancies || 0) - (j.filled_vacancies || 0)),
    0
  );
  const filledVacancies = jobs.reduce(
    (sum, j) => sum + Math.max(0, j.filled_vacancies || (j.status === 'FILLED' ? j.vacancies || 1 : 0)),
    0
  );
  const protoPendingCount = protoApps.filter(
    (a) => a.status === 'APPLIED' || a.status === 'SHORTLISTED'
  ).length;
  const recentApplications = [...dbRecentApps, ...protoApps]
    .sort(
      (a, b) =>
        new Date(b.applied_at || 0).getTime() - new Date(a.applied_at || 0).getTime()
    )
    .slice(0, 6);

  return {
    jobs,
    totalJobs: jobs.length,
    publishedCount,
    openVacancies,
    filledVacancies,
    applicationCount: dbAppsCount + protoApps.length,
    pendingApplicationCount: dbPendingAppsCount + protoPendingCount,
    recentApplications,
    conversationCount: dbConvCount + protoConvs.length,
  };
}
