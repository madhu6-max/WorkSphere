import {
  isValidIanaTimeZone,
  localDateTimeInZoneToIso,
} from '../../../shared/utils/locationUtils';
import {
  createPrototypeHiringOffer,
  getActiveDemoPersona,
  getPrototypeApplicationById,
  getPrototypeApplicationsForRecruiter,
  getPrototypeApplicationsForWorker,
  getPrototypeJobs,
  getPrototypeResumes,
  isPrototypeId,
  schedulePrototypeInterview,
  submitPrototypeApplication,
  updatePrototypeApplicationStatus,
  updatePrototypeInterview,
} from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';

export const APPLICATION_STATUSES = [
  'APPLIED',
  'SHORTLISTED',
  'INTERVIEW',
  'ACCEPTED',
  'REJECTED',
  'WITHDRAWN',
  'JOINED',
  'COMPLETED',
];

export const INTERVIEW_MODES = ['ONLINE', 'PHONE', 'IN_PERSON'];

/**
 * Checks whether the authenticated worker has already applied to a specific job.
 */
export async function fetchMyJobApplication(jobId, workerId) {
  if (!jobId || !workerId) return null;
  if (String(jobId).startsWith('proto-') || isPrototypeId(workerId)) {
    return (
      getPrototypeApplicationsForWorker(workerId).find((app) => app.job_id === jobId) || null
    );
  }
  const { data, error } = await supabase
    .from('applications')
    .select('id, status, applied_at, resume_id, cover_message')
    .eq('job_id', jobId)
    .eq('worker_id', workerId)
    .maybeSingle();

  if (error) throw error;
  return data ?? null;
}

/**
 * Submits a job application for the authenticated user, enforcing client-side
 * preconditions in alignment with public.applications RLS and table constraints.
 */
export async function submitJobApplication({
  job,
  resumeId,
  coverMessage,
  workerId: explicitWorkerId = null,
  workerProfileSummary = null,
}) {
  const activePersona = getActiveDemoPersona();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  const effectiveWorkerId = user?.id || (isPrototypeId(activePersona?.userId) ? activePersona.userId : null);
  if (!effectiveWorkerId && (authErr || !user)) {
    throw new Error('Authentication required to submit an application.');
  }

  if (explicitWorkerId && explicitWorkerId !== effectiveWorkerId) throw new Error("Applicant does not match signed-in account.");
  if (Boolean(isPrototypeId(job?.id)) !== Boolean(isPrototypeId(effectiveWorkerId))) throw new Error("Demo and real applications cannot be mixed.");
  if (!job?.id) {
    throw new Error('Job record is missing.');
  }
  if (job.recruiter_id === effectiveWorkerId) {
    throw new Error('You cannot apply to your own job listing.');
  }
  if (job.status !== 'PUBLISHED') {
    throw new Error('This job is not currently accepting applications.');
  }
  if ((job.filled_vacancies || 0) >= (job.vacancies || 1)) {
    throw new Error('All vacancies for this job have already been filled.');
  }
  if (job.expires_at && new Date(job.expires_at) <= new Date()) {
    throw new Error('The application deadline for this job has passed.');
  }

  if (job.resume_requirement === 'MANDATORY' && !resumeId) {
    throw new Error('A resume is required for this job.');
  }

  if (String(job.id).startsWith('proto-') || isPrototypeId(effectiveWorkerId)) {
    const matchedResume = resumeId
      ? getPrototypeResumes(effectiveWorkerId).find((r) => r.id === resumeId)
      : null;
    return submitPrototypeApplication({
      workerId: effectiveWorkerId,
      job,
      coverMessage,
      resumeName: matchedResume?.file_name || (resumeId ? 'Uploaded Resume Reference' : null),
      workerProfileSummary: workerProfileSummary || {
        full_name:
          activePersona?.fullName ||
          user?.user_metadata?.full_name ||
          user?.email ||
          'Applicant',
      },
    });
  }

  const { data, error } = await supabase
    .from('applications')
    .insert({
      job_id: job.id,
      worker_id: user.id,
      resume_id: resumeId || null,
      cover_message: coverMessage?.trim() || null,
    })
    .select('id, job_id, worker_id, resume_id, cover_message, status, applied_at, updated_at')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('You have already applied to this job.');
    }
    throw error;
  }

  return data;
}

