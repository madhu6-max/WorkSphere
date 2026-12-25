import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  evaluateClientJobProtectionWarnings,
  parseStructuredJobRequirements,
  serializeStructuredJobRequirements,
  validateJobFormValues,
} from '../../frontend/src/features/jobs/utils/jobSafetyCheck.js';

import { en } from '../../frontend/src/i18n/locales/en.js';
import { te } from '../../frontend/src/i18n/locales/te.js';
import { hi } from '../../frontend/src/i18n/locales/hi.js';
import { ta } from '../../frontend/src/i18n/locales/ta.js';
import { kn } from '../../frontend/src/i18n/locales/kn.js';
import { ml } from '../../frontend/src/i18n/locales/ml.js';

const ROOT = path.resolve(import.meta.dirname, '../..');

test('validateJobFormValues enforces mandatory fields, salary min <= max, dates, and draft saving rules', () => {
  const missingErrors = validateJobFormValues({
    values: {
      title: '',
      description: 'Short',
      vacancies: '0',
      salary_min: '30000',
      salary_max: '20000',
      currency_code: '',
      payment_frequency: '',
      employment_type: '',
      work_mode: '',
      country_code: '',
      city: '',
    },
    targetStatus: 'PUBLISHED',
  });

  assert.ok(missingErrors.title);
  assert.ok(missingErrors.description);
  assert.ok(missingErrors.vacancies);
  assert.ok(missingErrors.category_id);
  assert.ok(missingErrors.salary_max);
  assert.ok(missingErrors.currency_code);
  assert.ok(missingErrors.employment_type);
  assert.ok(missingErrors.work_mode);
  assert.ok(missingErrors.country_code);

  // Draft allows saving with basic title, description, and valid vacancies
  const validDraft = validateJobFormValues({
    values: {
      title: 'Warehouse Associate',
      description: 'Handle inventory intake, pallet labeling, and order dispatch safely.',
      vacancies: '2',
      salary_min: '',
      salary_max: '',
      currency_code: '',
    },
    targetStatus: 'DRAFT',
  });
  assert.deepEqual(validDraft, {});

  // Valid published remote job passes
  const validRemotePublished = validateJobFormValues({
    values: {
      title: 'Customer Support Specialist',
      category_id: 'cat-1',
      description: 'Resolve customer tickets clearly via chat and email during day shifts.',
      vacancies: '3',
      salary_min: '25000',
      salary_max: '32000',
      currency_code: 'INR',
      payment_frequency: 'MONTHLY',
      employment_type: 'FULL_TIME',
      work_mode: 'REMOTE',
      interview_rounds: '2',
    },
    targetStatus: 'PUBLISHED',
  });
  assert.deepEqual(validRemotePublished, {});
});

test('serializeStructuredJobRequirements and parseStructuredJobRequirements round-trip without schema changes', () => {
  const serialized = serializeStructuredJobRequirements({
    educationRequired: 'ITI / Diploma in Electrical',
    interviewProcess: 'Phone screen -> Trade test -> Final discussion',
    interviewRounds: '3',
    requirements: 'Carry valid wireman license.',
  });

  assert.match(serialized, /Education Required: ITI \/ Diploma in Electrical/);
  assert.match(serialized, /Interview Process: Phone screen/);
  assert.match(serialized, /Interview Rounds: 3/);
  assert.match(serialized, /Carry valid wireman license\./);

  const parsed = parseStructuredJobRequirements(serialized);
  assert.equal(parsed.education_required, 'ITI / Diploma in Electrical');
  assert.equal(parsed.interview_process, 'Phone screen -> Trade test -> Final discussion');
  assert.equal(parsed.interview_rounds, '3');
  assert.equal(parsed.requirements, 'Carry valid wireman license.');
});

test('evaluateClientJobProtectionWarnings detects recruitment fee and off-platform cautions cleanly', () => {
  const feeCase = evaluateClientJobProtectionWarnings({
    title: 'Data Entry Operator',
    description: 'Guaranteed income! Pay security deposit registration fee before joining.',
    salary_min: 25000,
    salary_max: 15000,
  });
  assert.equal(feeCase.hasFeeWarning, true);
  assert.ok(feeCase.warnings.some((w) => w.code === 'UPFRONT_FEE_CAUTION'));
  assert.ok(feeCase.warnings.some((w) => w.code === 'SALARY_RANGE_CAUTION'));

  const cleanCase = evaluateClientJobProtectionWarnings({
    title: 'Certified Nurse',
    description: 'Provide patient bedside care in a licensed clinic with standard monthly pay.',
    salary_min: 22000,
    salary_max: 28000,
    currency_code: 'INR',
    payment_frequency: 'MONTHLY',
  });
  assert.equal(cleanCase.hasFeeWarning, false);
  assert.deepEqual(cleanCase.warnings, []);
});

test('JobForm, CreateJobPage, RecruiterJobsPage, and tokens enforce verification gate, confirmation modal, duplicate prevention, and minimal neutral palette', () => {
  const jobFormSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/jobs/components/JobForm.jsx'), 'utf8');
  const createPageSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/jobs/pages/CreateJobPage.jsx'), 'utf8');
  const tokensCss = fs.readFileSync(path.join(ROOT, 'frontend/src/app/styles/tokens.css'), 'utf8');

  // Confirmation dialog + duplicate submission lock
  assert.match(jobFormSrc, /confirmPublishModal/);
  assert.match(jobFormSrc, /submitLockRef/);
  assert.match(jobFormSrc, /handleSaveDraft/);
  assert.match(jobFormSrc, /handleConfirmPublish/);
  assert.match(jobFormSrc, /Candidate Protection & Publishing Standards/);

  // Gate preserved in CreateJobPage
  assert.match(createPageSrc, /!isVerifiedAcrossAllLevels/);
  assert.match(createPageSrc, /isVerifiedRecruiter=\{isVerifiedAcrossAllLevels\}/);

  // Reduced blue design tokens: neutral brand, white surface, light grey subtle
  assert.match(tokensCss, /--ws-surface:\s*#ffffff;/);
  assert.match(tokensCss, /--ws-surface-subtle:\s*#f3f4f6;/);
  assert.match(tokensCss, /--ws-brand:\s*#0f172a;/);
});

test('All 6 UI locales maintain symmetric non-empty Phase 4 buttons and jobs keys', () => {
  const locales = { en, te, hi, ta, kn, ml };
  const requiredJobsKeys = [
    'secBasicTitle',
    'secSalaryTitle',
    'secQualTitle',
    'secLocationTitle',
    'secEmploymentTitle',
    'secTransparencyTitle',
    'confirmPublishTitle',
    'confirmAndPublishBtn',
    'candidateProtectionHeading',
    'protectNoFees',
  ];

  for (const [code, locale] of Object.entries(locales)) {
    assert.ok(locale.buttons?.publishing?.trim(), `Missing ${code}.buttons.publishing`);
    for (const key of requiredJobsKeys) {
      assert.ok(locale.jobs?.[key]?.trim(), `Missing ${code}.jobs.${key}`);
    }
  }
});
