const { hasServiceRoleConfig } = require('../../config/env');
const {
  createSupabaseUserClient,
  getSupabaseAdminClient,
} = require('../../config/supabase');
const { recordAuditLog } = require('../../shared/auditService');
const { createServerNotification } = require('../notifications/notificationService');
const {
  computeAggregateRecruiterStatus,
  evaluateJobPublishEligibility,
  getRecruiterEligibilityState,
} = require('./recruiterVerificationService');
const { analyzeAndPersistJobSafety } = require('../../shared/riskDuplicateService');
const {
  ALLOWED_STANDARD_EVIDENCE_MIMES,
  ALLOWED_VIDEO_EVIDENCE_MIMES,
  MAX_STANDARD_EVIDENCE_BYTES,
  MAX_VIDEO_EVIDENCE_BYTES,
  RECRUITER_LEVEL_TYPES,
  sanitizeAndValidateLevelSubmission,
} = require('./recruiterVerification');
const {
  INTEGRATED_VERIFICATION_TYPES,
  classifyCategoryRule,
  resolveAccountVerificationRequirements,
  resolveJobVerificationRequirements,
  scrubSensitiveVerificationPayload,
  validateDocumentFileMagicBytes,
  validateFilenameExtensionForMime,
} = require('./verificationRequirements');
const {
  cleanOptionalText,
  cleanRequiredText,
  isValidUuid,
} = require('../../shared/validators');

const ALLOWED_VERIFICATION_TYPES = INTEGRATED_VERIFICATION_TYPES;

const RECRUITER_VERIFICATION_TYPES = new Set([
  'INDIVIDUAL_RECRUITER',
  'BUSINESS_REGISTRATION',
  'ORGANIZATION_REGISTRATION',
  RECRUITER_LEVEL_TYPES[1],
  RECRUITER_LEVEL_TYPES[2],
  RECRUITER_LEVEL_TYPES[3],
]);

const ALLOWED_DISPUTE_CATEGORIES = [
  'UNPAID_WAGES',
  'FALSE_JOB_DESCRIPTION',
  'WORKPLACE_MISCONDUCT',
  'CONTRACT_VIOLATION',
  'UNFAIR_CANCELLATION',
  'SAFETY_CONCERN',
  'OTHER',
];

async function userHasRole(client, userId, targetRole) {
  const { data, error } = await client
    .from('user_roles')
    .select('role')
    .eq('user_id', userId)
    .eq('role', targetRole)
    .maybeSingle();
  if (error) return false;
  return Boolean(data?.role);
}

// ---------------------------------------------------------------------------
// 1. User & Recruiter Verification Requests (public.verification_records)
// ---------------------------------------------------------------------------

const VERIFICATION_DOCS_BUCKET = 'verification-documents';
const MAX_VERIFICATION_DOC_BYTES = 5 * 1024 * 1024;
const ALLOWED_VERIFICATION_DOC_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function isSafeVerificationDocPath(docPath, userId, verificationId) {
  if (typeof docPath !== 'string') return false;
  const trimmed = docPath.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\\')) return false;
  const parts = trimmed.split('/');
  if (parts.length !== 3) return false;
  return (
    parts[0] === userId &&
    parts[1] === verificationId &&
    /^[a-zA-Z0-9._-]+$/.test(parts[2])
  );
}

function validateVerificationAttachmentMetadata({ documentName, label, cleanMime, body }) {
  const cleanName = cleanRequiredText(documentName, label, {
    minLength: 3,
    maxLength: 180,
  });
  if (cleanName.error) {
    return { status: 400, code: 'INVALID_DOCUMENT_NAME', message: cleanName.error };
  }

  const extValidation = validateFilenameExtensionForMime(cleanName.value, cleanMime);
  if (!extValidation.valid) {
    return { status: 400, code: 'INVALID_DOCUMENT_EXTENSION', message: extValidation.reason };
  }

  const sampleBase64 =
    body?.document_sample_base64 || body?.documentFileSampleBase64 || '';
  if (sampleBase64) {
    const sigValidation = validateDocumentFileMagicBytes(sampleBase64, cleanMime);
    if (sigValidation.checked && !sigValidation.valid) {
      return { status: 400, code: 'INVALID_DOCUMENT_SIGNATURE', message: sigValidation.reason };
    }
  }

  return { fileName: cleanName.value };
}

