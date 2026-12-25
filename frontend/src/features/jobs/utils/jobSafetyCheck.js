import {
  isValidIanaTimeZone,
  validateCoordinates,
  validatePostalCodeForCountry,
} from '../../../shared/utils/locationUtils.js';

const UPFRONT_FEE_PATTERN =
  /\b(unlimited\s+earn|earn\s+lakhs?|quick\s+money|easy\s+money|guaranteed\s+income|registration\s+fee|recruitment\s+fee|interview\s+fee|security\s+deposit|training\s+fee|pay\s+to\s+apply|upfront\s+payment|processing\s+fee|joining\s+fee)\b/i;

const OFF_PLATFORM_CONTACT_PATTERN =
  /\b(whatsapp\s*me|telegram\s*me|dm\s+on\s+whatsapp|contact\s+on\s+whatsapp)\b/i;

const DIRECT_PHONE_OR_EMAIL_PATTERN =
  /(\+\d{1,3}[\s-]?\d{7,12}|\b\d{10}\b|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i;

/**
 * Deterministic advisory checker matching `riskDuplicateService.js` patterns.
 * Surfaces helpful cautions to recruiters before publishing—never accuses or auto-bans.
 */
export function evaluateClientJobProtectionWarnings(values = {}) {
  const combinedText = [
    values.title,
    values.description,
    values.requirements,
    values.education_required,
    values.interview_process,
    values.working_hours,
    values.holidays,
  ]
    .filter(Boolean)
    .join(' ');

  const warnings = [];
  let hasFeeWarning = false;

  if (UPFRONT_FEE_PATTERN.test(combinedText)) {
    hasFeeWarning = true;
    warnings.push({
      code: 'UPFRONT_FEE_CAUTION',
      severity: 'high',
      message:
        'Your text mentions registration, training, interview, deposit, or fee wording. Candidates must never be charged recruitment or interview fees—remove any candidate payment wording or confirm it states "zero fee".',
    });
  }

  if (
    OFF_PLATFORM_CONTACT_PATTERN.test(combinedText) ||
    DIRECT_PHONE_OR_EMAIL_PATTERN.test(combinedText)
  ) {
    warnings.push({
      code: 'OFF_PLATFORM_CONTACT_CAUTION',
      severity: 'medium',
      message:
        'Direct phone numbers, email addresses, or WhatsApp/Telegram links inside public job text can trigger fraud screening. Official verified recruiter contact details are managed on your verified profile.',
    });
  }

  const hasMin = values.salary_min !== '' && values.salary_min !== null && values.salary_min !== undefined;
  const hasMax = values.salary_max !== '' && values.salary_max !== null && values.salary_max !== undefined;
  if (hasMin && hasMax && Number(values.salary_min) > Number(values.salary_max)) {
    warnings.push({
      code: 'SALARY_RANGE_CAUTION',
      severity: 'high',
      message: 'Minimum salary cannot exceed maximum salary.',
    });
  }

  if ((hasMin || hasMax) && (!values.currency_code || !values.payment_frequency)) {
    warnings.push({
      code: 'PAY_TERMS_CAUTION',
      severity: 'medium',
      message: 'Specify both currency and salary period for clear candidate compensation.',
    });
  }

  return { hasFeeWarning, warnings };
}

const EDUCATION_PREFIX = 'Education Required: ';
const INTERVIEW_PROCESS_PREFIX = 'Interview Process: ';
const INTERVIEW_ROUNDS_PREFIX = 'Interview Rounds: ';

/**
 * Serializes education and interview transparency metadata cleanly into existing
 * `public.jobs.requirements` without inventing unmigrated DB columns.
 */
export function serializeStructuredJobRequirements({
  educationRequired = '',
  interviewProcess = '',
  interviewRounds = '',
  requirements = '',
}) {
  const cleanLines = [];
  const edu = String(educationRequired || '').trim();
  const proc = String(interviewProcess || '').trim();
  const rounds = String(interviewRounds || '').trim();
  const extra = String(requirements || '').trim();

  if (edu) cleanLines.push(`${EDUCATION_PREFIX}${edu}`);
  if (proc) cleanLines.push(`${INTERVIEW_PROCESS_PREFIX}${proc}`);
  if (rounds) cleanLines.push(`${INTERVIEW_ROUNDS_PREFIX}${rounds}`);
  if (extra) cleanLines.push(extra);

  return cleanLines.join('\n').trim() || null;
}

/**
 * Extracts structured Education / Interview lines from `public.jobs.requirements` on edit.
 */
export function parseStructuredJobRequirements(rawRequirements = '') {
  const text = String(rawRequirements || '');
  const lines = text.split(/\r?\n/);
  let education_required = '';
  let interview_process = '';
  let interview_rounds = '';
  const remaining = [];

  for (const line of lines) {
    if (!education_required && line.startsWith(EDUCATION_PREFIX)) {
      education_required = line.slice(EDUCATION_PREFIX.length).trim();
    } else if (!interview_process && line.startsWith(INTERVIEW_PROCESS_PREFIX)) {
      interview_process = line.slice(INTERVIEW_PROCESS_PREFIX.length).trim();
    } else if (!interview_rounds && line.startsWith(INTERVIEW_ROUNDS_PREFIX)) {
      interview_rounds = line.slice(INTERVIEW_ROUNDS_PREFIX.length).trim();
    } else {
      remaining.push(line);
    }
  }

  return {
    education_required,
    interview_process,
    interview_rounds,
    requirements: remaining.join('\n').trim(),
  };
}

/**
 * Validates JobForm fields for both DRAFT and PUBLISHED submissions.
 */
export function validateJobFormValues({
  values,
  targetStatus = 'DRAFT',
  scheduleItems = [],
  minVacancies = 1,
}) {
  const errors = {};
  const title = String(values.title || '').trim();
  const description = String(values.description || '').trim();

  if (!title) {
    errors.title = 'Job title is required.';
  } else if (title.length < 3) {
    errors.title = 'Job title must be at least 3 characters.';
  }

  if (!description) {
    errors.description = 'Complete job description is required.';
  } else if (description.length < 20) {
    errors.description = 'Please provide a clear description (at least 20 characters).';
  }

  if (
    targetStatus === 'PUBLISHED' &&
    !values.category_id &&
    !String(values.custom_category || '').trim()
  ) {
    errors.category_id = 'Select a job category or provide a custom category before publishing.';
  }

  const vacancyNum = Number(values.vacancies);
  if (!Number.isInteger(vacancyNum) || vacancyNum < minVacancies) {
    errors.vacancies = `Vacancies must be a whole number of at least ${minVacancies}.`;
  }

  const hasMin = values.salary_min !== '' && values.salary_min !== null && values.salary_min !== undefined;
  const hasMax = values.salary_max !== '' && values.salary_max !== null && values.salary_max !== undefined;
  if (hasMin && Number(values.salary_min) < 0) {
    errors.salary_min = 'Minimum salary cannot be negative.';
  }
  if (hasMax && Number(values.salary_max) < 0) {
    errors.salary_max = 'Maximum salary cannot be negative.';
  }
  if (hasMin && hasMax && Number(values.salary_min) > Number(values.salary_max)) {
    errors.salary_max = 'Maximum salary must be greater than or equal to minimum salary.';
  }
  if ((hasMin || hasMax) && !values.currency_code) {
    errors.currency_code = 'Select a currency when specifying compensation.';
  }

  if (targetStatus === 'PUBLISHED') {
    if (!values.payment_frequency && (hasMin || hasMax)) {
      errors.payment_frequency = 'Select a salary period when compensation is specified.';
    }
    if (!values.employment_type) errors.employment_type = 'Select an employment type.';
    if (!values.work_mode) errors.work_mode = 'Select a work mode.';
    if (
      values.work_mode !== 'REMOTE' &&
      !values.country_code &&
      !String(values.city || '').trim()
    ) {
      errors.country_code = 'Provide a country or city for on-site/hybrid jobs.';
    }
  }

  if (values.interview_rounds !== '' && values.interview_rounds !== null && values.interview_rounds !== undefined) {
    const roundsNum = Number(values.interview_rounds);
    if (!Number.isInteger(roundsNum) || roundsNum < 0 || roundsNum > 10) {
      errors.interview_rounds = 'Interview rounds must be a whole number between 0 and 10.';
    }
  }

  if (values.start_date && values.end_date && values.end_date < values.start_date) {
    errors.end_date = 'End date cannot be earlier than start date.';
  }

  const postalCheck = validatePostalCodeForCountry(
    values.postal_code,
    values.country_code
  );
  if (!postalCheck.valid) {
    errors.postal_code = postalCheck.message;
  }

  const coordCheck = validateCoordinates(values.latitude, values.longitude);
  if (!coordCheck.valid) {
    errors.latitude = coordCheck.message;
  }

  if (values.schedule_timezone && !isValidIanaTimeZone(values.schedule_timezone)) {
    errors.schedule_timezone = 'Select a valid IANA time zone identifier.';
  }

  const invalidScheduleRow = (scheduleItems || []).find(
    (item) =>
      item.enabled &&
      !item.is_holiday &&
      item.start_time &&
      item.end_time &&
      item.end_time <= item.start_time
  );
  if (invalidScheduleRow) {
    errors.schedule = `${invalidScheduleRow.label}: end time must be after start time.`;
  }

  return errors;
}
