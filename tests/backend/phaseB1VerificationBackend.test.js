const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const app = require('../../backend/src/server');
const {
  LOGICAL_VERIFICATION_STATUSES,
  evaluateDynamicJobVerificationCompliance,
  resolveAccountVerificationRequirements,
  resolveJobVerificationRequirements,
  scrubSensitiveVerificationPayload,
  validateDocumentFileMagicBytes,
  validateFilenameExtensionForMime,
} = require('../../backend/src/modules/verification/verificationRequirements');
const { inspectVerificationDocument } = require('../../backend/src/modules/verification/verificationAiService');

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const RECORD_ID = '33333333-3333-4333-8333-333333333333';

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

function makeMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
  };
}

test('Phase B1 endpoints reject unauthenticated requests with 401', async () => {
  await withServer(async (baseUrl) => {
    const endpoints = [
      ['GET', '/api/trust/verification-requirements'],
      ['POST', '/api/trust/verification-requirements/evaluate'],
      ['POST', '/api/ai/verification-inspect'],
      ['GET', `/api/admin/verifications/${RECORD_ID}/history`],
      ['POST', `/api/admin/verifications/${RECORD_ID}/ai-inspect`],
    ];

    for (const [method, urlPath] of endpoints) {
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify({}),
      });
      assert.equal(res.status, 401, `Expected 401 for ${method} ${urlPath}`);
    }
  });
});

test('Dynamic requirement resolver distinguishes countries, employer types, categories, and work modes globally', () => {
  const usBusinessRetail = resolveJobVerificationRequirements({
    recruiterType: 'BUSINESS',
    countryCode: 'US',
    categoryName: 'Retail, Sales & Customer Service',
    workMode: 'ONSITE',
  });
  assert.equal(usBusinessRetail.countryCode, 'US');
  assert.equal(
    usBusinessRetail.requirements.some((r) =>
      r.acceptedDocumentTypes.some((d) => /gst|aadhaar|pan|shops & establishments/i.test(d))
    ),
    false,
    'US employers must never be asked for Indian statutory IDs'
  );
  assert.ok(
    usBusinessRetail.requirements.some((r) => r.verificationType === 'JOB_CATEGORY_EVIDENCE')
  );

  const inAgriculture = resolveJobVerificationRequirements({
    recruiterType: 'INDIVIDUAL',
    countryCode: 'IN',
    categoryName: 'Agriculture, Farming & Forestry',
    workMode: 'ONSITE',
  });
  assert.ok(
    inAgriculture.requirements.some(
      (r) =>
        r.verificationType === 'JOB_CATEGORY_EVIDENCE' &&
        r.acceptedDocumentTypes.some((d) => /land ownership|lease/i.test(d))
    )
  );
  assert.equal(
    inAgriculture.requirements.some((r) => r.verificationType === 'RECRUITER_LEVEL_2_COMPANY'),
    false,
    'Individual agricultural employer must not require corporate company verification'
  );

  const ukDriving = resolveJobVerificationRequirements({
    recruiterType: 'BUSINESS',
    countryCode: 'GB',
    categoryName: 'Driving & Commercial Transport',
    workMode: 'ONSITE',
  });
  const drivingReq = ukDriving.requirements.find(
    (r) => r.verificationType === 'JOB_CATEGORY_EVIDENCE'
  );
  assert.ok(drivingReq?.expiryRequired);
  assert.ok(drivingReq.acceptedDocumentTypes.some((d) => /DVSA|Operator Licence/i.test(d)));

  const remoteItCompany = resolveJobVerificationRequirements({
    recruiterType: 'BUSINESS',
    countryCode: 'DE',
    categoryName: 'Information Technology & Software',
    workMode: 'REMOTE',
  });
  assert.equal(
    remoteItCompany.requirements.some((r) => r.verificationType === 'RECRUITER_LEVEL_3_PHYSICAL'),
    false,
    'Fully remote IT companies must not be forced to provide physical office walkthrough'
  );

  const workerAccount = resolveAccountVerificationRequirements({
    hasWorkerRole: true,
    hasRecruiterRole: false,
    countryCode: 'IN',
  });
  assert.equal(workerAccount.requirements[0]?.optional, true);
  assert.equal(workerAccount.requirements[0]?.requiredToPublish, false);
});