async function getVerificationRequirements(req, res, next) {
  try {
    const userClient = createSupabaseUserClient(req.accessToken);
    const adminClient = getSupabaseAdminClient();
    const dbClient = adminClient || userClient;

    let profileCountry = cleanOptionalText(req.query?.countryCode, 2) || '';
    let recruiterType = cleanOptionalText(req.query?.recruiterType, 32) || '';
    let hasWorkerRole = false;
    let hasRecruiterRole = false;

    if (dbClient) {
      const [rolesRes, rpRes, profRes] = await Promise.all([
        dbClient.from('user_roles').select('role').eq('user_id', req.user.id),
        dbClient
          .from('recruiter_profiles')
          .select('recruiter_type, country_code')
          .eq('user_id', req.user.id)
          .maybeSingle(),
        dbClient
          .from('profiles')
          .select('country_code')
          .eq('id', req.user.id)
          .maybeSingle(),
      ]);
      const roleSet = new Set((rolesRes?.data ?? []).map((r) => r.role));
      hasWorkerRole = roleSet.has('JOB_SEEKER');
      hasRecruiterRole = roleSet.has('RECRUITER');
      if (!recruiterType) recruiterType = rpRes?.data?.recruiter_type || 'INDIVIDUAL';
      if (!profileCountry) {
        profileCountry = rpRes?.data?.country_code || profRes?.data?.country_code || '';
      }
    }

    const accountPlan = resolveAccountVerificationRequirements({
      hasWorkerRole: hasWorkerRole || !hasRecruiterRole,
      hasRecruiterRole,
      recruiterType: recruiterType || 'INDIVIDUAL',
      countryCode: profileCountry,
      jurisdiction: cleanOptionalText(req.query?.jurisdiction, 120) || '',
    });

    const categoryName = cleanOptionalText(req.query?.categoryName, 120) || '';
    const customCategory = cleanOptionalText(req.query?.customCategory, 120) || '';
    const jobPlan =
      categoryName || customCategory || req.query?.workMode
        ? resolveJobVerificationRequirements({
            recruiterType: recruiterType || 'INDIVIDUAL',
            countryCode: profileCountry,
            jurisdiction: cleanOptionalText(req.query?.jurisdiction, 120) || '',
            categoryName,
            customCategory,
            workMode: cleanOptionalText(req.query?.workMode, 32) || 'ONSITE',
            employmentType: cleanOptionalText(req.query?.employmentType, 32) || 'FULL_TIME',
          })
        : null;

    return res.status(200).json({
      success: true,
      data: {
        accountRequirements: accountPlan,
        jobRequirements: jobPlan,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function evaluateJobVerification(req, res, next) {
  try {
    const adminClient = getSupabaseAdminClient();
    const userClient = createSupabaseUserClient(req.accessToken);
    const dbClient = adminClient || userClient;
    if (!dbClient) {
      return res.status(503).json({
        success: false,
        code: 'DB_UNAVAILABLE',
        message: 'Supabase client unavailable.',
      });
    }

    const body = req.body || {};
    const eligibility = await evaluateJobPublishEligibility(dbClient, req.user.id, {
      categoryId: isValidUuid(body.categoryId) ? body.categoryId : null,
      categoryName: cleanOptionalText(body.categoryName, 120) || '',
      customCategory: cleanOptionalText(body.customCategory, 120) || '',
      countryCode: cleanOptionalText(body.countryCode, 2) || '',
      jurisdiction: cleanOptionalText(body.jurisdiction, 120) || '',
      workMode: cleanOptionalText(body.workMode, 32) || 'ONSITE',
      employmentType: cleanOptionalText(body.employmentType, 32) || 'FULL_TIME',
    });

    if (!eligibility.hasRecruiterRole) {
      return res.status(403).json({
        success: false,
        code: 'ROLE_REQUIRED',
        message: 'Recruiter role is required.',
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        isFullyVerified: eligibility.isFullyVerified,
        eligibleToPublish: eligibility.eligibleToPublish,
        aggregateStatus: eligibility.aggregateStatus,
        blockingLevels: eligibility.blockingLevels,
        blockingCategoryRequirements: eligibility.categorySpecificMissing,
        dynamicCompliance: eligibility.dynamicCompliance,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function listMyVerifications(req, res, next) {
  try {
    const userClient = createSupabaseUserClient(req.accessToken);
    if (!userClient) {
      return res.status(503).json({
        success: false,
        code: 'DB_UNAVAILABLE',
        message: 'Supabase client unavailable.',
      });
    }

    let documentStorageConfigured = false;
    let rows = null;

    const extRes = await userClient
      .from('verification_records')
      .select(
        'id, user_id, verification_type, verification_status, verified_at, expires_at, notes, created_at, document_path, document_name, document_mime_type, document_size'
      )
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });

    if (!extRes.error) {
      rows = extRes.data ?? [];
      documentStorageConfigured = true;
    } else if (/does not exist|column/i.test(extRes.error.message || '')) {
      const baseRes = await userClient
        .from('verification_records')
        .select(
          'id, user_id, verification_type, verification_status, verified_at, expires_at, notes, created_at'
        )
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false });
      if (baseRes.error) throw baseRes.error;
      rows = baseRes.data ?? [];
      documentStorageConfigured = false;
    } else {
      throw extRes.error;
    }

    return res.status(200).json({
      success: true,
      data: rows,
      documentStorageConfigured,
    });
  } catch (err) {
    return next(err);
  }
}

async function submitVerificationRequest(req, res, next) {
  try {
    const adminClient = getSupabaseAdminClient();
    if (!adminClient || !hasServiceRoleConfig()) {
      return res.status(503).json({
        success: false,
        code: 'SERVICE_ROLE_NOT_CONFIGURED',
        message:
          'Verification submission requires trusted backend verification service configuration.',
      });
    }

    const {
      verification_type: verificationType,
      details,
      jurisdiction,
      document_type: documentType,
      issuing_authority: issuingAuthority,
      masked_reference: maskedReferenceInput,
      expires_at: expiresAtInput,
      category_name: categoryName,
      country_code: countryCodeInput,
      work_mode: workMode,
      previous_record_id: previousRecordId,
    } = req.body || {};

    if (!ALLOWED_VERIFICATION_TYPES.includes(verificationType)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_VERIFICATION_TYPE',
        message: `verification_type must be one of: ${ALLOWED_VERIFICATION_TYPES.join(', ')}.`,
      });
    }

    const scrub = scrubSensitiveVerificationPayload({
      ...(req.body || {}),
      maskedReference: maskedReferenceInput || req.body?.maskedReference,
    });
    if (scrub.error) {
      return res.status(400).json({
        success: false,
        code: 'SENSITIVE_PII_REJECTED',
        message: scrub.error,
      });
    }

    const detailsCheck = cleanRequiredText(details, 'Verification details', {
      minLength: 10,
      maxLength: 500,
    });
    if (detailsCheck.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DETAILS',
        message: detailsCheck.error,
      });
    }

    let parsedExpiresAt = null;
    if (expiresAtInput) {
      const expMs = new Date(expiresAtInput).getTime();
      if (!Number.isFinite(expMs)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_EXPIRY_DATE',
          message: 'Expiry date must be a valid ISO date.',
        });
      }
      if (expMs <= Date.now()) {
        return res.status(400).json({
          success: false,
          code: 'DOCUMENT_EXPIRED',
          message: 'Expired documents cannot be submitted for verification.',
        });
      }
      parsedExpiresAt = new Date(expMs).toISOString();
    }

    const userClient = createSupabaseUserClient(req.accessToken);
    if (
      RECRUITER_VERIFICATION_TYPES.has(verificationType) ||
      verificationType === 'JOB_CATEGORY_EVIDENCE'
    ) {
      const isRecruiter = await userHasRole(userClient, req.user.id, 'RECRUITER');
      if (!isRecruiter) {
        return res.status(403).json({
          success: false,
          code: 'ROLE_REQUIRED',
          message:
            'Recruiter verification types require an active Recruiter role on your account.',
        });
      }
    }

    const cleanCountryCode = cleanOptionalText(countryCodeInput, 2)?.toUpperCase() || null;
    const cleanCategoryName = cleanOptionalText(categoryName, 120) || null;
    const categoryRule = cleanCategoryName ? classifyCategoryRule(cleanCategoryName, '') : null;
    if (verificationType === 'JOB_CATEGORY_EVIDENCE' && (!categoryRule || !/^[A-Z]{2}$/.test(cleanCountryCode || '') || (categoryRule.expiryRequired && !parsedExpiresAt))) {
      return res.status(400).json({success:false,message:'Select the category, country and required expiry date.'});
    }

    // Prevent duplicate PENDING or active unexpired VERIFIED requests of the same type/scope
    let existingRows = null;
    let existErr = null;
    const extExistRes = await adminClient
      .from('verification_records')
      .select('id, verification_type, verification_status, expires_at, submission_payload')
      .eq('user_id', req.user.id)
      .eq('verification_type', verificationType);

    if (!extExistRes.error) {
      existingRows = extExistRes.data;
    } else if (/does not exist|column/i.test(extExistRes.error.message || '')) {
      const compatExistRes = await adminClient
        .from('verification_records')
        .select('id, verification_type, verification_status, expires_at')
        .eq('user_id', req.user.id)
        .eq('verification_type', verificationType);
      existingRows = compatExistRes.data;
      existErr = compatExistRes.error;
    } else {
      existErr = extExistRes.error;
    }

    if (existErr) throw existErr;

    const scopedRows = (existingRows ?? []).filter((row) => {
      if (verificationType !== 'JOB_CATEGORY_EVIDENCE') return true;
      const meta = row.submission_payload || {};
      const sameBucket =
        meta.categoryBucket === categoryRule?.bucket;
      const sameCountry =
        String(meta.countryCode || '').toUpperCase() === cleanCountryCode;
      return sameBucket && sameCountry;
    });

    const nowMs = Date.now();
    const hasPending = scopedRows.some(
      (r) => r.verification_status === 'PENDING'
    );
    if (hasPending) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_PENDING_VERIFICATION',
        message: 'A verification request of this type is already pending review.',
      });
    }

    const hasActiveVerified = scopedRows.some(
      (r) =>
        r.verification_status === 'VERIFIED' &&
        (!r.expires_at || new Date(r.expires_at).getTime() > nowMs)
    );
    if (hasActiveVerified) {
      return res.status(409).json({
        success: false,
        code: 'ALREADY_VERIFIED',
        message: 'This verification type is already active and verified.',
      });
    }

    const cleanJurisdiction = cleanOptionalText(jurisdiction, 120);
    const cleanDocType = cleanOptionalText(documentType, 160);
    const cleanAuthority = cleanOptionalText(issuingAuthority, 160);
    const formattedNotes = [
      cleanDocType ? `Document: ${cleanDocType}` : null,
      cleanAuthority ? `Authority: ${cleanAuthority}` : null,
      cleanCountryCode ? `Country: ${cleanCountryCode}` : null,
      cleanJurisdiction ? `Region: ${cleanJurisdiction}` : null,
      cleanCategoryName ? `Category: ${cleanCategoryName}` : null,
      scrub.maskedReference ? `Ref: ${scrub.maskedReference}` : null,
      `Submitted Note: ${detailsCheck.value}`,
    ]
      .filter(Boolean)
      .join(' | ');

    const structuredPayload = {
      documentType: cleanDocType || null,
      issuingAuthority: cleanAuthority || null,
      maskedReference: scrub.maskedReference || null,
      countryCode: cleanCountryCode,
      jurisdiction: cleanJurisdiction || null,
      categoryName: cleanCategoryName,
      categoryBucket: categoryRule?.bucket || null,
      workMode: cleanOptionalText(workMode, 32) || null,
      previousRecordId: isValidUuid(previousRecordId) ? previousRecordId : null,
    };

    // Enforce server-authoritative fields — never accept user_id, status, verified_at, or reviewer_id from browser
    const baseInsert = {
      user_id: req.user.id,
      verification_type: verificationType,
      verification_status: 'PENDING',
      verified_at: null,
      expires_at: parsedExpiresAt,
      reviewer_id: null,
      notes: formattedNotes,
    };

    let data = null;
    const extRes = await adminClient
      .from('verification_records')
      .insert({
        ...baseInsert,
        submission_payload: structuredPayload,
      })
      .select('*')
      .single();

    if (!extRes.error) {
      data = extRes.data;
    } else if (/does not exist|column/i.test(extRes.error.message || '')) {
      if (verificationType === 'JOB_CATEGORY_EVIDENCE') return res.status(503).json({success:false,message:'Category verification requires the new database migration.'});
      const compatRes = await adminClient
        .from('verification_records')
        .insert(baseInsert)
        .select(
          'id, user_id, verification_type, verification_status, verified_at, expires_at, notes, created_at'
        )
        .single();
      if (compatRes.error) throw compatRes.error;
      data = compatRes.data;
    } else {
      throw extRes.error;
    }

    if (RECRUITER_VERIFICATION_TYPES.has(verificationType)) {
      await adminClient
        .from('recruiter_profiles')
        .update({
          verification_status: 'PENDING',
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', req.user.id)
        .in('verification_status', ['UNVERIFIED', 'REJECTED']);
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'USER_VERIFICATION_SUBMITTED',
      entityType: 'verification_records',
      entityId: data.id,
      metadata: {
        verification_type: verificationType,
      },
    });

    return res.status(201).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function attachVerificationDocument(req, res, next) {
  try {
    const adminClient = getSupabaseAdminClient();
    if (!adminClient || !hasServiceRoleConfig()) {
      return res.status(503).json({
        success: false,
        code: 'SERVICE_ROLE_NOT_CONFIGURED',
        message: 'Verification document attachment requires backend service-role configuration.',
      });
    }

    const verificationId = req.params?.id;
    if (!isValidUuid(verificationId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_VERIFICATION_ID',
        message: 'Verification ID must be a valid UUID.',
      });
    }

    const {
      document_path: documentPath,
      document_name: documentName,
      document_mime_type: mimeType,
      document_size: rawSize,
    } = req.body || {};

    if (!isSafeVerificationDocPath(documentPath, req.user.id, verificationId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DOCUMENT_PATH',
        message: 'Document path must match {your_uid}/{verification_id}/{filename}.',
      });
    }

    const cleanMime = String(mimeType || '').trim().toLowerCase();
    if (!ALLOWED_VERIFICATION_DOC_MIMES.has(cleanMime)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DOCUMENT_TYPE',
        message: 'Only PDF, JPG, PNG, and WEBP verification documents are allowed.',
      });
    }

    const docSize = Number(rawSize);
    if (!Number.isFinite(docSize) || docSize <= 0 || docSize > MAX_VERIFICATION_DOC_BYTES) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DOCUMENT_SIZE',
        message: 'Document size must be between 1 byte and 5 MB.',
      });
    }

    const fileCheck = validateVerificationAttachmentMetadata({
      documentName,
      label: 'Document file name',
      cleanMime,
      body: req.body,
    });
    if (fileCheck.code) {
      return res.status(fileCheck.status).json({
        success: false,
        code: fileCheck.code,
        message: fileCheck.message,
      });
    }
    const cleanName = { value: fileCheck.fileName };

    const { data: vrRow, error: vrErr } = await adminClient
      .from('verification_records')
      .select('id, user_id, verification_type, verification_status, document_path')
      .eq('id', verificationId)
      .maybeSingle();

    if (vrErr) throw vrErr;
    if (!vrRow) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Verification record not found.',
      });
    }
    if (vrRow.user_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'You can only attach documents to your own verification records.',
      });
    }
    if (vrRow.verification_type === 'COMBINED_RECRUITER_VERIFICATION') return res.status(409).json({success:false,message:'Use combined upload completion.'});
    if (vrRow.verification_status !== 'PENDING') {
      return res.status(409).json({
        success: false,
        code: 'RECORD_NOT_PENDING',
        message: 'Documents can only be attached while verification is PENDING.',
      });
    }
    if (vrRow.document_path) {
      return res.status(409).json({
        success: false,
        code: 'DOCUMENT_ALREADY_ATTACHED',
        message: 'Existing verification documents cannot be overwritten.',
      });
    }

    const cleanPath = documentPath.trim();
    const { data: file, error: storageErr } = await adminClient.storage.from(VERIFICATION_DOCS_BUCKET).download(cleanPath);
    if (storageErr || !file) return res.status(400).json({success:false,code:'DOCUMENT_NOT_FOUND_IN_STORAGE',message:'Uploaded verification object was not found in private storage.'});
    if (!Number.isInteger(docSize) || file.size !== docSize || file.size > MAX_VERIFICATION_DOC_BYTES) {
      return res.status(400).json({success:false,code:'DOCUMENT_SIZE_MISMATCH',message:'Uploaded evidence does not match the declared file size.'});
    }
    const actualBytes=Buffer.from(await file.arrayBuffer());
    if (!validateDocumentFileMagicBytes(actualBytes.subarray(0,48).toString('base64'),cleanMime).valid) {
      return res.status(400).json({success:false,code:'DOCUMENT_FORMAT_MISMATCH',message:'Uploaded evidence content is not the declared file format.'});
    }

    const { data: updated, error: updErr } = await adminClient
      .from('verification_records')
      .update({
        document_path: cleanPath,
        document_name: cleanName.value,
        document_mime_type: cleanMime,
        document_size: Math.round(docSize),
      })
      .eq('id', verificationId)
      .eq('user_id', req.user.id)
      .eq('verification_status', 'PENDING')
      .is('document_path', null)
      .select(
        'id, user_id, verification_type, verification_status, verified_at, expires_at, notes, created_at, document_path, document_name, document_mime_type, document_size'
      )
      .maybeSingle();

    if (updErr) throw updErr;
    if (!updated) return res.status(409).json({success:false,message:"Record changed during attachment; refresh before retrying."});

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'USER_VERIFICATION_DOCUMENT_ATTACHED',
      entityType: 'verification_records',
      entityId: verificationId,
      metadata: {
        document_mime_type: cleanMime,
        document_size: Math.round(docSize),
      },
    });

    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return next(err);
  }
}

