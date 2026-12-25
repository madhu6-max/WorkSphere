import {
  addPrototypeJobToComparison,
  clearPrototypeJobComparisons,
  getActiveDemoPersona,
  getPrototypeComparisonJobIds,
  getPrototypeJobById,
  isPrototypeId,
  removePrototypeJobFromComparison,
} from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';

export const MAX_COMPARISON_JOBS = 4;

const COMPARISON_JOB_SELECT = `
  id,
  worker_id,
  job_id,
  added_at,
  jobs (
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
      is_holiday
    )
  )
`;

async function resolveComparisonUserId(explicitUserId = null) {
  if (explicitUserId) {
    const { data } = await supabase.auth.getSession();
    if (data?.session?.user?.id && data.session.user.id !== explicitUserId) throw new Error('Account identity mismatch.');
    return explicitUserId;
  }
  const { data: {user}, error }=await supabase.auth.getUser();
  if (user && !error) return user.id;
  const activePersona=getActiveDemoPersona();
  if (isPrototypeId(activePersona?.userId)) return activePersona.userId;
  throw new Error('Authentication required.');

}

/**
 * Fetches job IDs currently in the worker's comparison list,
 * seamlessly merging Supabase UUID jobs and local prototype jobs.
 */
export async function fetchComparisonJobIds(workerId) {
  if (!workerId) return [];
  const protoIds = isPrototypeId(workerId) ? getPrototypeComparisonJobIds(workerId) : [];
  if (isPrototypeId(workerId)) return protoIds;

  try {
    const { data, error } = await supabase
      .from('job_comparisons')
      .select('job_id')
      .eq('worker_id', workerId)
      .order('added_at', { ascending: true });

    if (error) throw error;
    const dbIds = (data ?? []).map((row) => row.job_id);
    return Array.from(new Set([...dbIds, ...protoIds]));
  } catch (error) {
    throw error;
  }
}

/**
 * Fetches full job comparison rows with nested job fields, skills, and schedules,
 * keeping prototype job records strictly isolated from UUID database queries.
 */
export async function fetchJobComparisons(workerId) {
  if (!workerId) return [];
  const protoIds = isPrototypeId(workerId) ? getPrototypeComparisonJobIds(workerId) : [];
  const protoRows = protoIds
    .map((jid) => getPrototypeJobById(jid))
    .filter(Boolean)
    .map((job) => ({
      id: `proto-comp-${job.id}`,
      worker_id: workerId,
      job_id: job.id,
      added_at: job.updated_at || job.created_at || new Date().toISOString(),
      jobs: job,
      is_prototype: true,
    }));

  if (isPrototypeId(workerId)) return protoRows;

  let dbRows = [];
  try {
    const { data, error } = await supabase
      .from('job_comparisons')
      .select(COMPARISON_JOB_SELECT)
      .eq('worker_id', workerId)
      .order('added_at', { ascending: true });

    if (error) throw error;
    dbRows = (data ?? []).filter((row) => Boolean(row.jobs));
  } catch (error) {
    throw error;
  }

  const seen = new Set(dbRows.map((r) => r.job_id));
  return [...dbRows, ...protoRows.filter((r) => !seen.has(r.job_id))];
}

/**
 * Adds a job to comparison (Supabase public.job_comparisons for real UUID records,
 * or prototypeStore for prototype jobs/users), preventing duplicates and enforcing
 * MAX_COMPARISON_JOBS (4) across both sources.
 */
export async function addJobToComparison(jobId, explicitUserId = null) {
  if (!jobId) {
    throw new Error('Job ID is required for comparison.');
  }

  const userId = await resolveComparisonUserId(explicitUserId);
  if (isPrototypeId(jobId) !== isPrototypeId(userId)) throw new Error('Real and demo job comparisons cannot be mixed.');
  const existingIds = await fetchComparisonJobIds(userId);

  if (existingIds.includes(jobId)) {
    return { alreadyAdded: true };
  }

  if (existingIds.length >= MAX_COMPARISON_JOBS) {
    throw new Error(
      `You can compare up to ${MAX_COMPARISON_JOBS} jobs at once. Remove one before adding another.`
    );
  }

  // Never pass prototype IDs into Supabase UUID columns
  if (isPrototypeId(jobId) || isPrototypeId(userId)) {
    addPrototypeJobToComparison(userId, jobId, MAX_COMPARISON_JOBS);
    return { alreadyAdded: false };
  }

  const { error: insertErr } = await supabase
    .from('job_comparisons')
    .insert({ worker_id: userId, job_id: jobId });

  if (insertErr && insertErr.code !== '23505') {
    throw insertErr;
  }

  return { alreadyAdded: false };
}

/**
 * Removes a single job from comparison (prototype store and/or public.job_comparisons).
 */
export async function removeJobFromComparison(jobId, explicitUserId = null) {
  if (!jobId) return;
  const userId = await resolveComparisonUserId(explicitUserId);

  if (isPrototypeId(jobId) !== isPrototypeId(userId)) throw new Error('Real and demo job comparisons cannot be mixed.');
  if (isPrototypeId(userId)) {
    removePrototypeJobFromComparison(userId,jobId);
    return;
  }

  const { error } = await supabase
    .from('job_comparisons')
    .delete()
    .eq('worker_id', userId)
    .eq('job_id', jobId);

  if (error) throw error;
}

/**
 * Clears all jobs from the authenticated worker's comparison list.
 */
export async function clearJobComparisons(explicitUserId = null) {
  const userId = await resolveComparisonUserId(explicitUserId);

  if (isPrototypeId(userId)) {
    clearPrototypeJobComparisons(userId);
    return;
  }

  const { error } = await supabase
    .from('job_comparisons')
    .delete()
    .eq('worker_id', userId);

  if (error) throw error;
}
