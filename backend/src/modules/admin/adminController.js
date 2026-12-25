const { hasServiceRoleConfig } = require('../../config/env');
const {
  createSupabaseUserClient,
  getSupabaseAdminClient,
} = require('../../config/supabase');
const { recordAuditLog } = require('../../shared/auditService');
const { createServerNotification } = require('../notifications/notificationService');
const {
  BASE_003_SELECT,
  EXTENDED_022_SELECT,
  STORAGE_020_SELECT,
  fetchUserVerificationRecordsCompat,
} = require('../verification/recruiterVerificationService');
const { inspectVerificationDocument } = require('../verification/verificationAiService');
const { LOGICAL_VERIFICATION_STATUSES } = require('../verification/verificationRequirements');
const {
  clampPagination,
  cleanOptionalText,
  cleanRequiredText,
  isValidUuid,
} = require('../../shared/validators');

const ALLOWED_JOB_MOD_STATUSES = ['DRAFT', 'PUBLISHED', 'PAUSED', 'CLOSED'];
const ALLOWED_REPORT_STATUSES = ['PENDING', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED'];
const ALLOWED_VERIFICATION_STATUSES = LOGICAL_VERIFICATION_STATUSES;
const REVIEW_ACTION_TO_STATUS = {
  APPROVE: 'VERIFIED',
  REJECT: 'REJECTED',
  REQUEST_CORRECTIONS: 'CHANGES_REQUESTED',
  EXPIRE: 'EXPIRED',
};
const ALLOWED_APPEAL_STATUSES = ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'];
const ALLOWED_RISK_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'NEEDS_REVIEW'];
const ALLOWED_DUPLICATE_STATUSES = ['PENDING', 'CONFIRMED', 'NOT_DUPLICATE'];
const ALLOWED_DISPUTE_STATUSES = [
  'UNDER_REVIEW',
  'WAITING_FOR_RESPONSE',
  'ESCALATED',
  'RESOLVED',
  'REJECTED',
];
const SUPPORTED_TRANSLATION_LANGUAGES = ['en', 'te', 'hi', 'ta', 'kn', 'ml'];
const SENSITIVE_METADATA_KEY_RE =
  /token|secret|password|passwd|authorization|cookie|api_?key|service_role|private_key/i;

function isAuthUserSuspended(authUser) {
  if (!authUser?.banned_until) return false;
  const bannedUntilMs = new Date(authUser.banned_until).getTime();
  return Number.isFinite(bannedUntilMs) && bannedUntilMs > Date.now();
}

function sanitizeAuditValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditValue(item));
  }
  if (value && typeof value === 'object') {
    return sanitizeAuditMetadata(value);
  }
  return value;
}

function sanitizeAuditMetadata(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const cleaned = {};
  for (const [key, value] of Object.entries(raw)) {
    if (SENSITIVE_METADATA_KEY_RE.test(key)) {
      cleaned[key] = '[REDACTED]';
    } else {
      cleaned[key] = sanitizeAuditValue(value);
    }
  }
  return cleaned;
}

async function fetchSafeAuthUsersMap(adminClient) {
  const byId = new Map();
  if (!adminClient?.auth?.admin?.listUsers) {
    return { available: false, byId };
  }
  try {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    if (error || !Array.isArray(data?.users)) {
      return { available: false, byId };
    }
    data.users.forEach((u) => {
      if (!u?.id) return;
      byId.set(u.id, {
        email: u.email || null,
        email_confirmed_at: u.email_confirmed_at || null,
        last_sign_in_at: u.last_sign_in_at || null,
        banned_until: u.banned_until || null,
        is_suspended: isAuthUserSuspended(u),
      });
    });
    return { available: true, byId };
  } catch {
    return { available: false, byId };
  }
}

async function fetchProfileNameMap(adminClient, userIds = []) {
  const uniqueIds = Array.from(new Set(userIds.filter((v) => isValidUuid(v))));
  const nameMap = new Map();
  if (uniqueIds.length === 0) return nameMap;
  const { data } = await adminClient
    .from('profiles')
    .select('id, full_name, country_code')
    .in('id', uniqueIds);
  (data ?? []).forEach((row) => {
    nameMap.set(row.id, row);
  });
  return nameMap;
}

function requireServiceClient(res) {
  const adminClient = getSupabaseAdminClient();
  if (!adminClient) {
    res.status(503).json({
      success: false,
      code: 'SERVICE_ROLE_NOT_CONFIGURED',
      message:
        'Privileged admin operation requires SUPABASE_SERVICE_ROLE_KEY in backend/.env.',
    });
    return null;
  }
  return adminClient;
}

function getCapabilities(req, res) {
  return res.status(200).json({
    success: true,
    authenticated: true,
    userId: req.user.id,
    role: 'ADMIN',
    serviceRoleConfigured: hasServiceRoleConfig(),
    disputeRpcAvailable: true,
    verificationStorageConfigured: false,
    accountStatusControlAvailable: hasServiceRoleConfig(),
    translationManagementAvailable: hasServiceRoleConfig(),
  });
}

