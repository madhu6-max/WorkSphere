import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  RECRUITER_LEVEL_TYPES,
  containsRawGovernmentIdPattern,
  evaluateRecruiterVerificationSummary,
  extractEmailDomainMatch,
  validateLevel1Input,
  validateLevel2Input,
  validateLevel3Input,
} from '../../frontend/src/features/verification/utils/recruiterVerification.js';

import { en } from '../../frontend/src/i18n/locales/en.js';
import { te } from '../../frontend/src/i18n/locales/te.js';
import { hi } from '../../frontend/src/i18n/locales/hi.js';
import { ta } from '../../frontend/src/i18n/locales/ta.js';
import { kn } from '../../frontend/src/i18n/locales/kn.js';
import { ml } from '../../frontend/src/i18n/locales/ml.js';

const ROOT = path.resolve(import.meta.dirname, '../..');

test('level progression requires sequential Level 1 -> Level 2 -> Level 3 and gates Next until all 3 are active VERIFIED', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');

  // 0. Unsubmitted
  const emptySummary = evaluateRecruiterVerificationSummary([], now);
  assert.equal(emptySummary.canAccessLevel1, true);
  assert.equal(emptySummary.canAccessLevel2, false);
  assert.equal(emptySummary.canAccessLevel3, false);
  assert.equal(emptySummary.isFullyVerified, false);
  assert.equal(emptySummary.aggregateStatus, 'UNVERIFIED');

  // 1. Level 1 submitted PENDING -> unlocks Level 2, keeps Level 3 locked
  const afterL1 = evaluateRecruiterVerificationSummary(
    [
      {
        id: 'r1',
        verification_type: RECRUITER_LEVEL_TYPES[1],
        verification_status: 'PENDING',
        created_at: '2026-12-19T10:00:00Z',
      },
    ],
    now
  );
  assert.equal(afterL1.canAccessLevel2, true);
  assert.equal(afterL1.canAccessLevel3, false);
  assert.equal(afterL1.isFullyVerified, false);
  assert.equal(afterL1.aggregateStatus, 'PENDING');

  // 2. Partial approvals (L1 + L2 VERIFIED, L3 PENDING) still block Next / job creation
  const partialApproved = evaluateRecruiterVerificationSummary(
    [
      {
        id: 'r1',
        verification_type: RECRUITER_LEVEL_TYPES[1],
        verification_status: 'VERIFIED',
        created_at: '2026-12-19T10:00:00Z',
      },
      {
        id: 'r2',
        verification_type: RECRUITER_LEVEL_TYPES[2],
        verification_status: 'VERIFIED',
        created_at: '2026-12-19T10:10:00Z',
      },
      {
        id: 'r3',
        verification_type: RECRUITER_LEVEL_TYPES[3],
        verification_status: 'PENDING',
        created_at: '2026-12-19T10:20:00Z',
      },
    ],
    now
  );
  assert.equal(partialApproved.approvedCount, 2);
  assert.equal(partialApproved.isFullyVerified, false);
  assert.equal(partialApproved.aggregateStatus, 'PENDING');

  // 3. Rejection at any level sets aggregate REJECTED & allows resubmission
  const rejectedL2 = evaluateRecruiterVerificationSummary(
    [
      {
        id: 'r1',
        verification_type: RECRUITER_LEVEL_TYPES[1],
        verification_status: 'VERIFIED',
        created_at: '2026-12-19T10:00:00Z',
      },
      {
        id: 'r2',
        verification_type: RECRUITER_LEVEL_TYPES[2],
        verification_status: 'REJECTED',
        created_at: '2026-12-19T10:10:00Z',
      },
    ],
    now
  );
  assert.equal(rejectedL2.level2.isRejected, true);
  assert.equal(rejectedL2.level2.canResubmit, true);
  assert.equal(rejectedL2.isFullyVerified, false);
  assert.equal(rejectedL2.aggregateStatus, 'REJECTED');

  // 4. All 3 levels approved and unexpired unlocks Next
  const allApproved = evaluateRecruiterVerificationSummary(
    [
      {
        id: 'r1',
        verification_type: RECRUITER_LEVEL_TYPES[1],
        verification_status: 'VERIFIED',
        created_at: '2026-12-19T10:00:00Z',
      },
      {
        id: 'r2',
        verification_type: RECRUITER_LEVEL_TYPES[2],
        verification_status: 'VERIFIED',
        created_at: '2026-12-19T10:10:00Z',
      },
      {
        id: 'r3',
        verification_type: RECRUITER_LEVEL_TYPES[3],
        verification_status: 'VERIFIED',
        expires_at: '2027-12-19T10:20:00Z',
        created_at: '2026-12-19T10:20:00Z',
      },
    ],
    now
  );
  assert.equal(allApproved.approvedCount, 3);
  assert.equal(allApproved.isFullyVerified, true);
  assert.equal(allApproved.aggregateStatus, 'VERIFIED');

  // 5. Expired Level 3 revokes full verification immediately
  const expiredNow = Date.parse('2028-01-01T00:00:00Z');
  const expiredSummary = evaluateRecruiterVerificationSummary(
    [
      {
        id: 'r1',
        verification_type: RECRUITER_LEVEL_TYPES[1],
        verification_status: 'VERIFIED',
        created_at: '2026-12-19T10:00:00Z',
      },
      {
        id: 'r2',
        verification_type: RECRUITER_LEVEL_TYPES[2],
        verification_status: 'VERIFIED',
        created_at: '2026-12-19T10:10:00Z',
      },
      {
        id: 'r3',
        verification_type: RECRUITER_LEVEL_TYPES[3],
        verification_status: 'VERIFIED',
        expires_at: '2027-12-19T10:20:00Z',
        created_at: '2026-12-19T10:20:00Z',
      },
    ],
    expiredNow
  );
  assert.equal(expiredSummary.level3.effectiveStatus, 'EXPIRED');
  assert.equal(expiredSummary.isFullyVerified, false);
  assert.equal(expiredSummary.aggregateStatus, 'EXPIRED');
});