/**
 * Fetches all applications submitted by the authenticated worker along with
 * job info, attached resume metadata, scheduled interviews, and employment records.
 */
export async function fetchWorkerApplications(workerId) {
  if (!workerId) return [];
  const protoApps = isPrototypeId(workerId) ? getPrototypeApplicationsForWorker(workerId) : [];
  if (isPrototypeId(workerId)) {
    return protoApps;
  }
  let dbApps = [];
  try {
    const { data, error } = await supabase
      .from('applications')
      .select(
        `
        id,
        job_id,
        worker_id,
        resume_id,
        cover_message,
        status,
        applied_at,
        updated_at,
        jobs (
          id,
          title,
          status,
          employment_type,
          work_mode,
          city,
          state_region,
          country_code,
          recruiter_id
        ),
        resumes (
          id,
          file_name,
          storage_path,
          file_type,
          file_size
        ),
        interviews (
          id,
          scheduled_at,
          time_zone,
          interview_mode,
          meeting_link,
          location,
          status,
          notes,
          created_at
        ),
        employment_records (
          id,
          employment_status,
          agreed_salary,
          currency_code,
          payment_frequency,
          expected_start_date,
          actual_start_date,
          completed_at,
          worker_confirmed,
          recruiter_confirmed,
          worker_joining_confirmed,
          recruiter_joining_confirmed,
          worker_completion_confirmed,
          recruiter_completion_confirmed,
          created_at,
          updated_at
        )
      `
      )
      .eq('worker_id', workerId)
      .order('applied_at', { ascending: false });

    if (error) throw error;
    dbApps = data ?? [];
  } catch (error) {
    throw error;
  }
  return [...protoApps, ...dbApps];
}

/**
 * Fetches applications across all jobs owned by the authenticated recruiter,
 * including resumes (subject to RLS), interviews, and employment records.
 */
export async function fetchRecruiterApplications(recruiterId) {
  if (!recruiterId) return { jobs: [], applications: [] };
  const prototypeModeEnabled = isPrototypeId(recruiterId);
  const protoJobs = prototypeModeEnabled ? getPrototypeJobs({ recruiterId }) : [];
  const protoApps = prototypeModeEnabled ? getPrototypeApplicationsForRecruiter(recruiterId) : [];

  if (isPrototypeId(recruiterId)) {
    return {
      jobs: protoJobs,
      applications: protoApps,
    };
  }

  let recruiterJobs = [];
  let enrichedDbApps = [];

  const { data: jobs, error: jobsErr } = await supabase
    .from('jobs')
    .select('id, title, status, vacancies, filled_vacancies, expires_at')
    .eq('recruiter_id', recruiterId)
    .order('created_at', { ascending: false });

  if (jobsErr) {
    if (prototypeModeEnabled && (protoJobs.length > 0 || protoApps.length > 0)) {
      return { jobs: protoJobs, applications: protoApps };
    }
    throw jobsErr;
  }

  if (Array.isArray(jobs) && jobs.length > 0) {
    recruiterJobs = jobs;
    const jobIds = recruiterJobs
      .map((j) => j.id)
      .filter((id) => Boolean(id) && !isPrototypeId(id));

    if (jobIds.length > 0) {
      const { data: apps, error: appsErr } = await supabase
        .from('applications')
        .select(
          `
          id,
          job_id,
          worker_id,
          resume_id,
          cover_message,
          status,
          recruiter_notes,
          applied_at,
          updated_at,
          jobs (
            id,
            title,
            status,
            vacancies,
            filled_vacancies,
            recruiter_id
          ),
          resumes (
            id,
            file_name,
            storage_path,
            file_type,
            file_size
          ),
          interviews (
            id,
            scheduled_at,
            time_zone,
            interview_mode,
            meeting_link,
            location,
            status,
            notes,
            created_at
          ),
          employment_records (
            id,
            employment_status,
            agreed_salary,
            currency_code,
            payment_frequency,
            expected_start_date,
            actual_start_date,
            completed_at,
            worker_confirmed,
            recruiter_confirmed,
            worker_joining_confirmed,
            recruiter_joining_confirmed,
            worker_completion_confirmed,
            recruiter_completion_confirmed,
            created_at,
            updated_at
          )
        `
        )
        .in('job_id', jobIds)
        .order('applied_at', { ascending: false });

      if (appsErr) throw appsErr;

      const summaryByAppId = new Map();
      try {
        const { data: summaries } = await supabase.rpc(
          'get_recruiter_applicants_summary',
          { p_job_ids: jobIds }
        );
        if (Array.isArray(summaries)) {
          summaries.forEach((s) => {
            if (s?.application_id) summaryByAppId.set(s.application_id, s);
          });
        }
      } catch {
        // Fallback when Migration 021 is not yet applied
      }

      enrichedDbApps = (apps ?? []).map((app) => ({
        ...app,
        applicant_profile: summaryByAppId.get(app.id) || null,
      }));
    }
  }

  return {
    jobs: [...protoJobs, ...recruiterJobs],
    applications: [...protoApps, ...enrichedDbApps],
  };
}

