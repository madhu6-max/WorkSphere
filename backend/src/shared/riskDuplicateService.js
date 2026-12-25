/**
 * Deterministic, explainable Job Scam/Risk Assessment & Duplicate Listing Detector.
 * Produces structured risk signals and similarity indicators for recruiter warnings
 * and human admin review. Never automatically bans, deletes, or convicts a user.
 */

function tokenizeWords(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
}

/**
 * Evaluates a single job record and returns a schema-compliant risk summary
 * for `public.job_risk_assessments`.
 */
function evaluateJobRiskSignals(job) {
  if (!job) {
    return {
      risk_score: 0,
      risk_level: 'LOW',
      detected_signals: [],
      review_status: 'PENDING',
    };
  }

  const combined = [
    job.title,
    job.description,
    job.requirements,
    job.working_hours,
    job.holidays,
  ]
    .filter(Boolean)
    .join(' ');

  const signals = [];
  let score = 0;

  const hasMin =
    job.salary_min !== null && job.salary_min !== undefined && job.salary_min !== '';
  const hasMax =
    job.salary_max !== null && job.salary_max !== undefined && job.salary_max !== '';

  if (hasMin && hasMax && Number(job.salary_min) > Number(job.salary_max)) {
    score += 35;
    signals.push({
      code: 'SALARY_INVERSION',
      severity: 'MEDIUM',
      message: 'Minimum stated salary exceeds maximum stated salary.',
    });
  }

  if ((hasMin || hasMax) && (!job.currency_code || !job.payment_frequency)) {
    score += 15;
    signals.push({
      code: 'INCOMPLETE_PAY_TERMS',
      severity: 'LOW',
      message: 'Salary entered without specifying both currency and payment frequency.',
    });
  }

  if (
    /\b(unlimited\s+earn|earn\s+lakhs?|quick\s+money|easy\s+money|guaranteed\s+income|registration\s+fee|security\s+deposit|training\s+fee|pay\s+to\s+apply|upfront\s+payment)\b/i.test(
      combined
    )
  ) {
    score += 45;
    signals.push({
      code: 'UPFRONT_FEE_OR_UNREALISTIC_PAY',
      severity: 'HIGH',
      message:
        'Detected upfront fee, security deposit, or unrealistic earnings wording requiring human moderation review.',
    });
  }

  if (
    /\b(whatsapp\s*me|telegram\s*me|dm\s+on\s+whatsapp|contact\s+on\s+whatsapp)\b/i.test(
      combined
    ) ||
    /(\+\d{1,3}[\s-]?\d{7,12}|\b\d{10}\b)/.test(combined) ||
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(combined)
  ) {
    score += 25;
    signals.push({
      code: 'OFF_PLATFORM_CONTACT',
      severity: 'MEDIUM',
      message:
        'Detected direct phone number, email, or external chat link urging off-platform contact.',
    });
  }

  if (
    /\b(males?\s+only|females?\s+only|boys?\s+only|girls?\s+only|unmarried|young\s+girls?|handsome|fair\s+skin|below\s+25|under\s+25)\b/i.test(
      combined
    )
  ) {
    score += 35;
    signals.push({
      code: 'DISCRIMINATORY_CRITERIA',
      severity: 'HIGH',
      message:
        'Detected potentially discriminatory age, gender, marital-status, or appearance criteria.',
    });
  }

  if (
    job.working_hours &&
    /\b(24\s*x\s*7|24\s*hours|no\s*off|no\s*holiday)\b/i.test(job.working_hours)
  ) {
    score += 20;
    signals.push({
      code: 'EXCESSIVE_SHIFT_HOURS',
      severity: 'MEDIUM',
      message: 'Working hours mention continuous shifts or no rest days.',
    });
  }

  if (job.urgent && !job.start_date && !job.expires_at) {
    score += 10;
    signals.push({
      code: 'UNSPECIFIED_URGENT_TIMELINE',
      severity: 'LOW',
      message: 'Marked urgent without a start date or expiry deadline.',
    });
  }

  if ((job.description || '').trim().length < 25) {
    score += 15;
    signals.push({
      code: 'MINIMAL_DESCRIPTION',
      severity: 'LOW',
      message: 'Job description is very short and lacks day-to-day duty details.',
    });
  }

  const clamped = Math.min(100, Math.round(score * 100) / 100);
  const riskLevel = clamped >= 50 ? 'HIGH' : clamped >= 25 ? 'MEDIUM' : 'LOW';
  const reviewStatus = clamped >= 25 ? 'NEEDS_REVIEW' : 'PENDING';

  return {
    risk_score: clamped,
    risk_level: riskLevel,
    detected_signals: signals,
    review_status: reviewStatus,
  };
}

/**
 * Compares targetJob against candidate jobs to detect likely duplicates
 * for `public.job_duplicate_checks`.
 */