async function getOverview(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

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
      adminClient.from('profiles').select('id', { count: 'exact', head: true }),
      adminClient.from('user_roles').select('role'),
      adminClient.from('jobs').select('id, status'),
      adminClient.from('applications').select('id, status'),
      adminClient.from('employment_records').select('id, employment_status'),
      adminClient.from('job_reports').select('id, report_status'),
      adminClient.from('verification_records').select('id, verification_status'),
      adminClient
        .from('employment_disputes')
        .select('id, status, category, title, created_at')
        .order('created_at', { ascending: false }),
      adminClient.from('moderation_appeals').select('id, status'),
      adminClient.from('reviews').select('id', { count: 'exact', head: true }),
      adminClient.from('user_blocks').select('id', { count: 'exact', head: true }),
      adminClient
        .from('audit_logs')
        .select('id, actor_user_id, action, entity_type, entity_id, metadata, created_at')
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    const errors = [
      profilesRes.error,
      rolesRes.error,
      jobsRes.error,
      applicationsRes.error,
      employmentsRes.error,
      reportsRes.error,
      verificationsRes.error,
      disputesRes.error,
      appealsRes.error,
      reviewsRes.error,
      blocksRes.error,
      auditRes.error,
    ].filter(Boolean);
    if (errors.length > 0) throw errors[0];

    const roleRows = rolesRes.data ?? [];
    const jobRows = jobsRes.data ?? [];
    const appRows = applicationsRes.data ?? [];
    const empRows = employmentsRes.data ?? [];
    const reportRows = reportsRes.data ?? [];
    const verifRows = verificationsRes.data ?? [];
    const disputeRows = disputesRes.data ?? [];
    const appealRows = appealsRes.data ?? [];

    const jobsByStatus = jobRows.reduce((acc, row) => {
      acc[row.status] = (acc[row.status] || 0) + 1;
      return acc;
    }, {});

    const authSnapshot = await fetchSafeAuthUsersMap(adminClient);
    let activeUsersCount = null;
    let suspendedUsersCount = null;
    if (authSnapshot.available) {
      let active = 0;
      let suspended = 0;
      authSnapshot.byId.forEach((entry) => {
        if (entry.is_suspended) suspended += 1;
        else active += 1;
      });
      activeUsersCount = active;
      suspendedUsersCount = suspended;
    }

    return res.status(200).json({
      success: true,
      data: {
        scope: 'PLATFORM_WIDE',
        totalProfilesVisible: profilesRes.count ?? 0,
        activeUsersCount,
        suspendedUsersCount,
        authStatusSupported: authSnapshot.available,
        workerRoleCountVisible: roleRows.filter((r) => r.role === 'JOB_SEEKER').length,
        recruiterRoleCountVisible: roleRows.filter((r) => r.role === 'RECRUITER').length,
        adminRoleCountVisible: roleRows.filter((r) => r.role === 'ADMIN').length,
        totalJobsVisible: jobRows.length,
        publishedJobsCount: jobsByStatus.PUBLISHED || 0,
        jobsByStatus,
        totalApplicationsVisible: appRows.length,
        activeEmploymentsVisible: empRows.filter((e) =>
          ['OFFERED', 'CONFIRMED', 'JOINED'].includes(e.employment_status)
        ).length,
        totalEmploymentsVisible: empRows.length,
        pendingReportsVisible: reportRows.filter((r) => r.report_status === 'PENDING').length,
        totalReportsVisible: reportRows.length,
        pendingVerificationsVisible: verifRows.filter(
          (v) => v.verification_status === 'PENDING'
        ).length,
        totalVerificationsVisible: verifRows.length,
        openDisputesCount: disputeRows.filter((d) =>
          ['OPEN', 'UNDER_REVIEW', 'WAITING_FOR_RESPONSE', 'ESCALATED'].includes(d.status)
        ).length,
        totalDisputesCount: disputeRows.length,
        recentDisputes: disputeRows.slice(0, 5),
        pendingAppealsVisible: appealRows.filter((a) => a.status === 'PENDING').length,
        totalAppealsVisible: appealRows.length,
        reviewsCountVisible: reviewsRes.count ?? 0,
        blocksCountVisible: blocksRes.count ?? 0,
        recentAuditLogs: (auditRes.data ?? []).map((log) => ({
          ...log,
          metadata: sanitizeAuditMetadata(log.metadata),
        })),
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function listUsers(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { from, to, page, pageSize } = clampPagination(
      req.query.page,
      req.query.pageSize,
      100
    );

    const [profilesRes, rolesRes, reviewsRes, blocksRes] = await Promise.all([
      adminClient
        .from('profiles')
        .select(
          'id, full_name, phone, country_code, preferred_language, onboarding_completed_at, created_at, updated_at',
          { count: 'exact' }
        )
        .order('created_at', { ascending: false })
        .range(from, to),
      adminClient.from('user_roles').select('user_id, role, created_at'),
      adminClient.from('reviews').select('id, reviewer_id, reviewee_id, rating, created_at'),
      adminClient.from('user_blocks').select('id, blocker_id, blocked_user_id, reason, created_at'),
    ]);

    const firstError =
      profilesRes.error || rolesRes.error || reviewsRes.error || blocksRes.error;
    if (firstError) throw firstError;

    const authSnapshot = await fetchSafeAuthUsersMap(adminClient);

    const rolesByUser = new Map();
    (rolesRes.data ?? []).forEach((r) => {
      const list = rolesByUser.get(r.user_id) || [];
      list.push(r.role);
      rolesByUser.set(r.user_id, list);
    });

    const users = (profilesRes.data ?? []).map((p) => {
      const authMeta = authSnapshot.byId.get(p.id) || null;
      return {
        ...p,
        roles: rolesByUser.get(p.id) || [],
        email: authMeta?.email || null,
        email_confirmed_at: authMeta?.email_confirmed_at || null,
        last_sign_in_at: authMeta?.last_sign_in_at || null,
        banned_until: authMeta?.banned_until || null,
        is_suspended: authMeta?.is_suspended ?? false,
      };
    });

    return res.status(200).json({
      success: true,
      page,
      pageSize,
      totalCount: profilesRes.count ?? users.length,
      authStatusSupported: authSnapshot.available,
      data: {
        users,
        reviews: reviewsRes.data ?? [],
        blocks: blocksRes.data ?? [],
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function getUserDetail(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_USER_ID',
        message: 'User ID must be a valid UUID.',
      });
    }

    const [profileRes, rolesRes, workerRes, recruiterRes, verifRes, jobsCountRes, appsCountRes, reportsRes] =
      await Promise.all([
        adminClient
          .from('profiles')
          .select(
            'id, full_name, phone, country_code, preferred_language, onboarding_completed_at, created_at, updated_at'
          )
          .eq('id', id)
          .maybeSingle(),
        adminClient.from('user_roles').select('role, created_at').eq('user_id', id),
        adminClient.from('worker_profiles').select('*').eq('user_id', id).maybeSingle(),
        adminClient.from('recruiter_profiles').select('*').eq('user_id', id).maybeSingle(),
        adminClient
          .from('verification_records')
          .select('*')
          .eq('user_id', id)
          .order('created_at', { ascending: false }),
        adminClient
          .from('jobs')
          .select('id', { count: 'exact', head: true })
          .eq('recruiter_id', id),
        adminClient
          .from('applications')
          .select('id', { count: 'exact', head: true })
          .eq('worker_id', id),
        adminClient
          .from('job_reports')
          .select('id, reporter_id, reported_user_id')
          .or(`reporter_id.eq.${id},reported_user_id.eq.${id}`),
      ]);

    const firstError =
      profileRes.error ||
      rolesRes.error ||
      workerRes.error ||
      recruiterRes.error ||
      verifRes.error;
    if (firstError) throw firstError;

    if (!profileRes.data) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'User profile not found.',
      });
    }

    let safeAuthMeta = null;
    if (adminClient.auth?.admin?.getUserById) {
      try {
        const { data: authRes } = await adminClient.auth.admin.getUserById(id);
        if (authRes?.user) {
          safeAuthMeta = {
            email: authRes.user.email || null,
            email_confirmed_at: authRes.user.email_confirmed_at || null,
            last_sign_in_at: authRes.user.last_sign_in_at || null,
            banned_until: authRes.user.banned_until || null,
            is_suspended: isAuthUserSuspended(authRes.user),
          };
        }
      } catch {
        safeAuthMeta = null;
      }
    }

    const reportRows = reportsRes?.data ?? [];
    return res.status(200).json({
      success: true,
      data: {
        profile: {
          ...profileRes.data,
          ...(safeAuthMeta || {}),
        },
        roles: (rolesRes.data ?? []).map((r) => r.role),
        workerProfile: workerRes.data ?? null,
        recruiterProfile: recruiterRes.data ?? null,
        verificationRecords: verifRes.data ?? [],
        activitySummary: {
          jobsPostedCount: jobsCountRes?.count ?? 0,
          applicationsSubmittedCount: appsCountRes?.count ?? 0,
          reportsFiledCount: reportRows.filter((r) => r.reporter_id === id).length,
          reportsReceivedCount: reportRows.filter((r) => r.reported_user_id === id).length,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function updateUserAccountStatus(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { id } = req.params;
    const { action, reason } = req.body || {};

    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_USER_ID',
        message: 'User ID must be a valid UUID.',
      });
    }

    if (id === req.user.id) {
      return res.status(403).json({
        success: false,
        code: 'SELF_MODERATION_FORBIDDEN',
        message: 'Administrators cannot suspend or reactivate their own account.',
      });
    }

    if (!['SUSPEND', 'REACTIVATE'].includes(action)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_ACTION',
        message: 'action must be either SUSPEND or REACTIVATE.',
      });
    }

    const reasonCheck = cleanRequiredText(reason, 'Moderation reason', {
      minLength: 5,
      maxLength: 500,
    });
    if (reasonCheck.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_REASON',
        message: reasonCheck.error,
      });
    }

    const { data: targetRoles, error: rolesErr } = await adminClient
      .from('user_roles')
      .select('role')
      .eq('user_id', id);
    if (rolesErr) throw rolesErr;

    if ((targetRoles ?? []).some((r) => r.role === 'ADMIN')) {
      return res.status(403).json({
        success: false,
        code: 'ADMIN_TARGET_FORBIDDEN',
        message: 'Administrator accounts cannot be suspended from User Management.',
      });
    }

    if (!adminClient.auth?.admin?.updateUserById) {
      return res.status(503).json({
        success: false,
        code: 'AUTH_ADMIN_UNAVAILABLE',
        message: 'Supabase Auth admin user status API is unavailable in this environment.',
      });
    }

    const { data: updatedAuth, error: updateErr } =
      await adminClient.auth.admin.updateUserById(id, {
        ban_duration: action === 'SUSPEND' ? '876000h' : 'none',
      });

    if (updateErr) {
      return res.status(400).json({
        success: false,
        code: 'ACCOUNT_STATUS_UPDATE_FAILED',
        message: updateErr.message || 'Unable to update user account status.',
      });
    }

    const isSuspended = isAuthUserSuspended(updatedAuth?.user) || action === 'SUSPEND';
    await recordAuditLog({
      actorUserId: req.user.id,
      action: action === 'SUSPEND' ? 'ADMIN_USER_SUSPENDED' : 'ADMIN_USER_REACTIVATED',
      entityType: 'profiles',
      entityId: id,
      metadata: {
        target_user_id: id,
        action,
        reason: reasonCheck.value,
      },
    });

    return res.status(200).json({
      success: true,
      data: {
        userId: id,
        action,
        is_suspended: action === 'SUSPEND' ? isSuspended : false,
        banned_until: updatedAuth?.user?.banned_until || null,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function listJobs(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const [jobsRes, reportsRes, translationsRes] = await Promise.all([
      adminClient
        .from('jobs')
        .select(
          'id, recruiter_id, title, status, urgent, employment_type, work_mode, vacancies, filled_vacancies, city, state_region, country_code, created_at, published_at, expires_at'
        )
        .order('created_at', { ascending: false })
        .limit(200),
      adminClient.from('job_reports').select('id, job_id, report_status'),
      adminClient.from('job_translations').select('job_id, language_tag'),
    ]);

    if (jobsRes.error) throw jobsRes.error;
    if (reportsRes.error) throw reportsRes.error;

    const jobRows = jobsRes.data ?? [];
    const recruiterIds = jobRows.map((j) => j.recruiter_id);
    const [profileMap, recruiterRes] = await Promise.all([
      fetchProfileNameMap(adminClient, recruiterIds),
      recruiterIds.length > 0
        ? adminClient
            .from('recruiter_profiles')
            .select('user_id, recruiter_type, business_name, verification_status')
            .in('user_id', Array.from(new Set(recruiterIds.filter((v) => isValidUuid(v)))))
        : Promise.resolve({ data: [] }),
    ]);

    const recruiterMap = new Map();
    (recruiterRes?.data ?? []).forEach((rp) => {
      recruiterMap.set(rp.user_id, rp);
    });

    const reportsByJob = new Map();
    (reportsRes.data ?? []).forEach((rep) => {
      if (!rep.job_id) return;
      reportsByJob.set(rep.job_id, (reportsByJob.get(rep.job_id) || 0) + 1);
    });

    const translationsByJob = new Map();
    (translationsRes?.data ?? []).forEach((tr) => {
      if (!tr.job_id) return;
      const set = translationsByJob.get(tr.job_id) || new Set();
      set.add(tr.language_tag);
      translationsByJob.set(tr.job_id, set);
    });

    const rows = jobRows.map((job) => {
      const rp = recruiterMap.get(job.recruiter_id);
      const prof = profileMap.get(job.recruiter_id);
      return {
        ...job,
        visible_report_count: reportsByJob.get(job.id) || 0,
        translation_count: translationsByJob.get(job.id)?.size || 0,
        recruiter_name: prof?.full_name || null,
        recruiter_business_name: rp?.business_name || null,
        recruiter_type: rp?.recruiter_type || null,
        recruiter_verification_status: rp?.verification_status || null,
      };
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

async function updateJobStatus(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { id } = req.params;
    const { status, reason } = req.body || {};

    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_JOB_ID',
        message: 'Job ID must be a valid UUID.',
      });
    }
    if (!ALLOWED_JOB_MOD_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_STATUS',
        message: `Status must be one of: ${ALLOWED_JOB_MOD_STATUSES.join(', ')}.`,
      });
    }

    const reasonCheck = cleanRequiredText(reason, 'Moderation reason', {
      minLength: 5,
      maxLength: 500,
    });
    if (reasonCheck.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_REASON',
        message: reasonCheck.error,
      });
    }

    const updatePayload = {
      status,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await adminClient
      .from('jobs')
      .update(updatePayload)
      .eq('id', id)
      .select('id, recruiter_id, title, status, updated_at')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Job listing not found.',
      });
    }

    if (data.recruiter_id) {
      await createServerNotification({
        userId: data.recruiter_id,
        notificationType: 'MODERATION_UPDATE',
        title: `Listing status updated to ${status}`,
        message: `Moderator update for "${data.title}": ${reasonCheck.value}`,
        relatedJobId: data.id,
      });
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'ADMIN_JOB_STATUS_UPDATED',
      entityType: 'jobs',
      entityId: id,
      metadata: { next_status: status, reason: reasonCheck.value },
    });

    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function listModerationData(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const [reportsRes, riskRes, dupRes, jobsRes] = await Promise.all([
      adminClient
        .from('job_reports')
        .select(
          'id, job_id, reported_user_id, reporter_id, reason, description, report_status, created_at, jobs ( id, title, status )'
        )
        .order('created_at', { ascending: false }),
      adminClient
        .from('job_risk_assessments')
        .select(
          'id, job_id, risk_score, risk_level, detected_signals, review_status, reviewed_by, reviewed_at, created_at, jobs ( id, title, status )'
        )
        .order('created_at', { ascending: false }),
      adminClient
        .from('job_duplicate_checks')
        .select(
          'id, job_id, possible_duplicate_job_id, similarity_score, detection_reason, review_status, created_at'
        )
        .order('created_at', { ascending: false }),
      adminClient
        .from('jobs')
        .select('id, title, status, urgent, city, country_code, created_at')
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    const firstError =
      reportsRes.error || riskRes.error || dupRes.error || jobsRes.error;
    if (firstError) throw firstError;

    const reportRows = reportsRes.data ?? [];
    const userIds = reportRows.flatMap((r) => [r.reporter_id, r.reported_user_id]);
    const nameMap = await fetchProfileNameMap(adminClient, userIds);

    const enrichedReports = reportRows.map((rep) => ({
      ...rep,
      report_scope: rep.job_id ? 'JOB_REPORT' : 'USER_REPORT',
      reporter_name: nameMap.get(rep.reporter_id)?.full_name || null,
      reported_user_name: rep.reported_user_id
        ? nameMap.get(rep.reported_user_id)?.full_name || null
        : null,
    }));

    return res.status(200).json({
      success: true,
      data: {
        reports: enrichedReports,
        riskAssessments: riskRes.data ?? [],
        duplicateChecks: dupRes.data ?? [],
        jobs: jobsRes.data ?? [],
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function updateReportStatus(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { id } = req.params;
    const { report_status: reportStatus, notes } = req.body || {};

    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_REPORT_ID',
        message: 'Report ID must be a valid UUID.',
      });
    }
    if (!ALLOWED_REPORT_STATUSES.includes(reportStatus)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_STATUS',
        message: `report_status must be one of: ${ALLOWED_REPORT_STATUSES.join(', ')}.`,
      });
    }

    const cleanNotes = cleanOptionalText(notes, 1000);
    if (['RESOLVED', 'DISMISSED'].includes(reportStatus) && !cleanNotes) {
      return res.status(400).json({
        success: false,
        code: 'NOTES_REQUIRED',
        message: 'Moderation decision notes are required when resolving or dismissing a report.',
      });
    }

    const { data, error } = await adminClient
      .from('job_reports')
      .update({ report_status: reportStatus })
      .eq('id', id)
      .select('id, job_id, reporter_id, report_status, reason, description, created_at')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Job report not found.',
      });
    }

    if (data.reporter_id) {
      await createServerNotification({
        userId: data.reporter_id,
        notificationType: 'REPORT_UPDATE',
        title: `Safety report marked ${reportStatus}`,
        message: `Your submitted safety report (${data.reason}) status is now ${reportStatus}.`,
        relatedJobId: data.job_id || null,
      });
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'ADMIN_JOB_REPORT_REVIEWED',
      entityType: 'job_reports',
      entityId: id,
      metadata: {
        job_id: data.job_id,
        report_status: reportStatus,
        notes: cleanNotes,
      },
    });

    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function listVerifications(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    let rows = null;
    let hasPrivateBucket = false;

    const ext022Res = await adminClient
      .from('verification_records')
      .select(EXTENDED_022_SELECT)
      .order('created_at', { ascending: false });

    if (!ext022Res.error) {
      rows = ext022Res.data ?? [];
      hasPrivateBucket = true;
    } else if (/does not exist|column/i.test(ext022Res.error.message || '')) {
      const ext020Res = await adminClient
        .from('verification_records')
        .select(STORAGE_020_SELECT)
        .order('created_at', { ascending: false });

      if (!ext020Res.error) {
        rows = ext020Res.data ?? [];
        hasPrivateBucket = true;
      } else if (/does not exist|column/i.test(ext020Res.error.message || '')) {
        const baseRes = await adminClient
          .from('verification_records')
          .select(BASE_003_SELECT)
          .order('created_at', { ascending: false });
        if (baseRes.error) throw baseRes.error;
        rows = baseRes.data ?? [];
        hasPrivateBucket = false;
      } else {
        throw ext020Res.error;
      }
    } else {
      throw ext022Res.error;
    }
    const userIds = Array.from(new Set(rows.map((r) => r.user_id).filter(isValidUuid)));
    const [profileMap, recruiterRes] = await Promise.all([
      fetchProfileNameMap(adminClient, userIds),
      userIds.length > 0
        ? adminClient
            .from('recruiter_profiles')
            .select('user_id, recruiter_type, business_name, country_code, city')
            .in('user_id', userIds)
        : Promise.resolve({ data: [] }),
    ]);

    const recruiterMap = new Map();
    (recruiterRes?.data ?? []).forEach((rp) => {
      recruiterMap.set(rp.user_id, rp);
    });

    const countByUser = new Map();
    const recordsByUserType = new Map();
    rows.forEach((r) => {
      countByUser.set(r.user_id, (countByUser.get(r.user_id) || 0) + 1);
      const scopeKey = `${r.user_id}:${r.verification_type}`;
      if (!recordsByUserType.has(scopeKey)) {
        recordsByUserType.set(scopeKey, []);
      }
      recordsByUserType.get(scopeKey).push({
        id: r.id,
        verification_status: r.verification_status,
        notes: r.notes || null,
        rejection_reason: r.rejection_reason || null,
        reviewer_id: r.reviewer_id || null,
        reviewed_at: r.reviewed_at || r.verified_at || null,
        created_at: r.created_at,
      });
    });

    const enriched = rows.map((r) => {
      const prof = profileMap.get(r.user_id);
      const rp = recruiterMap.get(r.user_id);
      const scopeHistory = recordsByUserType.get(`${r.user_id}:${r.verification_type}`) || [];
      const payload = r.submission_payload && typeof r.submission_payload === 'object'
        ? r.submission_payload
        : {};
      const advisoryFlags = [];
      if (r.expires_at && new Date(r.expires_at).getTime() <= Date.now()) {
        advisoryFlags.push('Document validity / expiry date is in the past.');
      }
      if (!r.document_path && !(Array.isArray(r.evidence_files) && r.evidence_files.length > 0)) {
        advisoryFlags.push('No private document file attached yet.');
      }

      return {
        ...r,
        applicant_name: prof?.full_name || null,
        applicant_country_code: prof?.country_code || rp?.country_code || null,
        recruiter_type: rp?.recruiter_type || null,
        business_name: rp?.business_name || null,
        submission_count: countByUser.get(r.user_id) || 1,
        has_private_document_bucket: hasPrivateBucket,
        parsed_metadata: payload,
        review_history: scopeHistory,
        advisory_summary: {
          advisoryOnly: true,
          flagsCount: advisoryFlags.length,
          flags: advisoryFlags,
        },
      };
    });

    return res.status(200).json({ success: true, data: enriched });
  } catch (err) {
    return next(err);
  }
}

