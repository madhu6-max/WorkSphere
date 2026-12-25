const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../../backend/src/server');
const recruiterJobsController = require('../../backend/src/modules/recruiter-jobs/recruiterJobsController');
const {
  RECRUITER_LEVEL_TYPES,
  evaluateRecruiterVerificationSummary,
  sanitizeAndValidateLevelSubmission,
} = require('../../backend/src/modules/verification/recruiterVerification');
const {
  computeAggregateRecruiterStatus,
} = require('../../backend/src/modules/verification/recruiterVerificationService');

async function withServer(fn) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('unauthenticated requests to Phase 3 recruiter verification and job gating routes fail with 401', async () => {
  await withServer(async (baseUrl) => {
    const endpoints = [
      ['GET', '/api/trust/recruiter-verification/status'],
      ['POST', '/api/trust/recruiter-verification/submit'],
      ['GET', '/api/recruiter/jobs/verification-eligibility'],
      ['POST', '/api/recruiter/jobs'],
      ['GET', '/api/admin/verifications'],
    ];

    for (const [method, urlPath] of endpoints) {
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify({}),
      });
      assert.equal(res.status, 401, `Expected 401 on ${method} ${urlPath}`);
    }
  });
});

test('sanitizeAndValidateLevelSubmission enforces MOCK/SIMULATED Aadhaar/PAN rules and Level 2/3 validation', () => {
  const rawKeyErr = sanitizeAndValidateLevelSubmission(1, {
    fullNameAsPerId: 'Ravi Kumar',
    aadhaarNumber: '123456789012',
    mockAadhaarAcknowledged: true,
    mockPanAcknowledged: true,
    mockSelfieLivenessAcknowledged: true,
    recruiterIdentityMatchConfirmed: true,
  });
  assert.match(rawKeyErr.error, /MOCK \/ SIMULATED/i);

  const rawTextErr = sanitizeAndValidateLevelSubmission(1, {
    fullNameAsPerId: 'Ravi Kumar',
    identityNotes: 'PAN ABCDE1234F',
    mockAadhaarAcknowledged: true,
    mockPanAcknowledged: true,
    mockSelfieLivenessAcknowledged: true,
    recruiterIdentityMatchConfirmed: true,
  });
  assert.match(rawTextErr.error, /Aadhaar or PAN digits/i);

  const l1Valid = sanitizeAndValidateLevelSubmission(1, {
    fullNameAsPerId: 'Ravi Kumar',
    mockAadhaarAcknowledged: true,
    mockPanAcknowledged: true,
    mockSelfieLivenessAcknowledged: true,
    recruiterIdentityMatchConfirmed: true,
  });
  assert.equal(l1Valid.verificationType, RECRUITER_LEVEL_TYPES[1]);
  assert.equal(l1Valid.sanitizedPayload.providerMode, 'MOCK_SIMULATED');

  const l2Valid = sanitizeAndValidateLevelSubmission(2, {
    companyName: 'Apex Civil Works',
    gstin: '22AAAAA0000A1Z5',
    officialWebsite: 'https://apexcivil.example',
    officialCompanyEmail: 'hiring@apexcivil.example',
    companyAddress: '45 Mount Road, Chennai 600002',
    companyContactPhone: '+91 44 2222 3333',
    recruiterAssociation: 'OWNER_FOUNDER',
  });
  assert.equal(l2Valid.verificationType, RECRUITER_LEVEL_TYPES[2]);
  assert.equal(l2Valid.sanitizedPayload.domainMatchesWebsite, true);

  const l3Valid = sanitizeAndValidateLevelSubmission(3, {
    businessAddressEvidence: 'Registered signage at entrance and utility bill match',
    locationCity: 'Chennai',
    locationCountry: 'IN',
    reverificationAcknowledged: true,
  });
  assert.equal(l3Valid.verificationType, RECRUITER_LEVEL_TYPES[3]);
});

test('computeAggregateRecruiterStatus never grants VERIFIED unless all 3 levels are approved and unexpired', () => {
  const onlyTwo = computeAggregateRecruiterStatus([
    {
      id: '1',
      verification_type: RECRUITER_LEVEL_TYPES[1],
      verification_status: 'VERIFIED',
      created_at: '2026-12-19T08:00:00Z',
    },
    {
      id: '2',
      verification_type: RECRUITER_LEVEL_TYPES[2],
      verification_status: 'VERIFIED',
      created_at: '2026-12-19T09:00:00Z',
    },
  ]);
  assert.equal(onlyTwo.summary.isFullyVerified, false);
  assert.equal(onlyTwo.aggregateStatus, 'PENDING');

  const allThree = computeAggregateRecruiterStatus([
    {
      id: '1',
      verification_type: RECRUITER_LEVEL_TYPES[1],
      verification_status: 'VERIFIED',
      created_at: '2026-12-19T08:00:00Z',
    },
    {
      id: '2',
      verification_type: RECRUITER_LEVEL_TYPES[2],
      verification_status: 'VERIFIED',
      created_at: '2026-12-19T09:00:00Z',
    },
    {
      id: '3',
      verification_type: RECRUITER_LEVEL_TYPES[3],
      verification_status: 'VERIFIED',
      expires_at: '2027-12-19T09:00:00Z',
      created_at: '2026-12-19T10:00:00Z',
    },
  ]);
  assert.equal(allThree.summary.isFullyVerified, true);
  assert.equal(allThree.aggregateStatus, 'VERIFIED');
});

test('recruiterJobsController exports gated handlers for eligibility, creation, updates, and publishing', () => {
  assert.equal(typeof recruiterJobsController.getVerificationEligibility, 'function');
  assert.equal(typeof recruiterJobsController.createVerifiedRecruiterJob, 'function');
  assert.equal(typeof recruiterJobsController.updateVerifiedRecruiterJob, 'function');
  assert.equal(typeof recruiterJobsController.changeVerifiedRecruiterJobStatus, 'function');

  // Verify summary detects pending/rejected/expired correctly
  const expiredCheck = evaluateRecruiterVerificationSummary(
    [
      { verification_type: RECRUITER_LEVEL_TYPES[1], verification_status: 'VERIFIED', created_at: '2026-01-01T00:00:00Z' },
      { verification_type: RECRUITER_LEVEL_TYPES[2], verification_status: 'VERIFIED', created_at: '2026-01-02T00:00:00Z' },
      {
        verification_type: RECRUITER_LEVEL_TYPES[3],
        verification_status: 'VERIFIED',
        expires_at: '2026-02-01T00:00:00Z',
        created_at: '2026-01-03T00:00:00Z',
      },
    ],
    Date.parse('2026-06-01T00:00:00Z')
  );
  assert.equal(expiredCheck.isFullyVerified, false);
  assert.equal(expiredCheck.aggregateStatus, 'EXPIRED');
});