test('File validation enforces magic-byte signatures, extension matching, and PII scrubbing', () => {
  // Valid PDF magic bytes (%PDF-1.4)
  const validPdfSample = Buffer.from('%PDF-1.4\n1 0 obj\n').toString('base64');
  assert.equal(
    validateDocumentFileMagicBytes(validPdfSample, 'application/pdf').valid,
    true
  );
  assert.equal(
    validateFilenameExtensionForMime('license.pdf', 'application/pdf').valid,
    true
  );

  // Spoofed PDF containing HTML/script bytes
  const spoofedSample = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
  const sigFail = validateDocumentFileMagicBytes(spoofedSample, 'application/pdf');
  assert.equal(sigFail.valid, false);
  assert.match(sigFail.reason, /PDF/i);

  // Extension mismatch (.exe or .jpg declared as PDF)
  const extFail = validateFilenameExtensionForMime('payload.exe', 'application/pdf');
  assert.equal(extFail.valid, false);

  // Raw PII scrubber rejects Aadhaar/PAN/SSN but masks maskedReference cleanly
  assert.match(
    scrubSensitiveVerificationPayload({ maskedReference: '1234 5678 9012' }).error,
    /12-digit Aadhaar/i
  );
  assert.match(
    scrubSensitiveVerificationPayload({ aadhaar_number: '123456789012' }).error,
    /Sensitive government ID/i
  );
  const cleanRef = scrubSensitiveVerificationPayload({ maskedReference: 'REG-998877' });
  assert.equal(cleanRef.error, null);
  assert.equal(cleanRef.maskedReference, '****8877');
});

test('Advisory AI verification inspection detects expiry, jurisdiction mismatch, duplicates, alterations, and never auto-approves', async () => {
  const inspection = await inspectVerificationDocument({
    userId: USER_ID,
    verificationType: 'JOB_CATEGORY_EVIDENCE',
    claimedDocType: 'GST Registration Certificate',
    issuingAuthority: '',
    countryCode: 'US',
    recruiterType: 'BUSINESS',
    categoryName: 'Driving & Commercial Transport',
    workMode: 'ONSITE',
    businessName: 'Pacific Freight LLC',
    expiresAt: '2024-01-01T00:00:00Z',
    documentName: 'sample_canva_permit.pdf',
    documentMimeType: 'application/pdf',
    documentSize: 120000,
    extractedTextSummary: 'Sample GSTIN document for Random Transport Co.',
    otherUsersDocuments: [
      { id: 'other-1', user_id: ADMIN_ID, document_name: 'sample_canva_permit.pdf', document_size: 120000 },
    ],
  });

  assert.equal(inspection.advisoryOnly, true);
  assert.equal(inspection.claimsOfficialAuthenticity, false);
  assert.equal(inspection.canAutoApprove, false);
  assert.equal(inspection.finalDecisionByAdminRequired, true);
  assert.equal(inspection.expiryStatus, 'EXPIRED');
  assert.ok(inspection.missingFields.length >= 1);
  assert.ok(inspection.inconsistencyFlags.some((f) => /United States|Indian statutory/i.test(f)));
  assert.ok(inspection.duplicateSignals.length >= 1);
  assert.ok(inspection.alterationSignals.length >= 1);
  assert.ok(inspection.manualReviewReasons.length >= 3);
});