async function getVerificationHistory(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_VERIFICATION_ID',
        message: 'Verification ID must be a valid UUID.',
      });
    }

    const { data: target, error: targetErr } = await adminClient
      .from('verification_records')
      .select('id, user_id, verification_type')
      .eq('id', id)
      .maybeSingle();

    if (targetErr) throw targetErr;
    if (!target) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Verification record not found.',
      });
    }

    const [{ rows: userRecords }, auditRes] = await Promise.all([
      fetchUserVerificationRecordsCompat(adminClient, target.user_id),
      adminClient
        .from('audit_logs')
        .select('id, actor_id:actor_user_id, action, entity_id, metadata, created_at')
        .eq('entity_type', 'verification_records')
        .order('created_at', { ascending: false })
        .limit(100),
    ]);

    if (auditRes.error) throw auditRes.error;
    const relatedRecordIds = new Set(
      userRecords
        .filter((r) => r.verification_type === target.verification_type || r.id === id)
        .map((r) => r.id)
    );

    const recordHistory = userRecords.filter((r) => relatedRecordIds.has(r.id));
    const auditHistory = (auditRes?.data ?? []).filter((a) => relatedRecordIds.has(a.entity_id));

    return res.status(200).json({
      success: true,
      data: {
        verificationId: id,
        verificationType: target.verification_type,
        submissions: recordHistory,
        auditEvents: auditHistory,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function inspectVerificationWithAi(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_VERIFICATION_ID',
        message: 'Verification ID must be a valid UUID.',
      });
    }

    const { data: vrRow, error: vrErr } = await adminClient
      .from('verification_records')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (vrErr) throw vrErr;
    if (!vrRow) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Verification record not found.',
      });
    }

    const [rpRes, profRes, otherDocsRes] = await Promise.all([
      adminClient
        .from('recruiter_profiles')
        .select('recruiter_type, business_name, country_code')
        .eq('user_id', vrRow.user_id)
        .maybeSingle(),
      adminClient
        .from('profiles')
        .select('country_code')
        .eq('id', vrRow.user_id)
        .maybeSingle(),
      vrRow.document_name
        ? adminClient
            .from('verification_records')
            .select('id, user_id, document_name, document_size')
            .eq('document_name', vrRow.document_name)
            .limit(10)
        : Promise.resolve({ data: [] }),
    ]);

    const payload = vrRow.submission_payload && typeof vrRow.submission_payload === 'object'
      ? vrRow.submission_payload
      : {};

    const inspection = await inspectVerificationDocument({
      userId: vrRow.user_id,
      verificationType: vrRow.verification_type,
      claimedDocType: payload.documentType || cleanOptionalText(req.body?.claimedDocType, 160) || '',
      issuingAuthority: payload.issuingAuthority || cleanOptionalText(req.body?.issuingAuthority, 160) || '',
      countryCode:
        payload.countryCode || rpRes?.data?.country_code || profRes?.data?.country_code || '',
      jurisdiction: payload.jurisdiction || '',
      recruiterType: rpRes?.data?.recruiter_type || 'INDIVIDUAL',
      categoryName: payload.categoryName || '',
      workMode: payload.workMode || 'ONSITE',
      businessName: rpRes?.data?.business_name || '',
      expiresAt: vrRow.expires_at || null,
      documentName: vrRow.document_name || '',
      documentMimeType: vrRow.document_mime_type || '',
      documentSize: vrRow.document_size || null,
      extractedTextSummary: cleanOptionalText(req.body?.extractedTextSummary, 2500) || vrRow.notes || '',
      otherUsersDocuments: otherDocsRes?.data ?? [],
    });

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'ADMIN_VERIFICATION_AI_INSPECTED',
      entityType: 'verification_records',
      entityId: id,
      metadata: {
        source: inspection.source,
        flagsCount:
          inspection.missingFields.length +
          inspection.inconsistencyFlags.length +
          inspection.duplicateSignals.length +
          inspection.alterationSignals.length,
        advisoryOnly: true,
      },
    });

    return res.status(200).json({
      success: true,
      data: inspection,
    });
  } catch (err) {
    return next(err);
  }
}

