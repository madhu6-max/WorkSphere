const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

function loadRecruiterJobsControllerWithFakeDb(state) {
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

  const insertedJobs = [];
  const insertedSkills = [];
  const insertedSchedules = [];
  const updatedJobs = [];
  const recordedAudits = [];

  function makeChain(tableName) {
    let op = 'SELECT';
    let payload = null;
    const filters = {};

    const chain = {
      select() {
        return chain;
      },
      insert(data) {
        op = 'INSERT';
        payload = data;
        if (tableName === 'jobs') insertedJobs.push(data);
        if (tableName === 'job_skills') insertedSkills.push(...(Array.isArray(data) ? data : [data]));
        if (tableName === 'job_schedules') insertedSchedules.push(...(Array.isArray(data) ? data : [data]));
        return chain;
      },
      update(data) {
        op = 'UPDATE';
        payload = data;
        if (tableName === 'jobs') updatedJobs.push(data);
        return chain;
      },
      delete() {
        op = 'DELETE';
        return chain;
      },
      eq(col, val) {
        filters[col] = val;
        return chain;
      },
      order() {
        return chain;
      },
      async maybeSingle() {
        if (tableName === 'recruiter_profiles') {
          return { data: state.recruiterProfile, error: null };
        }
        if (tableName === 'user_roles') {
          return {
            data: state.hasRecruiterRole ? { role: 'RECRUITER' } : null,
            error: null,
          };
        }
        if (tableName === 'job_categories') return {data:{name:'Energy & Utilities'},error:null};
        if (tableName === 'jobs') {
          return {
            data: state.existingJob || null,
            error: null,
          };
        }
        return { data: null, error: null };
      },
      async single() {
        if (tableName === 'jobs' && op === 'INSERT') {
          return {
            data: { id: '11111111-1111-4111-8111-111111111111', ...payload },
            error: null,
          };
        }
        return { data: null, error: null };
      },
      then(resolve) {
        if (tableName === 'verification_records') {
          return resolve({ data: state.verificationRecords, error: null });
        }
        if (tableName === 'jobs' && op === 'UPDATE') {
          return resolve({ data: [{ id: filters.id, ...payload }], error: null });
        }
        return resolve({ data: [], error: null });
      },
    };
    return chain;
  }

  const fakeClient = {
    from(tableName) {
      return makeChain(tableName);
    },
  };

  require.cache[envCfgPath] = {
    id: envCfgPath,
    filename: envCfgPath,
    loaded: true,
    exports: {
      hasServiceRoleConfig: () => true,
      config: { port: 5000, allowedOrigins: [] },
    },
  };

  require.cache[supabaseCfgPath] = {
    id: supabaseCfgPath,
    filename: supabaseCfgPath,
    loaded: true,
    exports: {
      createSupabaseUserClient: () => fakeClient,
      getSupabaseAdminClient: () => fakeClient,
    },
  };

  require.cache[auditPath] = {
    id: auditPath,
    filename: auditPath,
    loaded: true,
    exports: {
      recordAuditLog: async (entry) => {
        recordedAudits.push(entry);
      },
    },
  };

  require.cache[riskPath] = {
    id: riskPath,
    filename: riskPath,
    loaded: true,
    exports: {
      analyzeAndPersistJobSafety: async () => ({
        riskAssessment: { risk_level: 'LOW', risk_score: 0 },
        duplicateChecks: [],
      }),
    },
  };

  const controller = require(controllerPath);
  return { controller, insertedJobs, insertedSkills, insertedSchedules, updatedJobs, recordedAudits };
}