/**
 * Fetches full recruiter-visible applicant profile evaluation summary via
 * Migration 021 SECURITY DEFINER RPC (strictly enforces job ownership and mutual blocks).
 */
export async function fetchApplicationApplicantProfile(applicationId) {
  if (!applicationId) return null;
  if (String(applicationId).startsWith('proto-')) {
    const match = getPrototypeApplicationById(applicationId);
    return match?.applicant_profile || null;
  }
  const { data, error } = await supabase.rpc(
    'get_application_applicant_profile',
    { p_application_id: applicationId }
  );
  if (error) throw error;
  return data || null;
}

/**
 * Withdraws an active application owned by the authenticated worker via Migration 018 RPC.
 */
export async function withdrawApplication(applicationId) {
  if (!applicationId) {
    throw new Error('Application ID is required.');
  }
  if (String(applicationId).startsWith('proto-')) {
    return updatePrototypeApplicationStatus(applicationId, 'WITHDRAWN');
  }
  const { data, error } = await supabase.rpc('withdraw_application', {
    p_application_id: applicationId,
  });
  if (error) throw error;
  return data;
}

/**
 * Transitions an application status (SHORTLISTED, INTERVIEW, REJECTED) and
 * optionally saves recruiter notes via Migration 018 RPC.
 */
export async function updateApplicationStatus({
  applicationId,
  status,
  recruiterNotes,
}) {
  if (!applicationId || !status) {
    throw new Error('Application ID and target status are required.');
  }
  if (String(applicationId).startsWith('proto-')) {
    return updatePrototypeApplicationStatus(applicationId, status, recruiterNotes);
  }
  const { data, error } = await supabase.rpc('update_application_status', {
    p_application_id: applicationId,
    p_new_status: status,
    p_recruiter_notes: recruiterNotes === undefined ? null : recruiterNotes,
  });
  if (error) throw error;
  return data;
}

/**
 * Schedules a new interview record in public.interviews (INSERT allowed only
 * for owning recruiter under Migration 017).
 */
export async function scheduleInterview({
  applicationId,
  scheduledAt,
  timeZone,
  interviewMode,
  meetingLink,
  location,
  notes,
}) {
  if (!applicationId || !scheduledAt || !interviewMode) {
    throw new Error('Application, date/time, and interview mode are required.');
  }

  const cleanTz = timeZone?.trim() || '';
  if (cleanTz && !isValidIanaTimeZone(cleanTz)) {
    throw new Error('Select a valid IANA time zone identifier (e.g. Asia/Kolkata).');
  }

  const isoTimestamp = localDateTimeInZoneToIso(scheduledAt, cleanTz);
  if (!isoTimestamp) {
    throw new Error('Please provide a valid interview date and time.');
  }

  if (String(applicationId).startsWith('proto-')) {
    return schedulePrototypeInterview(applicationId, {
      scheduledAt: isoTimestamp,
      interviewMode,
      meetingLink: meetingLink?.trim() || '',
      location: location?.trim() || '',
      notes: notes?.trim() || '',
    });
  }

  const { data, error } = await supabase
    .from('interviews')
    .insert({
      application_id: applicationId,
      scheduled_at: isoTimestamp,
      time_zone: cleanTz || null,
      interview_mode: interviewMode,
      meeting_link: meetingLink?.trim() || null,
      location: location?.trim() || null,
      notes: notes?.trim() || null,
      status: 'SCHEDULED',
    })
    .select(
      'id, application_id, scheduled_at, time_zone, interview_mode, meeting_link, location, status, notes, created_at, updated_at'
    )
    .single();

  if (error) throw error;
  return data;
}