async function updateVerificationDecision(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;
    const { id } = req.params;
    const { verification_status: rawStatus, action, notes, expires_at: expiry } = req.body || {};
    const nextStatus = rawStatus || REVIEW_ACTION_TO_STATUS[String(action || '').trim().toUpperCase()] || '';
    if (!isValidUuid(id)) return res.status(400).json({success:false,code:'INVALID_VERIFICATION_ID',message:'Verification ID must be a valid UUID.'});
    if (!['VERIFIED','REJECTED','CHANGES_REQUESTED','EXPIRED'].includes(nextStatus)) {
      return res.status(400).json({success:false,code:'INVALID_STATUS',message:'Choose a valid review decision.'});
    }
    const cleanNotes = cleanOptionalText(notes, 1000);
    if (['REJECTED','CHANGES_REQUESTED'].includes(nextStatus) && !cleanNotes) {
      return res.status(400).json({success:false,code:'NOTES_REQUIRED',message:'Please provide a clear rejection reason or correction instructions.'});
    }
    if (expiry != null && (typeof expiry !== 'string' || !Number.isFinite(Date.parse(expiry)))) {
      return res.status(400).json({success:false,code:'INVALID_EXPIRY',message:'Expiry must be a valid date.'});
    }
    const {data,error} = await adminClient.rpc('admin_review_verification', {
      p_actor_id:req.user.id, p_record_id:id, p_status:nextStatus, p_notes:cleanNotes,
      p_expires_at:expiry == null ? null : new Date(expiry).toISOString(),
    });
    if (error) {
      if (['PGRST202','42883'].includes(error.code)) {
        return res.status(503).json({success:false,code:'DATABASE_UPGRADE_REQUIRED',message:'Transactional verification upgrade is required before reviewing applications.'});
      }
      if (error.code === '42501') {
        const self = error.message === 'Self verification forbidden';
        return res.status(403).json({success:false,code:self ? 'SELF_VERIFICATION_FORBIDDEN' : 'FORBIDDEN',message:self ? 'Administrators cannot review their own application.' : 'Review permission denied.'});
      }
      if (error.code === 'P0002') return res.status(404).json({success:false,code:'NOT_FOUND',message:'Verification record not found.'});
      if (error.code === '55000') return res.status(409).json({success:false,code:'NOT_REVIEWABLE',message:error.message});
      if (nextStatus === 'CHANGES_REQUESTED' && error.code === '23514' && String(error.message).includes('verification_records_verification_status_check')) {
        return res.status(503).json({success:false,code:'DATABASE_STATUS_CONSTRAINT_UPGRADE_REQUIRED',message:'Database verification status constraint must be upgraded.'});
      }
      if (error.code === '22023') return res.status(400).json({success:false,code:'INVALID_DECISION',message:'Invalid verification decision, notes or expiry.'});
      throw error;
    }
    if (!data?.id) throw new Error('Verification transaction returned no result');
    return res.status(200).json({success:true,data});
  } catch (err) { return next(err); }
}