function makeRes() {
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

const VALID_JOB_BODY = {
  formValues: {
    title: 'Senior Solar Technician',
    category_id: '22222222-2222-4222-8222-222222222222',
    description: 'Install and inspect residential rooftop solar inverter units with full safety gear.',
    vacancies: 2,
    salary_min: 22000,
    salary_max: 28000,
    currency_code: 'INR',
    payment_frequency: 'MONTHLY',
    employment_type: 'FULL_TIME',
    work_mode: 'ONSITE',
    country_code: 'IN',
    city: 'Hyderabad',
  },
  skillItems: [{ skill_id: '33333333-3333-4333-8333-333333333333', is_required: true }],
  scheduleItems: [{ day_of_week: 1, start_time: '09:00', end_time: '18:00', is_holiday: false }],
  status: 'PUBLISHED',
};

const FULL_3_LEVEL_RECORDS = [
 {id:'combined',verification_type:'COMBINED_RECRUITER_VERIFICATION',verification_status:'VERIFIED',
   submission_payload:{evidenceUploadComplete:true,recruiterType:'BUSINESS',countryCode:'IN'},created_at:'2026-12-10T00:00:00Z'},
 {id:'category',verification_type:'JOB_CATEGORY_EVIDENCE',verification_status:'VERIFIED', document_path:'user/record/proof.pdf',
   submission_payload:{categoryBucket:'ENERGY',countryCode:'IN'},expires_at:'2099-01-01T00:00:00Z',created_at:'2026-12-11T00:00:00Z'},
];

test('Phase 4 backend gate blocks unverified, pending, rejected, and expired recruiters from creating or publishing jobs', async () => {
  const blockedScenarios = [
    {
      label: 'unverified',
      recruiter_status: 'UNVERIFIED',
      records: [],
    },
    {
      label: 'pending',
      recruiter_status: 'PENDING',
      records: [
        { id: 'v1', verification_type: 'RECRUITER_LEVEL_1_IDENTITY', verification_status: 'VERIFIED', created_at: '2026-12-10T00:00:00Z' },
        { id: 'v2', verification_type: 'RECRUITER_LEVEL_2_COMPANY', verification_status: 'PENDING', created_at: '2026-12-11T00:00:00Z' },
      ],
    },
    {
      label: 'rejected',
      recruiter_status: 'REJECTED',
      records: [
        { id: 'v1', verification_type: 'RECRUITER_LEVEL_1_IDENTITY', verification_status: 'VERIFIED', created_at: '2026-12-10T00:00:00Z' },
        { id: 'v2', verification_type: 'RECRUITER_LEVEL_2_COMPANY', verification_status: 'REJECTED', created_at: '2026-12-11T00:00:00Z' },
      ],
    },
    {
      label: 'expired',
      recruiter_status: 'EXPIRED',
      records: [
        { id: 'v1', verification_type: 'RECRUITER_LEVEL_1_IDENTITY', verification_status: 'VERIFIED', created_at: '2025-12-10T00:00:00Z' },
        { id: 'v2', verification_type: 'RECRUITER_LEVEL_2_COMPANY', verification_status: 'VERIFIED', created_at: '2025-12-11T00:00:00Z' },
        {
          id: 'v3',
          verification_type: 'RECRUITER_LEVEL_3_PHYSICAL',
          verification_status: 'VERIFIED',
          expires_at: '2026-01-01T00:00:00Z',
          created_at: '2025-12-12T00:00:00Z',
        },
      ],
    },
  ];

  for (const scenario of blockedScenarios) {
    const { controller, insertedJobs } = loadRecruiterJobsControllerWithFakeDb({
      hasRecruiterRole: true,
      recruiterProfile: { user_id: 'u1', recruiter_type:'BUSINESS',country_code:'IN', verification_status: scenario.recruiter_status },
      verificationRecords: scenario.records,
      existingJob: { id: '44444444-4444-4444-8444-444444444444', recruiter_id: 'u1', status: 'DRAFT' },
    });

    const createRes = makeRes();
    await controller.createVerifiedRecruiterJob(
      { user: { id: 'u1' }, accessToken: 'tok', body: VALID_JOB_BODY },
      createRes,
      (err) => { throw err; }
    );
    assert.equal(createRes.statusCode, 403, `Expected 403 create block for ${scenario.label}`);
    assert.equal(createRes.body.code, 'RECRUITER_VERIFICATION_REQUIRED');
    assert.equal(insertedJobs.length, 0);

    const statusRes = makeRes();
    await controller.changeVerifiedRecruiterJobStatus(
      {
        user: { id: 'u1' },
        accessToken: 'tok',
        params: { jobId: '44444444-4444-4444-8444-444444444444' },
        body: { status: 'PUBLISHED' },
      },
      statusRes,
      (err) => { throw err; }
    );
    assert.equal(statusRes.statusCode, 403, `Expected 403 publish transition block for ${scenario.label}`);

    // Already-PUBLISHED job edits must also be blocked once verification is rejected/expired/incomplete
    const { controller: liveCtrl, updatedJobs: liveUpdates } = loadRecruiterJobsControllerWithFakeDb({
      hasRecruiterRole: true,
      recruiterProfile: { user_id: 'u1', recruiter_type:'BUSINESS',country_code:'IN', verification_status: scenario.recruiter_status },
      verificationRecords: scenario.records,
      existingJob: {
        id: '44444444-4444-4444-8444-444444444444',
        recruiter_id: 'u1',
        status: 'PUBLISHED',
        published_at: '2026-12-01T00:00:00Z',
      },
    });
    const liveEditRes = makeRes();
    await liveCtrl.updateVerifiedRecruiterJob(
      {
        user: { id: 'u1' },
        accessToken: 'tok',
        params: { jobId: '44444444-4444-4444-8444-444444444444' },
        body: { ...VALID_JOB_BODY, nextStatus: 'PUBLISHED' },
      },
      liveEditRes,
      (err) => { throw err; }
    );
    assert.equal(liveEditRes.statusCode, 403, `Expected 403 live-edit block for ${scenario.label}`);
    assert.equal(liveUpdates.length, 0);
  }

  // Missing RECRUITER role must block even if verification_records exist
  const { controller: noRoleCtrl } = loadRecruiterJobsControllerWithFakeDb({
    hasRecruiterRole: false,
    recruiterProfile: { user_id: 'u1', recruiter_type:'BUSINESS',country_code:'IN', verification_status: 'VERIFIED' },
    verificationRecords: FULL_3_LEVEL_RECORDS,
    existingJob: { id: '44444444-4444-4444-8444-444444444444', recruiter_id: 'u1', status: 'DRAFT' },
  });
  const noRoleStatusRes = makeRes();
  await noRoleCtrl.changeVerifiedRecruiterJobStatus(
    {
      user: { id: 'u1' },
      accessToken: 'tok',
      params: { jobId: '44444444-4444-4444-8444-444444444444' },
      body: { status: 'PUBLISHED' },
    },
    noRoleStatusRes,
    (err) => { throw err; }
  );
  assert.equal(noRoleStatusRes.statusCode, 403);
  assert.equal(noRoleStatusRes.body.code, 'RECRUITER_VERIFICATION_REQUIRED');
});

test('Phase 4 verified recruiter passes validation, saves Draft, and Publishes via backend with skills, schedules, safety & audit', async () => {
  const {
    controller,
    insertedJobs,
    insertedSkills,
    insertedSchedules,
    updatedJobs,
    recordedAudits,
  } = loadRecruiterJobsControllerWithFakeDb({
    hasRecruiterRole: true,
    recruiterProfile: { user_id: 'u1', recruiter_type:'BUSINESS',country_code:'IN', verification_status: 'VERIFIED' },
    verificationRecords: FULL_3_LEVEL_RECORDS,
  });

  // Invalid salary inversion rejected cleanly (400)
  const badSalaryRes = makeRes();
  await controller.createVerifiedRecruiterJob(
    {
      user: { id: 'u1' },
      accessToken: 'tok',
      body: {
        ...VALID_JOB_BODY,
        formValues: { ...VALID_JOB_BODY.formValues, salary_min: 40000, salary_max: 20000 },
      },
    },
    badSalaryRes,
    (err) => { throw err; }
  );
  assert.equal(badSalaryRes.statusCode, 400);
  assert.equal(badSalaryRes.body.code, 'INVALID_JOB_PAYLOAD');

  // Missing category when publishing rejected (400)
  const badCategoryRes = makeRes();
  await controller.createVerifiedRecruiterJob(
    {
      user: { id: 'u1' },
      accessToken: 'tok',
      body: {
        ...VALID_JOB_BODY,
        formValues: { ...VALID_JOB_BODY.formValues, category_id: '', custom_category: '' },
      },
    },
    badCategoryRes,
    (err) => { throw err; }
  );
  assert.equal(badCategoryRes.statusCode, 400);

  // Save as DRAFT succeeds
  const draftRes = makeRes();
  await controller.createVerifiedRecruiterJob(
    {
      user: { id: 'u1' },
      accessToken: 'tok',
      body: { ...VALID_JOB_BODY, status: 'DRAFT' },
    },
    draftRes,
    (err) => { throw err; }
  );
  assert.equal(draftRes.statusCode, 201);
  assert.equal(draftRes.body.data.status, 'DRAFT');

  // Publish succeeds: DRAFT insert -> skills/schedules -> PUBLISHED update -> audit & safety
  const pubRes = makeRes();
  await controller.createVerifiedRecruiterJob(
    { user: { id: 'u1' }, accessToken: 'tok', body: VALID_JOB_BODY },
    pubRes,
    (err) => { throw err; }
  );
  assert.equal(pubRes.statusCode, 201);
  assert.equal(pubRes.body.data.status, 'PUBLISHED');
  assert.equal(pubRes.body.data.safetySummary?.risk_level, 'LOW');
  assert.equal(insertedJobs.length, 2);
  assert.equal(insertedSkills.length, 2);
  assert.equal(insertedSchedules.length, 2);
  assert.ok(updatedJobs.some((u) => u.status === 'PUBLISHED'));
  assert.ok(recordedAudits.some((a) => a.action === 'RECRUITER_JOB_CREATED'));
});
