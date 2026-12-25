const {
  RECRUITER_LEVEL_TYPES,
  evaluateRecruiterVerificationSummary,
} = require('./recruiterVerification');
const {
  evaluateDynamicJobVerificationCompliance,
} = require('./verificationRequirements');

const EXTENDED_022_SELECT =
  'id, user_id, verification_type, verification_status, verified_at, expires_at, reviewer_id, notes, created_at, document_path, document_name, document_mime_type, document_size, verification_level, submission_payload, admin_notes, rejection_reason, reviewed_at, evidence_files, reverification_due_at';

const STORAGE_020_SELECT =
  'id, user_id, verification_type, verification_status, verified_at, expires_at, reviewer_id, notes, created_at, document_path, document_name, document_mime_type, document_size';

const BASE_003_SELECT =
  'id, user_id, verification_type, verification_status, verified_at, expires_at, reviewer_id, notes, created_at';

async function fetchUserVerificationRecordsCompat(client, userId) {
  const res022 = await client
    .from('verification_records')
    .select(EXTENDED_022_SELECT)
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (!res022.error) {
    return {
      rows: res022.data ?? [],
      documentStorageConfigured: true,
      extendedSchema: true,
    };
  }

  if (!/does not exist|column/i.test(res022.error.message || '')) {
    throw res022.error;
  }

  const res020 = await client
    .from('verification_records')
    .select(STORAGE_020_SELECT)
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (!res020.error) {
    return {
      rows: res020.data ?? [],
      documentStorageConfigured: true,
      extendedSchema: false,
    };
  }

  if (!/does not exist|column/i.test(res020.error.message || '')) {
    throw res020.error;
  }

  const res003 = await client
    .from('verification_records')
    .select(BASE_003_SELECT)
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (res003.error) throw res003.error;

  return {
    rows: res003.data ?? [],
    documentStorageConfigured: false,
    extendedSchema: false,
  };
}

/**
 * Computes authoritative recruiter aggregate status across Level 1, Level 2, and Level 3.
 * Never marks a recruiter VERIFIED unless ALL THREE required levels are active and unexpired.
 */
function computeAggregateRecruiterStatus(records = [], nowMs = Date.now()) {
  const safeRecords = Array.isArray(records) ? records : records ? [records] : [];
  const summary = evaluateRecruiterVerificationSummary(safeRecords, nowMs);
  const combined = [...safeRecords].filter(r=>r.verification_type==='COMBINED_RECRUITER_VERIFICATION').sort((a,b)=>Date.parse(b.created_at||0)-Date.parse(a.created_at||0)||String(b.id).localeCompare(String(a.id)))[0];
  if (combined) {
    const status = combined.verification_status==='VERIFIED' && (combined.submission_payload?.evidenceUploadComplete!==true || (combined.expires_at && !(Date.parse(combined.expires_at)>nowMs))) ? 'EXPIRED' : combined.verification_status;
    return {summary,aggregateStatus:status,combined};
  }
  const levelTypes = new Set(Object.values(RECRUITER_LEVEL_TYPES));
  const hasAnyLevelRecord = safeRecords.some((r) => levelTypes.has(r.verification_type));

  if (hasAnyLevelRecord) {
    return { summary, aggregateStatus: summary.aggregateStatus };
  }

  // Fallback for pre-Phase-3 legacy single recruiter verification records
  const legacyTypes = new Set([
    'INDIVIDUAL_RECRUITER',
    'BUSINESS_REGISTRATION',
    'ORGANIZATION_REGISTRATION',
  ]);
  const legacy = safeRecords.find((r) => legacyTypes.has(r.verification_type));
  if (!legacy) {
    return { summary, aggregateStatus: 'UNVERIFIED' };
  }
  const legacyStatus = legacy.verification_status;
  if (
    legacyStatus === 'VERIFIED' &&
    legacy.expires_at &&
    new Date(legacy.expires_at).getTime() <= nowMs
  ) {
    return { summary, aggregateStatus: 'EXPIRED' };
  }
  return { summary, aggregateStatus: legacyStatus || 'UNVERIFIED' };
}