async function getVerificationDocumentUrl(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_VERIFICATION_ID',
        message: 'Verification ID must be a valid UUID.',
      });
    }

    const { data: vrRow, error: vrErr } = await adminClient
      .from('verification_records')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (vrErr) throw vrErr;
    if (!vrRow) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Verification record not found.',
      });
    }

    const requestedPath = typeof req.query?.path === 'string' && req.query.path.trim()
      ? req.query.path.trim()
      : vrRow.document_path;

    const evidenceList = Array.isArray(vrRow.evidence_files) ? vrRow.evidence_files : [];
    const matchingEvidence = evidenceList.find((item) => item?.path === requestedPath);
    const isLinkedPath =
      requestedPath &&
      (requestedPath === vrRow.document_path || Boolean(matchingEvidence));

    if (!isLinkedPath) {
      return res.status(404).json({
        success: false,
        code: 'DOCUMENT_NOT_FOUND',
        message: 'No matching verification document is attached to this record.',
      });
    }

    const expectedPrefix = `${vrRow.user_id}/${vrRow.id}/`;
    if (!String(requestedPath).startsWith(expectedPrefix)) {
      return res.status(403).json({
        success: false,
        code: 'INVALID_DOCUMENT_PATH',
        message: 'Stored document path failed ownership validation.',
      });
    }

    const { data: signedData, error: signErr } = await adminClient.storage
      .from('verification-documents')
      .createSignedUrl(requestedPath, 60);

    if (signErr || !signedData?.signedUrl) {
      throw signErr || new Error('Unable to generate signed review URL.');
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'ADMIN_VERIFICATION_DOCUMENT_ACCESSED',
      entityType: 'verification_records',
      entityId: id,
      metadata: {
        target_user_id: vrRow.user_id,
        evidence_path: requestedPath,
      },
    });

    return res.status(200).json({
      success: true,
      data: {
        signedUrl: signedData.signedUrl,
        expiresIn: 60,
        documentName:
          matchingEvidence?.name || vrRow.document_name || 'verification-document',
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function listDisputes(req, res, next) {
  try {
    const client =
      getSupabaseAdminClient() || createSupabaseUserClient(req.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        code: 'DB_UNAVAILABLE',
        message: 'Supabase client unavailable.',
      });
    }

    const { data, error } = await client
      .from('employment_disputes')
      .select(
        'id, employment_record_id, reporter_id, reported_user_id, category, title, description, evidence_paths, status, admin_notes, resolution, resolved_by, resolved_at, created_at, updated_at'
      )
      .order('created_at', { ascending: false });

    if (error) throw error;
    return res.status(200).json({ success: true, data: data ?? [] });
  } catch (err) {
    return next(err);
  }
}

async function resolveDispute(req, res, next) {
  try {
    const { id } = req.params;
    const {
      new_status: newStatus,
      admin_notes: adminNotes,
      resolution,
    } = req.body || {};

    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DISPUTE_ID',
        message: 'Dispute ID must be a valid UUID.',
      });
    }
    if (!ALLOWED_DISPUTE_STATUSES.includes(newStatus)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_STATUS',
        message: `new_status must be one of: ${ALLOWED_DISPUTE_STATUSES.join(', ')}.`,
      });
    }

    const cleanResolution = cleanOptionalText(resolution, 2000);
    if (['RESOLVED', 'REJECTED'].includes(newStatus) && !cleanResolution) {
      return res.status(400).json({
        success: false,
        code: 'RESOLUTION_REQUIRED',
        message: 'A resolution explanation is required when resolving or rejecting a dispute.',
      });
    }

    const cleanNotes = cleanOptionalText(adminNotes, 2000);

    // Execute existing SECURITY DEFINER RPC as the verified ADMIN user
    const userClient = createSupabaseUserClient(req.accessToken);
    const { data, error } = await userClient.rpc('resolve_employment_dispute', {
      p_dispute_id: id,
      p_new_status: newStatus,
      p_admin_notes: cleanNotes,
      p_resolution: cleanResolution,
    });

    if (error) {
      return res.status(400).json({
        success: false,
        code: 'DISPUTE_RESOLUTION_FAILED',
        message: error.message || 'Unable to resolve employment dispute.',
      });
    }

    const adminClient = getSupabaseAdminClient();
    if (adminClient) {
      const { data: disputeInfo } = await adminClient
        .from('employment_disputes')
        .select('reporter_id, reported_user_id, title')
        .eq('id', id)
        .maybeSingle();
      if (disputeInfo) {
        const msg = `Employment dispute "${disputeInfo.title}" updated to ${newStatus}.`;
        await Promise.all([
          createServerNotification({
            userId: disputeInfo.reporter_id,
            notificationType: 'DISPUTE_UPDATE',
            title: `Dispute ${newStatus}`,
            message: msg,
          }),
          createServerNotification({
            userId: disputeInfo.reported_user_id,
            notificationType: 'DISPUTE_UPDATE',
            title: `Dispute ${newStatus}`,
            message: msg,
          }),
        ]);
      }
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'ADMIN_DISPUTE_UPDATED',
      entityType: 'employment_disputes',
      entityId: id,
      metadata: {
        new_status: newStatus,
        has_resolution: Boolean(cleanResolution),
      },
    });

    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function listAppeals(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { data, error } = await adminClient
      .from('moderation_appeals')
      .select(
        'id, user_id, job_id, reason, details, status, admin_notes, created_at, updated_at, jobs ( id, title, status )'
      )
      .order('created_at', { ascending: false });

    if (error) throw error;
    const rows = data ?? [];
    const userIds = Array.from(new Set(rows.map((r) => r.user_id).filter(isValidUuid)));
    const [profileMap, recruiterRes] = await Promise.all([
      fetchProfileNameMap(adminClient, userIds),
      userIds.length > 0
        ? adminClient
            .from('recruiter_profiles')
            .select('user_id, business_name, recruiter_type')
            .in('user_id', userIds)
        : Promise.resolve({ data: [] }),
    ]);

    const recruiterMap = new Map();
    (recruiterRes?.data ?? []).forEach((rp) => {
      recruiterMap.set(rp.user_id, rp);
    });

    const enriched = rows.map((row) => {
      const prof = profileMap.get(row.user_id);
      const rp = recruiterMap.get(row.user_id);
      return {
        ...row,
        appeal_scope: row.job_id ? 'JOB' : 'ACCOUNT',
        appellant_name: prof?.full_name || null,
        appellant_business_name: rp?.business_name || null,
        appellant_recruiter_type: rp?.recruiter_type || null,
      };
    });

    return res.status(200).json({ success: true, data: enriched });
  } catch (err) {
    return next(err);
  }
}