async function getMyVerificationDocumentUrl(req, res, next) {
  try {
    const adminClient = getSupabaseAdminClient();
    if (!adminClient || !hasServiceRoleConfig()) {
      return res.status(503).json({
        success: false,
        code: 'SERVICE_ROLE_NOT_CONFIGURED',
        message: 'Signed verification document previews require server service-role configuration.',
      });
    }

    const verificationId = req.params?.id;
    if (!isValidUuid(verificationId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_VERIFICATION_ID',
        message: 'Verification ID must be a valid UUID.',
      });
    }

    const { data: vrRow, error: vrErr } = await adminClient
      .from('verification_records')
      .select('*')
      .eq('id', verificationId)
      .maybeSingle();

    if (vrErr) throw vrErr;
    if (!vrRow) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Verification record not found.',
      });
    }
    if (vrRow.user_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'You are not authorized to access this verification document.',
      });
    }

    const isUnexpiredVerified =
      vrRow.verification_status === 'VERIFIED' &&
      (!vrRow.expires_at || new Date(vrRow.expires_at).getTime() > Date.now());
    if (vrRow.verification_status !== 'PENDING' && !isUnexpiredVerified) {
      return res.status(403).json({
        success: false,
        code: 'DOCUMENT_ACCESS_RESTRICTED',
        message: 'Documents on rejected or expired verification records cannot be downloaded.',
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

    if (
      !isLinkedPath ||
      !isSafeVerificationDocPath(requestedPath, req.user.id, verificationId)
    ) {
      return res.status(404).json({
        success: false,
        code: 'DOCUMENT_NOT_FOUND',
        message: 'No matching verification document is attached to this record.',
      });
    }

    const { data: signedData, error: signErr } = await adminClient.storage
      .from(VERIFICATION_DOCS_BUCKET)
      .createSignedUrl(requestedPath, 60);

    if (signErr || !signedData?.signedUrl) {
      throw signErr || new Error('Unable to issue signed preview URL.');
    }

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

async function getRecruiterVerificationWorkspace(req, res, next) {
  try {
    const adminClient = getSupabaseAdminClient();
    const userClient = createSupabaseUserClient(req.accessToken);
    const dbClient = adminClient || userClient;
    if (!dbClient) {
      return res.status(503).json({
        success: false,
        code: 'DB_UNAVAILABLE',
        message: 'Supabase client unavailable.',
      });
    }

    const state = await getRecruiterEligibilityState(dbClient, req.user.id);
    if (!state.hasRecruiterRole) {
      return res.status(403).json({
        success: false,
        code: 'ROLE_REQUIRED',
        message: 'Recruiter role is required to access recruiter verification.',
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        ...state,
        providerMode: 'MOCK_SIMULATED',
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function submitRecruiterVerificationLevel(req, res, next) {
  try {
    const adminClient = getSupabaseAdminClient();
    if (!adminClient || !hasServiceRoleConfig()) {
      return res.status(503).json({
        success: false,
        code: 'SERVICE_ROLE_NOT_CONFIGURED',
        message:
          'Recruiter verification submission requires trusted backend service-role configuration.',
      });
    }

    const { level, payload = {} } = req.body || {};
    const validated = sanitizeAndValidateLevelSubmission(level, payload);
    if (validated.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_VERIFICATION_LEVEL_DATA',
        message: validated.error,
      });
    }

    const state = await getRecruiterEligibilityState(adminClient, req.user.id);
    if (!state.hasRecruiterRole) {
      return res.status(403).json({
        success: false,
        code: 'ROLE_REQUIRED',
        message: 'An active Recruiter role is required.',
      });
    }
    if (!state.recruiterProfile) {
      return res.status(409).json({
        success: false,
        code: 'RECRUITER_PROFILE_REQUIRED',
        message: 'Complete your recruiter profile in onboarding before submitting verification.',
      });
    }

    if (validated.level === 2 && !state.summary.canAccessLevel2) {
      return res.status(409).json({
        success: false,
        code: 'PREVIOUS_LEVEL_REQUIRED',
        message: 'Complete and submit Level 1 (Identity Verification) before Level 2.',
      });
    }
    if (validated.level === 3 && !state.summary.canAccessLevel3) {
      return res.status(409).json({
        success: false,
        code: 'PREVIOUS_LEVEL_REQUIRED',
        message: 'Complete and submit Level 1 and Level 2 before Level 3.',
      });
    }

    const targetLevelState = state.summary[`level${validated.level}`];
    if (targetLevelState?.isPending) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_PENDING_VERIFICATION',
        message: `Level ${validated.level} verification is already pending administrator review.`,
      });
    }
    if (targetLevelState?.isApproved) {
      return res.status(409).json({
        success: false,
        code: 'ALREADY_VERIFIED',
        message: `Level ${validated.level} verification is already active and approved.`,
      });
    }

    const baseInsert = {
      user_id: req.user.id,
      verification_type: validated.verificationType,
      verification_status: 'PENDING',
      verified_at: null,
      reviewer_id: null,
      notes: validated.summaryText,
    };

    let createdRow = null;
    const extInsert = await adminClient
      .from('verification_records')
      .insert({
        ...baseInsert,
        verification_level: validated.level,
        submission_payload: validated.sanitizedPayload,
      })
      .select('*')
      .single();

    if (!extInsert.error) {
      createdRow = extInsert.data;
    } else if (/does not exist|column/i.test(extInsert.error.message || '')) {
      const compatRes = await adminClient
        .from('verification_records')
        .insert(baseInsert)
        .select('id, user_id, verification_type, verification_status, verified_at, expires_at, notes, created_at')
        .single();
      if (compatRes.error) throw compatRes.error;
      createdRow = compatRes.data;
    } else {
      throw extInsert.error;
    }

    const nextRecords = [createdRow, ...state.records];
    const { aggregateStatus } = computeAggregateRecruiterStatus(nextRecords);
    await adminClient
      .from('recruiter_profiles')
      .update({
        verification_status: aggregateStatus === 'UNVERIFIED' ? 'PENDING' : aggregateStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', req.user.id);

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'RECRUITER_VERIFICATION_LEVEL_SUBMITTED',
      entityType: 'verification_records',
      entityId: createdRow.id,
      metadata: {
        verification_level: validated.level,
        verification_type: validated.verificationType,
        provider_mode: validated.level === 1 ? 'MOCK_SIMULATED' : 'ADMIN_REVIEW',
      },
    });

    return res.status(201).json({
      success: true,
      data: createdRow,
    });
  } catch (err) {
    return next(err);
  }
}

async function attachRecruiterVerificationEvidence(req, res, next) {
  try {
    const adminClient = getSupabaseAdminClient();
    if (!adminClient || !hasServiceRoleConfig()) {
      return res.status(503).json({
        success: false,
        code: 'SERVICE_ROLE_NOT_CONFIGURED',
        message: 'Attaching verification evidence requires backend service-role configuration.',
      });
    }

    const verificationId = req.params?.id;
    if (!isValidUuid(verificationId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_VERIFICATION_ID',
        message: 'Verification ID must be a valid UUID.',
      });
    }

    const {
      document_path: documentPath,
      document_name: documentName,
      document_mime_type: mimeType,
      document_size: rawSize,
      kind = 'SUPPORTING_DOCUMENT',
    } = req.body || {};

    if (!isSafeVerificationDocPath(documentPath, req.user.id, verificationId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DOCUMENT_PATH',
        message: 'Evidence path must match {your_uid}/{verification_id}/{filename}.',
      });
    }

    const cleanMime = String(mimeType || '').trim().toLowerCase();
    const isVideo = ALLOWED_VIDEO_EVIDENCE_MIMES.has(cleanMime);
    const isStandard = ALLOWED_STANDARD_EVIDENCE_MIMES.has(cleanMime);
    if (!isStandard && !isVideo) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DOCUMENT_TYPE',
        message: 'Allowed verification evidence types: PDF, JPG, PNG, WEBP, MP4, and WEBM.',
      });
    }

    const maxBytes = isVideo ? MAX_VIDEO_EVIDENCE_BYTES : MAX_STANDARD_EVIDENCE_BYTES;
    const docSize = Number(rawSize);
    if (!Number.isFinite(docSize) || docSize <= 0 || docSize > maxBytes) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DOCUMENT_SIZE',
        message: isVideo
          ? 'Walkthrough video must be 15 MB or smaller.'
          : 'Document or photo size must be 5 MB or smaller.',
      });
    }

    const fileCheck = validateVerificationAttachmentMetadata({
      documentName,
      label: 'Evidence filename',
      cleanMime,
      body: req.body,
    });
    if (fileCheck.code) {
      return res.status(fileCheck.status).json({
        success: false,
        code: fileCheck.code,
        message: fileCheck.message,
      });
    }
    const cleanName = { value: fileCheck.fileName };

    const { data: vrRow, error: vrErr } = await adminClient
      .from('verification_records')
      .select('*')
      .eq('id', verificationId)
      .maybeSingle();

    if (vrErr) throw vrErr;
    if (!vrRow) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Verification record not found.',
      });
    }
    if (vrRow.user_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'You can only attach evidence to your own verification records.',
      });
    }
    if (vrRow.verification_status !== 'PENDING') {
      return res.status(409).json({
        success: false,
        code: 'RECORD_NOT_PENDING',
        message: 'Evidence can only be attached while verification is PENDING.',
      });
    }

    if (vrRow.verification_type === 'COMBINED_RECRUITER_VERIFICATION') return res.status(409).json({success:false,message:'Use combined upload completion.'});
    const isLevel3 = vrRow.verification_type === RECRUITER_LEVEL_TYPES[3];
    if (isVideo && !isLevel3) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_EVIDENCE_FOR_LEVEL',
        message: 'Walkthrough video evidence is only valid on Level 3 physical business verification.',
      });
    }

    const existingList = Array.isArray(vrRow.evidence_files) ? vrRow.evidence_files : [];
    if (!isLevel3 && vrRow.document_path) {
      return res.status(409).json({
        success: false,
        code: 'DOCUMENT_ALREADY_ATTACHED',
        message: 'Existing Level 1/2 verification documents cannot be overwritten.',
      });
    }
    if (isLevel3 && existingList.length >= 5) {
      return res.status(409).json({
        success: false,
        code: 'EVIDENCE_LIMIT_REACHED',
        message: 'Maximum 5 Level 3 evidence files may be attached per verification request.',
      });
    }

    const cleanPath = documentPath.trim();
    const { data: signedCheck, error: storageErr } = await adminClient.storage
      .from(VERIFICATION_DOCS_BUCKET)
      .createSignedUrl(cleanPath, 30);

    if (storageErr || !signedCheck?.signedUrl) {
      return res.status(400).json({
        success: false,
        code: 'DOCUMENT_NOT_FOUND_IN_STORAGE',
        message: 'Uploaded verification object was not found in private storage.',
      });
    }

    const newEvidenceEntry = {
      path: cleanPath,
      name: cleanName.value,
      mime_type: cleanMime,
      size: Math.round(docSize),
      kind: cleanOptionalText(kind, 40) || (isVideo ? 'WALKTHROUGH_VIDEO' : 'OFFICE_PHOTO'),
      uploaded_at: new Date().toISOString(),
    };

    const nextEvidenceFiles = [...existingList, newEvidenceEntry];
    const baseUpdate = {
      document_path: vrRow.document_path || cleanPath,
      document_name: vrRow.document_name || cleanName.value,
      document_mime_type: vrRow.document_mime_type || cleanMime,
      document_size: vrRow.document_size || Math.round(docSize),
    };

    let updatedRow = null;
    const extUpd = await adminClient
      .from('verification_records')
      .update({
        ...baseUpdate,
        evidence_files: nextEvidenceFiles,
      })
      .eq('id', verificationId)
      .eq('user_id', req.user.id)
      .eq('verification_status', 'PENDING')
      .select('*')
      .single();

    if (!extUpd.error) {
      updatedRow = extUpd.data;
    } else if (/does not exist|column/i.test(extUpd.error.message || '')) {
      const compatUpd = await adminClient
        .from('verification_records')
        .update(baseUpdate)
        .eq('id', verificationId)
        .eq('user_id', req.user.id)
        .eq('verification_status', 'PENDING')
        .select('*')
        .single();
      if (compatUpd.error) throw compatUpd.error;
      updatedRow = compatUpd.data;
    } else {
      throw extUpd.error;
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'USER_VERIFICATION_DOCUMENT_ATTACHED',
      entityType: 'verification_records',
      entityId: verificationId,
      metadata: {
        verification_type: vrRow.verification_type,
        evidence_kind: newEvidenceEntry.kind,
        document_mime_type: cleanMime,
        document_size: Math.round(docSize),
      },
    });

    return res.status(200).json({ success: true, data: updatedRow });
  } catch (err) {
    return next(err);
  }
}

