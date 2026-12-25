const { hasServiceRoleConfig } = require('../../config/env');
const {
  createSupabaseUserClient,
  getSupabaseAdminClient,
} = require('../../config/supabase');
const { recordAuditLog } = require('../../shared/auditService');
const {
  evaluateJobPublishEligibility,
} = require('../verification/recruiterVerificationService');
const { analyzeAndPersistJobSafety } = require('../../shared/riskDuplicateService');
const { cleanOptionalText, cleanRequiredText, isValidUuid } = require('../../shared/validators');

const ALLOWED_RECRUITER_JOB_STATUSES = ['DRAFT', 'PUBLISHED', 'PAUSED', 'CLOSED'];

function pickSafeJobFields(payload = {}, targetStatus = 'DRAFT') {
  const titleCheck = cleanRequiredText(payload.title, 'Job title', {
    minLength: 3,
    maxLength: 160,
  });
  if (titleCheck.error) return { error: titleCheck.error };

  const descCheck = cleanRequiredText(payload.description, 'Job description', {
    minLength: 20,
    maxLength: 10000,
  });
  if (descCheck.error) return { error: descCheck.error };

  const salaryMin =
    payload.salary_min === null || payload.salary_min === undefined || payload.salary_min === ''
      ? null
      : Number(payload.salary_min);
  const salaryMax =
    payload.salary_max === null || payload.salary_max === undefined || payload.salary_max === ''
      ? null
      : Number(payload.salary_max);

  if (salaryMin !== null && (!Number.isFinite(salaryMin) || salaryMin < 0)) {
    return { error: 'Minimum salary must be zero or a positive number.' };
  }
  if (salaryMax !== null && (!Number.isFinite(salaryMax) || salaryMax < 0)) {
    return { error: 'Maximum salary must be zero or a positive number.' };
  }
  if (salaryMin !== null && salaryMax !== null && salaryMax < salaryMin) {
    return { error: 'Maximum salary cannot be less than minimum salary.' };
  }
  if ((salaryMin !== null || salaryMax !== null) && !cleanOptionalText(payload.currency_code, 3)) {
    return { error: 'Currency code is required when salary is provided.' };
  }

  const categoryId = isValidUuid(payload.category_id) ? payload.category_id : null;
  const customCategory = cleanOptionalText(payload.custom_category, 120);
  const employmentType = cleanOptionalText(payload.employment_type, 32);
  const workMode = cleanOptionalText(payload.work_mode, 32);
  const countryCode = cleanOptionalText(payload.country_code, 2);
  const city = cleanOptionalText(payload.city, 120);

  if (targetStatus === 'PUBLISHED') {
    if (!categoryId && !customCategory) {
      return { error: 'A job category or custom category is required before publishing.' };
    }
    if (!employmentType) {
      return { error: 'Employment type is required before publishing.' };
    }
    if (!workMode) {
      return { error: 'Work mode is required before publishing.' };
    }
    if (workMode !== 'REMOTE' && !countryCode && !city) {
      return { error: 'Country or city is required for non-remote published jobs.' };
    }
  }

  return {
    jobFields: {
      category_id: categoryId,
      custom_category: customCategory,
      title: titleCheck.value,
      description: descCheck.value,
      requirements: cleanOptionalText(payload.requirements, 4000),
      vacancies: Math.max(1, Number.parseInt(payload.vacancies, 10) || 1),
      salary_min: salaryMin,
      salary_max: salaryMax,
      currency_code: cleanOptionalText(payload.currency_code, 3),
      payment_frequency: cleanOptionalText(payload.payment_frequency, 32),
      employment_type: employmentType,
      work_mode: workMode,
      country_code: countryCode,
      state_region: cleanOptionalText(payload.state_region, 120),
      city,
      locality: cleanOptionalText(payload.locality, 120),
      postal_code: cleanOptionalText(payload.postal_code, 24),
      latitude: payload.latitude != null && payload.latitude !== '' && Number.isFinite(Number(payload.latitude)) ? Number(payload.latitude) : null,
      longitude: payload.longitude != null && payload.longitude !== '' && Number.isFinite(Number(payload.longitude)) ? Number(payload.longitude) : null,
      working_hours: cleanOptionalText(payload.working_hours, 160),
      holidays: cleanOptionalText(payload.holidays, 200),
      experience_required: cleanOptionalText(payload.experience_required, 200),
      resume_requirement: cleanOptionalText(payload.resume_requirement, 32) || 'OPTIONAL',
      urgent: Boolean(payload.urgent),
      accommodation_provided: Boolean(payload.accommodation_provided),
      relocation_support: Boolean(payload.relocation_support),
      work_permit_support: Boolean(payload.work_permit_support),
      start_date: payload.start_date || null,
      end_date: payload.end_date || null,
      expires_at: payload.expires_at || null,
    },
  };
}