async function updateAppealDecision(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { id } = req.params;
    const { status, admin_notes: adminNotes } = req.body || {};

    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_APPEAL_ID',
        message: 'Appeal ID must be a valid UUID.',
      });
    }
    if (!ALLOWED_APPEAL_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_STATUS',
        message: `status must be one of: ${ALLOWED_APPEAL_STATUSES.join(', ')}.`,
      });
    }

    const cleanNotes = cleanOptionalText(adminNotes, 1500);
    if (['APPROVED', 'REJECTED'].includes(status) && !cleanNotes) {
      return res.status(400).json({
        success: false,
        code: 'NOTES_REQUIRED',
        message: 'Admin decision notes are required when approving or rejecting an appeal.',
      });
    }

    const { data, error } = await adminClient
      .from('moderation_appeals')
      .update({
        status,
        admin_notes: cleanNotes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select(
        'id, user_id, job_id, reason, details, status, admin_notes, created_at, updated_at'
      )
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Moderation appeal not found.',
      });
    }

    await createServerNotification({
      userId: data.user_id,
      notificationType: 'APPEAL_UPDATE',
      title: `Moderation appeal ${status}`,
      message: cleanNotes
        ? `Your appeal status is ${status}: ${cleanNotes}`
        : `Your moderation appeal status is now ${status}.`,
      relatedJobId: data.job_id || null,
    });

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'ADMIN_APPEAL_DECISION',
      entityType: 'moderation_appeals',
      entityId: id,
      metadata: { status, notes: cleanNotes },
    });

    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function updateRiskReview(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { id } = req.params;
    const { review_status: reviewStatus, notes } = req.body || {};

    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_RISK_ID',
        message: 'Risk assessment ID must be a valid UUID.',
      });
    }
    if (!ALLOWED_RISK_STATUSES.includes(reviewStatus)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_STATUS',
        message: `review_status must be one of: ${ALLOWED_RISK_STATUSES.join(', ')}.`,
      });
    }

    const { data, error } = await adminClient
      .from('job_risk_assessments')
      .update({
        review_status: reviewStatus,
        reviewed_by: req.user.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select(
        'id, job_id, risk_score, risk_level, detected_signals, review_status, reviewed_by, reviewed_at, created_at'
      )
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Risk assessment not found.',
      });
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'ADMIN_RISK_REVIEWED',
      entityType: 'job_risk_assessments',
      entityId: id,
      metadata: {
        job_id: data.job_id,
        review_status: reviewStatus,
        notes: cleanOptionalText(notes, 500),
      },
    });

    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function updateDuplicateReview(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { id } = req.params;
    const { review_status: reviewStatus, notes } = req.body || {};

    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DUPLICATE_ID',
        message: 'Duplicate check ID must be a valid UUID.',
      });
    }
    if (!ALLOWED_DUPLICATE_STATUSES.includes(reviewStatus)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_STATUS',
        message: `review_status must be one of: ${ALLOWED_DUPLICATE_STATUSES.join(', ')}.`,
      });
    }

    const { data, error } = await adminClient
      .from('job_duplicate_checks')
      .update({ review_status: reviewStatus })
      .eq('id', id)
      .select(
        'id, job_id, possible_duplicate_job_id, similarity_score, detection_reason, review_status, created_at'
      )
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Duplicate check record not found.',
      });
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'ADMIN_DUPLICATE_REVIEWED',
      entityType: 'job_duplicate_checks',
      entityId: id,
      metadata: {
        job_id: data.job_id,
        review_status: reviewStatus,
        notes: cleanOptionalText(notes, 500),
      },
    });

    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function listTranslations(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const [jobsRes, translationsRes] = await Promise.all([
      adminClient
        .from('jobs')
        .select(
          'id, recruiter_id, title, description, requirements, status, country_code, city, created_at, updated_at'
        )
        .order('created_at', { ascending: false })
        .limit(150),
      adminClient
        .from('job_translations')
        .select(
          'id, job_id, language_tag, translated_title, translated_description, translated_requirements, created_at'
        )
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

    const items = (jobsRes.data ?? []).map((job) => {
      const translations = translationsByJob.get(job.id) || [];
      const existingTags = translations.map((tr) => tr.language_tag);
      const missingTags = SUPPORTED_TRANSLATION_LANGUAGES.filter(
        (tag) => tag !== 'en' && !existingTags.includes(tag)
      );
      return {
        ...job,
        source_language: 'en',
        translations,
        existing_languages: existingTags,
        missing_languages: missingTags,
      };
    });

    return res.status(200).json({
      success: true,
      supportedLanguages: SUPPORTED_TRANSLATION_LANGUAGES,
      data: items,
    });
  } catch (err) {
    return next(err);
  }
}

async function saveJobTranslation(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { jobId } = req.params;
    const {
      language_tag: rawLang,
      translated_title: rawTitle,
      translated_description: rawDesc,
      translated_requirements: rawReqs,
      notes,
    } = req.body || {};

    if (!isValidUuid(jobId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_JOB_ID',
        message: 'Job ID must be a valid UUID.',
      });
    }

    const languageTag = typeof rawLang === 'string' ? rawLang.trim().toLowerCase() : '';
    if (!SUPPORTED_TRANSLATION_LANGUAGES.includes(languageTag)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_LANGUAGE_TAG',
        message: `language_tag must be one of: ${SUPPORTED_TRANSLATION_LANGUAGES.join(', ')}.`,
      });
    }

    const translatedTitle = cleanOptionalText(rawTitle, 300);
    const translatedDescription = cleanOptionalText(rawDesc, 8000);
    const translatedRequirements = cleanOptionalText(rawReqs, 4000);

    if (!translatedTitle && !translatedDescription && !translatedRequirements) {
      return res.status(400).json({
        success: false,
        code: 'TRANSLATION_CONTENT_REQUIRED',
        message: 'Provide at least a translated title, description, or requirements.',
      });
    }

    const { data: jobRow, error: jobErr } = await adminClient
      .from('jobs')
      .select('id, title')
      .eq('id', jobId)
      .maybeSingle();

    if (jobErr) throw jobErr;
    if (!jobRow) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Target job listing not found.',
      });
    }

    const { data: existingRow, error: checkErr } = await adminClient
      .from('job_translations')
      .select('id')
      .eq('job_id', jobId)
      .eq('language_tag', languageTag)
      .maybeSingle();

    if (checkErr) throw checkErr;

    let savedRow;
    let operation;
    if (existingRow) {
      const { data: updated, error: updErr } = await adminClient
        .from('job_translations')
        .update({
          translated_title: translatedTitle,
          translated_description: translatedDescription,
          translated_requirements: translatedRequirements,
        })
        .eq('id', existingRow.id)
        .select(
          'id, job_id, language_tag, translated_title, translated_description, translated_requirements, created_at'
        )
        .single();
      if (updErr) throw updErr;
      savedRow = updated;
      operation = 'UPDATED';
    } else {
      const { data: inserted, error: insErr } = await adminClient
        .from('job_translations')
        .insert({
          job_id: jobId,
          language_tag: languageTag,
          translated_title: translatedTitle,
          translated_description: translatedDescription,
          translated_requirements: translatedRequirements,
        })
        .select(
          'id, job_id, language_tag, translated_title, translated_description, translated_requirements, created_at'
        )
        .single();
      if (insErr) throw insErr;
      savedRow = inserted;
      operation = 'CREATED';
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'ADMIN_JOB_TRANSLATION_SAVED',
      entityType: 'job_translations',
      entityId: savedRow?.id || jobId,
      metadata: {
        job_id: jobId,
        language_tag: languageTag,
        operation,
        notes: cleanOptionalText(notes, 300),
      },
    });

    return res.status(200).json({
      success: true,
      operation,
      data: savedRow,
    });
  } catch (err) {
    return next(err);
  }
}

