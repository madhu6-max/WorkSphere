import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Info,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  JOB_EMPLOYMENT_TYPES,
  JOB_PAYMENT_FREQUENCIES,
  JOB_WORK_MODES,
  RESUME_REQUIREMENTS,
} from '../services/jobService';
import { formatEnumLabel, formatSalaryRange } from '../../../shared/utils/formatters';
import { mergeCurrencyCatalogues } from '../../../shared/utils/currencyUtils';
import {
  evaluateClientJobProtectionWarnings,
  parseStructuredJobRequirements,
  serializeStructuredJobRequirements,
  validateJobFormValues,
} from '../utils/jobSafetyCheck';
import {
  getSupportedTimeZones,
  validatePostalCodeForCountry,
} from '../../../shared/utils/locationUtils';
import {
  localizeCountryName,
  localizeCurrencyName,
  localizeJobCategory,
  localizeSkill,
  mapLocalizedSkills,
} from '../../../shared/utils/referenceLocalization';
import {
  buildInitialScheduleItems,
  extractSchedulePayloadRows,
} from '../utils/scheduleUtils';
import { RecruiterJobAssistant } from '../../ai-agent/components/RecruiterJobAssistant';
import { AccordionSection } from '../../../shared/components/common/AccordionSection';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { Input } from '../../../shared/components/common/Input';
import { Modal } from '../../../shared/components/common/Modal';
import { SearchableMultiSelect } from '../../../shared/components/common/SearchableMultiSelect';
import { SearchableSelect } from '../../../shared/components/common/SearchableSelect';
import { Select } from '../../../shared/components/common/Select';
import { ContextualHelp } from '../../help-support/components/ContextualHelp';
import { ContextualVerificationPanel } from '../../verification/components/ContextualVerificationPanel';
import {
  mapVerificationRecordToSimpleStatus,
  matchRecordForRequirement,
  resolveClientJobRequirements,
} from '../../verification/utils/contextualVerification';
import { ScheduleEditor } from './ScheduleEditor';
import { LocationPicker } from '../../nearby-jobs/components/LocationPicker';

function toDateInputValue(isoOrDate) {
  if (!isoOrDate) return '';
  return String(isoOrDate).slice(0, 10);
}

function buildInitialValues(initialJob) {
  if (!initialJob) {
    return {
      title: '',
      category_id: '',
      custom_category: '',
      description: '',
      education_required: '',
      requirements: '',
      vacancies: '1',
      salary_min: '',
      salary_max: '',
      currency_code: '',
      payment_frequency: 'MONTHLY',
      employment_type: 'FULL_TIME',
      work_mode: 'ONSITE',
      country_code: '',
      state_region: '',
      district: '',
      city: '',
      locality: '',
      postal_code: '',
      latitude: '',
      longitude: '',
      schedule_timezone: '',
      working_hours: '',
      holidays: '',
      experience_required: '',
      resume_requirement: 'OPTIONAL',
      urgent: false,
      accommodation_provided: false,
      relocation_support: false,
      work_permit_support: false,
      start_date: '',
      end_date: '',
      expires_at: '',
      interview_process: '',
      interview_rounds: '',
    };
  }

  const parsedReqs = parseStructuredJobRequirements(initialJob.requirements || '');

  return {
    title: initialJob.title || '',
    category_id: initialJob.category_id || '',
    custom_category: initialJob.custom_category || '',
    description: initialJob.description || '',
    education_required: parsedReqs.education_required,
    requirements: parsedReqs.requirements,
    vacancies: String(initialJob.vacancies ?? 1),
    salary_min: initialJob.salary_min ?? '',
    salary_max: initialJob.salary_max ?? '',
    currency_code: initialJob.currency_code || '',
    payment_frequency: initialJob.payment_frequency || '',
    employment_type: initialJob.employment_type || '',
    work_mode: initialJob.work_mode || '',
    country_code: initialJob.country_code || '',
    state_region: initialJob.state_region || '',
    district: '',
    city: initialJob.city || '',
    locality: initialJob.locality || '',
    postal_code: initialJob.postal_code || '',
    latitude: initialJob.latitude ?? '',
    longitude: initialJob.longitude ?? '',
    schedule_timezone: '',
    working_hours: initialJob.working_hours || '',
    holidays: initialJob.holidays || '',
    experience_required: initialJob.experience_required || '',
    resume_requirement: initialJob.resume_requirement || 'OPTIONAL',
    urgent: Boolean(initialJob.urgent),
    accommodation_provided: Boolean(initialJob.accommodation_provided),
    relocation_support: Boolean(initialJob.relocation_support),
    work_permit_support: Boolean(initialJob.work_permit_support),
    start_date: toDateInputValue(initialJob.start_date),
    end_date: toDateInputValue(initialJob.end_date),
    expires_at: toDateInputValue(initialJob.expires_at),
    interview_process: parsedReqs.interview_process,
    interview_rounds: parsedReqs.interview_rounds,
  };
}

/**
 * Unified, modern minimal Job Creation & Editing workspace aligned with
 * `public.jobs`, `public.job_skills`, `public.job_schedules`, and verified recruiter records.
 */