test('Level 1 validation enforces MOCK/SIMULATED disclosures and rejects raw Aadhaar/PAN PII', () => {
  assert.equal(containsRawGovernmentIdPattern('1234 5678 9012'), true);
  assert.equal(containsRawGovernmentIdPattern('ABCDE1234F'), true);
  assert.equal(containsRawGovernmentIdPattern('Ananya Sharma'), false);

  const rawAadhaarErr = validateLevel1Input({
    fullNameAsPerId: 'Ananya Sharma',
    identityNotes: 'My id is 1234 5678 9012',
    mockAadhaarAcknowledged: true,
    mockPanAcknowledged: true,
    mockSelfieLivenessAcknowledged: true,
    recruiterIdentityMatchConfirmed: true,
  });
  assert.match(rawAadhaarErr, /Do not enter raw Aadhaar or PAN/i);

  const ok = validateLevel1Input({
    fullNameAsPerId: 'Ananya Sharma',
    identityNotes: 'Authorized account owner',
    mockAadhaarAcknowledged: true,
    mockPanAcknowledged: true,
    mockSelfieLivenessAcknowledged: true,
    recruiterIdentityMatchConfirmed: true,
  });
  assert.equal(ok, '');
});

test('Level 2 and Level 3 validation enforce GSTIN/CIN/URL/email and photo/video evidence constraints', () => {
  const validDoc = { name: 'reg.pdf', size: 204800, type: 'application/pdf' };

  assert.match(
    validateLevel2Input(
      {
        companyName: 'Horizon Logistics',
        gstin: 'BADGST',
        officialWebsite: 'https://horizon.example',
        officialCompanyEmail: 'hr@horizon.example',
        companyAddress: '12 Anna Salai, Chennai',
        companyContactPhone: '+91 44 4000 1234',
        recruiterAssociation: 'HR_RECRUITER',
      },
      validDoc
    ),
    /GSTIN/i
  );

  assert.equal(
    validateLevel2Input(
      {
        companyName: 'Horizon Logistics',
        gstin: '22AAAAA0000A1Z5',
        cin: 'U72900TN2020PTC123456',
        officialWebsite: 'https://www.horizon.example',
        officialCompanyEmail: 'hr@horizon.example',
        companyAddress: '12 Anna Salai, Chennai',
        companyContactPhone: '+91 44 4000 1234',
        recruiterAssociation: 'HR_RECRUITER',
      },
      validDoc
    ),
    ''
  );
  assert.equal(extractEmailDomainMatch('https://www.horizon.example', 'hr@horizon.example'), true);

  const validPhoto = { name: 'office.jpg', size: 512000, type: 'image/jpeg' };
  const oversizedVideo = { name: 'walk.mp4', size: 20 * 1024 * 1024, type: 'video/mp4' };

  assert.match(
    validateLevel3Input(
      {
        businessAddressEvidence: 'Exterior office signboard and reception entry',
        locationCity: 'Bengaluru',
        locationCountry: 'IN',
        reverificationAcknowledged: true,
      },
      { officePhotos: [validPhoto], walkthroughVideo: oversizedVideo }
    ),
    /15 MB/i
  );

  assert.equal(
    validateLevel3Input(
      {
        businessAddressEvidence: 'Exterior office signboard and reception entry',
        locationCity: 'Bengaluru',
        locationCountry: 'IN',
        reverificationAcknowledged: true,
      },
      {
        officePhotos: [validPhoto],
        walkthroughVideo: { name: 'walk.mp4', size: 4 * 1024 * 1024, type: 'video/mp4' },
      }
    ),
    ''
  );
});

