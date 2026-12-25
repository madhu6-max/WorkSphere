import { authenticatedApiFetch } from '../../../config/api';
import { supabase } from '../../../config/supabase';

export const DISPUTE_STATUSES = [
  'OPEN',
  'UNDER_REVIEW',
  'WAITING_FOR_RESPONSE',
  'ESCALATED',
  'RESOLVED',
  'REJECTED',
  'WITHDRAWN',
];

export const ADMIN_RESOLVABLE_DISPUTE_STATUSES = [
  'UNDER_REVIEW',
  'WAITING_FOR_RESPONSE',
  'ESCALATED',
  'RESOLVED',
  'REJECTED',
];

export const REPORT_STATUSES = ['PENDING', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED'];

export const RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH'];

export const RISK_REVIEW_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'NEEDS_REVIEW'];

export const DUPLICATE_REVIEW_STATUSES = ['PENDING', 'CONFIRMED', 'NOT_DUPLICATE'];

export const VERIFICATION_STATUSES = [
  'PENDING',
  'VERIFIED',
  'CHANGES_REQUESTED',
  'REJECTED',
  'EXPIRED',
];

export const APPEAL_STATUSES = ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'];

export const JOB_STATUSES = [
  'PUBLISHED',
  'DRAFT',
  'PAUSED',
  'FILLED',
  'CLOSED',
  'EXPIRED',
];

/**
 * Verifies the authenticated session holds ADMIN role in public.user_roles.
 * Backend endpoints also enforce JWT + ADMIN verification server-side.
 */
export async function verifyAdminSession() {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();

  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  const { data: roleRow, error: roleErr } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', user.id)
    .eq('role', 'ADMIN')
    .maybeSingle();

  if (roleErr) throw roleErr;
  if (!roleRow) {
    throw new Error('Admin role required to access this resource.');
  }

  return user;
}

/**
 * Probes the Express `/api/admin/capabilities` endpoint cleanly.
 */
export async function fetchAdminBackendCapabilities() {
  try {
    const res = await authenticatedApiFetch('/api/admin/capabilities');
    return {
      backendReachable: true,
      serviceRoleConfigured: Boolean(res?.serviceRoleConfigured),
      disputeRpcAvailable: Boolean(res?.disputeRpcAvailable),
      verificationStorageConfigured: Boolean(res?.verificationStorageConfigured),
      accountStatusControlAvailable: Boolean(res?.accountStatusControlAvailable),
      translationManagementAvailable: Boolean(res?.translationManagementAvailable),
    };
  } catch {
    return {
      backendReachable: false,
      serviceRoleConfigured: false,
      disputeRpcAvailable: true,
      verificationStorageConfigured: false,
      accountStatusControlAvailable: false,
      translationManagementAvailable: false,
    };
  }
}

async function tryBackendGet(path) {
  try {
    return await authenticatedApiFetch(path);
  } catch (err) {
    // Only fall back to RLS-scoped client reads if backend is unreachable or service-role key is not yet configured
    if (err?.status === 503 || err?.name === 'TypeError' || err?.message?.includes('Failed to fetch')) {
      return null;
    }
    throw err;
  }
}

/**
 * Loads Admin Overview data: uses Express `/api/admin/overview` when service-role
 * backend is active, otherwise falls back cleanly to RLS-scoped Supabase queries.
 */
