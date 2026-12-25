import { authenticatedApiFetch } from '../../../config/api';
import { getPrototypeRecruiterVerification, isPrototypeId } from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';
import {
  RECRUITER_LEVEL_TYPES,
  evaluateRecruiterVerificationSummary,
  validateLevel1Input,
  validateLevel2Input,
  validateLevel3Input,
} from '../utils/recruiterVerification';
import {
  isSafeVerificationDocPath,
  sanitizeStorageFilename,
  validateVerificationDocumentFile,
} from '../../../shared/utils/storageValidation';

export { RECRUITER_LEVEL_TYPES, validateVerificationDocumentFile };

export const JOB_REPORT_REASONS = [
  'Misleading or inaccurate job details',
  'Suspected scam or fraudulent listing',
  'Discriminatory or abusive content',
  'Unsafe or illegal work conditions',
  'Duplicate or spam job posting',
  'Harassment or inappropriate behavior',
  'Other',
];

export const USER_REPORT_REASONS = [
  'Harassment or inappropriate behavior',
  'Impersonation or fake identity',
  'Demanding upfront fees or off-platform payments',
  'Suspected scam or misleading claims',
  'Spam or abusive solicitation',
  'Other',
];

export const VERIFICATION_TYPES = [
  { value: 'IDENTITY_BASIC', roleScope: 'ANY' },
  { value: 'WORKER_IDENTITY', roleScope: 'WORKER' },
  { value: 'INDIVIDUAL_RECRUITER', roleScope: 'RECRUITER' },
  { value: 'BUSINESS_REGISTRATION', roleScope: 'RECRUITER' },
  { value: 'ORGANIZATION_REGISTRATION', roleScope: 'RECRUITER' },
];

export const DISPUTE_CATEGORIES = [
  'UNPAID_WAGES',
  'FALSE_JOB_DESCRIPTION',
  'WORKPLACE_MISCONDUCT',
  'CONTRACT_VIOLATION',
  'UNFAIR_CANCELLATION',
  'SAFETY_CONCERN',
  'OTHER',
];

/**
 * Submits an employment review via the SECURITY DEFINER RPC `submit_employment_review`.
 * Allowed only when employment_status is JOINED or COMPLETED.
 */
export async function submitEmploymentReview({ employmentId, rating, comment }) {
  if (!employmentId || isPrototypeId(employmentId)) {
    throw new Error('Reviews can only be saved in the database for live employment records.');
  }
  const numericRating = Number(rating);
  if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
    throw new Error('Please select a star rating between 1 and 5.');
  }

  const { data, error } = await supabase.rpc('submit_employment_review', {
    p_employment_id: employmentId,
    p_rating: numericRating,
    p_comment: comment?.trim() || null,
  });

  if (error) throw error;
  return data;
}

/**
 * Fetches reviews involving the authenticated user (given and received)
 * along with completed employment count and verification records.
 */
export async function fetchMyTrustAndReviews(userId) {
  if (!userId || isPrototypeId(userId)) {
    return {
      receivedReviews: [],
      givenReviews: [],
      averageRating: null,
      reviewCount: 0,
      completedEmploymentCount: 0,
      verificationRecords: [],
    };
  }

  const [reviewsRes, completedWorkerRes, completedRecruiterRes, verifRes] =
    await Promise.all([
      supabase
        .from('reviews')
        .select('id, employment_record_id, reviewer_id, reviewee_id, rating, comment, created_at')
        .or(`reviewer_id.eq.${userId},reviewee_id.eq.${userId}`)
        .order('created_at', { ascending: false }),
      supabase
        .from('employment_records')
        .select('id', { count: 'exact', head: true })
        .eq('worker_id', userId)
        .eq('employment_status', 'COMPLETED'),
      supabase
        .from('employment_records')
        .select('id', { count: 'exact', head: true })
        .eq('recruiter_id', userId)
        .eq('employment_status', 'COMPLETED'),
      supabase
        .from('verification_records')
        .select(
          'id, user_id, verification_type, verification_status, verified_at, expires_at, notes, created_at'
        )
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
    ]);

  if (reviewsRes.error) throw reviewsRes.error;
  if (completedWorkerRes.error) throw completedWorkerRes.error;
  if (completedRecruiterRes.error) throw completedRecruiterRes.error;
  if (verifRes.error) throw verifRes.error;

  const allReviews = reviewsRes.data ?? [];
  const receivedReviews = allReviews.filter((r) => r.reviewee_id === userId);
  const givenReviews = allReviews.filter((r) => r.reviewer_id === userId);

  const reviewCount = receivedReviews.length;
  const averageRating =
    reviewCount > 0
      ? Number(
          (
            receivedReviews.reduce((sum, r) => sum + Number(r.rating || 0), 0) /
            reviewCount
          ).toFixed(1)
        )
      : null;

  return {
    receivedReviews,
    givenReviews,
    averageRating,
    reviewCount,
    completedEmploymentCount:
      (completedWorkerRes.count ?? 0) + (completedRecruiterRes.count ?? 0),
    verificationRecords: verifRes.data ?? [],
  };
}