test('Dynamic job compliance blocks publishing without active category evidence and preserves CHANGES_REQUESTED distinct from REJECTED', () => {
  assert.ok(LOGICAL_VERIFICATION_STATUSES.includes('CHANGES_REQUESTED'));
  assert.ok(LOGICAL_VERIFICATION_STATUSES.includes('REJECTED'));

  const baseRecords = [{id:'combined',verification_type:'COMBINED_RECRUITER_VERIFICATION',verification_status:'VERIFIED',
    submission_payload:{evidenceUploadComplete:true,recruiterType:'BUSINESS',countryCode:'US'},created_at:'2026-12-01T00:00:00Z'}];

  // Category evidence marked CHANGES_REQUESTED must remain distinct and block publishing
  const withCorrections = evaluateDynamicJobVerificationCompliance({
    recruiterType: 'BUSINESS',
    countryCode: 'US',
    categoryName: 'Driving & Commercial Transport',
    workMode: 'ONSITE',
    verificationRecords: [
      ...baseRecords,
      {
        id: '3',
        verification_type: 'JOB_CATEGORY_EVIDENCE',
        verification_status: 'CHANGES_REQUESTED',
        submission_payload: { categoryBucket: 'DRIVING', countryCode: 'US' },
        created_at: '2026-12-03T00:00:00Z',
      },
    ],
  });
  assert.equal(withCorrections.eligibleToPublish, false);
  assert.equal(withCorrections.blockingRequirements[0]?.status, 'CHANGES_REQUESTED');

  // Once approved and unexpired for matching category & country, publishing is permitted
  const verifiedDriving = evaluateDynamicJobVerificationCompliance({
    recruiterType: 'BUSINESS',
    countryCode: 'US',
    categoryName: 'Driving & Commercial Transport',
    workMode: 'ONSITE',
    verificationRecords: [
      ...baseRecords,
      {
        id: '4',
        verification_type: 'JOB_CATEGORY_EVIDENCE',
        verification_status: 'VERIFIED',
        expires_at: '2099-01-01T00:00:00Z',
        document_path:'user/record/proof.pdf',
        submission_payload: { categoryBucket: 'DRIVING', countryCode: 'US' },
        created_at: '2026-12-04T00:00:00Z',
      },
    ],
  });
  assert.equal(verifiedDriving.eligibleToPublish, true);
});