async function getRecruiterEligibilityState(client, userId) {
  const [{ rows, documentStorageConfigured, extendedSchema }, rpRes, roleRes] =
    await Promise.all([
      fetchUserVerificationRecordsCompat(client, userId),
      client
        .from('recruiter_profiles')
        .select('user_id, recruiter_type, business_name, country_code, city, website, verification_status')
        .eq('user_id', userId)
        .maybeSingle(),
      client
        .from('user_roles')
        .select('role')
        .eq('user_id', userId)
        .eq('role', 'RECRUITER')
        .maybeSingle(),
    ]);

  if (rpRes.error) throw rpRes.error;
  if (roleRes.error) throw roleRes.error;

  const { summary, aggregateStatus, combined } = computeAggregateRecruiterStatus(rows);

  let blockingLevels = [summary.level1, summary.level2, summary.level3]
    .filter((lvl) => !lvl.isApproved)
    .map((lvl) => ({
      level: lvl.level,
      verificationType: lvl.verificationType,
      status: lvl.effectiveStatus,
      rejectionReason: lvl.record?.rejection_reason || lvl.record?.notes || null,
    }));

  const hasRecruiterRole = Boolean(roleRes.data?.role);
  const recruiterProfile = rpRes.data || null;
  const isFullyVerified =
    hasRecruiterRole &&
    Boolean(recruiterProfile) &&
    recruiterProfile.verification_status === 'VERIFIED' &&
    Boolean(combined && aggregateStatus === 'VERIFIED' && combined.submission_payload?.recruiterType === recruiterProfile.recruiter_type && combined.submission_payload?.countryCode === recruiterProfile.country_code?.trim());

  blockingLevels = isFullyVerified ? [] : [{ level: null, verificationType:'COMBINED_RECRUITER_VERIFICATION',
    status: combined ? aggregateStatus : 'UNSUBMITTED', rejectionReason: combined?.rejection_reason || combined?.notes || null }];
  return {
    hasRecruiterRole,
    recruiterProfile,
    records: rows,
    summary,
    aggregateStatus,
    isFullyVerified,
    blockingLevels,
    documentStorageConfigured,
    extendedSchema,
  };
}

/**
 * Evaluates recruiter account + dynamic job-category/jurisdiction/work-mode verification
 * eligibility prior to publishing a job.
 */
async function evaluateJobPublishEligibility(client, userId, jobContext = {}) {
  const baseState = await getRecruiterEligibilityState(client, userId);

  let categoryName = jobContext.categoryName || '';
  if (jobContext.categoryId) {
    const catRes = await client.from('job_categories').select('name').eq('id', jobContext.categoryId).maybeSingle();
    if (catRes.error) throw Object.assign(new Error('Unable to look up job category.'), {statusCode:503});
    if (!catRes.data?.name) throw Object.assign(new Error('The selected job category does not exist.'), {statusCode:400});
    categoryName = catRes.data.name;
  }

  const recruiterType = baseState.recruiterProfile?.recruiter_type || 'BUSINESS';
  const countryCode =
    jobContext.countryCode || baseState.recruiterProfile?.country_code || '';

  const dynamicCompliance = evaluateDynamicJobVerificationCompliance({
    recruiterType,
    countryCode,
    accountCountryCode: baseState.recruiterProfile?.country_code || '',
    jurisdiction: jobContext.jurisdiction || '',
    categoryName,
    customCategory: jobContext.customCategory || '',
    workMode: jobContext.workMode || 'ONSITE',
    employmentType: jobContext.employmentType || 'FULL_TIME',
    verificationRecords: baseState.records,
  });

  // Preserve strict baseline verification gate while requiring category/country evidence
  // whenever a specialized or regulated category applies.
  const categorySpecificMissing = dynamicCompliance.blockingRequirements.filter(
    (item) => item.verificationType === 'JOB_CATEGORY_EVIDENCE'
  );

  const eligibleToPublish =
    baseState.isFullyVerified && categorySpecificMissing.length === 0;

  return {
    ...baseState,
    dynamicCompliance,
    categorySpecificMissing,
    eligibleToPublish,
  };
}

module.exports = {
  EXTENDED_022_SELECT,
  STORAGE_020_SELECT,
  BASE_003_SELECT,
  fetchUserVerificationRecordsCompat,
  computeAggregateRecruiterStatus,
  getRecruiterEligibilityState,
  evaluateJobPublishEligibility,
};