async function listAuditLogs(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { from, to } = clampPagination(req.query.page, req.query.pageSize, 100);
    const { data, error } = await adminClient
      .from('audit_logs')
      .select('id, actor_user_id, action, entity_type, entity_id, metadata, created_at')
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) throw error;
    const sanitized = (data ?? []).map((row) => ({
      ...row,
      metadata: sanitizeAuditMetadata(row.metadata),
    }));
    return res.status(200).json({ success: true, data: sanitized });
  } catch (err) {
    return next(err);
  }
}

function resolveServerDateBounds({ preset = 'all', from = '', to = '' } = {}) {
  const now = new Date();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  if (preset === 'all') {
    return { preset: 'all', startMs: null, endMs: null };
  }
  if (preset === 'custom') {
    const s = from ? new Date(`${from}T00:00:00`).getTime() : null;
    const e = to ? new Date(`${to}T23:59:59.999`).getTime() : null;
    const validS = s && !Number.isNaN(s) ? s : null;
    const validE = e && !Number.isNaN(e) ? e : null;
    return { preset: 'custom', startMs: validS, endMs: validE };
  }
  const daysByPreset = { '7d': 7, '30d': 30, '90d': 90, '365d': 365 };
  const days = daysByPreset[preset] || 30;
  const start = new Date(now);
  start.setDate(start.getDate() - (days - 1));
  start.setHours(0, 0, 0, 0);
  return { preset, startMs: start.getTime(), endMs: endOfToday.getTime() };
}

function inServerBounds(iso, bounds) {
  if (!bounds || (bounds.startMs === null && bounds.endMs === null)) return true;
  if (!iso) return false;
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return false;
  if (bounds.startMs !== null && ms < bounds.startMs) return false;
  if (bounds.endMs !== null && ms > bounds.endMs) return false;
  return true;
}

function countField(rows, field, seedKeys = []) {
  const acc = {};
  seedKeys.forEach((k) => {
    acc[k] = 0;
  });
  rows.forEach((r) => {
    const key = r?.[field] || 'UNKNOWN';
    acc[key] = (acc[key] || 0) + 1;
  });
  return acc;
}