// ---------------------------------------------------------------------------
// 2. Blocking & Mutual Block Enforcement (public.user_blocks)
// ---------------------------------------------------------------------------

async function getBlockStatus(req, res, next) {
  try {
    const { targetUserId } = req.params;
    if (!isValidUuid(targetUserId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_USER_ID',
        message: 'Target user ID must be a valid UUID.',
      });
    }

    if (targetUserId === req.user.id) {
      return res.status(200).json({
        success: true,
        data: {
          blockedByMe: false,
          blockedMe: false,
          isBlocked: false,
          reciprocalChecked: true,
        },
      });
    }

    const adminClient = getSupabaseAdminClient();
    if (adminClient) {
      const { data: rows, error } = await adminClient
        .from('user_blocks')
        .select('blocker_id, blocked_user_id')
        .or(
          `and(blocker_id.eq.${req.user.id},blocked_user_id.eq.${targetUserId}),and(blocker_id.eq.${targetUserId},blocked_user_id.eq.${req.user.id})`
        );

      if (error) throw error;

      const blockedByMe = (rows ?? []).some((r) => r.blocker_id === req.user.id);
      const blockedMe = (rows ?? []).some((r) => r.blocker_id === targetUserId);
      return res.status(200).json({
        success: true,
        data: {
          blockedByMe,
          blockedMe,
          isBlocked: blockedByMe || blockedMe,
          reciprocalChecked: true,
        },
      });
    }

    const userClient = createSupabaseUserClient(req.accessToken);
    const { data: outRow, error: outErr } = await userClient
      .from('user_blocks')
      .select('id')
      .eq('blocker_id', req.user.id)
      .eq('blocked_user_id', targetUserId)
      .maybeSingle();

    if (outErr) throw outErr;
    const blockedByMe = Boolean(outRow?.id);
    return res.status(200).json({
      success: true,
      data: {
        blockedByMe,
        blockedMe: null,
        isBlocked: blockedByMe,
        reciprocalChecked: false,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function createBlock(req, res, next) {
  try {
    const { target_user_id: targetUserId, reason } = req.body || {};
    if (!isValidUuid(targetUserId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_USER_ID',
        message: 'Target user ID must be a valid UUID.',
      });
    }
    if (targetUserId === req.user.id) {
      return res.status(400).json({
        success: false,
        code: 'SELF_BLOCK_FORBIDDEN',
        message: 'You cannot block your own account.',
      });
    }

    const userClient = createSupabaseUserClient(req.accessToken);
    const cleanReason = cleanOptionalText(reason, 400);

    const { data, error } = await userClient
      .from('user_blocks')
      .upsert(
        {
          blocker_id: req.user.id,
          blocked_user_id: targetUserId,
          reason: cleanReason,
        },
        { onConflict: 'blocker_id,blocked_user_id', ignoreDuplicates: true }
      )
      .select('id, blocker_id, blocked_user_id, reason, created_at')
      .maybeSingle();

    if (error) throw error;

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'USER_BLOCK_CREATED',
      entityType: 'user_blocks',
      entityId: data?.id || null,
      metadata: {
        blocked_user_id: targetUserId,
      },
    });

    return res.status(201).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function removeBlock(req, res, next) {
  try {
    const { targetUserId } = req.params;
    if (!isValidUuid(targetUserId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_USER_ID',
        message: 'Target user ID must be a valid UUID.',
      });
    }

    const userClient = createSupabaseUserClient(req.accessToken);
    const { error } = await userClient
      .from('user_blocks')
      .delete()
      .eq('blocker_id', req.user.id)
      .eq('blocked_user_id', targetUserId);

    if (error) throw error;

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'USER_BLOCK_REMOVED',
      entityType: 'user_blocks',
      entityId: null,
      metadata: { unblocked_user_id: targetUserId },
    });

    return res.status(200).json({ success: true });
  } catch (err) {
    return next(err);
  }
}