export async function fetchAdminDashboardData() {
  await verifyAdminSession();

  const backendRes = await tryBackendGet('/api/admin/overview');
  if (backendRes?.data) {
    return { ...backendRes.data, scope: 'PLATFORM_WIDE' };
  }

  const [
    profilesRes,
    rolesRes,
    jobsRes,
    applicationsRes,
    employmentsRes,
    reportsRes,
    verificationsRes,
    disputesRes,
    appealsRes,
    reviewsRes,
    blocksRes,
    auditRes,
  ] = await Promise.all([
    supabase.from('profiles').select('id', { count: 'exact', head: true }),
    supabase.from('user_roles').select('role'),
    supabase.from('jobs').select('id, status'),
    supabase.from('applications').select('id, status'),
    supabase.from('employment_records').select('id, employment_status'),
    supabase.from('job_reports').select('id, report_status'),
    supabase.from('verification_records').select('id, verification_status'),
    supabase
      .from('employment_disputes')
      .select('id, status, category, title, created_at')
      .order('created_at', { ascending: false }),
    supabase.from('moderation_appeals').select('id, status'),
    supabase.from('reviews').select('id', { count: 'exact', head: true }),
    supabase.from('user_blocks').select('id', { count: 'exact', head: true }),
    supabase
      .from('audit_logs')
      .select('id, actor_user_id, action, entity_type, entity_id, metadata, created_at')
      .order('created_at', { ascending: false })
      .limit(10),
  ]);

  if (profilesRes.error) throw profilesRes.error;
  if (rolesRes.error) throw rolesRes.error;
  if (jobsRes.error) throw jobsRes.error;
  if (applicationsRes.error) throw applicationsRes.error;
  if (employmentsRes.error) throw employmentsRes.error;
  if (reportsRes.error) throw reportsRes.error;
  if (verificationsRes.error) throw verificationsRes.error;
  if (disputesRes.error) throw disputesRes.error;
  if (appealsRes.error) throw appealsRes.error;
  if (reviewsRes.error) throw reviewsRes.error;
  if (blocksRes.error) throw blocksRes.error;
  if (auditRes.error) throw auditRes.error;

  const roleRows = rolesRes.data ?? [];
  const jobRows = jobsRes.data ?? [];
  const applicationRows = applicationsRes.data ?? [];
  const employmentRows = employmentsRes.data ?? [];
  const reportRows = reportsRes.data ?? [];
  const verificationRows = verificationsRes.data ?? [];
  const disputeRows = disputesRes.data ?? [];
  const appealRows = appealsRes.data ?? [];
  const auditRows = auditRes.data ?? [];

  const jobsByStatus = jobRows.reduce((acc, row) => {
    acc[row.status] = (acc[row.status] || 0) + 1;
    return acc;
  }, {});

  return {
    scope: 'RLS_SCOPED',
    totalProfilesVisible: profilesRes.count ?? 0,
    workerRoleCountVisible: roleRows.filter((r) => r.role === 'JOB_SEEKER').length,
    recruiterRoleCountVisible: roleRows.filter((r) => r.role === 'RECRUITER').length,
    adminRoleCountVisible: roleRows.filter((r) => r.role === 'ADMIN').length,
    totalJobsVisible: jobRows.length,
    publishedJobsCount: jobsByStatus.PUBLISHED || 0,
    jobsByStatus,
    totalApplicationsVisible: applicationRows.length,
    activeEmploymentsVisible: employmentRows.filter((e) =>
      ['OFFERED', 'CONFIRMED', 'JOINED'].includes(e.employment_status)
    ).length,
    totalEmploymentsVisible: employmentRows.length,
    pendingReportsVisible: reportRows.filter((r) => r.report_status === 'PENDING').length,
    totalReportsVisible: reportRows.length,
    pendingVerificationsVisible: verificationRows.filter(
      (v) => v.verification_status === 'PENDING'
    ).length,
    totalVerificationsVisible: verificationRows.length,
    openDisputesCount: disputeRows.filter((d) =>
      ['OPEN', 'UNDER_REVIEW', 'WAITING_FOR_RESPONSE', 'ESCALATED'].includes(d.status)
    ).length,
    totalDisputesCount: disputeRows.length,
    recentDisputes: disputeRows.slice(0, 5),
    pendingAppealsVisible: appealRows.filter((a) => a.status === 'PENDING').length,
    totalAppealsVisible: appealRows.length,
    reviewsCountVisible: reviewsRes.count ?? 0,
    blocksCountVisible: blocksRes.count ?? 0,
    recentAuditLogs: auditRows,
  };
}

/**
 * Fetches user directory: platform-wide via Express when configured, else RLS-scoped.
 */