test('Controller integration: recruiterJobsController blocks unverified category publish, Admin enforces CHANGES_REQUESTED separation & review history', async () => {
  // 1. Test recruiterJobsController dynamic category gate via mocked Supabase
  const controllerPath = path.resolve(__dirname, '../../backend/src/modules/recruiter-jobs/recruiterJobsController.js');
  const supabaseCfgPath = path.resolve(__dirname, '../../backend/src/config/supabase.js');
  const envCfgPath = path.resolve(__dirname, '../../backend/src/config/env.js');
  const auditPath = path.resolve(__dirname, '../../backend/src/shared/auditService.js');
  const riskPath = path.resolve(__dirname, '../../backend/src/shared/riskDuplicateService.js');

  delete require.cache[controllerPath];
  delete require.cache[supabaseCfgPath];
  delete require.cache[envCfgPath];
  delete require.cache[auditPath];
  delete require.cache[riskPath];

  const fakeState = {
    categoryName: 'Agriculture, Farming & Forestry',
    records: [{id:'combined',verification_type:'COMBINED_RECRUITER_VERIFICATION',verification_status:'VERIFIED',
      submission_payload:{evidenceUploadComplete:true,recruiterType:'BUSINESS',countryCode:'IN'},created_at:'2026-12-01T00:00:00Z'}],
  };

  const fakeClient = {
    from(table) {
      let op = 'SELECT';
      let insertData = null;
      const chain = {
        select: () => chain,
        insert: (d) => { op = 'INSERT'; insertData = d; return chain; },
        update: () => { op = 'UPDATE'; return chain; },
        delete: () => chain,
        eq: () => chain,
        order: () => chain,
        maybeSingle: async () => {
          if (table === 'recruiter_profiles') return { data: { user_id: USER_ID, recruiter_type: 'BUSINESS', country_code: 'IN', verification_status: 'VERIFIED' }, error: null };
          if (table === 'user_roles') return { data: { role: 'RECRUITER' }, error: null };
          if (table === 'job_categories') return { data: { name: fakeState.categoryName }, error: null };
          return { data: null, error: null };
        },
        single: async () => {
          if (table === 'jobs' && op === 'INSERT') return { data: { id: '55555555-5555-4555-8555-555555555555', ...insertData }, error: null };
          return { data: null, error: null };
        },
        then: (resolve) => {
          if (table === 'verification_records') return resolve({ data: fakeState.records, error: null });
          return resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  };

  require.cache[envCfgPath] = { id: envCfgPath, filename: envCfgPath, loaded: true, exports: { hasServiceRoleConfig: () => true, config: { allowedOrigins: [] } } };
  require.cache[supabaseCfgPath] = { id: supabaseCfgPath, filename: supabaseCfgPath, loaded: true, exports: { createSupabaseUserClient: () => fakeClient, getSupabaseAdminClient: () => fakeClient } };
  require.cache[auditPath] = { id: auditPath, filename: auditPath, loaded: true, exports: { recordAuditLog: async () => {} } };
  require.cache[riskPath] = { id: riskPath, filename: riskPath, loaded: true, exports: { analyzeAndPersistJobSafety: async () => null } };

  const jobsCtrl = require(controllerPath);
  const blockedRes = makeMockRes();
  await jobsCtrl.createVerifiedRecruiterJob(
    {
      user: { id: USER_ID },
      accessToken: 'tok',
      body: {
        formValues: {
          title: 'Farm Supervisor',
          category_id: '44444444-4444-4444-8444-444444444444',
          description: 'Manage seasonal harvest operations and farm safety.',
          employment_type: 'FULL_TIME',
          work_mode: 'ONSITE',
          country_code: 'IN',
          city: 'Guntur',
        },
        status: 'PUBLISHED',
      },
    },
    blockedRes,
    (err) => { throw err; }
  );
  assert.equal(blockedRes.statusCode, 403);
  assert.equal(blockedRes.body.code, 'JOB_CATEGORY_EVIDENCE_REQUIRED');

  // 2. Test Admin updateVerificationDecision: CHANGES_REQUESTED requires notes & refuses silent conversion to REJECTED when DB rejects constraint 23514
  const adminCtrlPath = path.resolve(__dirname, '../../backend/src/modules/admin/adminController.js');
  const notifPath = path.resolve(__dirname, '../../backend/src/modules/notifications/notificationService.js');
  delete require.cache[adminCtrlPath];
  delete require.cache[notifPath];

  require.cache[notifPath] = { id: notifPath, filename: notifPath, loaded: true, exports: { createServerNotification: async () => {} } };

  const adminFakeClient = {
    async rpc(name, params) {
      assert.equal(name, 'admin_review_verification');
      assert.equal(params.p_status, 'CHANGES_REQUESTED');
      assert.equal(params.p_actor_id, ADMIN_ID);
      return {data:null,error:{code:'23514',message:'violates check constraint verification_records_verification_status_check'}};
    },
    from() { throw new Error('Review must not fall back to a nontransactional write'); },
  };

  require.cache[supabaseCfgPath] = { id: supabaseCfgPath, filename: supabaseCfgPath, loaded: true, exports: { createSupabaseUserClient: () => adminFakeClient, getSupabaseAdminClient: () => adminFakeClient } };

  const adminCtrl = require(adminCtrlPath);

  const missingNotesRes = makeMockRes();
  await adminCtrl.updateVerificationDecision(
    { user: { id: ADMIN_ID }, params: { id: RECORD_ID }, body: { action: 'REQUEST_CORRECTIONS', notes: '' } },
    missingNotesRes,
    (err) => { throw err; }
  );
  assert.equal(missingNotesRes.statusCode, 400);
  assert.equal(missingNotesRes.body.code, 'NOTES_REQUIRED');

  const constraintRes = makeMockRes();
  await adminCtrl.updateVerificationDecision(
    { user: { id: ADMIN_ID }, params: { id: RECORD_ID }, body: { action: 'REQUEST_CORRECTIONS', notes: 'Please upload clearer lease document with expiry date.' } },
    constraintRes,
    (err) => { throw err; }
  );
  assert.equal(constraintRes.statusCode, 503);
  assert.equal(constraintRes.body.code, 'DATABASE_STATUS_CONSTRAINT_UPGRADE_REQUIRED');

  // Clean require cache side effects for subsequent tests
  delete require.cache[controllerPath];
  delete require.cache[adminCtrlPath];
  delete require.cache[supabaseCfgPath];
  delete require.cache[envCfgPath];
  delete require.cache[auditPath];
  delete require.cache[riskPath];
  delete require.cache[notifPath];
});

test('Contextual moderation context and simplified review requests associate job vs account cleanly', async () => {
  await withServer(async (baseUrl) => {
    const modRes = await fetch(`${baseUrl}/api/trust/moderation-context`);
    assert.equal(modRes.status, 401);
  });

  const trustCtrlPath = path.resolve(__dirname, '../../backend/src/modules/verification/trustController.js');
  const adminCtrlPath = path.resolve(__dirname, '../../backend/src/modules/admin/adminController.js');
  const supabaseCfgPath = path.resolve(__dirname, '../../backend/src/config/supabase.js');
  const envCfgPath = path.resolve(__dirname, '../../backend/src/config/env.js');
  const auditPath = path.resolve(__dirname, '../../backend/src/shared/auditService.js');
  const notifPath = path.resolve(__dirname, '../../backend/src/modules/notifications/notificationService.js');

  for (const p of [trustCtrlPath, adminCtrlPath, supabaseCfgPath, envCfgPath, auditPath, notifPath]) {
    delete require.cache[p];
  }

  const USER_ID = '11111111-1111-4111-8111-111111111111';
  const MOD_JOB_ID = '22222222-2222-4222-8222-222222222222';
  const insertedAppeals = [];

  const fakeClient = {
    from(table) {
      const filters = {};
      const chain = {
        select: () => chain,
        insert: (row) => {
          insertedAppeals.push(row);
          chain._inserted = { id: '33333333-3333-4333-8333-333333333333', ...row, created_at: new Date().toISOString() };
          return chain;
        },
        eq: (k, v) => {
          filters[k] = v;
          return chain;
        },
        is: (k, v) => {
          filters[k] = v;
          return chain;
        },
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => {
          if (table === 'jobs' && filters.id === MOD_JOB_ID) {
            return { data: { id: MOD_JOB_ID, title: 'Farm Delivery Supervisor', recruiter_id: USER_ID }, error: null };
          }
          if (table === 'moderation_appeals') {
            return { data: null, error: null };
          }
          return { data: null, error: null };
        },
        single: async () => ({ data: chain._inserted || null, error: null }),
        then(resolve) {
          if (table === 'moderation_appeals') {
            return Promise.resolve({
              data: [
                {
                  id: '44444444-4444-4444-8444-444444444444',
                  user_id: USER_ID,
                  job_id: MOD_JOB_ID,
                  reason: 'Review request for job: Farm Delivery Supervisor',
                  details: 'Updated rest hours wording.',
                  status: 'PENDING',
                  admin_notes: null,
                  created_at: new Date().toISOString(),
                  jobs: { id: MOD_JOB_ID, title: 'Farm Delivery Supervisor', status: 'PAUSED' },
                },
              ],
              error: null,
            }).then(resolve);
          }
          if (table === 'notifications') {
            return Promise.resolve({
              data: [
                {
                  id: '55555555-5555-4555-8555-555555555555',
                  notification_type: 'MODERATION_UPDATE',
                  title: 'Listing paused',
                  message: 'Moderator update for "Farm Delivery Supervisor": clarify rest hours',
                  related_job_id: MOD_JOB_ID,
                  created_at: new Date().toISOString(),
                },
              ],
              error: null,
            }).then(resolve);
          }
          if (table === 'jobs') {
            return Promise.resolve({
              data: [{ id: MOD_JOB_ID, title: 'Farm Delivery Supervisor', status: 'PAUSED' }],
              error: null,
            }).then(resolve);
          }
          if (table === 'profiles') {
            return Promise.resolve({ data: [{ id: USER_ID, full_name: 'Priya Sharma' }], error: null }).then(resolve);
          }
          if (table === 'recruiter_profiles') {
            return Promise.resolve({ data: [{ user_id: USER_ID, business_name: 'GreenField Services', recruiter_type: 'BUSINESS' }], error: null }).then(resolve);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return chain;
    },
  };

  require.cache[envCfgPath] = { id: envCfgPath, filename: envCfgPath, loaded: true, exports: { hasServiceRoleConfig: () => true } };
  require.cache[auditPath] = { id: auditPath, filename: auditPath, loaded: true, exports: { recordAuditLog: async () => {} } };
  require.cache[notifPath] = { id: notifPath, filename: notifPath, loaded: true, exports: { createServerNotification: async () => {} } };
  require.cache[supabaseCfgPath] = {
    id: supabaseCfgPath,
    filename: supabaseCfgPath,
    loaded: true,
    exports: {
      createSupabaseUserClient: () => fakeClient,
      getSupabaseAdminClient: () => fakeClient,
    },
  };

  const trustCtrl = require(trustCtrlPath);
  const adminCtrl = require(adminCtrlPath);

  // 1. Context loads job moderation accurately & has no false account restriction
  const ctxRes = makeMockRes();
  await trustCtrl.getMyModerationContext(
    { user: { id: USER_ID }, accessToken: 'tok' },
    ctxRes,
    (err) => { throw err; }
  );
  assert.equal(ctxRes.statusCode, 200);
  assert.equal(ctxRes.body.data.accountIssue.hasRestriction, false);
  assert.ok(ctxRes.body.data.moderatedJobsById[MOD_JOB_ID]);
  assert.match(ctxRes.body.data.moderatedJobsById[MOD_JOB_ID].reason, /clarify rest hours/i);

  // 2. Simplified account-level review request works without requiring manual "reason" field
  const accountSubmitRes = makeMockRes();
  await trustCtrl.submitModerationAppeal(
    {
      user: { id: USER_ID },
      accessToken: 'tok',
      body: { job_id: null, message: 'We updated our account documentation and resolved the complaint.' },
    },
    accountSubmitRes,
    (err) => { throw err; }
  );
  assert.equal(accountSubmitRes.statusCode, 201);
  assert.equal(insertedAppeals[0].job_id, null);
  assert.equal(insertedAppeals[0].reason, 'Account decision review request');

  // 3. Simplified job-level review request associates automatically with job ID and title
  const jobSubmitRes = makeMockRes();
  await trustCtrl.submitModerationAppeal(
    {
      user: { id: USER_ID },
      accessToken: 'tok',
      body: { job_id: MOD_JOB_ID, message: 'Updated rest day wording to clearly state Sunday off.' },
    },
    jobSubmitRes,
    (err) => { throw err; }
  );
  assert.equal(jobSubmitRes.statusCode, 201);
  assert.equal(insertedAppeals[1].job_id, MOD_JOB_ID);
  assert.match(insertedAppeals[1].reason, /Farm Delivery Supervisor/);

  // 4. Admin listAppeals enriches appellant name, business name, and scope
  const adminAppealsRes = makeMockRes();
  await adminCtrl.listAppeals(
    { user: { id: '99999999-9999-4999-8999-999999999999' } },
    adminAppealsRes,
    (err) => { throw err; }
  );
  assert.equal(adminAppealsRes.statusCode, 200);
  assert.equal(adminAppealsRes.body.data[0].appeal_scope, 'JOB');
  assert.equal(adminAppealsRes.body.data[0].appellant_business_name, 'GreenField Services');

  for (const p of [trustCtrlPath, adminCtrlPath, supabaseCfgPath, envCfgPath, auditPath, notifPath]) {
    delete require.cache[p];
  }
});