test('Frontend job creation/publish gates, Next lock, and proposed combined migration 023 enforce verification', () => {
  const verifPage = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/verification/pages/RecruiterVerificationPage.jsx'),
    'utf8'
  );
  const createJobPage = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/jobs/pages/CreateJobPage.jsx'),
    'utf8'
  );
  const jobSvc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/jobs/services/jobService.js'), 'utf8');
  const migration023 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/023_combined_recruiter_verification.sql'),
    'utf8'
  );

  assert.match(verifPage, /Submit for Verification/);
  assert.match(verifPage, /Recruiter Verified/);
  assert.match(verifPage, /Simulated prototype check/);
  assert.match(createJobPage, /!isVerifiedAcrossAllLevels/);
  assert.match(createJobPage, /fetchRecruiterVerificationWorkspace/);
  assert.match(jobSvc, /assertRecruiterVerifiedForJobAction/);
  assert.match(jobSvc, /\/api\/recruiter\/jobs/);

  assert.match(migration023, /CREATE OR REPLACE FUNCTION public\._is_recruiter_fully_verified_internal/);
  assert.match(migration023, /CREATE OR REPLACE FUNCTION public\.is_recruiter_fully_verified/);
  assert.match(migration023, /ur\.role = 'RECRUITER'/);
  assert.match(migration023, /COMBINED_RECRUITER_VERIFICATION/);
  assert.match(migration023, /evidenceUploadComplete/);
  assert.match(migration023, /trg_protect_verification_record_integrity/);
  assert.match(migration023, /trg_enforce_recruiter_verification_on_jobs/);
  assert.match(migration023, /chk_verification_records_no_raw_kyc_pii/);
  assert.match(migration023, /chk_verification_records_l1_provider_mode/);
  assert.match(migration023, /ON public\.job_skills FOR INSERT/);
  assert.match(migration023, /ON public\.job_schedules FOR ALL/);
  assert.match(migration023, /OLD\.status = 'FILLED'[\s\S]*NEW\.status := 'PAUSED'/);
});

test('All 6 locales preserve symmetric non-empty verifFlow and Phase 3 admin keys', () => {
  const locales = { en, te, hi, ta, kn, ml };
  const requiredVerifKeys = [
    'navTitle',
    'pageTitle',
    'statusApproved',
    'statusPendingReview',
    'statusRejected',
    'statusExpired',
    'statusUnsubmitted',
    'level1Short',
    'level2Short',
    'level3Short',
    'l1MockBannerTitle',
    'submitL1Btn',
    'submitL2Btn',
    'submitL3Btn',
    'nextProceedBtn',
    'gateBlockedHeading',
    'manageJobsGateNotice',
  ];
  const requiredAdminKeys = [
    'submissionsCountLabel',
    'levelEvidenceDetails',
    'attachedEvidenceList',
  ];

  for (const [code, locale] of Object.entries(locales)) {
    for (const key of requiredVerifKeys) {
      assert.ok(locale.verifFlow?.[key]?.trim(), `Missing ${code}.verifFlow.${key}`);
    }
    for (const key of requiredAdminKeys) {
      assert.ok(locale.admin?.[key]?.trim(), `Missing ${code}.admin.${key}`);
    }
  }
});