function verificationRequiredResponse(res, eligibility) {
  const hasCategoryGap =
    eligibility.isFullyVerified &&
    Array.isArray(eligibility.categorySpecificMissing) &&
    eligibility.categorySpecificMissing.length > 0;

  return res.status(403).json({
    success: false,
    code: hasCategoryGap
      ? 'JOB_CATEGORY_EVIDENCE_REQUIRED'
      : 'RECRUITER_VERIFICATION_REQUIRED',
    message: hasCategoryGap
      ? `Additional category or jurisdiction verification is required before publishing this job (${eligibility.categorySpecificMissing.map((m) => m.title).join(', ')}).`
      : 'Combined recruiter verification must be approved and unexpired before publishing jobs.',
    data: {
      isFullyVerified: Boolean(eligibility.isFullyVerified),
      eligibleToPublish: Boolean(eligibility.eligibleToPublish),
      aggregateStatus: eligibility.aggregateStatus,
      blockingLevels: eligibility.blockingLevels,
      blockingCategoryRequirements: eligibility.categorySpecificMissing || [],
      dynamicRequirements: eligibility.dynamicCompliance?.requirements || [],
    },
  });
}

async function getVerificationEligibility(req, res, next) {
  try {
    const client = getSupabaseAdminClient() || createSupabaseUserClient(req.accessToken);
    if (!client) {
      return res.status(503).json({
        success: false,
        code: 'DB_UNAVAILABLE',
        message: 'Supabase client unavailable.',
      });
    }

    const q = req.query || {};
    const eligibility = await evaluateJobPublishEligibility(client, req.user.id, {
      categoryId: isValidUuid(q.categoryId) ? q.categoryId : null,
      categoryName: cleanOptionalText(q.categoryName, 120) || '',
      customCategory: cleanOptionalText(q.customCategory, 120) || '',
      countryCode: cleanOptionalText(q.countryCode, 2) || '',
      jurisdiction: cleanOptionalText(q.jurisdiction, 120) || '',
      workMode: cleanOptionalText(q.workMode, 32) || 'ONSITE',
      employmentType: cleanOptionalText(q.employmentType, 32) || 'FULL_TIME',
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
        blockingCategoryRequirements: eligibility.categorySpecificMissing || [],
        dynamicCompliance: eligibility.dynamicCompliance,
        hasRecruiterProfile: Boolean(eligibility.recruiterProfile),
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function createVerifiedRecruiterJob(req, res, next) {
  try {
    const adminClient = getSupabaseAdminClient();
    const userClient = createSupabaseUserClient(req.accessToken);
    const dbClient = adminClient || userClient;
    if (!dbClient) {
      return res.status(503).json({
        success: false,
        code: 'DB_UNAVAILABLE',
        message: 'Database service unavailable.',
      });
    }

    const { formValues, skillItems = [], scheduleItems = [], status = 'DRAFT' } = req.body || {};
    const targetStatus = status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT';

    const eligibility = await evaluateJobPublishEligibility(dbClient, req.user.id, {
      categoryId: isValidUuid(formValues?.category_id) ? formValues.category_id : null,
      categoryName: cleanOptionalText(formValues?.category_name, 120) || '',
      customCategory: cleanOptionalText(formValues?.custom_category, 120) || '',
      countryCode: cleanOptionalText(formValues?.country_code, 2) || '',
      jurisdiction: cleanOptionalText(formValues?.state_region, 120) || '',
      workMode: cleanOptionalText(formValues?.work_mode, 32) || 'ONSITE',
      employmentType: cleanOptionalText(formValues?.employment_type, 32) || 'FULL_TIME',
    });

    if (!eligibility.hasRecruiterRole || !eligibility.recruiterProfile) {
      return res.status(403).json({
        success: false,
        code: 'RECRUITER_PROFILE_REQUIRED',
        message: 'Active Recruiter role and recruiter profile are required.',
      });
    }

    if (targetStatus === 'PUBLISHED' && !eligibility.isFullyVerified) {
      return verificationRequiredResponse(res, eligibility);
    }

    const parsed = pickSafeJobFields(formValues, targetStatus);
    if (parsed.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_JOB_PAYLOAD',
        message: parsed.error,
      });
    }

    if (targetStatus === 'PUBLISHED' && !eligibility.eligibleToPublish) {
      return verificationRequiredResponse(res, eligibility);
    }

    const writeClient = userClient || adminClient;
    const nowIso = new Date().toISOString();

    const { data: createdJob, error: insertErr } = await writeClient
      .from('jobs')
      .insert({
        ...parsed.jobFields,
        recruiter_id: req.user.id,
        status: 'DRAFT',
        published_at: null,
        updated_at: nowIso,
      })
      .select('id, status')
      .single();

    if (insertErr) throw insertErr;

    if (Array.isArray(skillItems) && skillItems.length > 0) {
      const skillRows = skillItems
        .filter((item) => isValidUuid(item?.skill_id))
        .map((item) => ({
          job_id: createdJob.id,
          skill_id: item.skill_id,
          is_required: item.is_required !== false,
        }));
      if (skillRows.length > 0) {
        const { error: skillsErr } = await writeClient.from('job_skills').insert(skillRows);
        if (skillsErr) throw skillsErr;
      }
    }

    if (Array.isArray(scheduleItems) && scheduleItems.length > 0) {
      const schedRows = scheduleItems.map((item) => ({
        job_id: createdJob.id,
        day_of_week: item.day_of_week,
        start_time: item.is_holiday ? null : item.start_time || null,
        end_time: item.is_holiday ? null : item.end_time || null,
        is_holiday: Boolean(item.is_holiday),
        notes: cleanOptionalText(item.notes, 200),
      }));
      const { error: schedErr } = await writeClient.from('job_schedules').insert(schedRows);
      if (schedErr) throw schedErr;
    }

    if (targetStatus === 'PUBLISHED') {
      const publishIso = new Date().toISOString();
      const { error: pubErr } = await writeClient
        .from('jobs')
        .update({
          status: 'PUBLISHED',
          published_at: publishIso,
          updated_at: publishIso,
        })
        .eq('id', createdJob.id)
        .eq('recruiter_id', req.user.id);
      if (pubErr) throw pubErr;
    }

    let safetyResult = null;
    if (adminClient && hasServiceRoleConfig()) {
      await recordAuditLog({
        actorUserId: req.user.id,
        action: 'RECRUITER_JOB_CREATED',
        entityType: 'jobs',
        entityId: createdJob.id,
        metadata: { status: targetStatus },
      }).catch(() => null);
      safetyResult = await analyzeAndPersistJobSafety({
        adminClient,
        jobId: createdJob.id,
      }).catch(() => null);
    }

    return res.status(201).json({
      success: true,
      data: {
        id: createdJob.id,
        status: targetStatus,
        safetySummary: safetyResult?.riskAssessment
          ? {
              risk_level: safetyResult.riskAssessment.risk_level,
              risk_score: safetyResult.riskAssessment.risk_score,
            }
          : null,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function updateVerifiedRecruiterJob(req, res, next) {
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
    const userClient = createSupabaseUserClient(req.accessToken);
    const dbClient = adminClient || userClient;
    if (!dbClient) {
      return res.status(503).json({
        success: false,
        code: 'DB_UNAVAILABLE',
        message: 'Database service unavailable.',
      });
    }

    const { data: existingJob, error: jobErr } = await dbClient
      .from('jobs')
      .select('id, recruiter_id, status, published_at')
      .eq('id', jobId)
      .maybeSingle();

    if (jobErr) throw jobErr;
    if (!existingJob) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Job not found.',
      });
    }
    if (existingJob.recruiter_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'You can only update your own jobs.',
      });
    }

    const {
      formValues,
      skillItems = [],
      scheduleItems = null,
      nextStatus,
    } = req.body || {};

    const effectiveNextStatus = nextStatus || existingJob.status;
    if (effectiveNextStatus === 'PUBLISHED') {
      const eligibility = await evaluateJobPublishEligibility(dbClient, req.user.id, {
        categoryId: isValidUuid(formValues?.category_id) ? formValues.category_id : null,
        categoryName: cleanOptionalText(formValues?.category_name, 120) || '',
        customCategory: cleanOptionalText(formValues?.custom_category, 120) || '',
        countryCode: cleanOptionalText(formValues?.country_code, 2) || '',
        jurisdiction: cleanOptionalText(formValues?.state_region, 120) || '',
        workMode: cleanOptionalText(formValues?.work_mode, 32) || 'ONSITE',
        employmentType: cleanOptionalText(formValues?.employment_type, 32) || 'FULL_TIME',
      });
      if (!eligibility.eligibleToPublish) {
        return verificationRequiredResponse(res, eligibility);
      }
    }

    const parsed = pickSafeJobFields(formValues, effectiveNextStatus);
    if (parsed.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_JOB_PAYLOAD',
        message: parsed.error,
      });
    }

    const writeClient = userClient || adminClient;
    const nowIso = new Date().toISOString();
    const isPublishingFirstTime = nextStatus === 'PUBLISHED' && !existingJob.published_at;
    const updatePayload = {
      ...parsed.jobFields,
      updated_at: nowIso,
    };
    if (
      nextStatus &&
      ALLOWED_RECRUITER_JOB_STATUSES.includes(nextStatus) &&
      !isPublishingFirstTime
    ) {
      updatePayload.status = nextStatus;
    }

    const { error: updErr } = await writeClient
      .from('jobs')
      .update(updatePayload)
      .eq('id', jobId)
      .eq('recruiter_id', req.user.id);
    if (updErr) throw updErr;

    const { error: clearSkillsErr } = await writeClient.from('job_skills').delete().eq('job_id', jobId);
    if (clearSkillsErr) throw clearSkillsErr;

    if (Array.isArray(skillItems) && skillItems.length > 0) {
      const skillRows = skillItems
        .filter((item) => isValidUuid(item?.skill_id))
        .map((item) => ({
          job_id: jobId,
          skill_id: item.skill_id,
          is_required: item.is_required !== false,
        }));
      if (skillRows.length > 0) {
        const { error: insSkillsErr } = await writeClient.from('job_skills').insert(skillRows);
        if (insSkillsErr) throw insSkillsErr;
      }
    }

    if (Array.isArray(scheduleItems)) {
      const { error: clearSchedErr } = await writeClient.from('job_schedules').delete().eq('job_id', jobId);
      if (clearSchedErr) throw clearSchedErr;

      if (scheduleItems.length > 0) {
        const schedRows = scheduleItems.map((item) => ({
          job_id: jobId,
          day_of_week: item.day_of_week,
          start_time: item.is_holiday ? null : item.start_time || null,
          end_time: item.is_holiday ? null : item.end_time || null,
          is_holiday: Boolean(item.is_holiday),
          notes: cleanOptionalText(item.notes, 200),
        }));
        const { error: insSchedErr } = await writeClient.from('job_schedules').insert(schedRows);
        if (insSchedErr) throw insSchedErr;
      }
    }

    if (isPublishingFirstTime) {
      const publishIso = new Date().toISOString();
      const { error: pubErr } = await writeClient
        .from('jobs')
        .update({
          status: 'PUBLISHED',
          published_at: publishIso,
          updated_at: publishIso,
        })
        .eq('id', jobId)
        .eq('recruiter_id', req.user.id);
      if (pubErr) throw pubErr;
    }

    if (adminClient && hasServiceRoleConfig()) {
      analyzeAndPersistJobSafety({ adminClient, jobId }).catch(() => null);
    }

    return res.status(200).json({
      success: true,
      data: { id: jobId, status: effectiveNextStatus },
    });
  } catch (err) {
    return next(err);
  }
}