/**
 * Updates, reschedules, completes, or cancels an existing interview for a job
 * owned by the authenticated recruiter under Migrations 017 and 018.
 */
export async function updateInterview({
  interviewId,
  scheduledAt,
  timeZone,
  interviewMode,
  meetingLink,
  location,
  notes,
  status = 'RESCHEDULED',
}) {
  if (!interviewId) {
    throw new Error('Interview ID is required.');
  }

  const normalizedStatus = String(status || 'RESCHEDULED').trim().toUpperCase();
  const payload = { status: normalizedStatus };

  if (notes !== undefined) {
    payload.notes = notes?.trim() || null;
  }

  if (normalizedStatus === 'SCHEDULED' || normalizedStatus === 'RESCHEDULED') {
    if (!scheduledAt || !interviewMode) {
      throw new Error('Date/time and interview mode are required when rescheduling.');
    }
    const cleanTz = timeZone?.trim() || '';
    if (cleanTz && !isValidIanaTimeZone(cleanTz)) {
      throw new Error('Select a valid IANA time zone identifier (e.g. Asia/Kolkata).');
    }
    const isoTimestamp = localDateTimeInZoneToIso(scheduledAt, cleanTz);
    if (!isoTimestamp) {
      throw new Error('Please provide a valid interview date and time.');
    }
    payload.scheduled_at = isoTimestamp;
    payload.time_zone = cleanTz || null;
    payload.interview_mode = interviewMode;
    payload.meeting_link = meetingLink?.trim() || null;
    payload.location = location?.trim() || null;
  }

  if (String(interviewId).startsWith('proto-')) {
    return updatePrototypeInterview(interviewId, payload);
  }

  const { data, error } = await supabase
    .from('interviews')
    .update(payload)
    .eq('id', interviewId)
    .select(
      'id, application_id, scheduled_at, time_zone, interview_mode, meeting_link, location, status, notes, created_at, updated_at'
    )
    .single();

  if (error) throw error;
  return data;
}

/**
 * Atomic hiring RPCs from migrations 006 and 007.
 */
export async function createHiringOffer(applicationId, expectedStartDate = null) {
  if (String(applicationId).startsWith('proto-')) {
    return createPrototypeHiringOffer(applicationId, expectedStartDate);
  }
  const { data, error } = await supabase.rpc('create_hiring_offer', {
    p_application_id: applicationId,
    p_expected_start_date: expectedStartDate || null,
  });
  if (error) throw error;
  return data;
}

export async function confirmHiringOffer(employmentId) {
  if (!employmentId || isPrototypeId(employmentId)) {
    throw new Error('Hiring offer actions on prototype records are handled locally.');
  }
  const { error } = await supabase.rpc('confirm_hiring_offer', {
    p_employment_id: employmentId,
  });
  if (error) throw error;
}

export async function cancelUnjoinedEmployment(employmentId) {
  if (!employmentId || isPrototypeId(employmentId)) {
    throw new Error('Employment cancellation on prototype records are handled locally.');
  }
  const { error } = await supabase.rpc('cancel_unjoined_employment', {
    p_employment_id: employmentId,
  });
  if (error) throw error;
}

export async function confirmEmploymentJoining(employmentId) {
  if (!employmentId || isPrototypeId(employmentId)) {
    throw new Error('Joining confirmation on prototype records are handled locally.');
  }
  const { data, error } = await supabase.rpc('confirm_employment_joining', {
    p_employment_id: employmentId,
  });
  if (error) throw error;
  return data;
}

export async function confirmEmploymentCompletion(employmentId) {
  if (!employmentId || isPrototypeId(employmentId)) {
    throw new Error('Completion confirmation on prototype records are handled locally.');
  }
  const { data, error } = await supabase.rpc('confirm_employment_completion', {
    p_employment_id: employmentId,
  });
  if (error) throw error;
  return data;
}