// ---------------------------------------------------------------------------
// 3. Job & User Reporting (public.job_reports)
// ---------------------------------------------------------------------------

async function submitSafetyReport(req, res, next) {
  try {
    const {
      job_id: jobId = null,
      reported_user_id: reportedUserId = null,
      reason,
      description,
    } = req.body || {};

    if (!jobId && !reportedUserId) {
      return res.status(400).json({
        success: false,
        code: 'TARGET_REQUIRED',
        message: 'Either job_id or reported_user_id is required to submit a report.',
      });
    }

    if (jobId && !isValidUuid(jobId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_JOB_ID',
        message: 'job_id must be a valid UUID.',
      });
    }
    if (reportedUserId && !isValidUuid(reportedUserId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_USER_ID',
        message: 'reported_user_id must be a valid UUID.',
      });
    }

    if (reportedUserId && reportedUserId === req.user.id) {
      return res.status(400).json({
        success: false,
        code: 'SELF_REPORT_FORBIDDEN',
        message: 'You cannot submit a report against yourself.',
      });
    }

    const reasonCheck = cleanRequiredText(reason, 'Report reason', {
      minLength: 3,
      maxLength: 200,
    });
    if (reasonCheck.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_REASON',
        message: reasonCheck.error,
      });
    }

    const userClient = createSupabaseUserClient(req.accessToken);
    let derivedReportedUserId = reportedUserId;

    if (jobId) {
      const { data: jobRow, error: jobErr } = await userClient
        .from('jobs')
        .select('id, recruiter_id')
        .eq('id', jobId)
        .maybeSingle();

      if (jobErr) throw jobErr;
      if (!jobRow) {
        return res.status(404).json({
          success: false,
          code: 'JOB_NOT_FOUND',
          message: 'Target job listing was not found.',
        });
      }
      if (jobRow.recruiter_id === req.user.id) {
        return res.status(400).json({
          success: false,
          code: 'SELF_JOB_REPORT_FORBIDDEN',
          message: 'You cannot report your own job listing.',
        });
      }
      if (reportedUserId && reportedUserId !== jobRow.recruiter_id) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_REPORTED_USER',
          message: 'Reported user does not match the owner of the specified job listing.',
        });
      }
      derivedReportedUserId = jobRow.recruiter_id;

      const { data: existingJobReport } = await userClient
        .from('job_reports')
        .select('id')
        .eq('reporter_id', req.user.id)
        .eq('job_id', jobId)
        .in('report_status', ['PENDING', 'UNDER_REVIEW'])
        .maybeSingle();

      if (existingJobReport?.id) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_REPORT',
          message: 'You already have an open report for this job listing.',
        });
      }
    } else if (derivedReportedUserId) {
      const { data: existingUserReport } = await userClient
        .from('job_reports')
        .select('id')
        .eq('reporter_id', req.user.id)
        .eq('reported_user_id', derivedReportedUserId)
        .is('job_id', null)
        .in('report_status', ['PENDING', 'UNDER_REVIEW'])
        .maybeSingle();

      if (existingUserReport?.id) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_REPORT',
          message: 'You already have an open report against this user.',
        });
      }
    }

    const { data, error } = await userClient
      .from('job_reports')
      .insert({
        job_id: jobId || null,
        reported_user_id: derivedReportedUserId || null,
        reporter_id: req.user.id,
        reason: reasonCheck.value,
        description: cleanOptionalText(description, 1500),
        report_status: 'PENDING',
      })
      .select(
        'id, job_id, reported_user_id, reason, description, report_status, created_at'
      )
      .single();

    if (error) throw error;

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'USER_REPORT_SUBMITTED',
      entityType: 'job_reports',
      entityId: data.id,
      metadata: {
        job_id: jobId || null,
        reported_user_id: derivedReportedUserId || null,
        reason: reasonCheck.value,
      },
    });

    return res.status(201).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