/**
 * Fetches reviews for a specific list of employment_record IDs involving the current user.
 */
export async function fetchReviewsForEmployments(employmentIds = []) {
  const realIds = (employmentIds || []).filter((id) => id && !isPrototypeId(id));
  if (!realIds.length) return [];
  const { data, error } = await supabase
    .from('reviews')
    .select('id, employment_record_id, reviewer_id, reviewee_id, rating, comment, created_at')
    .in('employment_record_id', realIds);

  if (error) throw error;
  return data ?? [];
}

/**
 * Fetches the authenticated user's verification records and backend capability metadata.
 */
export async function fetchMyVerifications(userId) {
  if (!userId) return { records: [], documentStorageConfigured: false };
  try {
    const res = await authenticatedApiFetch('/api/trust/verifications/me');
    return {
      records: res?.data ?? [],
      documentStorageConfigured: Boolean(res?.documentStorageConfigured),
    };
  } catch {
    const { data, error } = await supabase
      .from('verification_records')
      .select(
        'id, user_id, verification_type, verification_status, verified_at, expires_at, notes, created_at'
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return {
      records: data ?? [],
      documentStorageConfigured: false,
    };
  }
}

/**
 * Submits a verification request via the trusted Express backend.
 * Client-side direct inserts are blocked by RLS (verification_records is SELECT-only).
 */
export async function submitVerificationRequest({
  verificationType,
  details,
  jurisdiction = '',
  countryCode = '',
  categoryName = '',
  categoryBucket = '',
  workMode = '',
  documentType = '',
  issuingAuthority = '',
  expiresAt = null,
  submissionPayload = null,
  documentFile = null,
}) {
  if (documentFile) {
    const fileError = validateVerificationDocumentFile(documentFile);
    if (fileError) {
      throw new Error(fileError);
    }
  }

  const res = await authenticatedApiFetch('/api/trust/verifications', {
    method: 'POST',
    body: {
      verification_type: verificationType,
      details,
      jurisdiction,
      country_code: countryCode || undefined,
      category_name: categoryName || undefined,
      category_bucket: categoryBucket || undefined,
      work_mode: workMode || undefined,
      document_type: documentType || undefined,
      issuing_authority: issuingAuthority || undefined,
      expires_at: expiresAt || undefined,
      ...(submissionPayload ? { submission_payload: submissionPayload } : {}),
    },
  });
  const created = res?.data || null;
  if (!created?.id || !documentFile) {
    return created;
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required to upload verification document.');
  }

  const uniqueId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const safeName = sanitizeStorageFilename(documentFile.name, 'verification.pdf');
  const storagePath = `${user.id}/${created.id}/${uniqueId}_${safeName}`;

  const { error: uploadErr } = await supabase.storage
    .from('verification-documents')
    .upload(storagePath, documentFile, {
      contentType: documentFile.type || undefined,
      upsert: false,
    });

  if (uploadErr) {
    throw new Error(
      uploadErr?.message ||
        'Verification request created, but document upload failed.'
    );
  }

  const attachRes = await authenticatedApiFetch(
    `/api/trust/verifications/${created.id}/document`,
    {
      method: 'POST',
      body: {
        document_path: storagePath,
        document_name: documentFile.name,
        document_mime_type: documentFile.type || 'application/pdf',
        document_size: documentFile.size,
      },
    }
  );

  return attachRes?.data || created;
}

/**
 * Generates a short-lived (60s) signed preview URL for the user's own active verification document.
 * Never returns permanent public URLs and blocks REJECTED/EXPIRED downloads.
 */
export async function fetchMyVerificationDocumentUrl(verificationRecord) {
  if (!verificationRecord?.id || !verificationRecord?.document_path) {
    throw new Error('No verification document attached.');
  }

  try {
    const res = await authenticatedApiFetch(
      `/api/trust/verifications/${verificationRecord.id}/document-url`
    );
    if (res?.data?.signedUrl) {
      return res.data.signedUrl;
    }
  } catch (err) {
    if (err?.status && [400, 401, 403, 404, 429].includes(err.status)) {
      throw err;
    }
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  const isUnexpiredVerified =
    verificationRecord.verification_status === 'VERIFIED' &&
    (!verificationRecord.expires_at ||
      new Date(verificationRecord.expires_at).getTime() > Date.now());
  if (verificationRecord.verification_status !== 'PENDING' && !isUnexpiredVerified) {
    throw new Error('Documents on rejected or expired verification records cannot be downloaded.');
  }

  if (
    !isSafeVerificationDocPath(
      verificationRecord.document_path,
      user.id,
      verificationRecord.id
    )
  ) {
    throw new Error('Invalid verification document path.');
  }

  const { data, error } = await supabase.storage
    .from('verification-documents')
    .createSignedUrl(verificationRecord.document_path, 60);

  if (error || !data?.signedUrl) {
    throw error || new Error('Unable to generate verification document preview URL.');
  }

  return data.signedUrl;
}

/**
 * Fetches 3-level recruiter verification status cleanly from Express backend when available,
 * falling back to read-only Supabase verification_records evaluation.
 */
export async function fetchRecruiterVerificationWorkspace(userId) {
  if (!userId) {
    return {
      summary: evaluateRecruiterVerificationSummary([]),
      aggregateStatus: 'UNVERIFIED',
      isFullyVerified: false,
      records: [],
      recruiterProfile: null,
      providerMode: 'MOCK_SIMULATED',
      documentStorageConfigured: false,
      backendReachable: false,
    };
  }

  if (isPrototypeId(userId)) {
    const pv = getPrototypeRecruiterVerification(userId);
    const isVerified = pv?.status === 'APPROVED';
    return {
      summary: evaluateRecruiterVerificationSummary([]),
      aggregateStatus: isVerified ? 'VERIFIED' : pv?.status || 'NOT_SUBMITTED',
      isFullyVerified: isVerified,
      records: [],
      recruiterProfile: null,
      providerMode: 'MOCK_SIMULATED',
      documentStorageConfigured: false,
      backendReachable: false,
    };
  }

  const res = await authenticatedApiFetch('/api/trust/recruiter-verification/status');
  if (!res?.data) throw new Error('Verification status unavailable.');
  return {...res.data, backendReachable:true};
}

/**
 * Submits Level 1, Level 2, or Level 3 recruiter verification through the trusted Express backend
 * and attaches any private evidence objects into `verification-documents`.
 */
export async function submitCombinedRecruiterVerification(fields, files) {
  const descriptors = await Promise.all(files.map(async ({file,kind})=>{
    const error = validateVerificationDocumentFile(file);
    if (error) throw new Error(error);
    const hash = await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
    return {name:file.name,mime_type:file.type,size:file.size,kind,sha256:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')};
  }));
  const {data:record} = await authenticatedApiFetch('/api/trust/recruiter-verification/combined',{method:'POST',body:{fields,files:descriptors}});
  const manifest = record?.submission_payload?.manifest;
  if (!record?.id || manifest?.length!==files.length) throw new Error('Invalid verification upload response.');
  for (let i=0;i<files.length;i++) {
    const {error}=await supabase.storage.from('verification-documents').upload(manifest[i].path,files[i].file,{contentType:files[i].file.type,upsert:false});
    // A prior attempt may have uploaded this same object. Completion validates hash and size.
    if(error && String(error.statusCode||error.status)!=='409' && !/already exists|duplicate/i.test(error.message||'')) throw error;
  }
  const result=await authenticatedApiFetch('/api/trust/recruiter-verification/'+record.id+'/complete',{method:'POST',body:{}});
  return result.data;
}
export async function cancelCombinedVerification(id) {
  return authenticatedApiFetch('/api/trust/recruiter-verification/'+id+'/cancel',{method:'POST',body:{}});
}

export async function submitRecruiterVerificationLevel({
  level,
  payload = {},
  primaryFile = null,
  officePhotos = [],
  walkthroughVideo = null,
}) {
  const numLevel = Number(level);
  if (numLevel === 1) {
    const err = validateLevel1Input(payload, primaryFile);
    if (err) throw new Error(err);
  } else if (numLevel === 2) {
    const err = validateLevel2Input(payload, primaryFile, { requireDocument: true });
    if (err) throw new Error(err);
  } else if (numLevel === 3) {
    const err = validateLevel3Input(payload, {
      officePhotos,
      walkthroughVideo,
      requirePhoto: true,
    });
    if (err) throw new Error(err);
  } else {
    throw new Error('Invalid verification level.');
  }

  const res = await authenticatedApiFetch('/api/trust/recruiter-verification/submit', {
    method: 'POST',
    body: { level: numLevel, payload },
  });
  let record = res?.data || null;
  if (!record?.id) {
    return record;
  }

  const filesToUpload = [];
  if (primaryFile) {
    filesToUpload.push({
      file: primaryFile,
      kind: numLevel === 1 ? 'IDENTITY_DOCUMENT' : 'COMPANY_DOCUMENT',
    });
  }
  if (Array.isArray(officePhotos)) {
    officePhotos.forEach((photo) => {
      filesToUpload.push({ file: photo, kind: 'OFFICE_PHOTO' });
    });
  }
  if (walkthroughVideo) {
    filesToUpload.push({ file: walkthroughVideo, kind: 'WALKTHROUGH_VIDEO' });
  }

  if (filesToUpload.length === 0) {
    return record;
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required to upload verification evidence.');
  }

  for (const item of filesToUpload) {
    const file = item.file;
    const uniqueId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const safeName = sanitizeStorageFilename(file.name, 'evidence');
    const storagePath = `${user.id}/${record.id}/${uniqueId}_${safeName}`;

    const { error: uploadErr } = await supabase.storage
      .from('verification-documents')
      .upload(storagePath, file, {
        contentType: file.type || undefined,
        upsert: false,
      });

    if (uploadErr) {
      throw new Error(
        uploadErr?.message ||
          'Verification record created, but uploading private evidence to Storage failed.'
      );
    }

    const attachRes = await authenticatedApiFetch(
      `/api/trust/recruiter-verification/${record.id}/evidence`,
      {
        method: 'POST',
        body: {
          document_path: storagePath,
          document_name: file.name,
          document_mime_type: file.type || 'application/octet-stream',
          document_size: file.size,
          kind: item.kind,
        },
      }
    );
    if (attachRes?.data) {
      record = attachRes.data;
    }
  }

  return record;
}

/**
 * Generates a short-lived (60s) signed URL for any attached Level 1/2/3 evidence path.
 */
export async function fetchMyVerificationEvidenceUrl(verificationRecord, evidencePath = null) {
  const targetPath = evidencePath || verificationRecord?.document_path;
  if (!verificationRecord?.id || !targetPath) {
    throw new Error('No verification evidence path is attached.');
  }

  try {
    const query = `?path=${encodeURIComponent(targetPath)}`;
    const res = await authenticatedApiFetch(
      `/api/trust/verifications/${verificationRecord.id}/document-url${query}`
    );
    if (res?.data?.signedUrl) {
      return res.data.signedUrl;
    }
  } catch (err) {
    if (err?.status && [400, 401, 403, 404, 429].includes(err.status)) {
      throw err;
    }
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  if (!isSafeVerificationDocPath(targetPath, user.id, verificationRecord.id)) {
    throw new Error('Invalid verification evidence path.');
  }

  const { data, error } = await supabase.storage
    .from('verification-documents')
    .createSignedUrl(targetPath, 60);

  if (error || !data?.signedUrl) {
    throw error || new Error('Unable to generate private evidence preview.');
  }

  return data.signedUrl;
}

/**
 * Checks whether the current user has already reported a specific job.
 */
export async function fetchMyJobReport(jobId, reporterId) {
  if (!jobId || !reporterId || String(jobId).startsWith('proto-') || isPrototypeId(reporterId)) {
    return null;
  }
  const { data, error } = await supabase
    .from('job_reports')
    .select('id, job_id, reported_user_id, reason, description, report_status, created_at')
    .eq('job_id', jobId)
    .eq('reporter_id', reporterId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data ?? null;
}

/**
 * Fetches all job & user safety reports submitted by the authenticated user.
 */
export async function fetchMySubmittedReports(reporterId) {
  if (!reporterId || isPrototypeId(reporterId)) return [];
  const { data, error } = await supabase
    .from('job_reports')
    .select(
      'id, job_id, reported_user_id, reason, description, report_status, created_at, jobs ( id, title )'
    )
    .eq('reporter_id', reporterId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

/**
 * Submits a report against a job listing to public.job_reports.
 */
export async function submitJobReport({ job, reason, description }) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required to submit a report.');
  }

  if (!job?.id) {
    throw new Error('Job information is missing.');
  }
  if (isPrototypeId(job.id) || isPrototypeId(user.id)) {
    throw new Error('Prototype demo listings exist locally in your browser and cannot be submitted to the live moderation database.');
  }
  if (job.recruiter_id === user.id) {
    throw new Error('You cannot report your own job listing.');
  }
  if (!reason?.trim()) {
    throw new Error('Please select a reason for reporting this job.');
  }

  const existing = await fetchMyJobReport(job.id, user.id);
  if (existing) {
    throw new Error('You have already submitted a report for this job.');
  }

  const { data, error } = await supabase
    .from('job_reports')
    .insert({
      job_id: job.id,
      reported_user_id: job.recruiter_id || null,
      reporter_id: user.id,
      reason: reason.trim(),
      description: description?.trim() || null,
      report_status: 'PENDING',
    })
    .select('id, job_id, reported_user_id, reason, description, report_status, created_at')
    .single();

  if (error) throw error;
  return data;
}

/**
 * Submits a safety report against a user account (worker or recruiter)
 * via public.job_reports with job_id = null.
 */
export async function submitUserReport({ targetUserId, reason, description }) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required to submit a report.');
  }
  if (!targetUserId) {
    throw new Error('Target user is required.');
  }
  if (targetUserId === user.id) {
    throw new Error('You cannot submit a report against yourself.');
  }
  if (!reason?.trim()) {
    throw new Error('Please select a report reason.');
  }

  try {
    const res = await authenticatedApiFetch('/api/trust/reports', {
      method: 'POST',
      body: {
        reported_user_id: targetUserId,
        reason: reason.trim(),
        description: description?.trim() || null,
      },
    });
    if (res?.data) return res.data;
  } catch (err) {
    if (err?.status && [400, 401, 403, 404, 409, 429].includes(err.status)) {
      throw err;
    }
  }

  const { data: existingOpen, error: checkErr } = await supabase
    .from('job_reports')
    .select('id')
    .eq('reporter_id', user.id)
    .eq('reported_user_id', targetUserId)
    .is('job_id', null)
    .in('report_status', ['PENDING', 'UNDER_REVIEW'])
    .maybeSingle();

  if (checkErr) throw checkErr;
  if (existingOpen?.id) {
    throw new Error('You already have an open report against this user.');
  }

  const { data, error } = await supabase
    .from('job_reports')
    .insert({
      job_id: null,
      reported_user_id: targetUserId,
      reporter_id: user.id,
      reason: reason.trim(),
      description: description?.trim() || null,
      report_status: 'PENDING',
    })
    .select('id, job_id, reported_user_id, reason, description, report_status, created_at')
    .single();

  if (error) throw error;
  return data;
}

/**
 * Fetches users blocked by the authenticated user from public.user_blocks.
 */
export async function fetchBlockedUsers(blockerId) {
  if (!blockerId || isPrototypeId(blockerId)) return [];
  const { data, error } = await supabase
    .from('user_blocks')
    .select('id, blocker_id, blocked_user_id, reason, created_at')
    .eq('blocker_id', blockerId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

/**
 * Checks whether the current user has blocked targetUserId (client RLS).
 */
export async function isUserBlockedByMe(blockerId, targetUserId) {
  if (!blockerId || !targetUserId || blockerId === targetUserId || isPrototypeId(blockerId) || isPrototypeId(targetUserId)) {
    return false;
  }
  const { data, error } = await supabase
    .from('user_blocks')
    .select('id')
    .eq('blocker_id', blockerId)
    .eq('blocked_user_id', targetUserId)
    .maybeSingle();

  if (error) throw error;
  return Boolean(data?.id);
}

/**
 * Checks bidirectional block status via trusted backend (or falls back to client RLS).
 */
export async function checkMutualBlockStatus(currentUserId, targetUserId) {
  if (
    !currentUserId ||
    !targetUserId ||
    currentUserId === targetUserId ||
    isPrototypeId(currentUserId) ||
    isPrototypeId(targetUserId)
  ) {
    return {
      blockedByMe: false,
      blockedMe: false,
      isBlocked: false,
      reciprocalChecked: true,
    };
  }

  try {
    const res = await authenticatedApiFetch(`/api/trust/blocks/status/${targetUserId}`);
    if (res?.data) return res.data;
  } catch {
    // Fallback to client RLS outgoing check if Express API is offline
  }

  const outgoing = await isUserBlockedByMe(currentUserId, targetUserId);
  return {
    blockedByMe: outgoing,
    blockedMe: null,
    isBlocked: outgoing,
    reciprocalChecked: false,
  };
}

/**
 * Blocks a user via public.user_blocks (enforcing blocker_id <> blocked_user_id).
 */
export async function blockUser({ targetUserId, reason }) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }
  if (!targetUserId) {
    throw new Error('Target user is missing.');
  }
  if (targetUserId === user.id) {
    throw new Error('You cannot block yourself.');
  }

  const { data, error } = await supabase
    .from('user_blocks')
    .upsert(
      {
        blocker_id: user.id,
        blocked_user_id: targetUserId,
        reason: reason?.trim() || null,
      },
      { onConflict: 'blocker_id,blocked_user_id', ignoreDuplicates: true }
    )
    .select('id, blocker_id, blocked_user_id, reason, created_at')
    .maybeSingle();

  if (error) throw error;
  return data;
}

/**
 * Unblocks a previously blocked user from public.user_blocks.
 */
export async function unblockUser(targetUserId) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  const { error } = await supabase
    .from('user_blocks')
    .delete()
    .eq('blocker_id', user.id)
    .eq('blocked_user_id', targetUserId);

  if (error) throw error;
}

/**
 * Requests server-side job risk & duplicate check analysis for a recruiter-owned job.
 */
export async function analyzeJobSafetyBackend(jobId) {
  if (!jobId || isPrototypeId(jobId)) return null;
  const res = await authenticatedApiFetch(`/api/trust/jobs/${jobId}/analyze`, {
    method: 'POST',
  });
  return res?.data || null;
}

/**
 * Fetches latest risk assessments and duplicate checks across the recruiter's own jobs.
 */
export async function fetchMyJobsSafetyBackend() {
  try {
    const res = await authenticatedApiFetch('/api/trust/my-jobs-safety');
    return {
      serviceConfigured: Boolean(res?.serviceConfigured),
      riskByJobId: res?.data?.riskByJobId || {},
      duplicatesByJobId: res?.data?.duplicatesByJobId || {},
    };
  } catch {
    return {
      serviceConfigured: false,
      riskByJobId: {},
      duplicatesByJobId: {},
    };
  }
}

/**
 * Fetches verification requirement rules from Express (with graceful null fallback when offline).
 */
export async function fetchVerificationRequirements({
  role = '',
  recruiterType = '',
  countryCode = '',
  jurisdiction = '',
  categoryName = '',
  customCategory = '',
  workMode = '',
  employmentType = '',
} = {}) {
  const params = new URLSearchParams();
  if (role) params.set('role', role);
  if (recruiterType) params.set('recruiter_type', recruiterType);
  if (countryCode) params.set('country_code', countryCode);
  if (jurisdiction) params.set('jurisdiction', jurisdiction);
  if (categoryName) params.set('category_name', categoryName);
  if (customCategory) params.set('custom_category', customCategory);
  if (workMode) params.set('work_mode', workMode);
  if (employmentType) params.set('employment_type', employmentType);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await authenticatedApiFetch(`/api/trust/verification-requirements${qs}`);
  return res?.data || null;
}

/**
 * Checks dynamic verification eligibility before publishing a job with Express.
 */
export async function fetchJobPublishEligibility({
  categoryName = '',
  customCategory = '',
  countryCode = '',
  jurisdiction = '',
  workMode = 'ONSITE',
  employmentType = 'FULL_TIME',
} = {}) {
  const params = new URLSearchParams();
  if (categoryName) params.set('category_name', categoryName);
  if (customCategory) params.set('custom_category', customCategory);
  if (countryCode) params.set('country_code', countryCode);
  if (jurisdiction) params.set('jurisdiction', jurisdiction);
  if (workMode) params.set('work_mode', workMode);
  if (employmentType) params.set('employment_type', employmentType);
  const res = await authenticatedApiFetch(`/api/recruiter/jobs/verification-eligibility?${params.toString()}`);
  return res?.data || null;
}

/**
 * Fetches contextual moderation status (account restriction, moderated jobs, review requests).
 */
export async function fetchMyModerationContext(userId) {
  if (!userId || isPrototypeId(userId)) {
    return {
      accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
      moderatedJobsById: {},
      appeals: [],
    };
  }

  try {
    const res = await authenticatedApiFetch('/api/trust/moderation-context');
    if (res?.data) return res.data;
  } catch {
    // Fall back safely to RLS-scoped queries when backend is unreachable
  }

  const [appealsRes, notifsRes] = await Promise.all([
    supabase
      .from('moderation_appeals')
      .select(
        'id, user_id, job_id, reason, details, status, admin_notes, created_at, updated_at, jobs ( id, title, status )'
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    supabase
      .from('notifications')
      .select('id, notification_type, title, message, related_job_id, created_at')
      .eq('user_id', userId)
      .in('notification_type', ['MODERATION_UPDATE', 'ACCOUNT_ALERT', 'APPEAL_UPDATE'])
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  if (appealsRes.error) throw appealsRes.error;
  const appeals = appealsRes.data ?? [];
  const notifs = notifsRes.error ? [] : notifsRes.data ?? [];
  const moderatedJobsById = {};

  notifs.forEach((n) => {
    if (n.notification_type === 'MODERATION_UPDATE' && n.related_job_id && !moderatedJobsById[n.related_job_id]) {
      moderatedJobsById[n.related_job_id] = {
        jobId: n.related_job_id,
        source: 'ADMIN_MODERATION',
        reason: n.message || n.title || 'An administrator updated this job status.',
        updatedAt: n.created_at,
      };
    }
  });

  appeals.forEach((a) => {
    if (a.job_id && !moderatedJobsById[a.job_id]) {
      moderatedJobsById[a.job_id] = {
        jobId: a.job_id,
        source: 'APPEAL_HISTORY',
        reason: a.jobs?.title ? `Review requested for "${a.jobs.title}".` : 'Review requested for this job.',
        updatedAt: a.updated_at || a.created_at,
      };
    }
  });

  const accountModNotif = notifs.find(
    (n) => !n.related_job_id && (n.notification_type === 'ACCOUNT_ALERT' || n.notification_type === 'MODERATION_UPDATE')
  );
  const hasAccountAppeal = appeals.some((a) => !a.job_id);

  return {
    accountIssue: {
      hasRestriction: Boolean(accountModNotif || hasAccountAppeal),
      isActiveRestriction: Boolean(accountModNotif),
      reason: accountModNotif?.message || accountModNotif?.title || '',
      updatedAt: accountModNotif?.created_at || null,
    },
    moderatedJobsById,
    appeals,
  };
}

/**
 * Fetches the authenticated user's moderation appeals from public.moderation_appeals.
 */
export async function fetchMyAppeals(userId) {
  if (!userId || isPrototypeId(userId)) return [];
  const { data, error } = await supabase
    .from('moderation_appeals')
    .select(
      'id, user_id, job_id, reason, details, status, admin_notes, created_at, updated_at, jobs ( id, title, status )'
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

/**
 * Submits a moderation appeal (or contextual "Request a Review") via backend API
 * or directly via RLS when offline. Supports both legacy `{ reason, details }`
 * callers and simplified `{ jobId, jobTitle, message }` callers cleanly.
 */
export async function submitModerationAppeal({ jobId = null, jobTitle = '', message = '', reason = '', details = '' }) {
  if (jobId && isPrototypeId(jobId)) {
    throw new Error('Moderation appeals cannot reference local prototype job IDs.');
  }
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  const cleanDetails = (message || details || '').trim();
  const cleanReason =
    (reason || '').trim() ||
    (jobId
      ? `Review request for job: ${(jobTitle || 'Job listing').slice(0, 140)}`
      : 'Account decision review request');

  if (cleanReason.length < 5) {
    throw new Error('Please provide a brief review summary (at least 5 characters).');
  }
  if (cleanDetails.length < 10) {
    throw new Error('Please tell us what happened or what you corrected (at least 10 characters).');
  }

  try {
    const res = await authenticatedApiFetch('/api/trust/appeals', {
      method: 'POST',
      body: {
        job_id: jobId || null,
        reason: cleanReason,
        details: cleanDetails,
        message: cleanDetails,
      },
    });
    if (res?.data) return res.data;
  } catch (err) {
    if (err?.status && [400, 401, 403, 404, 409, 429].includes(err.status)) {
      throw err;
    }
  }

  const { data, error } = await supabase
    .from('moderation_appeals')
    .insert({
      user_id: user.id,
      job_id: jobId || null,
      reason: cleanReason,
      details: cleanDetails,
      status: 'PENDING',
      admin_notes: null,
    })
    .select(
      'id, user_id, job_id, reason, details, status, admin_notes, created_at, updated_at'
    )
    .single();

  if (error) throw error;
  return data;
}

/**
 * Fetches employment disputes involving the authenticated user.
 */
export async function fetchMyEmploymentDisputes(userId) {
  if (!userId || isPrototypeId(userId)) return [];
  try {
    const res = await authenticatedApiFetch('/api/trust/disputes/me');
    if (Array.isArray(res?.data)) return res.data;
  } catch {
    // Fall back safely to RLS-scoped Supabase query excluding confidential admin_notes
  }

  const { data, error } = await supabase
    .from('employment_disputes')
    .select(
      'id, employment_record_id, reporter_id, reported_user_id, category, title, description, status, resolution, resolved_at, created_at, updated_at'
    )
    .or(`reporter_id.eq.${userId},reported_user_id.eq.${userId}`)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

/**
 * Submits an employment dispute against the counterparty of an eligible employment record.
 */
export async function submitEmploymentDispute({
  employmentRecordId,
  category,
  title,
  description,
}) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  if (!employmentRecordId) {
    throw new Error('Employment record is required.');
  }
  if (!DISPUTE_CATEGORIES.includes(category)) {
    throw new Error('Please choose a valid dispute category.');
  }

  const cleanTitle = (title || '').trim();
  const cleanDescription = (description || '').trim();
  if (cleanTitle.length < 5) {
    throw new Error('Dispute title must be at least 5 characters.');
  }
  if (cleanDescription.length < 15) {
    throw new Error('Please describe the dispute with at least 15 characters.');
  }

  try {
    const res = await authenticatedApiFetch('/api/trust/disputes', {
      method: 'POST',
      body: {
        employment_record_id: employmentRecordId,
        category,
        title: cleanTitle,
        description: cleanDescription,
      },
    });
    if (res?.data) return res.data;
  } catch (err) {
    if (err?.status && [400, 401, 403, 404, 409, 429].includes(err.status)) {
      throw err;
    }
  }

  const { data: empRow, error: empErr } = await supabase
    .from('employment_records')
    .select('id, worker_id, recruiter_id, employment_status')
    .eq('id', employmentRecordId)
    .maybeSingle();

  if (empErr) throw empErr;
  if (!empRow) {
    throw new Error('Employment record not found or inaccessible.');
  }

  const reportedUserId =
    empRow.worker_id === user.id ? empRow.recruiter_id : empRow.worker_id;

  const { data, error } = await supabase
    .from('employment_disputes')
    .insert({
      employment_record_id: employmentRecordId,
      reporter_id: user.id,
      reported_user_id: reportedUserId,
      category,
      title: cleanTitle,
      description: cleanDescription,
      status: 'OPEN',
    })
    .select(
      'id, employment_record_id, reporter_id, reported_user_id, category, title, description, status, resolution, resolved_at, created_at, updated_at'
    )
    .single();

  if (error) throw error;
  return data;
}

/**
 * Withdraws an open/pending employment dispute created by the authenticated user.
 */
export async function withdrawEmploymentDispute({ disputeId, reason = null }) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }
  if (!disputeId) {
    throw new Error('Dispute ID is required.');
  }
  if (isPrototypeId(disputeId)) {
    throw new Error('Prototype disputes cannot be withdrawn through the live database.');
  }

  const cleanReason = (reason || '').trim() || null;
  if (cleanReason && cleanReason.length > 500) {
    throw new Error('Withdrawal reason cannot exceed 500 characters.');
  }

  try {
    const res = await authenticatedApiFetch(
      `/api/trust/disputes/${disputeId}/withdraw`,
      {
        method: 'POST',
        body: { reason: cleanReason },
      }
    );
    if (res?.data) return res.data;
  } catch (err) {
    if (err?.status && [400, 401, 403, 404, 409, 429].includes(err.status)) {
      throw err;
    }
  }

  const { data, error } = await supabase.rpc('withdraw_employment_dispute', {
    p_dispute_id: disputeId,
    p_reason: cleanReason,
  });
  if (error) throw error;
  return data;
}