export async function fetchAdminUsersDirectory() {
  await verifyAdminSession();

  const backendRes = await tryBackendGet('/api/admin/users?page=1&pageSize=100');
  if (backendRes?.data) {
    return { ...backendRes.data, scope: 'PLATFORM_WIDE' };
  }

  const [profilesRes, rolesRes, reviewsRes, blocksRes] = await Promise.all([
    supabase
      .from('profiles')
      .select(
        'id, full_name, phone, country_code, preferred_language, onboarding_completed_at, created_at, updated_at'
      )
      .order('created_at', { ascending: false })
      .limit(200),
    supabase.from('user_roles').select('user_id, role, created_at'),
    supabase
      .from('reviews')
      .select('id, reviewer_id, reviewee_id, rating, created_at'),
    supabase
      .from('user_blocks')
      .select('id, blocker_id, blocked_user_id, reason, created_at'),
  ]);

  if (profilesRes.error) throw profilesRes.error;
  if (rolesRes.error) throw rolesRes.error;
  if (reviewsRes.error) throw reviewsRes.error;
  if (blocksRes.error) throw blocksRes.error;

  const rolesByUser = new Map();
  (rolesRes.data ?? []).forEach((r) => {
    const existing = rolesByUser.get(r.user_id) || [];
    existing.push(r.role);
    rolesByUser.set(r.user_id, existing);
  });

  return {
    scope: 'RLS_SCOPED',
    users: (profilesRes.data ?? []).map((p) => ({
      ...p,
      roles: rolesByUser.get(p.id) || [],
    })),
    reviews: reviewsRes.data ?? [],
    blocks: blocksRes.data ?? [],
  };
}

/**
 * Fetches full detail for a specific user via Express `/api/admin/users/:id` when configured,
 * else RLS-scoped profile + role fallback for the signed-in user only.
 */
export async function fetchAdminUserDetail(userId) {
  await verifyAdminSession();
  const backendRes = await tryBackendGet(`/api/admin/users/${userId}`);
  if (backendRes?.data) {
    return backendRes.data;
  }

  const [profileRes, rolesRes, workerRes, recruiterRes, verifRes] = await Promise.all([
    supabase
      .from('profiles')
      .select(
        'id, full_name, phone, country_code, preferred_language, onboarding_completed_at, created_at, updated_at'
      )
      .eq('id', userId)
      .maybeSingle(),
    supabase.from('user_roles').select('role, created_at').eq('user_id', userId),
    supabase.from('worker_profiles').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('recruiter_profiles').select('*').eq('user_id', userId).maybeSingle(),
    supabase
      .from('verification_records')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
  ]);

  if (profileRes.error) throw profileRes.error;
  return {
    profile: profileRes.data || null,
    roles: (rolesRes.data ?? []).map((r) => r.role),
    workerProfile: workerRes.data ?? null,
    recruiterProfile: recruiterRes.data ?? null,
    verificationRecords: verifRes.data ?? [],
    activitySummary: null,
  };
}

export async function adminUpdateUserAccountStatus({ userId, action, reason }) {
  return authenticatedApiFetch(`/api/admin/users/${userId}/status`, {
    method: 'PATCH',
    body: { action, reason },
  });
}

/**
 * Fetches jobs directory: platform-wide via Express when configured, else RLS-scoped.
 */
export async function fetchAdminJobsDirectory() {
  await verifyAdminSession();

  const backendRes = await tryBackendGet('/api/admin/jobs');
  if (Array.isArray(backendRes?.data)) {
    return backendRes.data;
  }

  const [jobsRes, reportsRes] = await Promise.all([
    supabase
      .from('jobs')
      .select(
        'id, recruiter_id, title, status, urgent, employment_type, work_mode, vacancies, filled_vacancies, city, state_region, country_code, created_at, published_at, expires_at'
      )
      .order('created_at', { ascending: false })
      .limit(200),
    supabase.from('job_reports').select('id, job_id, report_status'),
  ]);

  if (jobsRes.error) throw jobsRes.error;
  if (reportsRes.error) throw reportsRes.error;

  const reportsByJob = new Map();
  (reportsRes.data ?? []).forEach((rep) => {
    if (!rep.job_id) return;
    reportsByJob.set(rep.job_id, (reportsByJob.get(rep.job_id) || 0) + 1);
  });

  return (jobsRes.data ?? []).map((job) => ({
    ...job,
    visible_report_count: reportsByJob.get(job.id) || 0,
  }));
}