// ---------------------------------------------------------------------------
// 4. Job Risk & Duplicate Checks (job_risk_assessments, job_duplicate_checks)
// ---------------------------------------------------------------------------

async function analyzeJobSafety(req, res, next) {
  try {
    const { jobId } = req.params;
    if (!isValidUuid(jobId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_JOB_ID',
        message: 'Job ID must be a valid UUID.',
      });
    }

    const adminClient = getSupabaseAdminClient();
    if (!adminClient || !hasServiceRoleConfig()) {
      return res.status(503).json({
        success: false,
        code: 'SERVICE_ROLE_NOT_CONFIGURED',
        message:
          'Automated job risk and duplicate checks require server service-role configuration.',
      });
    }

    const { data: targetJob, error: jobErr } = await adminClient
      .from('jobs')
      .select('id, recruiter_id')
      .eq('id', jobId)
      .maybeSingle();

    if (jobErr) throw jobErr;
    if (!targetJob) {
      return res.status(404).json({
        success: false,
        code: 'JOB_NOT_FOUND',
        message: 'Job listing not found.',
      });
    }

    const userClient = createSupabaseUserClient(req.accessToken);
    const isAdmin = await userHasRole(userClient, req.user.id, 'ADMIN');
    if (targetJob.recruiter_id !== req.user.id && !isAdmin) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'Only the owning recruiter or an administrator can analyze this job.',
      });
    }

    const result = await analyzeAndPersistJobSafety({ adminClient, jobId });

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'JOB_SAFETY_ANALYZED',
      entityType: 'job_risk_assessments',
      entityId: result?.riskAssessment?.id || null,
      metadata: {
        job_id: jobId,
        risk_level: result?.riskAssessment?.risk_level || 'LOW',
        duplicate_count: result?.duplicateChecks?.length || 0,
      },
    });

    return res.status(200).json({
      success: true,
      data: {
        riskAssessment: result?.riskAssessment || null,
        duplicateChecks: result?.duplicateChecks || [],
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function listMyJobsSafety(req, res, next) {
  try {
    const adminClient = getSupabaseAdminClient();
    if (!adminClient || !hasServiceRoleConfig()) {
      return res.status(200).json({
        success: true,
        serviceConfigured: false,
        data: { riskByJobId: {}, duplicatesByJobId: {} },
      });
    }

    const { data: myJobs, error: jobsErr } = await adminClient
      .from('jobs')
      .select('id')
      .eq('recruiter_id', req.user.id);

    if (jobsErr) throw jobsErr;
    const jobIds = (myJobs ?? []).map((j) => j.id);
    if (jobIds.length === 0) {
      return res.status(200).json({
        success: true,
        serviceConfigured: true,
        data: { riskByJobId: {}, duplicatesByJobId: {} },
      });
    }

    const [riskRes, dupRes] = await Promise.all([
      adminClient
        .from('job_risk_assessments')
        .select(
          'id, job_id, risk_score, risk_level, detected_signals, review_status, reviewed_at, created_at'
        )
        .in('job_id', jobIds)
        .order('created_at', { ascending: false }),
      adminClient
        .from('job_duplicate_checks')
        .select(
          'id, job_id, possible_duplicate_job_id, similarity_score, detection_reason, review_status, created_at'
        )
        .in('job_id', jobIds)
        .order('created_at', { ascending: false }),
    ]);

    if (riskRes.error) throw riskRes.error;
    if (dupRes.error) throw dupRes.error;

    const riskByJobId = {};
    (riskRes.data ?? []).forEach((row) => {
      if (!riskByJobId[row.job_id]) {
        riskByJobId[row.job_id] = row;
      }
    });

    const duplicatesByJobId = {};
    (dupRes.data ?? []).forEach((row) => {
      if (!duplicatesByJobId[row.job_id]) {
        duplicatesByJobId[row.job_id] = [];
      }
      duplicatesByJobId[row.job_id].push(row);
    });

    return res.status(200).json({
      success: true,
      serviceConfigured: true,
      data: { riskByJobId, duplicatesByJobId },
    });
  } catch (err) {
    return next(err);
  }
}

// ---------------------------------------------------------------------------
// 5. Moderation Appeals & Contextual Review Status (public.moderation_appeals)
// ---------------------------------------------------------------------------

async function getMyModerationContext(req, res, next) {
  try {
    const userClient = createSupabaseUserClient(req.accessToken);
    const adminClient = getSupabaseAdminClient();

    const [appealsRes, notifsRes, jobsRes] = await Promise.all([
      userClient
        .from('moderation_appeals')
        .select(
          'id, user_id, job_id, reason, details, status, admin_notes, created_at, updated_at, jobs ( id, title, status )'
        )
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false }),
      userClient
        .from('notifications')
        .select('id, notification_type, title, message, related_job_id, created_at')
        .eq('user_id', req.user.id)
        .in('notification_type', ['MODERATION_UPDATE', 'ACCOUNT_ALERT', 'APPEAL_UPDATE'])
        .order('created_at', { ascending: false })
        .limit(50),
      userClient
        .from('jobs')
        .select('id, title, status, updated_at')
        .eq('recruiter_id', req.user.id)
        .in('status', ['PAUSED', 'CLOSED'])
        .order('updated_at', { ascending: false })
        .limit(50),
    ]);

    if (appealsRes.error) throw appealsRes.error;
    const appeals = appealsRes.data ?? [];
    const moderationNotifs = notifsRes?.error ? [] : notifsRes?.data ?? [];
    const pausedOrClosedJobs = jobsRes?.error ? [] : jobsRes?.data ?? [];

    const moderatedJobsById = {};
    const jobIds = pausedOrClosedJobs.map((j) => j.id);

    if (jobIds.length > 0 && adminClient) {
      const [riskRes, dupRes] = await Promise.all([
        adminClient
          .from('job_risk_assessments')
          .select('job_id, risk_level, review_status, reviewed_at, created_at')
          .in('job_id', jobIds)
          .order('created_at', { ascending: false }),
        adminClient
          .from('job_duplicate_checks')
          .select('job_id, review_status, similarity_score, created_at')
          .in('job_id', jobIds)
          .order('created_at', { ascending: false }),
      ]);

      if (riskRes.error) throw riskRes.error;
      if (dupRes.error) throw dupRes.error;
      (riskRes?.data ?? []).forEach((risk) => {
        if (
          (risk.risk_level === 'HIGH' || risk.review_status === 'REJECTED') &&
          !moderatedJobsById[risk.job_id]
        ) {
          moderatedJobsById[risk.job_id] = {
            jobId: risk.job_id,
            source: 'RISK_REVIEW',
            reason:
              'This job was paused or flagged after a safety review.',
            updatedAt: risk.reviewed_at || risk.created_at,
          };
        }
      });

      (dupRes?.data ?? []).forEach((dup) => {
        if (dup.review_status === 'CONFIRMED' && !moderatedJobsById[dup.job_id]) {
          moderatedJobsById[dup.job_id] = {
            jobId: dup.job_id,
            source: 'DUPLICATE_REVIEW',
            reason: `This job was paused because it was flagged as a duplicate (${dup.similarity_score || 0}% match).`,
            updatedAt: dup.created_at,
          };
        }
      });
    }

    // Administrator moderation updates sent via MODERATION_UPDATE notifications for a job
    moderationNotifs.forEach((n) => {
      if (
        n.notification_type === 'MODERATION_UPDATE' &&
        n.related_job_id &&
        !moderatedJobsById[n.related_job_id]
      ) {
        moderatedJobsById[n.related_job_id] = {
          jobId: n.related_job_id,
          source: 'ADMIN_MODERATION',
          reason: n.message || n.title || 'An administrator updated this job status.',
          updatedAt: n.created_at,
        };
      }
    });

    // Any existing job-linked appeals also preserve contextual display
    appeals.forEach((a) => {
      if (a.job_id && !moderatedJobsById[a.job_id]) {
        moderatedJobsById[a.job_id] = {
          jobId: a.job_id,
          source: 'APPEAL_HISTORY',
          reason: a.jobs?.title
            ? `Review requested for "${a.jobs.title}".`
            : 'Review requested for this job.',
          updatedAt: a.updated_at || a.created_at,
        };
      }
    });

    // Account-level moderation restriction detection
    const accountModNotif = moderationNotifs.find(
      (n) =>
        !n.related_job_id &&
        (n.notification_type === 'ACCOUNT_ALERT' || n.notification_type === 'MODERATION_UPDATE')
    );
    const hasAccountAppeal = appeals.some((a) => !a.job_id);
    const isBanned =
      Boolean(req.user?.banned_until) &&
      new Date(req.user.banned_until).getTime() > Date.now();

    const accountIssue = {
      hasRestriction: Boolean(isBanned || accountModNotif || hasAccountAppeal),
      isActiveRestriction: Boolean(isBanned || accountModNotif),
      reason: isBanned
        ? 'Your account currently has an administrative restriction.'
        : accountModNotif?.message || accountModNotif?.title || '',
      updatedAt: accountModNotif?.created_at || null,
    };

    return res.status(200).json({
      success: true,
      data: {
        accountIssue,
        moderatedJobsById,
        appeals,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function listMyAppeals(req, res, next) {
  try {
    const userClient = createSupabaseUserClient(req.accessToken);
    const { data, error } = await userClient
      .from('moderation_appeals')
      .select(
        'id, user_id, job_id, reason, details, status, admin_notes, created_at, updated_at, jobs ( id, title, status )'
      )
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return res.status(200).json({ success: true, data: data ?? [] });
  } catch (err) {
    return next(err);
  }
}

async function submitModerationAppeal(req, res, next) {
  try {
    const {
      job_id: jobId = null,
      reason: rawReason = '',
      details: rawDetails = '',
      message: rawMessage = '',
    } = req.body || {};

    if (jobId && !isValidUuid(jobId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_JOB_ID',
        message: 'job_id must be a valid UUID.',
      });
    }

    const combinedExplanation = rawMessage || rawDetails;
    const detailsCheck = cleanRequiredText(combinedExplanation, 'Review explanation', {
      minLength: 10,
      maxLength: 1500,
    });
    if (detailsCheck.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DETAILS',
        message: detailsCheck.error,
      });
    }

    const userClient = createSupabaseUserClient(req.accessToken);
    let ownedJobTitle = '';

    if (jobId) {
      const { data: jobRow, error: jobErr } = await userClient
        .from('jobs')
        .select('id, title, recruiter_id')
        .eq('id', jobId)
        .maybeSingle();

      if (jobErr) throw jobErr;
      if (!jobRow || jobRow.recruiter_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          code: 'JOB_OWNERSHIP_REQUIRED',
          message: 'You can only request a review for your own job listings.',
        });
      }
      ownedJobTitle = jobRow.title || '';

      const { data: openAppeal } = await userClient
        .from('moderation_appeals')
        .select('id')
        .eq('user_id', req.user.id)
        .eq('job_id', jobId)
        .in('status', ['PENDING', 'UNDER_REVIEW'])
        .maybeSingle();

      if (openAppeal?.id) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_OPEN_APPEAL',
          message: 'A review request is already open for this job listing.',
        });
      }
    } else {
      const { data: openAccountAppeal } = await userClient
        .from('moderation_appeals')
        .select('id')
        .eq('user_id', req.user.id)
        .is('job_id', null)
        .in('status', ['PENDING', 'UNDER_REVIEW'])
        .maybeSingle();

      if (openAccountAppeal?.id) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_OPEN_APPEAL',
          message: 'An account review request is already open.',
        });
      }
    }

    const fallbackReason = jobId
      ? `Review request for job: ${(ownedJobTitle || 'Job listing').slice(0, 140)}`
      : 'Account decision review request';

    const reasonInput = String(rawReason || '').trim() || fallbackReason;
    const reasonCheck = cleanRequiredText(reasonInput, 'Review summary', {
      minLength: 5,
      maxLength: 200,
    });
    if (reasonCheck.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_REASON',
        message: reasonCheck.error,
      });
    }

    const { data, error } = await userClient
      .from('moderation_appeals')
      .insert({
        user_id: req.user.id,
        job_id: jobId || null,
        reason: reasonCheck.value,
        details: detailsCheck.value,
        status: 'PENDING',
        admin_notes: null,
      })
      .select('id, user_id, job_id, reason, details, status, admin_notes, created_at, updated_at')
      .single();

    if (error) throw error;

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'USER_APPEAL_SUBMITTED',
      entityType: 'moderation_appeals',
      entityId: data.id,
      metadata: {
        scope: jobId ? 'JOB' : 'ACCOUNT',
        job_id: jobId || null,
        reason: reasonCheck.value,
      },
    });

    return res.status(201).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

