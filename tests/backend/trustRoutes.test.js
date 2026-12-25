const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('./helpers/offlineApp');
const {
  evaluateJobRiskSignals,
  findJobDuplicates,
} = require('../../backend/src/shared/riskDuplicateService');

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

test('evaluateJobRiskSignals detects upfront fees, off-platform contact, salary inversion, and discriminatory phrasing without auto-banning', () => {
  const risky = evaluateJobRiskSignals({
    title: 'Urgent Helper Job',
    description:
      'Guaranteed income and easy money! Pay security deposit registration fee first. Contact on WhatsApp +91 9876543210. Unmarried females only.',
    requirements: 'Under 25 only',
    salary_min: 30000,
    salary_max: 15000,
    currency_code: '',
    payment_frequency: '',
    working_hours: '24x7 no holiday',
    urgent: true,
    start_date: null,
    expires_at: null,
  });

  assert.equal(risky.risk_level, 'HIGH');
  assert.ok(risky.risk_score >= 50 && risky.risk_score <= 100);
  assert.equal(risky.review_status, 'NEEDS_REVIEW');

  const codes = new Set(risky.detected_signals.map((s) => s.code));
  assert.ok(codes.has('SALARY_INVERSION'));
  assert.ok(codes.has('INCOMPLETE_PAY_TERMS'));
  assert.ok(codes.has('UPFRONT_FEE_OR_UNREALISTIC_PAY'));
  assert.ok(codes.has('OFF_PLATFORM_CONTACT'));
  assert.ok(codes.has('DISCRIMINATORY_CRITERIA'));
  assert.ok(codes.has('EXCESSIVE_SHIFT_HOURS'));
  assert.ok(codes.has('UNSPECIFIED_URGENT_TIMELINE'));

  const clean = evaluateJobRiskSignals({
    title: 'Certified Electrician for Residential Maintenance',
    description:
      'Maintain apartment wiring, switchboards, and lighting across designated shifts with tools provided.',
    requirements: 'Valid electrician trade license.',
    salary_min: 20000,
    salary_max: 26000,
    currency_code: 'INR',
    payment_frequency: 'MONTHLY',
    working_hours: '9 AM to 6 PM',
    urgent: false,
  });

  assert.equal(clean.risk_level, 'LOW');
  assert.equal(clean.risk_score, 0);
  assert.equal(clean.detected_signals.length, 0);
  assert.equal(clean.review_status, 'PENDING');
});

test('findJobDuplicates identifies likely duplicate postings across matching titles, city, and recruiter', () => {
  const target = {
    id: 'job-a',
    recruiter_id: 'rec-1',
    title: 'Local Grocery Delivery Driver',
    description: 'Deliver morning and afternoon grocery parcels across Jubilee Hills routes.',
    employment_type: 'FULL_TIME',
    city: 'Hyderabad',
  };

  const candidates = [
    target,
    {
      id: 'job-b',
      recruiter_id: 'rec-1',
      title: 'Local Grocery Delivery Driver',
      description: 'Deliver morning and afternoon grocery parcels across Jubilee Hills routes.',
      employment_type: 'FULL_TIME',
      city: 'Hyderabad',
    },
    {
      id: 'job-c',
      recruiter_id: 'rec-2',
      title: 'Senior Full Stack React Developer',
      description: 'Build cloud web dashboards remotely.',
      employment_type: 'FULL_TIME',
      city: 'Bengaluru',
    },
  ];

  const duplicates = findJobDuplicates(target, candidates);
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].possible_duplicate_job_id, 'job-b');
  assert.ok(duplicates[0].similarity_score >= 85);
  assert.equal(duplicates[0].detection_reason.sameRecruiter, true);
  assert.equal(duplicates[0].detection_reason.sameCity, true);
});

test('Trust & Safety API endpoints enforce authentication (401) across all routes', async () => {
  await withServer(async (baseUrl) => {
    const protectedRequests = [
      { method: 'GET', path: '/api/trust/verifications/me' },
      {
        method: 'POST',
        path: '/api/trust/verifications',
        body: { verification_type: 'IDENTITY_BASIC', details: 'Government issued ID held' },
      },
      {
        method: 'POST',
        path: '/api/trust/verifications/11111111-1111-1111-1111-111111111111/document',
        body: { document_path: 'u/v/doc.pdf' },
      },
      {
        method: 'GET',
        path: '/api/trust/verifications/11111111-1111-1111-1111-111111111111/document-url',
      },
      {
        method: 'GET',
        path: '/api/trust/blocks/status/11111111-1111-1111-1111-111111111111',
      },
      {
        method: 'POST',
        path: '/api/trust/blocks',
        body: { target_user_id: '11111111-1111-1111-1111-111111111111' },
      },
      {
        method: 'DELETE',
        path: '/api/trust/blocks/11111111-1111-1111-1111-111111111111',
      },
      {
        method: 'POST',
        path: '/api/trust/reports',
        body: { reported_user_id: '11111111-1111-1111-1111-111111111111', reason: 'Spam' },
      },
      { method: 'GET', path: '/api/trust/my-jobs-safety' },
      {
        method: 'POST',
        path: '/api/trust/jobs/11111111-1111-1111-1111-111111111111/analyze',
      },
      { method: 'GET', path: '/api/trust/appeals/me' },
      {
        method: 'POST',
        path: '/api/trust/appeals',
        body: { reason: 'Listing fixed', details: 'Clarified salary and hours details.' },
      },
      { method: 'GET', path: '/api/trust/disputes/me' },
      {
        method: 'POST',
        path: '/api/trust/disputes',
        body: {
          employment_record_id: '11111111-1111-1111-1111-111111111111',
          category: 'UNPAID_WAGES',
          title: 'Unpaid completed shift',
          description: 'Completed 5 days of work but payment was not released on agreement date.',
        },
      },
      {
        method: 'POST',
        path: '/api/trust/disputes/11111111-1111-1111-1111-111111111111/withdraw',
        body: { reason: 'Resolved off-ticket' },
      },
    ];

    for (const reqSpec of protectedRequests) {
      const res = await fetch(`${baseUrl}${reqSpec.path}`, {
        method: reqSpec.method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer invalid.jwt.token',
        },
        body: reqSpec.body ? JSON.stringify(reqSpec.body) : undefined,
      });
      assert.equal(res.status, 401, `${reqSpec.method} ${reqSpec.path} should return 401`);
    }
  });
});