async function getAnalytics(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const bounds = resolveServerDateBounds({
      preset: cleanOptionalText(req.query.preset, 20) || '30d',
      from: cleanOptionalText(req.query.from, 20) || '',
      to: cleanOptionalText(req.query.to, 20) || '',
    });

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
      adminClient
        .from('profiles')
        .select('id, country_code, onboarding_completed_at, created_at'),
      adminClient.from('user_roles').select('user_id, role, created_at'),
      adminClient
        .from('jobs')
        .select(
          'id, category_id, custom_category, status, vacancies, filled_vacancies, country_code, employment_type, work_mode, created_at, published_at'
        ),
      adminClient.from('countries').select('country_code, country_name'),
      adminClient.from('job_categories').select('id, name'),
      adminClient.from('applications').select('id, job_id, status, applied_at'),
      adminClient
        .from('interviews')
        .select('id, application_id, interview_mode, status, scheduled_at, created_at'),
      adminClient
        .from('employment_records')
        .select(
          'id, employment_status, agreed_salary, currency_code, payment_frequency, created_at'
        ),
      adminClient.from('job_reports').select('id, report_status, reason, created_at'),
      adminClient
        .from('verification_records')
        .select('id, verification_status, created_at'),
      adminClient
        .from('employment_disputes')
        .select('id, status, category, created_at'),
      adminClient.from('moderation_appeals').select('id, status, created_at'),
      adminClient.from('job_risk_assessments').select('id, risk_level, review_status, created_at'),
      adminClient.from('job_duplicate_checks').select('id, review_status, created_at'),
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

    const workerUserIds = new Set(roles.filter((r) => r.role === 'JOB_SEEKER').map((r) => r.user_id));
    const recruiterUserIds = new Set(roles.filter((r) => r.role === 'RECRUITER').map((r) => r.user_id));
    const adminUserIds = new Set(roles.filter((r) => r.role === 'ADMIN').map((r) => r.user_id));

    const jobsInRange = jobs.filter((j) => inServerBounds(j.created_at, bounds));
    const appsInRange = applications.filter((a) => inServerBounds(a.applied_at, bounds));
    const interviewsInRange = interviews.filter((i) => inServerBounds(i.created_at, bounds));
    const employmentsInRange = employments.filter((e) => inServerBounds(e.created_at, bounds));
    const reportsInRange = reports.filter((r) => inServerBounds(r.created_at, bounds));

    const activeVacancies = jobs
      .filter((j) => j.status === 'PUBLISHED')
      .reduce((sum, j) => sum + Math.max(0, (j.vacancies || 0) - (j.filled_vacancies || 0)), 0);
    const totalVacancies = jobs.reduce((sum, j) => sum + (j.vacancies || 0), 0);
    const filledVacancies = jobs.reduce((sum, j) => sum + (j.filled_vacancies || 0), 0);

    const countryCounts = new Map();
    jobsInRange.forEach((j) => {
      const code = j.country_code || 'UNSPECIFIED';
      const label = countryNameMap.get(code) || code;
      countryCounts.set(label, (countryCounts.get(label) || 0) + 1);
    });

    const categoryCounts = new Map();
    jobsInRange.forEach((j) => {
      const label =
        (j.category_id && categoryNameMap.get(j.category_id)) ||
        j.custom_category ||
        'Uncategorized';
      categoryCounts.set(label, (categoryCounts.get(label) || 0) + 1);
    });

    return res.status(200).json({
      success: true,
      data: {
        scope: 'PLATFORM_WIDE',
        users: {
          totalRegistered: profiles.length,
          onboardedCount: profiles.filter((p) => Boolean(p.onboarding_completed_at)).length,
          newInRange: profiles.filter((p) => inServerBounds(p.created_at, bounds)).length,
          workers: workerUserIds.size,
          recruiters: recruiterUserIds.size,
          admins: adminUserIds.size,
          dualRoleUsers: [...workerUserIds].filter((id) => recruiterUserIds.has(id)).length,
        },
        jobs: {
          total: jobs.length,
          inRange: jobsInRange.length,
          byStatus: countField(jobs, 'status', ALLOWED_JOB_MOD_STATUSES.concat(['FILLED', 'EXPIRED'])),
          byStatusInRange: countField(jobsInRange, 'status', ALLOWED_JOB_MOD_STATUSES.concat(['FILLED', 'EXPIRED'])),
          activeVacancies,
          filledVacancies,
          totalVacancies,
        },
        applications: {
          total: applications.length,
          inRange: appsInRange.length,
          byStatus: countField(appsInRange, 'status', [
            'APPLIED',
            'SHORTLISTED',
            'INTERVIEW',
            'ACCEPTED',
            'REJECTED',
            'WITHDRAWN',
            'JOINED',
            'COMPLETED',
          ]),
          rowsInRange: appsInRange.map((a) => ({ applied_at: a.applied_at, status: a.status })),
        },
        interviews: {
          total: interviews.length,
          inRange: interviewsInRange.length,
          byStatus: countField(interviewsInRange, 'status', [
            'SCHEDULED',
            'RESCHEDULED',
            'COMPLETED',
            'CANCELLED',
          ]),
          byMode: countField(interviewsInRange, 'interview_mode', ['ONLINE', 'PHONE', 'IN_PERSON']),
        },
        employments: {
          total: employments.length,
          inRange: employmentsInRange.length,
          byStatus: countField(employmentsInRange, 'employment_status', [
            'OFFERED',
            'CONFIRMED',
            'JOINED',
            'COMPLETED',
            'CANCELLED',
          ]),
          rowsInRange: employmentsInRange.map((e) => ({
            created_at: e.created_at,
            employment_status: e.employment_status,
            agreed_salary: e.agreed_salary,
            currency_code: e.currency_code,
          })),
        },
        moderation: {
          reportsByStatus: countField(reports, 'report_status', ALLOWED_REPORT_STATUSES),
          reportsInRange: reportsInRange.length,
          verificationsByStatus: countField(verifications, 'verification_status', ALLOWED_VERIFICATION_STATUSES),
          verificationsInRange: verifications.filter((v) => inServerBounds(v.created_at, bounds)).length,
          disputesByStatus: countField(disputes, 'status', ['OPEN', ...ALLOWED_DISPUTE_STATUSES, 'WITHDRAWN']),
          appealsByStatus: countField(appeals, 'status', ALLOWED_APPEAL_STATUSES),
          appealsInRange: appeals.filter((a) => inServerBounds(a.created_at, bounds)).length,
          riskByStatus: countField(risks, 'review_status', ALLOWED_RISK_STATUSES),
          duplicatesByStatus: countField(duplicates, 'review_status', ALLOWED_DUPLICATE_STATUSES),
        },
        countryDistribution: Array.from(countryCounts.entries())
          .map(([label, count]) => ({ label, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 10),
        categoryDistribution: Array.from(categoryCounts.entries())
          .map(([label, count]) => ({ label, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 10),
        profilesDatedRows: profiles
          .filter((p) => inServerBounds(p.created_at, bounds))
          .map((p) => ({ created_at: p.created_at })),
        jobsDatedRows: jobsInRange.map((j) => ({ created_at: j.created_at, status: j.status })),
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function reconcileFailedJobNotifications(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const rawLimit = Number(req.body?.limit);
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1
        ? Math.min(100, Math.round(rawLimit))
        : 25;

    const { data, error } = await adminClient.rpc(
      'reconcile_failed_job_notifications',
      { p_limit: limit }
    );

    if (error) throw error;

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'ADMIN_NOTIFICATIONS_RECONCILE_TRIGGERED',
      entityType: 'notifications',
      entityId: null,
      metadata: data || { limit },
    });

    return res.status(200).json({
      success: true,
      data: data || { processed_jobs: 0, total_notified: 0, failed_retries: 0 },
    });
  } catch (err) {
    return next(err);
  }
}

const ALLOWED_SUPPORT_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];

async function listSupportRequests(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { data, error } = await adminClient
      .from('support_requests')
      .select(
        'id, user_id, contact_name, reply_email, topic, subject, message, status, admin_notes, resolved_by, resolved_at, created_at, updated_at'
      )
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) throw error;
    return res.status(200).json({ success: true, data: data ?? [] });
  } catch (err) {
    return next(err);
  }
}

async function updateSupportRequestStatus(req, res, next) {
  try {
    const adminClient = requireServiceClient(res);
    if (!adminClient) return undefined;

    const { id } = req.params;
    const { status, admin_notes: adminNotes } = req.body || {};

    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_SUPPORT_ID',
        message: 'Support request ID must be a valid UUID.',
      });
    }

    if (!ALLOWED_SUPPORT_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_STATUS',
        message: `status must be one of: ${ALLOWED_SUPPORT_STATUSES.join(', ')}.`,
      });
    }

    const cleanNotes = cleanOptionalText(adminNotes, 1500);
    const nowIso = new Date().toISOString();
    const isClosing = status === 'RESOLVED' || status === 'CLOSED';

    const { data, error } = await adminClient
      .from('support_requests')
      .update({
        status,
        admin_notes: cleanNotes,
        resolved_by: isClosing ? req.user.id : null,
        resolved_at: isClosing ? nowIso : null,
        updated_at: nowIso,
      })
      .eq('id', id)
      .select(
        'id, user_id, contact_name, reply_email, topic, subject, message, status, admin_notes, resolved_by, resolved_at, created_at, updated_at'
      )
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Support request not found.',
      });
    }

    await createServerNotification({
      userId: data.user_id,
      notificationType: 'ACCOUNT_ALERT',
      title: `Support request ${status}`,
      message: `Your support request "${data.subject}" status is now ${status}.`,
    });

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'ADMIN_SUPPORT_REQUEST_UPDATED',
      entityType: 'support_requests',
      entityId: id,
      metadata: { status },
    });

    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getCapabilities,
  getOverview,
  getAnalytics,
  listUsers,
  getUserDetail,
  updateUserAccountStatus,
  listJobs,
  updateJobStatus,
  listModerationData,
  updateReportStatus,
  listVerifications,
  getVerificationHistory,
  inspectVerificationWithAi,
  getVerificationDocumentUrl,
  updateVerificationDecision,
  listDisputes,
  resolveDispute,
  listAppeals,
  updateAppealDecision,
  updateRiskReview,
  updateDuplicateReview,
  listTranslations,
  saveJobTranslation,
  listAuditLogs,
  reconcileFailedJobNotifications,
  listSupportRequests,
  updateSupportRequestStatus,
};