export function JobForm({
  initialJob = null,
  catalogues,
  recruiterProfile = null,
  userProfile = null,
  userEmail = '',
  isVerifiedRecruiter = true,
  isLiveMode = false,
  verificationRecords = [],
  documentStorageConfigured = false,
  onVerificationUpdated,
  isSubmitting = false,
  submitError = '',
  mode = 'create',
  onSubmit,
  onCancel,
}) {
  const { t, language } = useLanguage();
  const [values, setValues] = useState(() => buildInitialValues(initialJob));
  const [skillItems, setSkillItems] = useState(() =>
    (initialJob?.job_skills || []).map((js) => ({
      skill_id: js.skill_id,
      is_required: js.is_required !== false,
    }))
  );
  const [scheduleItems, setScheduleItems] = useState(() =>
    buildInitialScheduleItems(initialJob?.job_schedules || [])
  );
  const [fieldErrors, setFieldErrors] = useState({});
  const [validationBanner, setValidationBanner] = useState('');
  const [showAssistant, setShowAssistant] = useState(false);
  const [confirmPublishModal, setConfirmPublishModal] = useState(false);
  const submitLockRef = useRef(false);

  const protectionCheck = useMemo(
    () => evaluateClientJobProtectionWarnings(values),
    [values]
  );

  const handleApplyAssistantSuggestions = ({
    title,
    description,
    requirements,
    category_id,
    skillIds = [],
  }) => {
    setValues((prev) => ({
      ...prev,
      ...(title !== undefined ? { title } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(requirements !== undefined ? { requirements } : {}),
      ...(category_id !== undefined ? { category_id } : {}),
    }));
    if (skillIds.length > 0) {
      setSkillItems((prev) => {
        const existingSet = new Set(prev.map((s) => s.skill_id));
        const additions = skillIds
          .filter((id) => !existingSet.has(id))
          .map((id) => ({ skill_id: id, is_required: true }));
        return [...prev, ...additions];
      });
    }
  };

  const minVacancies = initialJob?.filled_vacancies ? Math.max(1, initialJob.filled_vacancies) : 1;

  const categoryOptions = useMemo(
    () => [
      { value: '', label: t('jobs.categoryLabel', 'Select a category') },
      ...(catalogues.categories || []).map((c) => ({
        value: c.id,
        label: localizeJobCategory(c, language).name,
      })),
    ],
    [catalogues.categories, language, t]
  );

  const countryOptions = useMemo(
    () =>
      (catalogues.countries || []).map((c) => ({
        value: c.country_code,
        label: `${localizeCountryName(c, language)} (${c.country_code})`,
        keywords: `${c.country_name || ''} ${c.country_code}`,
      })),
    [catalogues.countries, language]
  );

  const currencyOptions = useMemo(
    () =>
      mergeCurrencyCatalogues(catalogues.currencies || []).map((c) => ({
        value: c.currency_code,
        label: c.symbol
          ? `${c.currency_code} (${c.symbol}) — ${localizeCurrencyName(c, language)}`
          : `${c.currency_code} — ${localizeCurrencyName(c, language)}`,
        keywords: `${c.currency_code} ${c.currency_name || ''} ${c.symbol || ''}`,
      })),
    [catalogues.currencies, language]
  );

  const timeZoneOptions = useMemo(
    () =>
      getSupportedTimeZones().map((tz) => ({
        value: tz,
        label: tz.replace(/_/g, ' '),
        keywords: tz,
      })),
    []
  );

  const localizedSkills = useMemo(
    () => mapLocalizedSkills(catalogues.skills || [], language),
    [catalogues.skills, language]
  );

  const selectedSkillIds = useMemo(
    () => skillItems.map((item) => item.skill_id),
    [skillItems]
  );

  const handleFieldChange = (field, nextValue) => {
    setValues((prev) => ({ ...prev, [field]: nextValue }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const toggleSkill = (skillId) => {
    setSkillItems((prev) =>
      prev.some((s) => s.skill_id === skillId)
        ? prev.filter((s) => s.skill_id !== skillId)
        : [...prev, { skill_id: skillId, is_required: true }]
    );
  };

  const toggleSkillRequired = (skillId, isRequired) => {
    setSkillItems((prev) =>
      prev.map((s) => (s.skill_id === skillId ? { ...s, is_required: isRequired } : s))
    );
  };

  const buildSerializedSubmission = () => {
    const tzSuffix =
      values.schedule_timezone &&
      !(values.working_hours || '').includes(values.schedule_timezone)
        ? values.working_hours?.trim()
          ? `${values.working_hours.trim()} (${values.schedule_timezone})`
          : `Time Zone: ${values.schedule_timezone}`
        : values.working_hours;

    const mergedRequirements = serializeStructuredJobRequirements({
      educationRequired: values.education_required,
      interviewProcess: values.interview_process,
      interviewRounds: values.interview_rounds,
      requirements: values.requirements,
    });

    return {
      formValues: {
        ...values,
        working_hours: tzSuffix,
        requirements: mergedRequirements || '',
      },
      skillItems,
      scheduleItems: extractSchedulePayloadRows(scheduleItems),
    };
  };

  const runValidation = (targetStatus) => {
    const errors = validateJobFormValues({
      values,
      targetStatus,
      scheduleItems,
      minVacancies,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setValidationBanner(
        t('jobs.fixValidationBanner', 'Please review and fix the highlighted fields before continuing.')
      );
      return false;
    }
    setValidationBanner('');
    return true;
  };

  const dispatchSubmission = async (targetStatus) => {
    if (submitLockRef.current || isSubmitting) return;
    submitLockRef.current = true;
    try {
      const submission = buildSerializedSubmission();
      await onSubmit?.({
        ...submission,
        targetStatus,
      });
    } finally {
      submitLockRef.current = false;
    }
  };

  const handleSaveDraft = () => {
    if (!runValidation('DRAFT')) return;
    dispatchSubmission('DRAFT');
  };

  const handleRequestPublish = () => {
    if (mode === 'create' || initialJob?.status === 'DRAFT') {
      if (!runValidation('PUBLISHED')) return;
      setConfirmPublishModal(true);
    } else {
      const target = initialJob?.status || 'DRAFT';
      if (!runValidation(target)) return;
      dispatchSubmission(target);
    }
  };

  const handleConfirmPublish = async () => {
    setConfirmPublishModal(false);
    await dispatchSubmission('PUBLISHED');
  };

  const selectedCategoryObj = (catalogues.categories || []).find(
    (c) => c.id === values.category_id
  );
  const categorySummary = selectedCategoryObj
    ? localizeJobCategory(selectedCategoryObj, language).name
    : values.custom_category?.trim() || '—';

  const jobVerificationPlan = useMemo(
    () =>
      resolveClientJobRequirements({
        recruiterType: recruiterProfile?.recruiter_type || 'INDIVIDUAL',
        countryCode: values.country_code || recruiterProfile?.country_code || userProfile?.country_code || '',
        accountCountryCode: recruiterProfile?.country_code || userProfile?.country_code || '',
        jurisdiction: values.state_region || values.city || '',
        categoryName: selectedCategoryObj?.name || '',
        customCategory: values.custom_category || '',
        workMode: values.work_mode || 'ONSITE',
      }),
    [
      recruiterProfile?.recruiter_type,
      recruiterProfile?.country_code,
      userProfile?.country_code,
      values.country_code,
      values.state_region,
      values.city,
      values.custom_category,
      values.work_mode,
      selectedCategoryObj?.name,
    ]
  );

  const missingLiveCategoryChecks = useMemo(() => {
    if (!isLiveMode) return [];
    return (jobVerificationPlan.requirements || []).filter((reqItem) => {
      if (!reqItem.requiredToPublish || reqItem.verificationType !== 'JOB_CATEGORY_EVIDENCE') return false;
      const rec = matchRecordForRequirement(reqItem, verificationRecords);
      return !mapVerificationRecordToSimpleStatus(rec).isApproved;
    });
  }, [isLiveMode, jobVerificationPlan.requirements, verificationRecords]);

  const canPublishNow =
    isVerifiedRecruiter && (!isLiveMode || missingLiveCategoryChecks.length === 0);

  const textareaCls =
    'mt-1.5 block w-full rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3.5 py-2.5 text-sm text-[var(--ws-text)] placeholder:text-[var(--ws-text-subtle)] focus:border-[var(--ws-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--ws-focus-ring)]/20';

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        handleRequestPublish();
      }}
      noValidate
      className="space-y-5"
    >
      {validationBanner || submitError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-4 text-sm text-[var(--ws-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{submitError || validationBanner}</p>
        </div>
      ) : null}

      {/* Minimal Drafting Assistant Bar */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-4 py-3">
          <div className="text-xs text-[var(--ws-text-muted)]">
            <span className="font-semibold text-[var(--ws-text)]">
              {t('jobs.assistantBarTitle', 'Need help structuring your listing?')}
            </span>{' '}
            {t(
              'jobs.assistantBarDesc',
              'Use the optional drafting assistant without leaving this page.'
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={Sparkles}
            onClick={() => setShowAssistant((prev) => !prev)}
          >
            {showAssistant ? 'Hide Drafting Assistant' : 'Open Drafting Assistant'}
          </Button>
        </div>

        {showAssistant ? (
          <RecruiterJobAssistant
            currentValues={values}
            skillsCatalogue={catalogues.skills || []}
            categoriesCatalogue={catalogues.categories || []}
            onApplySuggestions={handleApplyAssistantSuggestions}
          />
        ) : null}
      </div>

      {/* Cohesive Neutral White Form Container with Clearly Labelled Sections */}
      <Card padding="lg" className="divide-y divide-[var(--ws-border)] space-y-8">
        {/* SECTION 1: Basic Job Information */}
        <section aria-labelledby="sec-basic-info" className="space-y-4 pb-8">
          <div>
            <h2 id="sec-basic-info" className="text-base font-semibold text-[var(--ws-text)]">
              {t('jobs.secBasicTitle', '1. Basic Job Information')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ws-text-muted)]">
              {t(
                'jobs.secBasicDesc',
                'Fields marked with * are mandatory before publishing.'
              )}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <Input
              name="title"
              containerClassName="sm:col-span-3"
              label={t('jobs.titleLabel', 'Job title')}
              placeholder={t('residualUi.jobTitlePlaceholder', 'e.g. Residential Electrician, Delivery Driver, Office Administrator')}
              value={values.title}
              error={fieldErrors.title}
              onChange={(e) => handleFieldChange('title', e.target.value)}
              required
            />
            <Input
              name="vacancies"
              type="number"
              min={minVacancies}
              step={1}
              label={t('jobs.vacanciesLabel', 'Vacancies')}
              value={values.vacancies}
              error={fieldErrors.vacancies}
              onChange={(e) => handleFieldChange('vacancies', e.target.value)}
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              name="category_id"
              label={t('jobs.categoryFieldLabel', 'Job category')}
              value={values.category_id}
              options={categoryOptions}
              error={fieldErrors.category_id}
              onChange={(e) => handleFieldChange('category_id', e.target.value)}
              required
            />

            <Input
              name="custom_category"
              label={t('jobs.customCategoryLabel', 'Custom category (optional)')}
              placeholder={t('residualUi.customCategoryPlaceholder', 'e.g. Solar Maintenance Technician')}
              value={values.custom_category}
              onChange={(e) => handleFieldChange('custom_category', e.target.value)}
            />
          </div>

          <div>
            <label
              htmlFor="job-description"
              className="block text-sm font-medium text-[var(--ws-text-secondary)]"
            >
              {t('jobs.descriptionLabel', 'Complete job description')}{' '}
              <span className="text-[var(--ws-danger-text)]" aria-hidden="true">*</span>
            </label>
            <textarea
              id="job-description"
              rows={5}
              required
              value={values.description}
              onChange={(e) => handleFieldChange('description', e.target.value)}
              placeholder={t('residualUi.jobDescriptionPlaceholder', 'Describe daily responsibilities, tools or equipment used, workplace environment, and candidate expectations.')}
              className={textareaCls}
            />
            {fieldErrors.description ? (
              <p role="alert" className="mt-1 text-xs font-medium text-[var(--ws-danger-text)]">
                {fieldErrors.description}
              </p>
            ) : null}
          </div>
        </section>

        {/* SECTION 2: Salary & Working Conditions */}
        <section aria-labelledby="sec-salary-hours" className="space-y-4 pb-8">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="sec-salary-hours" className="text-base font-semibold text-[var(--ws-text)]">
                {t('jobs.secSalaryTitle', '2. Salary & Working Conditions')}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ws-text-muted)]">
                {t(
                  'jobs.secSalaryDesc',
                  'Provide accurate compensation, working hours, and weekly shift expectations.'
                )}
              </p>
            </div>
            <ContextualHelp
              title={t('contextual.jobPayTitle', 'Salary clarity & currency safety')}
              summary={t(
                'contextual.jobPaySummary',
                'Always enter real currency and payment frequency so workers can compare offers accurately without misleading assumptions.'
              )}
              helpCategory="payments-salary"
              label={t('contextual.payHelpLabel', 'Pay & currency guide')}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              name="salary_min"
              type="number"
              min={0}
              step="0.01"
              label={t('jobs.salaryMinLabel', 'Minimum salary (optional)')}
              placeholder={t('residualUi.salaryMinPlaceholder', 'e.g. 18000')}
              value={values.salary_min}
              error={fieldErrors.salary_min}
              onChange={(e) => handleFieldChange('salary_min', e.target.value)}
            />

            <Input
              name="salary_max"
              type="number"
              min={0}
              step="0.01"
              label={t('jobs.salaryMaxLabel', 'Maximum salary (optional)')}
              placeholder={t('residualUi.salaryMaxPlaceholder', 'e.g. 25000')}
              value={values.salary_max}
              error={fieldErrors.salary_max}
              onChange={(e) => handleFieldChange('salary_max', e.target.value)}
            />

            <SearchableSelect
              name="currency_code"
              label={t('jobs.targetCurrencyLabel', 'Currency')}
              value={values.currency_code}
              error={fieldErrors.currency_code}
              options={currencyOptions}
              placeholder={t('location.selectCurrencyPlaceholder', 'Select ISO currency...')}
              searchPlaceholder={t(
                'location.searchCurrencyPlaceholder',
                'Search code or currency name (e.g. INR, USD)...'
              )}
              onChange={(e) => handleFieldChange('currency_code', e.target.value)}
            />

            <Select
              name="payment_frequency"
              label={t('jobs.paymentFreqLabel', 'Salary period')}
              value={values.payment_frequency}
              error={fieldErrors.payment_frequency}
              options={[
                { value: '', label: t('jobs.anyFrequency', 'Select period') },
                ...JOB_PAYMENT_FREQUENCIES.map((f) => ({
                  value: f,
                  label: formatEnumLabel(f, t),
                })),
              ]}
              onChange={(e) => handleFieldChange('payment_frequency', e.target.value)}
            />
          </div>

          {(values.salary_min !== '' || values.salary_max !== '') ? (
            <p className="text-xs font-medium text-[var(--ws-accent-text)]">
              Salary preview:{' '}
              {formatSalaryRange({
                salaryMin: values.salary_min,
                salaryMax: values.salary_max,
                currencyCode: values.currency_code,
                paymentFrequency: values.payment_frequency,
              })}
            </p>
          ) : null}

          <AccordionSection
            id="job-form-schedule"
            title={t('jobs.scheduleOptionalTitle', 'Work hours, holidays & shift schedule (optional)')}
            subtitle={t('residualUi.scheduleAccordionSub', 'Expand to set working hours, weekly off days, or time zone.')}
            defaultOpen={
              mode === 'edit' &&
              Boolean(values.working_hours || values.holidays || values.schedule_timezone || scheduleItems.length)
            }
          >
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <Input
                  name="working_hours"
                  label={t('jobs.workingHoursLabel', 'Working hours (optional)')}
                  placeholder={t('residualUi.workingHoursPlaceholder', 'e.g. 9:00 AM – 6:00 PM (8 hours/day)')}
                  value={values.working_hours}
                  onChange={(e) => handleFieldChange('working_hours', e.target.value)}
                />

                <Input
                  name="holidays"
                  label={t('jobs.holidaysLabel', 'Weekly off / holidays (optional)')}
                  placeholder={t('residualUi.holidaysPlaceholder', 'e.g. Sundays & national holidays')}
                  value={values.holidays}
                  onChange={(e) => handleFieldChange('holidays', e.target.value)}
                />

                <SearchableSelect
                  name="schedule_timezone"
                  label={t('location.shiftTimeZoneLabel', 'Shift / Job time zone (optional)')}
                  value={values.schedule_timezone}
                  options={timeZoneOptions}
                  error={fieldErrors.schedule_timezone}
                  placeholder={t('location.selectTimeZonePlaceholder', 'e.g. Asia/Kolkata')}
                  searchPlaceholder={t(
                    'location.searchTimeZonePlaceholder',
                    'Search IANA zone...'
                  )}
                  onChange={(e) => handleFieldChange('schedule_timezone', e.target.value)}
                />
              </div>

              <ScheduleEditor
                scheduleItems={scheduleItems}
                onChange={setScheduleItems}
                scheduleError={fieldErrors.schedule}
              />
            </div>
          </AccordionSection>
        </section>

        {/* SECTION 3: Qualifications */}
        <section aria-labelledby="sec-qualifications" className="space-y-4 pb-8">
          <div>
            <h2 id="sec-qualifications" className="text-base font-semibold text-[var(--ws-text)]">
              {t('jobs.secQualTitle', '3. Qualifications & Skills')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ws-text-muted)]">
              {t(
                'jobs.secQualDesc',
                'Specify practical skills, experience expectations, and required education.'
              )}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              name="education_required"
              label={t('jobs.educationLabel', 'Required education (optional)')}
              placeholder={t('residualUi.educationPlaceholder', "e.g. 10th Pass, ITI Electrician, Diploma, Bachelor's, or None")}
              value={values.education_required}
              onChange={(e) => handleFieldChange('education_required', e.target.value)}
            />

            <Input
              name="experience_required"
              label={t('jobs.experienceLabel', 'Experience requirements (optional)')}
              placeholder={t('residualUi.experiencePlaceholder', 'e.g. 1–2 years field experience, Freshers welcome')}
              value={values.experience_required}
              onChange={(e) => handleFieldChange('experience_required', e.target.value)}
            />
          </div>

          <div className="space-y-3">
            <label className="block text-sm font-medium text-[var(--ws-text-secondary)]">
              {t('jobs.skillsSelectLabel', 'Required & preferred skills (optional)')}
            </label>
            <SearchableMultiSelect
              items={localizedSkills}
              selectedIds={selectedSkillIds}
              onToggle={toggleSkill}
              searchPlaceholder={t('jobs.searchSkillsPlaceholder', 'Search skills across trades, driving, healthcare, IT...')}
              ariaLabel={t('jobs.searchSkillsAria', 'Search job skills')}
            />

            {skillItems.length > 0 ? (
              <div className="space-y-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3">
                <p className="text-xs font-semibold text-[var(--ws-text-secondary)]">
                  {t('jobs.selectedSkillLevels', 'Selected Skill Levels')}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {skillItems.map((item) => {
                    const skillObj = (catalogues.skills || []).find(
                      (s) => s.id === item.skill_id
                    );
                    const localizedName = skillObj
                      ? localizeSkill(skillObj, language).name
                      : 'Skill';
                    return (
                      <div
                        key={item.skill_id}
                        className="flex items-center justify-between gap-2 rounded border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-1.5"
                      >
                        <span className="truncate text-xs font-medium text-[var(--ws-text)]">
                          {localizedName}
                        </span>
                        <select
                          aria-label={`Requirement for ${localizedName}`}
                          value={item.is_required ? 'REQUIRED' : 'PREFERRED'}
                          onChange={(e) =>
                            toggleSkillRequired(item.skill_id, e.target.value === 'REQUIRED')
                          }
                          className="rounded border border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)] px-2 py-1 text-xs text-[var(--ws-text-secondary)]"
                        >
                          <option value="REQUIRED">{t('common.required', 'Required')}</option>
                          <option value="PREFERRED">{t('common.optional', 'Preferred')}</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="job-requirements"
              className="block text-sm font-medium text-[var(--ws-text-secondary)]"
            >
              {t('jobs.additionalQualLabel', 'Additional qualifications & job requirements (optional)')}
            </label>
            <textarea
              id="job-requirements"
              rows={3}
              value={values.requirements}
              onChange={(e) => handleFieldChange('requirements', e.target.value)}
              placeholder={t('residualUi.requirementsPlaceholder', 'List valid driver license class, trade certifications, language comfort, or physical tool readiness.')}
              className={textareaCls}
            />
          </div>
        </section>

        {/* SECTION 4: Location & Work Arrangement */}
        <section aria-labelledby="sec-location" className="space-y-4 pb-8">
          <div>
            <h2 id="sec-location" className="text-base font-semibold text-[var(--ws-text)]">
              {t('jobs.secLocationTitle', '4. Location & Work Arrangement')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ws-text-muted)]">
              {t(
                'location.jobLocationSubtitle',
                'Provide area-level location details and work arrangement. Private home street addresses are never published.'
              )}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Select
              name="work_mode"
              label={t('jobs.workModeLabel', 'Work mode')}
              value={values.work_mode}
              error={fieldErrors.work_mode}
              required
              options={[
                { value: '', label: t('jobs.anyWorkMode', 'Select mode') },
                ...JOB_WORK_MODES.map((m) => ({ value: m, label: formatEnumLabel(m, t) })),
              ]}
              onChange={(e) => handleFieldChange('work_mode', e.target.value)}
            />

            <SearchableSelect
              name="country_code"
              label={t('jobs.countryLabel', 'Country')}
              value={values.country_code}
              error={fieldErrors.country_code}
              options={countryOptions}
              placeholder={t('location.selectCountryPlaceholder', 'Select ISO country...')}
              searchPlaceholder={t(
                'location.searchCountryPlaceholder',
                'Search country name or ISO code...'
              )}
              onChange={(e) => handleFieldChange('country_code', e.target.value)}
            />

            <Input
              name="state_region"
              label={t('jobs.stateLabel', 'State / Province / Region')}
              placeholder={t('residualUi.statePlaceholder', 'e.g. Telangana, Karnataka')}
              value={values.state_region}
              onChange={(e) => handleFieldChange('state_region', e.target.value)}
            />

            <Input
              name="district"
              label={t('location.districtLabel', 'District (optional)')}
              placeholder={t('residualUi.districtPlaceholder', 'e.g. Hyderabad Urban')}
              value={values.district}
              onChange={(e) => handleFieldChange('district', e.target.value)}
            />

            <Input
              name="city"
              label={t('jobs.cityLabel', 'City / Town')}
              placeholder={t('residualUi.cityPlaceholder', 'e.g. Hyderabad, Bengaluru')}
              value={values.city}
              onChange={(e) => handleFieldChange('city', e.target.value)}
            />

            <Input
              name="locality"
              label={t('jobs.localityLabel', 'Locality / Area (optional)')}
              placeholder={t('residualUi.localityPlaceholder', 'e.g. Madhapur, Indiranagar')}
              value={values.locality}
              onChange={(e) => handleFieldChange('locality', e.target.value)}
            />
          </div>

          <AccordionSection
            id="job-form-location-extras"
            title={t('jobs.locationExtrasTitle', 'Postal code, coordinates & support benefits (optional)')}
            subtitle={t('residualUi.locationExtrasSub', 'Expand to add postal code, map pin, accommodation, or relocation details.')}
            defaultOpen={
              mode === 'edit' &&
              Boolean(
                values.postal_code ||
                  values.latitude ||
                  values.longitude ||
                  values.relocation_support ||
                  values.accommodation_provided ||
                  values.work_permit_support
              )
            }
          >
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs font-medium text-[var(--ws-text-secondary)]">
                  {t(
                    'nearby.recruiterMapHelper',
                    'Optional: search the workplace address or click/drag the red pin on the map to set accurate public area coordinates.'
                  )}
                </p>
                <LocationPicker
                  latitude={values.latitude}
                  longitude={values.longitude}
                  showRadius={false}
                  hideAdvanced
                  mapHeightClass="h-[260px] sm:h-[300px]"
                  onChangeLocation={(loc) => {
                    setValues((prev) => ({
                      ...prev,
                      latitude: String(loc.latitude),
                      longitude: String(loc.longitude),
                      ...(loc.city && !prev.city ? { city: loc.city } : {}),
                      ...(loc.stateRegion && !prev.state_region ? { state_region: loc.stateRegion } : {}),
                      ...(loc.locality && !prev.locality ? { locality: loc.locality } : {}),
                      ...(loc.postalCode && !prev.postal_code ? { postal_code: loc.postalCode } : {}),
                    }));
                    if (fieldErrors.latitude) {
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next.latitude;
                        return next;
                      });
                    }
                  }}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <Input
                  name="postal_code"
                  label={t('location.postalCodeLabel', 'Postal / ZIP code (optional)')}
                  placeholder={
                    validatePostalCodeForCountry('', values.country_code).formatHint ||
                    'e.g. 500081'
                  }
                  value={values.postal_code}
                  error={fieldErrors.postal_code}
                  onChange={(e) => handleFieldChange('postal_code', e.target.value)}
                />

                <Input
                  name="latitude"
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  label={t('location.latitudeLabel', 'Latitude (optional)')}
                  placeholder={t('residualUi.latitudePlaceholder', 'e.g. 17.4483')}
                  value={values.latitude}
                  error={fieldErrors.latitude}
                  onChange={(e) => handleFieldChange('latitude', e.target.value)}
                />

                <Input
                  name="longitude"
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  label={t('location.longitudeLabel', 'Longitude (optional)')}
                  placeholder={t('residualUi.longitudePlaceholder', 'e.g. 78.3915')}
                  value={values.longitude}
                  onChange={(e) => handleFieldChange('longitude', e.target.value)}
                />
              </div>

              <div className="grid gap-3 pt-1 sm:grid-cols-3">
                {[
                  { field: 'relocation_support', label: t('jobs.relocationLabel', 'Relocation support available') },
                  { field: 'accommodation_provided', label: t('jobs.accommodationLabel', 'Accommodation provided') },
                  { field: 'work_permit_support', label: t('jobs.workPermitLabel', 'Work permit / visa support') },
                ].map((opt) => (
                  <label
                    key={opt.field}
                    className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--ws-text-secondary)]"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(values[opt.field])}
                      onChange={(e) => handleFieldChange(opt.field, e.target.checked)}
                      className="h-4 w-4 rounded border-[var(--ws-border-strong)]"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </AccordionSection>
        </section>

        {/* SECTION 5: Employment Information */}
        <section aria-labelledby="sec-employment" className="space-y-4 pb-8">
          <div>
            <h2 id="sec-employment" className="text-base font-semibold text-[var(--ws-text)]">
              {t('jobs.secEmploymentTitle', '5. Employment Information')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ws-text-muted)]">
              {t(
                'jobs.secEmploymentDesc',
                'Clarify contract nature, joining timeline, application window, and resume expectations.'
              )}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Select
              name="employment_type"
              label={t('jobs.employmentTypeLabel', 'Employment type')}
              value={values.employment_type}
              error={fieldErrors.employment_type}
              required
              options={[
                { value: '', label: t('jobs.anyEmploymentType', 'Select type') },
                ...JOB_EMPLOYMENT_TYPES.map((et) => ({
                  value: et,
                  label: formatEnumLabel(et, t),
                })),
              ]}
              onChange={(e) => handleFieldChange('employment_type', e.target.value)}
            />

            <Select
              name="resume_requirement"
              label={t('jobDetail.resumeReq', 'Resume requirement')}
              value={values.resume_requirement}
              options={RESUME_REQUIREMENTS.map((r) => ({
                value: r,
                label: formatEnumLabel(r, t),
              }))}
              onChange={(e) => handleFieldChange('resume_requirement', e.target.value)}
            />

            <Input
              name="start_date"
              type="date"
              label={t('jobs.joiningDateLabel', 'Expected joining date (optional)')}
              value={values.start_date}
              onChange={(e) => handleFieldChange('start_date', e.target.value)}
            />

            <Input
              name="end_date"
              type="date"
              label={t('jobs.endDateLabel', 'Contract end date (optional)')}
              value={values.end_date}
              error={fieldErrors.end_date}
              onChange={(e) => handleFieldChange('end_date', e.target.value)}
            />

            <Input
              name="expires_at"
              type="date"
              label={t('jobs.deadlineLabel', 'Application deadline (optional)')}
              value={values.expires_at}
              onChange={(e) => handleFieldChange('expires_at', e.target.value)}
            />

            <div className="flex items-end pb-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--ws-text-secondary)]">
                <input
                  type="checkbox"
                  checked={Boolean(values.urgent)}
                  onChange={(e) => handleFieldChange('urgent', e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--ws-border-strong)]"
                />
                <span>{t('jobs.urgentHiringLabel', 'Mark as urgent hiring')}</span>
              </label>
            </div>
          </div>
        </section>

        {/* SECTION 6: Interview & Recruiter Details */}
        <section aria-labelledby="sec-transparency" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="sec-transparency" className="text-base font-semibold text-[var(--ws-text)]">
              {t('jobs.secInterviewTitle', '6. Interview & Recruiter Details')}
            </h2>
            <Link
              to="/help"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ws-accent-text)] hover:underline"
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--ws-success-text)]" aria-hidden="true" />
              {t('jobs.candidateProtectionHeading', 'Candidate Protection & Publishing Standards')}
            </Link>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <Input
              name="interview_process"
              containerClassName="sm:col-span-3"
              label={t('jobs.interviewProcessLabel', 'Interview process (optional)')}
              placeholder={t('residualUi.interviewProcessPlaceholder', 'e.g. Short phone check -> Practical trade assessment -> Final offer')}
              value={values.interview_process}
              onChange={(e) => handleFieldChange('interview_process', e.target.value)}
            />
            <Input
              name="interview_rounds"
              type="number"
              min={0}
              max={10}
              step={1}
              label={t('jobs.interviewRoundsLabel', 'Interview rounds (optional)')}
              placeholder={t('residualUi.interviewRoundsPlaceholder', 'e.g. 2')}
              value={values.interview_rounds}
              error={fieldErrors.interview_rounds}
              onChange={(e) => handleFieldChange('interview_rounds', e.target.value)}
            />
          </div>

          {/* Compact Divider-Based Recruiter & Verification Summary */}
          <div className="divide-y divide-[var(--ws-border-subtle)] rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)]">
            {/* Row 1: Recruiter identity & private-contact-safe display */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
              <div className="flex min-w-0 items-center gap-2.5">
                <Building2 className="h-4 w-4 shrink-0 text-[var(--ws-text-muted)]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[var(--ws-text)]">
                    {recruiterProfile?.business_name ||
                      formatEnumLabel(recruiterProfile?.recruiter_type || 'INDIVIDUAL', t)}
                    {userProfile?.full_name ? ` · ${userProfile.full_name}` : ''}
                  </p>
                  <p className="truncate text-[11px] text-[var(--ws-text-muted)]">
                    {recruiterProfile?.website || t('jobs.privateContactProtected', 'Private contact details stay protected in-platform')}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2.5">
                <Badge variant={isVerifiedRecruiter ? 'success' : 'warning'}>
                  {isVerifiedRecruiter
                    ? t('verifFlow.statusApproved', 'Verified')
                    : t('verifFlow.statusPendingReview', 'Verification Pending')}
                </Badge>
                <Link
                  to="/recruiter/profile"
                  className="font-medium text-[var(--ws-accent-text)] hover:underline"
                >
                  {t('jobs.editCompanyProfile', 'Update profile')}
                </Link>
              </div>
            </div>

            {/* Row 2: Verification & job-specific evidence */}
            <div className="space-y-2.5 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--ws-text)]">
                    {t('jobs.requiredEvidenceTitle', 'Verification & Job Evidence')} ({jobVerificationPlan.countryName})
                  </span>
                  <span className="text-[11px] text-[var(--ws-text-muted)]">
                    · {values.work_mode || 'ONSITE'}
                    {jobVerificationPlan.remoteCategoryExemptionApplied ? ' · Remote exempt' : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Badge variant={canPublishNow ? 'success' : 'warning'}>
                    {canPublishNow ? t('jobs.readyToPublish', 'Ready') : t('jobs.checksNeeded', 'Checks required')}
                  </Badge>
                  <Link
                    to="/recruiter/verification"
                    className="font-medium text-[var(--ws-accent-text)] hover:underline"
                  >
                    {t('nav.verification', 'Verification')}
                  </Link>
                </div>
              </div>

              {isLiveMode ? (
                <ContextualVerificationPanel
                  requirements={jobVerificationPlan.requirements}
                  records={verificationRecords}
                  documentStorageConfigured={documentStorageConfigured}
                  countryCode={values.country_code || recruiterProfile?.country_code || ''}
                  jurisdiction={values.city || values.state_region || ''}
                  categoryName={[selectedCategoryObj?.name, values.custom_category].filter(Boolean).join(' ')}
                  workMode={values.work_mode || 'ONSITE'}
                  compact
                  onSubmitted={onVerificationUpdated}
                />
              ) : (
                <div className="flex flex-wrap gap-2 text-[11px] text-[var(--ws-text-secondary)]">
                  {jobVerificationPlan.requirements.map((reqItem) => (
                    <span
                      key={reqItem.code}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-2 py-1"
                      title={reqItem.whyRequested}
                    >
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-[var(--ws-text-muted)]" aria-hidden="true" />
                      {reqItem.title}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Real-time Advisory Cautions (shown only when triggered) */}
          {protectionCheck.warnings.length > 0 ? (
            <div
              role="status"
              className={
                protectionCheck.hasFeeWarning
                  ? 'rounded-lg border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-3 text-xs text-[var(--ws-danger-text)] space-y-1'
                  : 'rounded-lg border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-3 text-xs text-[var(--ws-warning-text)] space-y-1'
              }
            >
              <p className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {t('jobs.fraudCautionHeading', 'Listing Review Advisory (Please Check Before Publishing)')}
              </p>
              <ul className="list-disc space-y-0.5 ps-5">
                {protectionCheck.warnings.map((w) => (
                  <li key={w.code}>{w.message}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      </Card>

      {/* Bottom Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {onCancel ? (
            <Button variant="outline" onClick={onCancel} disabled={isSubmitting}>
              {t('buttons.cancel', 'Cancel')}
            </Button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {mode === 'create' || initialJob?.status === 'DRAFT' ? (
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={handleSaveDraft}
            >
              {isSubmitting ? t('buttons.saving', 'Saving...') : t('buttons.saveDraft', 'Save Draft')}
            </Button>
          ) : null}

          <Button
            type="button"
            variant="primary"
            disabled={isSubmitting || (!canPublishNow && (mode === 'create' || initialJob?.status === 'DRAFT'))}
            onClick={handleRequestPublish}
          >
            {isSubmitting
              ? t('buttons.saving', 'Saving...')
              : mode === 'create' || initialJob?.status === 'DRAFT'
                ? t('buttons.publishJob', 'Publish Job')
                : t('buttons.saveChanges', 'Save Changes')}
          </Button>
        </div>
      </div>

      {/* Confirmation Dialog Before Publishing */}
      <Modal
        isOpen={confirmPublishModal}
        onClose={() => !isSubmitting && setConfirmPublishModal(false)}
        title={t('jobs.confirmPublishTitle', 'Confirm Job Publication')}
        description={t(
          'jobs.confirmPublishDesc',
          'Publishing notifies matched workers and activates fraud-detection screening.'
        )}
        maxWidth="max-w-lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => setConfirmPublishModal(false)}
            >
              {t('buttons.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={isSubmitting || !canPublishNow}
              onClick={handleConfirmPublish}
            >
              {isSubmitting
                ? t('buttons.publishing', 'Publishing...')
                : t('jobs.confirmAndPublishBtn', 'Confirm & Publish')}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <dl className="grid gap-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-[var(--ws-text-muted)]">{t('jobs.titleLabel', 'Job title')}</dt>
              <dd className="font-semibold text-[var(--ws-text)]">{values.title || '—'}</dd>
            </div>
            <div>
              <dt className="text-[var(--ws-text-muted)]">{t('jobs.categoryFieldLabel', 'Category')}</dt>
              <dd className="font-semibold text-[var(--ws-text)]">{categorySummary}</dd>
            </div>
            <div>
              <dt className="text-[var(--ws-text-muted)]">{t('jobs.workModeLabel', 'Work mode')}</dt>
              <dd className="font-semibold text-[var(--ws-text)]">
                {values.work_mode ? formatEnumLabel(values.work_mode, t) : '—'} ·{' '}
                {[values.city, values.country_code].filter(Boolean).join(', ') || 'Remote'}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--ws-text-muted)]">{t('jobs.vacanciesLabel', 'Vacancies')}</dt>
              <dd className="font-semibold text-[var(--ws-text)]">{values.vacancies}</dd>
            </div>
          </dl>

          {protectionCheck.warnings.length > 0 ? (
            <div className="rounded-lg border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-3 text-xs text-[var(--ws-warning-text)]">
              <p className="font-semibold">
                {t('jobs.advisoryNoticeBeforePublish', 'Advisory notice detected:')}
              </p>
              <ul className="mt-1 list-disc space-y-1 ps-4">
                {protectionCheck.warnings.map((w) => (
                  <li key={w.code}>{w.message}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="text-xs leading-relaxed text-[var(--ws-text-muted)]">
            {t(
              'jobs.confirmPublishAttestation',
              'By publishing, you confirm that candidates will never be charged fees, pay and working hours are accurate, and all organization details are genuine.'
            )}
          </p>
        </div>
      </Modal>
    </form>
  );
}