// ---------------------------------------------------------------------------
// 6. Employment Disputes (public.employment_disputes)
// ---------------------------------------------------------------------------

async function listMyDisputes(req, res, next) {
  try {
    const userClient = createSupabaseUserClient(req.accessToken);
    const isAdmin = await userHasRole(userClient, req.user.id, 'ADMIN');

    const { data, error } = await userClient
      .from('employment_disputes')
      .select(
        'id, employment_record_id, reporter_id, reported_user_id, category, title, description, status, admin_notes, resolution, resolved_at, created_at, updated_at'
      )
      .or(`reporter_id.eq.${req.user.id},reported_user_id.eq.${req.user.id}`)
      .order('created_at', { ascending: false });

    if (error) throw error;

    // Protect confidential internal admin_notes from ordinary participants
    const sanitized = (data ?? []).map((row) => ({
      ...row,
      admin_notes: isAdmin ? row.admin_notes : null,
    }));

    return res.status(200).json({ success: true, data: sanitized });
  } catch (err) {
    return next(err);
  }
}

async function submitEmploymentDispute(req, res, next) {
  try {
    const {
      employment_record_id: employmentRecordId,
      category,
      title,
      description,
    } = req.body || {};

    if (!isValidUuid(employmentRecordId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_EMPLOYMENT_ID',
        message: 'employment_record_id must be a valid UUID.',
      });
    }

    if (!ALLOWED_DISPUTE_CATEGORIES.includes(category)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_CATEGORY',
        message: `category must be one of: ${ALLOWED_DISPUTE_CATEGORIES.join(', ')}.`,
      });
    }

    const titleCheck = cleanRequiredText(title, 'Dispute title', {
      minLength: 5,
      maxLength: 150,
    });
    if (titleCheck.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_TITLE',
        message: titleCheck.error,
      });
    }

    const descCheck = cleanRequiredText(description, 'Dispute description', {
      minLength: 15,
      maxLength: 2000,
    });
    if (descCheck.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DESCRIPTION',
        message: descCheck.error,
      });
    }

    const userClient = createSupabaseUserClient(req.accessToken);
    const { data: empRow, error: empErr } = await userClient
      .from('employment_records')
      .select('id, job_id, worker_id, recruiter_id, employment_status')
      .eq('id', employmentRecordId)
      .maybeSingle();

    if (empErr) throw empErr;
    if (!empRow) {
      return res.status(404).json({
        success: false,
        code: 'EMPLOYMENT_NOT_FOUND',
        message: 'Employment record not found or not accessible.',
      });
    }

    const isWorker = empRow.worker_id === req.user.id;
    const isRecruiter = empRow.recruiter_id === req.user.id;
    if (!isWorker && !isRecruiter) {
      return res.status(403).json({
        success: false,
        code: 'PARTICIPANT_REQUIRED',
        message: 'Only participants in the employment record may open a dispute.',
      });
    }

    if (
      !['CONFIRMED', 'JOINED', 'COMPLETED', 'CANCELLED'].includes(
        empRow.employment_status
      )
    ) {
      return res.status(400).json({
        success: false,
        code: 'INELIGIBLE_EMPLOYMENT_STATUS',
        message:
          'Disputes can only be filed for confirmed, joined, completed, or cancelled employments.',
      });
    }

    // Derive reported counterparty strictly server-side from employment record
    const reportedUserId = isWorker ? empRow.recruiter_id : empRow.worker_id;

    const { data: existingDispute } = await userClient
      .from('employment_disputes')
      .select('id')
      .eq('employment_record_id', employmentRecordId)
      .eq('reporter_id', req.user.id)
      .in('status', ['OPEN', 'UNDER_REVIEW', 'WAITING_FOR_RESPONSE', 'ESCALATED'])
      .maybeSingle();

    if (existingDispute?.id) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_OPEN_DISPUTE',
        message: 'You already have an active dispute for this employment record.',
      });
    }

    const { data, error } = await userClient
      .from('employment_disputes')
      .insert({
        employment_record_id: employmentRecordId,
        reporter_id: req.user.id,
        reported_user_id: reportedUserId,
        category,
        title: titleCheck.value,
        description: descCheck.value,
        status: 'OPEN',
        admin_notes: null,
        resolution: null,
        resolved_by: null,
        resolved_at: null,
      })
      .select(
        'id, employment_record_id, reporter_id, reported_user_id, category, title, description, status, resolution, resolved_at, created_at, updated_at'
      )
      .single();

    if (error) throw error;

    await createServerNotification({
      userId: reportedUserId,
      notificationType: 'DISPUTE_UPDATE',
      title: 'An employment dispute was opened',
      message: `A dispute (${category}) was opened regarding your employment record and is awaiting moderation review.`,
      relatedJobId: empRow.job_id || null,
    });

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'USER_DISPUTE_SUBMITTED',
      entityType: 'employment_disputes',
      entityId: data.id,
      metadata: {
        employment_record_id: employmentRecordId,
        category,
      },
    });

    return res.status(201).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function withdrawEmploymentDispute(req, res, next) {
  try {
    const disputeId = req.params?.id;
    if (!isValidUuid(disputeId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DISPUTE_ID',
        message: 'Dispute ID must be a valid UUID.',
      });
    }

    const rawReason = req.body?.reason;
    if (
      rawReason !== undefined &&
      rawReason !== null &&
      typeof rawReason !== 'string'
    ) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_REASON',
        message: 'Withdrawal reason must be text.',
      });
    }
    if (typeof rawReason === 'string' && rawReason.trim().length > 500) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_REASON',
        message: 'Withdrawal reason cannot exceed 500 characters.',
      });
    }

    const cleanReason = cleanOptionalText(rawReason, 500);
    const userClient = createSupabaseUserClient(req.accessToken);

    const { data, error } = await userClient.rpc('withdraw_employment_dispute', {
      p_dispute_id: disputeId,
      p_reason: cleanReason,
    });

    if (error) {
      const msg = String(error.message || '');
      if (error.code === '42501' || /only the dispute reporter/i.test(msg)) {
        return res.status(403).json({
          success: false,
          code: 'DISPUTE_WITHDRAW_FORBIDDEN',
          message: 'Only the dispute reporter can withdraw this dispute.',
        });
      }
      if (error.code === 'P0002' || /not found/i.test(msg)) {
        return res.status(404).json({
          success: false,
          code: 'DISPUTE_NOT_FOUND',
          message: 'Employment dispute not found.',
        });
      }
      if (
        error.code === 'P0001' ||
        /resolved, rejected, or already withdrawn|cannot be withdrawn/i.test(msg)
      ) {
        return res.status(409).json({
          success: false,
          code: 'DISPUTE_NOT_WITHDRAWABLE',
          message: 'Only open or pending disputes can be withdrawn.',
        });
      }
      throw error;
    }

    const sanitized = data
      ? { ...data, admin_notes: null }
      : { id: disputeId, status: 'WITHDRAWN', admin_notes: null };

    return res.status(200).json({ success: true, data: sanitized });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  ALLOWED_VERIFICATION_TYPES,
  ALLOWED_DISPUTE_CATEGORIES,
  getVerificationRequirements,
  evaluateJobVerification,
  listMyVerifications,
  submitVerificationRequest,
  attachVerificationDocument,
  getMyVerificationDocumentUrl,
  getRecruiterVerificationWorkspace,
  submitRecruiterVerificationLevel,
  attachRecruiterVerificationEvidence,
  getBlockStatus,
  createBlock,
  removeBlock,
  submitSafetyReport,
  analyzeJobSafety,
  listMyJobsSafety,
  getMyModerationContext,
  listMyAppeals,
  submitModerationAppeal,
  listMyDisputes,
  submitEmploymentDispute,
  withdrawEmploymentDispute,
};