function findJobDuplicates(targetJob, candidateJobs = []) {
  if (!targetJob?.id) return [];

  const targetTokens = new Set(tokenizeWords(targetJob.title));
  if (targetTokens.size === 0) return [];

  const targetDescTokens = new Set(tokenizeWords(targetJob.description));
  const targetCity = (targetJob.city || '').trim().toLowerCase();
  const matches = [];

  for (const cand of candidateJobs) {
    if (!cand?.id || cand.id === targetJob.id) continue;

    const candTokens = new Set(tokenizeWords(cand.title));
    if (candTokens.size === 0) continue;

    const titleIntersect = [...targetTokens].filter((t) => candTokens.has(t));
    const titleUnion = new Set([...targetTokens, ...candTokens]);
    const titleJaccard = (titleIntersect.length / titleUnion.size) * 100;

    let descJaccard = 0;
    if (targetDescTokens.size > 0) {
      const candDescTokens = new Set(tokenizeWords(cand.description));
      if (candDescTokens.size > 0) {
        const descIntersect = [...targetDescTokens].filter((t) =>
          candDescTokens.has(t)
        );
        const descUnion = new Set([...targetDescTokens, ...candDescTokens]);
        descJaccard = (descIntersect.length / descUnion.size) * 100;
      }
    }

    const sameRecruiter = cand.recruiter_id === targetJob.recruiter_id;
    const candCity = (cand.city || '').trim().toLowerCase();
    const sameCity = Boolean(targetCity && candCity && targetCity === candCity);
    const sameEmploymentType =
      Boolean(targetJob.employment_type) &&
      cand.employment_type === targetJob.employment_type;

    let similarity = titleJaccard * 0.55 + descJaccard * 0.25;
    if (sameRecruiter) similarity += 15;
    if (sameCity) similarity += 10;
    if (sameEmploymentType) similarity += 5;

    const clamped = Math.min(100, Math.round(similarity * 100) / 100);
    if (clamped >= 55 && titleIntersect.length >= 1) {
      matches.push({
        possible_duplicate_job_id: cand.id,
        possible_duplicate_title: cand.title,
        similarity_score: clamped,
        detection_reason: {
          sameRecruiter,
          sameCity,
          sameEmploymentType,
          matchedTitleTokens: titleIntersect.slice(0, 8),
          titleOverlapPct: Math.round(titleJaccard),
        },
      });
    }
  }

  return matches
    .sort((a, b) => b.similarity_score - a.similarity_score)
    .slice(0, 5);
}

/**
 * Runs risk & duplicate analysis for a specific job and persists results
 * via service-role client into `job_risk_assessments` and `job_duplicate_checks`.
 */
async function analyzeAndPersistJobSafety({ adminClient, jobId }) {
  if (!adminClient || !jobId) {
    throw new Error('Admin database client and job ID are required.');
  }

  const { data: targetJob, error: jobErr } = await adminClient
    .from('jobs')
    .select(
      'id, recruiter_id, title, description, requirements, salary_min, salary_max, currency_code, payment_frequency, employment_type, city, working_hours, holidays, urgent, start_date, expires_at, status, created_at'
    )
    .eq('id', jobId)
    .maybeSingle();

  if (jobErr) throw jobErr;
  if (!targetJob) {
    return null;
  }

  const riskEval = evaluateJobRiskSignals(targetJob);

  const { data: candidates, error: candErr } = await adminClient
    .from('jobs')
    .select('id, recruiter_id, title, description, employment_type, city, status')
    .neq('id', targetJob.id)
    .in('status', ['PUBLISHED', 'DRAFT', 'PAUSED'])
    .order('created_at', { ascending: false })
    .limit(50);

  if (candErr) throw candErr;

  const duplicates = findJobDuplicates(targetJob, candidates ?? []);

  // Upsert or insert latest risk assessment (preserving history if previously reviewed)
  const { data: existingRisk } = await adminClient
    .from('job_risk_assessments')
    .select('id, review_status')
    .eq('job_id', targetJob.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  let savedRisk = null;
  if (existingRisk && ['PENDING', 'NEEDS_REVIEW'].includes(existingRisk.review_status)) {
    const { data: updatedRisk, error: updErr } = await adminClient
      .from('job_risk_assessments')
      .update({
        risk_score: riskEval.risk_score,
        risk_level: riskEval.risk_level,
        detected_signals: riskEval.detected_signals,
        review_status: riskEval.review_status,
      })
      .eq('id', existingRisk.id)
      .select(
        'id, job_id, risk_score, risk_level, detected_signals, review_status, reviewed_by, reviewed_at, created_at'
      )
      .single();
    if (updErr) throw updErr;
    savedRisk = updatedRisk;
  } else {
    const { data: insertedRisk, error: insErr } = await adminClient
      .from('job_risk_assessments')
      .insert({
        job_id: targetJob.id,
        risk_score: riskEval.risk_score,
        risk_level: riskEval.risk_level,
        detected_signals: riskEval.detected_signals,
        review_status: riskEval.review_status,
      })
      .select(
        'id, job_id, risk_score, risk_level, detected_signals, review_status, reviewed_by, reviewed_at, created_at'
      )
      .single();
    if (insErr) throw insErr;
    savedRisk = insertedRisk;
  }

  // Persist unique duplicate pairs safely
  const savedDuplicates = [];
  for (const dup of duplicates) {
    const { data: dupRow, error: dupErr } = await adminClient
      .from('job_duplicate_checks')
      .upsert(
        {
          job_id: targetJob.id,
          possible_duplicate_job_id: dup.possible_duplicate_job_id,
          similarity_score: dup.similarity_score,
          detection_reason: dup.detection_reason,
          review_status: 'PENDING',
        },
        { onConflict: 'job_id,possible_duplicate_job_id', ignoreDuplicates: true }
      )
      .select(
        'id, job_id, possible_duplicate_job_id, similarity_score, detection_reason, review_status, created_at'
      )
      .maybeSingle();

    if (!dupErr && dupRow) {
      savedDuplicates.push(dupRow);
    }
  }

  return {
    job: targetJob,
    riskAssessment: savedRisk,
    duplicateChecks: savedDuplicates,
  };
}

module.exports = {
  evaluateJobRiskSignals,
  findJobDuplicates,
  analyzeAndPersistJobSafety,
};