async function changeVerifiedRecruiterJobStatus(req, res, next) {
  try {
    const { jobId } = req.params;
    const { status: nextStatus } = req.body || {};

    if (!isValidUuid(jobId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_JOB_ID',
        message: 'Job ID must be a valid UUID.',
      });
    }
    if (!ALLOWED_RECRUITER_JOB_STATUSES.includes(nextStatus)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_STATUS',
        message: `status must be one of: ${ALLOWED_RECRUITER_JOB_STATUSES.join(', ')}.`,
      });
    }

    const adminClient = getSupabaseAdminClient();
    const userClient = createSupabaseUserClient(req.accessToken);
    const dbClient = adminClient || userClient;
    if (!dbClient) {
      return res.status(503).json({
        success: false,
        code: 'DB_UNAVAILABLE',
        message: 'Database service unavailable.',
      });
    }

    const { data: existingJob, error: jobErr } = await dbClient
      .from('jobs')
      .select('id, recruiter_id, status, published_at, category_id, custom_category, country_code, state_region, work_mode, employment_type')
      .eq('id', jobId)
      .maybeSingle();

    if (jobErr) throw jobErr;
    if (!existingJob) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Job not found.',
      });
    }
    if (existingJob.recruiter_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'You can only update your own jobs.',
      });
    }

    if (nextStatus === 'PUBLISHED') {
      const eligibility = await evaluateJobPublishEligibility(dbClient, req.user.id, {
        categoryId: existingJob.category_id || null,
        customCategory: existingJob.custom_category || '',
        countryCode: existingJob.country_code || '',
        jurisdiction: existingJob.state_region || '',
        workMode: existingJob.work_mode || 'ONSITE',
        employmentType: existingJob.employment_type || 'FULL_TIME',
      });
      if (!eligibility.eligibleToPublish) {
        return verificationRequiredResponse(res, eligibility);
      }
    }

    const writeClient = userClient || adminClient;
    const nowIso = new Date().toISOString();
    const payload = {
      status: nextStatus,
      updated_at: nowIso,
    };
    if (nextStatus === 'PUBLISHED' && !existingJob.published_at) {
      payload.published_at = nowIso;
    }

    const { error: updErr } = await writeClient
      .from('jobs')
      .update(payload)
      .eq('id', jobId)
      .eq('recruiter_id', req.user.id);

    if (updErr) throw updErr;

    return res.status(200).json({
      success: true,
      data: { id: jobId, status: nextStatus },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getVerificationEligibility,
  createVerifiedRecruiterJob,
  updateVerifiedRecruiterJob,
  changeVerifiedRecruiterJobStatus,
};