export async function adminUpdateJobStatus({ jobId, status, reason }) {
  return authenticatedApiFetch(`/api/admin/jobs/${jobId}/status`, {
    method: 'PATCH',
    body: { status, reason },
  });
}

/**
 * Fetches job moderation queues via Express when service-role is configured, else RLS-scoped.
 */
export async function fetchAdminJobModerationData() {
  await verifyAdminSession();

  const backendRes = await tryBackendGet('/api/admin/moderation');
  if (backendRes?.data) {
    return backendRes.data;
  }

  const [reportsRes, riskRes, duplicatesRes, jobsRes] = await Promise.all([
    supabase
      .from('job_reports')
      .select(
        'id, job_id, reported_user_id, reporter_id, reason, description, report_status, created_at, jobs ( id, title, status )'
      )
      .order('created_at', { ascending: false }),
    supabase
      .from('job_risk_assessments')
      .select(
        'id, job_id, risk_score, risk_level, detected_signals, review_status, reviewed_by, reviewed_at, created_at, jobs ( id, title, status )'
      )
      .order('created_at', { ascending: false }),
    supabase
      .from('job_duplicate_checks')
      .select(
        'id, job_id, possible_duplicate_job_id, similarity_score, detection_reason, review_status, created_at'
      )
      .order('created_at', { ascending: false }),
    supabase
      .from('jobs')
      .select('id, title, status, urgent, city, country_code, created_at')
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  if (reportsRes.error) throw reportsRes.error;
  if (riskRes.error) throw riskRes.error;
  if (duplicatesRes.error) throw duplicatesRes.error;
  if (jobsRes.error) throw jobsRes.error;

  return {
    reports: reportsRes.data ?? [],
    riskAssessments: riskRes.data ?? [],
    duplicateChecks: duplicatesRes.data ?? [],
    jobs: jobsRes.data ?? [],
  };
}

export async function adminUpdateReportStatus({ reportId, reportStatus, notes }) {
  return authenticatedApiFetch(`/api/admin/reports/${reportId}`, {
    method: 'PATCH',
    body: { report_status: reportStatus, notes },
  });
}

export async function adminUpdateRiskReview({ riskId, reviewStatus, notes }) {
  return authenticatedApiFetch(`/api/admin/risk-assessments/${riskId}`, {
    method: 'PATCH',
    body: { review_status: reviewStatus, notes },
  });
}

export async function adminUpdateDuplicateReview({ duplicateId, reviewStatus, notes }) {
  return authenticatedApiFetch(`/api/admin/duplicate-checks/${duplicateId}`, {
    method: 'PATCH',
    body: { review_status: reviewStatus, notes },
  });
}

/**
 * Fetches verification records via Express when configured, else RLS-scoped.
 */
export async function fetchAdminVerifications() {
  await verifyAdminSession();

  const backendRes = await tryBackendGet('/api/admin/verifications');
  if (Array.isArray(backendRes?.data)) {
    return backendRes.data;
  }

  const { data, error } = await supabase
    .from('verification_records')
    .select(
      'id, user_id, verification_type, verification_status, verified_at, expires_at, reviewer_id, notes, created_at'
    )
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

export async function adminUpdateVerificationDecision({
  verificationId,
  verificationStatus,
  action = '',
  notes,
  expiresAt = null,
}) {
  return authenticatedApiFetch(`/api/admin/verifications/${verificationId}`, {
    method: 'PATCH',
    body: {
      verification_status: verificationStatus,
      ...(action ? { action } : {}),
      notes,
      ...(expiresAt ? { expires_at: expiresAt } : {}),
    },
  });
}

/**
 * Fetches full submission & audit history for a verification record via Admin API.
 */
export async function fetchAdminVerificationHistory(verificationId) {
  await verifyAdminSession();
  const res = await authenticatedApiFetch(`/api/admin/verifications/${verificationId}/history`);
  return res?.data || null;
}

/**
 * Runs advisory-only AI inspection on a verification record via Admin API.
 */
export async function runAdminVerificationAiInspect(verificationId, overrides = {}) {
  await verifyAdminSession();
  const res = await authenticatedApiFetch(`/api/admin/verifications/${verificationId}/ai-inspect`, {
    method: 'POST',
    body: overrides,
  });
  return res?.data || null;
}

/**
 * Generates a short-lived (60s) signed URL for administrator verification
 * document or Level 3 evidence review. Never creates permanent public URLs.
 */
export async function fetchAdminVerificationDocumentUrl(
  verificationRecord,
  evidencePath = null
) {
  await verifyAdminSession();
  const targetPath = evidencePath || verificationRecord?.document_path;
  if (!verificationRecord?.id || !targetPath) {
    throw new Error('No verification document attached to this record.');
  }

  try {
    const query = targetPath ? `?path=${encodeURIComponent(targetPath)}` : '';
    const res = await authenticatedApiFetch(
      `/api/admin/verifications/${verificationRecord.id}/document-url${query}`
    );
    if (res?.data?.signedUrl) {
      return res.data.signedUrl;
    }
  } catch (err) {
    if (err?.status && [400, 401, 403, 404, 429].includes(err.status)) {
      throw err;
    }
  }

  const { data, error } = await supabase.storage
    .from('verification-documents')
    .createSignedUrl(targetPath, 60);

  if (error || !data?.signedUrl) {
    throw error || new Error('Unable to generate verification document review URL.');
  }

  return data.signedUrl;
}

/**
 * Fetches all employment disputes via Express `/api/admin/disputes` when reachable,
 * else directly via ADMIN RLS.
 */
export async function fetchAdminDisputes() {
  await verifyAdminSession();

  const backendRes = await tryBackendGet('/api/admin/disputes');
  if (Array.isArray(backendRes?.data)) {
    return backendRes.data;
  }

  const { data, error } = await supabase
    .from('employment_disputes')
    .select(
      'id, employment_record_id, reporter_id, reported_user_id, category, title, description, evidence_paths, status, admin_notes, resolution, resolved_by, resolved_at, created_at, updated_at'
    )
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

/**
 * Resolves or updates an employment dispute via Express `/api/admin/disputes/:id/resolve`
 * (which executes `resolve_employment_dispute` RPC & records audit trail), falling back
 * directly to the RPC when the Express backend is not running locally.
 */
export async function resolveEmploymentDispute({
  disputeId,
  newStatus,
  adminNotes,
  resolution,
}) {
  await verifyAdminSession();

  if (!ADMIN_RESOLVABLE_DISPUTE_STATUSES.includes(newStatus)) {
    throw new Error('Invalid dispute target status.');
  }
  if (['RESOLVED', 'REJECTED'].includes(newStatus) && !resolution?.trim()) {
    throw new Error('A resolution explanation is required when resolving or rejecting a dispute.');
  }

  try {
    const res = await authenticatedApiFetch(`/api/admin/disputes/${disputeId}/resolve`, {
      method: 'PATCH',
      body: {
        new_status: newStatus,
        admin_notes: adminNotes?.trim() || null,
        resolution: resolution?.trim() || null,
      },
    });
    return res?.data;
  } catch (err) {
    if (err?.name === 'TypeError' || err?.message?.includes('Failed to fetch')) {
      const { data, error } = await supabase.rpc('resolve_employment_dispute', {
        p_dispute_id: disputeId,
        p_new_status: newStatus,
        p_admin_notes: adminNotes?.trim() || null,
        p_resolution: resolution?.trim() || null,
      });
      if (error) throw error;
      return data;
    }
    throw err;
  }
}

/**
 * Fetches moderation appeals via Express when configured, else RLS-scoped.
 */
export async function fetchAdminAppeals() {
  await verifyAdminSession();

  const backendRes = await tryBackendGet('/api/admin/appeals');
  if (Array.isArray(backendRes?.data)) {
    return backendRes.data;
  }

  const { data, error } = await supabase
    .from('moderation_appeals')
    .select(
      'id, user_id, job_id, reason, details, status, admin_notes, created_at, updated_at, jobs ( id, title, status )'
    )
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

export async function adminUpdateAppealDecision({ appealId, status, adminNotes }) {
  return authenticatedApiFetch(`/api/admin/appeals/${appealId}`, {
    method: 'PATCH',
    body: { status, admin_notes: adminNotes },
  });
}

/**
 * Fetches security & moderation audit logs via Express when configured, else RLS-scoped.
 */
export async function fetchAdminAuditLogs() {
  await verifyAdminSession();

  const backendRes = await tryBackendGet('/api/admin/audit-logs');
  if (Array.isArray(backendRes?.data)) {
    return backendRes.data;
  }

  const { data, error } = await supabase
    .from('audit_logs')
    .select('id, actor_user_id, action, entity_type, entity_id, metadata, created_at')
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) throw error;
  return data ?? [];
}

/**
 * Fetches jobs alongside their `public.job_translations` coverage.
 * Uses Express `/api/admin/translations` when backend service-role is configured,
 * else RLS-scoped published/own jobs & translations.
 */
export async function fetchAdminTranslations() {
  await verifyAdminSession();

  const backendRes = await tryBackendGet('/api/admin/translations');
  if (Array.isArray(backendRes?.data)) {
    return {
      scope: 'PLATFORM_WIDE',
      supportedLanguages: backendRes.supportedLanguages || ['en', 'te', 'hi', 'ta', 'kn', 'ml'],
      items: backendRes.data,
    };
  }

  const [jobsRes, translationsRes] = await Promise.all([
    supabase
      .from('jobs')
      .select('id, recruiter_id, title, description, requirements, status, country_code, city, created_at, updated_at')
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('job_translations')
      .select('id, job_id, language_tag, translated_title, translated_description, translated_requirements, created_at')
      .order('created_at', { ascending: true }),
  ]);

  if (jobsRes.error) throw jobsRes.error;
  if (translationsRes.error) throw translationsRes.error;

  const translationsByJob = new Map();
  (translationsRes.data ?? []).forEach((tr) => {
    if (!tr.job_id) return;
    const list = translationsByJob.get(tr.job_id) || [];
    list.push(tr);
    translationsByJob.set(tr.job_id, list);
  });

  const supported = ['en', 'te', 'hi', 'ta', 'kn', 'ml'];
  const items = (jobsRes.data ?? []).map((job) => {
    const translations = translationsByJob.get(job.id) || [];
    const existing = translations.map((tr) => tr.language_tag);
    return {
      ...job,
      source_language: 'en',
      translations,
      existing_languages: existing,
      missing_languages: supported.filter((tag) => tag !== 'en' && !existing.includes(tag)),
    };
  });

  return {
    scope: 'RLS_SCOPED',
    supportedLanguages: supported,
    items,
  };
}

export async function adminSaveJobTranslation({
  jobId,
  languageTag,
  translatedTitle,
  translatedDescription,
  translatedRequirements,
  notes,
}) {
  return authenticatedApiFetch(`/api/admin/translations/${jobId}`, {
    method: 'PUT',
    body: {
      language_tag: languageTag,
      translated_title: translatedTitle,
      translated_description: translatedDescription,
      translated_requirements: translatedRequirements,
      notes,
    },
  });
}

export async function adminReconcileFailedJobNotifications(limit = 25) {
  return authenticatedApiFetch('/api/admin/notifications/reconcile', {
    method: 'POST',
    body: { limit },
  });
}

export async function fetchAdminSupportRequests() {
  await verifyAdminSession();
  const backendRes = await tryBackendGet('/api/admin/support-requests');
  if (Array.isArray(backendRes?.data)) {
    return backendRes.data;
  }
  const { data, error } = await supabase
    .from('support_requests')
    .select(
      'id, user_id, contact_name, reply_email, topic, subject, message, status, admin_notes, resolved_by, resolved_at, created_at, updated_at'
    )
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return data ?? [];
}

export async function adminUpdateSupportRequest({
  supportId,
  status,
  adminNotes,
}) {
  return authenticatedApiFetch(`/api/admin/support-requests/${supportId}`, {
    method: 'PATCH',
    body: {
      status,
      admin_notes: adminNotes,
    },
  });
}
