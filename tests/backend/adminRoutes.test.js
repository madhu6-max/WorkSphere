const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const app = require('./helpers/offlineApp');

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
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function createFakeQuery(result = { data: null, error: null, count: 0 }) {
  const chain = {
    _inserted: null,
    _updated: null,
    select() {
      return chain;
    },
    insert(payload) {
      chain._inserted = payload;
      return chain;
    },
    update(payload) {
      chain._updated = payload;
      return chain;
    },
    eq() {
      return chain;
    },
    in() {
      return chain;
    },
    or() {
      return chain;
    },
    order() {
      return chain;
    },
    limit() {
      return chain;
    },
    range() {
      return chain;
    },
    maybeSingle: async () => result,
    single: async () => result,
    then(resolve) {
      return Promise.resolve(result).then(resolve);
    },
  };
  return chain;
}

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const WORKER_ID = '22222222-2222-4222-8222-222222222222';
const RECRUITER_ID = '33333333-3333-4333-8333-333333333333';
const JOB_ID = '44444444-4444-4444-8444-444444444444';
const RECORD_ID = '55555555-5555-4555-8555-555555555555';

test('Admin API endpoints reject missing and invalid authentication tokens with 401', async () => {
  await withServer(async (baseUrl) => {
    const endpoints = [
      ['GET', '/api/admin/capabilities'],
      ['GET', '/api/admin/overview'],
      ['GET', '/api/admin/analytics'],
      ['GET', '/api/admin/users'],
      ['GET', `/api/admin/users/${WORKER_ID}`],
      ['PATCH', `/api/admin/users/${WORKER_ID}/status`],
      ['GET', '/api/admin/jobs'],
      ['PATCH', `/api/admin/jobs/${JOB_ID}/status`],
      ['GET', '/api/admin/moderation'],
      ['PATCH', `/api/admin/reports/${RECORD_ID}`],
      ['PATCH', `/api/admin/risk-assessments/${RECORD_ID}`],
      ['PATCH', `/api/admin/duplicate-checks/${RECORD_ID}`],
      ['GET', '/api/admin/verifications'],
      ['GET', `/api/admin/verifications/${RECORD_ID}/document-url`],
      ['PATCH', `/api/admin/verifications/${RECORD_ID}`],
      ['GET', '/api/admin/disputes'],
      ['PATCH', `/api/admin/disputes/${RECORD_ID}/resolve`],
      ['GET', '/api/admin/appeals'],
      ['PATCH', `/api/admin/appeals/${RECORD_ID}`],
      ['GET', '/api/admin/translations'],
      ['PUT', `/api/admin/translations/${JOB_ID}`],
      ['GET', '/api/admin/support-requests'],
      ['PATCH', `/api/admin/support-requests/${RECORD_ID}`],
      ['POST', '/api/admin/notifications/reconcile'],
      ['GET', '/api/admin/audit-logs'],
    ];

    for (const [method, endpoint] of endpoints) {
      const noTokenRes = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: ['PATCH', 'PUT', 'POST'].includes(method) ? JSON.stringify({}) : undefined,
      });
      assert.equal(noTokenRes.status, 401, `${method} ${endpoint} without token must return 401`);

      const badTokenRes = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer invalid.jwt.token',
        },
        body: ['PATCH', 'PUT', 'POST'].includes(method) ? JSON.stringify({}) : undefined,
      });
      assert.equal(badTokenRes.status, 401, `${method} ${endpoint} invalid token must return 401`);
    }
  });
});

test('Admin authorization, user management, verifications, moderation, translations, audit logs, and analytics work cleanly', async (t) => {
  const envPath = path.resolve(__dirname, '../../backend/src/config/env.js');
  const supaPath = path.resolve(__dirname, '../../backend/src/config/supabase.js');
  const adminCtrlPath = path.resolve(__dirname, '../../backend/src/modules/admin/adminController.js');
  const authPath = path.resolve(__dirname, '../../backend/src/middleware/auth.js');
  const auditPath = path.resolve(__dirname, '../../backend/src/shared/auditService.js');
  const notifPath = path.resolve(__dirname, '../../backend/src/modules/notifications/notificationService.js');

  const orig = {
    env: require.cache[envPath],
    supa: require.cache[supaPath],
    ctrl: require.cache[adminCtrlPath],
    auth: require.cache[authPath],
    audit: require.cache[auditPath],
    notif: require.cache[notifPath],
  };

  let serviceEnabled = true;
  let nextAdminClient = null;
  let nextUserClient = null;

  require.cache[envPath] = {
    id: envPath,
    filename: envPath,
    loaded: true,
    exports: {
      config: { geminiModel: 'test' },
      hasServiceRoleConfig: () => serviceEnabled,
      hasAiProviderConfig: () => false,
    },
  };

  require.cache[supaPath] = {
    id: supaPath,
    filename: supaPath,
    loaded: true,
    exports: {
      createSupabaseUserClient: () => nextUserClient,
      getSupabaseAdminClient: () => (serviceEnabled ? nextAdminClient : null),
      getSupabaseAnonClient: () => null,
    },
  };

  delete require.cache[auditPath];
  delete require.cache[notifPath];
  delete require.cache[adminCtrlPath];
  delete require.cache[authPath];

  const { requireAdmin } = require('../../backend/src/middleware/auth');
  const adminController = require('../../backend/src/modules/admin/adminController');

  t.after(() => {
    delete require.cache[adminCtrlPath];
    delete require.cache[authPath];
    delete require.cache[auditPath];
    delete require.cache[notifPath];
    if (orig.env) require.cache[envPath] = orig.env;
    else delete require.cache[envPath];
    if (orig.supa) require.cache[supaPath] = orig.supa;
    else delete require.cache[supaPath];
    if (orig.ctrl) require.cache[adminCtrlPath] = orig.ctrl;
    if (orig.auth) require.cache[authPath] = orig.auth;
    if (orig.audit) require.cache[auditPath] = orig.audit;
    if (orig.notif) require.cache[notifPath] = orig.notif;
  });

  // 5 & 6. Non-admin access denial (403) vs Admin pass
  {
    nextAdminClient = {
      from: () => createFakeQuery({ data: null, error: null }),
    };
    const resNonAdmin = makeMockRes();
    let passed = false;
    await requireAdmin({ user: { id: WORKER_ID }, accessToken: 'tok' }, resNonAdmin, () => {
      passed = true;
    });
    assert.equal(passed, false);
    assert.equal(resNonAdmin.statusCode, 403);
    assert.equal(resNonAdmin.body.code, 'FORBIDDEN');

    nextAdminClient = {
      from: () => createFakeQuery({ data: { role: 'ADMIN' }, error: null }),
    };
    const resAdmin = makeMockRes();
    await requireAdmin({ user: { id: ADMIN_ID }, accessToken: 'tok' }, resAdmin, () => {
      passed = true;
    });
    assert.equal(passed, true);

    const capRes = makeMockRes();
    adminController.getCapabilities({ user: { id: ADMIN_ID } }, capRes);
    assert.equal(capRes.statusCode, 200);
    assert.equal(capRes.body.role, 'ADMIN');
    assert.equal(capRes.body.accountStatusControlAvailable, true);
    assert.equal(capRes.body.translationManagementAvailable, true);
  }

  // 7. User management & permission guards
  {
    const insertedLogs = [];
    let updatedBan = null;
    nextAdminClient = {
      auth: {
        admin: {
          listUsers: async () => ({
            data: {
              users: [
                {
                  id: WORKER_ID,
                  email: 'worker@example.com',
                  banned_until: null,
                  last_sign_in_at: '2026-12-01T10:00:00Z',
                },
              ],
            },
            error: null,
          }),
          updateUserById: async (uid, payload) => {
            updatedBan = { uid, payload };
            return { data: { user: { id: uid, banned_until: '2126-01-01T00:00:00Z' } }, error: null };
          },
        },
      },
      from: (table) => {
        if (table === 'profiles') {
          return createFakeQuery({
            data: [{ id: WORKER_ID, full_name: 'Asha', country_code: 'IN' }],
            count: 1,
            error: null,
          });
        }
        if (table === 'user_roles') {
          return createFakeQuery({ data: [{ user_id: WORKER_ID, role: 'JOB_SEEKER' }], error: null });
        }
        if (table === 'audit_logs') {
          return {
            insert: (payload) => {
              insertedLogs.push(payload);
              return Promise.resolve({ error: null });
            },
          };
        }
        return createFakeQuery({ data: [], error: null });
      },
    };

    const listRes = makeMockRes();
    await adminController.listUsers({ query: { page: '1', pageSize: '20' }, user: { id: ADMIN_ID } }, listRes, (e) => { throw e; });
    assert.equal(listRes.statusCode, 200);
    assert.equal(listRes.body.data.users[0].email, 'worker@example.com');
    assert.equal(listRes.body.data.users[0].password, undefined);

    // Self suspension forbidden
    const selfRes = makeMockRes();
    await adminController.updateUserAccountStatus(
      { params: { id: ADMIN_ID }, body: { action: 'SUSPEND', reason: 'Self test' }, user: { id: ADMIN_ID } },
      selfRes,
      (e) => { throw e; }
    );
    assert.equal(selfRes.statusCode, 403);
    assert.equal(selfRes.body.code, 'SELF_MODERATION_FORBIDDEN');

    // Suspending another ADMIN forbidden
    const adminTargetClient = {
      from: () => createFakeQuery({ data: [{ role: 'ADMIN' }], error: null }),
    };
    const prevClient = nextAdminClient;
    nextAdminClient = adminTargetClient;
    const adminTargetRes = makeMockRes();
    await adminController.updateUserAccountStatus(
      { params: { id: RECRUITER_ID }, body: { action: 'SUSPEND', reason: 'Suspend admin' }, user: { id: ADMIN_ID } },
      adminTargetRes,
      (e) => { throw e; }
    );
    assert.equal(adminTargetRes.statusCode, 403);
    assert.equal(adminTargetRes.body.code, 'ADMIN_TARGET_FORBIDDEN');
    nextAdminClient = prevClient;

    // Suspending worker works & audits
    const suspRes = makeMockRes();
    await adminController.updateUserAccountStatus(
      { params: { id: WORKER_ID }, body: { action: 'SUSPEND', reason: 'Confirmed policy breach' }, user: { id: ADMIN_ID } },
      suspRes,
      (e) => { throw e; }
    );
    assert.equal(suspRes.statusCode, 200);
    assert.equal(updatedBan.uid, WORKER_ID);
    assert.equal(insertedLogs[0].action, 'ADMIN_USER_SUSPENDED');
  }

  // 8. Review route calls the single transaction, never falls back to separate writes.
  {
    const calls = [];
    let result = {data:null,error:{code:'42501',message:'Self verification forbidden'}};
    nextAdminClient = {
      async rpc(name,params) {
        assert.equal(name,'admin_review_verification');
        calls.push(params);
        assert.equal(params.p_actor_id,ADMIN_ID);
        assert.equal(params.p_record_id,RECORD_ID);
        return result;
      },
      from() { throw new Error('Nontransactional decision write attempted'); },
    };
    async function review(body) {
      const res=makeMockRes();
      await adminController.updateVerificationDecision(
        {params:{id:RECORD_ID},body,user:{id:ADMIN_ID}},res,(e)=>{throw e;});
      return res;
    }
    assert.equal((await review({verification_status:'REJECTED',notes:''})).statusCode,400);
    assert.equal((await review({verification_status:'PENDING'})).statusCode,400);
    assert.equal((await review({verification_status:'VERIFIED',expires_at:'bad'})).statusCode,400);
    assert.equal(calls.length,0);
    const self=await review({verification_status:'VERIFIED',notes:'Ok'});
    assert.equal(self.statusCode,403);
    assert.equal(self.body.code,'SELF_VERIFICATION_FORBIDDEN');
    result={data:{id:RECORD_ID,user_id:RECRUITER_ID,verification_type:'COMBINED_RECRUITER_VERIFICATION',verification_status:'VERIFIED'},error:null};
    const approved=await review({verification_status:'VERIFIED',notes:'Approved',actor_id:WORKER_ID});
    assert.equal(approved.statusCode,200);
    assert.equal(approved.body.data.verification_status,'VERIFIED');
    assert.equal(calls.at(-1).p_notes,'Approved');
    result={data:{id:RECORD_ID,user_id:WORKER_ID,verification_type:'WORKER_IDENTITY',verification_status:'VERIFIED'},error:null};
    assert.equal((await review({verification_status:'VERIFIED',notes:'Worker ID ok'})).statusCode,200);
    result={data:null,error:{code:'55000',message:'Application has already been reviewed'}};
    assert.equal((await review({verification_status:'REJECTED',notes:'Rejected'})).statusCode,409);
    result={data:null,error:{code:'PGRST202',message:'Missing function'}};
    assert.equal((await review({verification_status:'VERIFIED'})).statusCode,503);
  }

  // 9 & 10. Job moderation, reports, appeals & disputes
  {
    let capturedJobUpdate = null;
    nextAdminClient = {
      from: (table) => {
        if (table === 'jobs') {
          return {
            update(payload) {
              capturedJobUpdate = payload;
              return createFakeQuery({
                data: { id: JOB_ID, recruiter_id: RECRUITER_ID, title: 'Driver', status: 'PAUSED' },
                error: null,
              });
            },
          };
        }
        if (table === 'audit_logs' || table === 'notifications') {
          return { insert: () => Promise.resolve({ error: null }) };
        }
        if (table === 'employment_disputes') {
          return createFakeQuery({
            data: { reporter_id: WORKER_ID, reported_user_id: RECRUITER_ID, title: 'Pay delay' },
            error: null,
          });
        }
        return createFakeQuery({ data: { id: RECORD_ID, user_id: WORKER_ID }, error: null });
      },
    };

    const jobModRes = makeMockRes();
    await adminController.updateJobStatus(
      {
        params: { id: JOB_ID },
        body: { status: 'PAUSED', recruiter_id: ADMIN_ID, reason: 'Verify terms before re-publishing' },
        user: { id: ADMIN_ID },
      },
      jobModRes,
      (e) => { throw e; }
    );
    assert.equal(jobModRes.statusCode, 200);
    assert.equal(capturedJobUpdate.recruiter_id, undefined, 'Job update payload must never overwrite recruiter_id');

    const repFail = makeMockRes();
    await adminController.updateReportStatus(
      { params: { id: RECORD_ID }, body: { report_status: 'RESOLVED', notes: '' }, user: { id: ADMIN_ID } },
      repFail,
      (e) => { throw e; }
    );
    assert.equal(repFail.statusCode, 400);

    const appealFail = makeMockRes();
    await adminController.updateAppealDecision(
      { params: { id: RECORD_ID }, body: { status: 'REJECTED', admin_notes: '' }, user: { id: ADMIN_ID } },
      appealFail,
      (e) => { throw e; }
    );
    assert.equal(appealFail.statusCode, 400);

    // Dispute RPC failure -> 400
    nextUserClient = {
      rpc: async () => ({ data: null, error: { message: 'Only admins can resolve disputes' } }),
    };
    const dispErr = makeMockRes();
    await adminController.resolveDispute(
      {
        params: { id: RECORD_ID },
        body: { new_status: 'RESOLVED', resolution: 'Settled hours' },
        user: { id: ADMIN_ID },
        accessToken: 'tok',
      },
      dispErr,
      (e) => { throw e; }
    );
    assert.equal(dispErr.statusCode, 400);

    // Dispute RPC success
    nextUserClient = {
      rpc: async () => ({ data: RECORD_ID, error: null }),
    };
    const dispOk = makeMockRes();
    await adminController.resolveDispute(
      {
        params: { id: RECORD_ID },
        body: { new_status: 'RESOLVED', resolution: 'Settled hours' },
        user: { id: ADMIN_ID },
        accessToken: 'tok',
      },
      dispOk,
      (e) => { throw e; }
    );
    assert.equal(dispOk.statusCode, 200);
  }

  // 11 & Translations & Audit Log Secret Redaction
  {
    let existingCheck = 0;
    nextAdminClient = {
      from: (table) => {
        if (table === 'jobs') {
          return createFakeQuery({
            data: { id: JOB_ID, title: 'Cook', description: 'Cook daily', requirements: null, status: 'PUBLISHED' },
            error: null,
          });
        }
        if (table === 'job_translations') {
          existingCheck += 1;
          if (existingCheck === 1) {
            return createFakeQuery({ data: null, error: null });
          }
          return createFakeQuery({
            data: { id: RECORD_ID, job_id: JOB_ID, language_tag: 'te', translated_title: 'వంట మనిషి' },
            error: null,
          });
        }
        if (table === 'audit_logs') {
          return {
            select() { return this; },
            order() { return this; },
            range() {
              return Promise.resolve({
                data: [
                  {
                    id: RECORD_ID,
                    action: 'ADMIN_TEST',
                    entity_type: 'jobs',
                    metadata: {
                      reason: 'Checked',
                      access_token: 'secret-token-value',
                      nested: { service_role_key: 'super-secret' },
                      entries: [{ api_key: 'arr-secret', ok: true }],
                    },
                  },
                ],
                error: null,
              });
            },
            insert: () => Promise.resolve({ error: null }),
          };
        }
        return createFakeQuery({ data: [], error: null });
      },
    };

    const trRes = makeMockRes();
    await adminController.saveJobTranslation(
      {
        params: { jobId: JOB_ID },
        body: { language_tag: 'te', translated_title: 'వంట మనిషి' },
        user: { id: ADMIN_ID },
      },
      trRes,
      (e) => { throw e; }
    );
    assert.equal(trRes.statusCode, 200);
    assert.equal(trRes.body.operation, 'CREATED');

    const auditRes = makeMockRes();
    await adminController.listAuditLogs({ query: {}, user: { id: ADMIN_ID } }, auditRes, (e) => { throw e; });
    assert.equal(auditRes.statusCode, 200);
    assert.equal(auditRes.body.data[0].metadata.reason, 'Checked');
    assert.equal(auditRes.body.data[0].metadata.access_token, '[REDACTED]');
    assert.equal(auditRes.body.data[0].metadata.nested.service_role_key, '[REDACTED]');
    assert.equal(auditRes.body.data[0].metadata.entries[0].api_key, '[REDACTED]');
    assert.equal(auditRes.body.data[0].metadata.entries[0].ok, true);
  }

  // 12. Analytics query & error handling + 503 when service key unconfigured
  {
    nextAdminClient = {
      from: (table) => {
        if (table === 'profiles') {
          return createFakeQuery({ data: [{ id: WORKER_ID, created_at: '2026-12-10T00:00:00Z' }], error: null });
        }
        if (table === 'user_roles') {
          return createFakeQuery({ data: [{ user_id: WORKER_ID, role: 'JOB_SEEKER' }], error: null });
        }
        return createFakeQuery({ data: [], error: null });
      },
    };
    const analyticsOk = makeMockRes();
    await adminController.getAnalytics(
      { query: { preset: '30d' }, user: { id: ADMIN_ID } },
      analyticsOk,
      (e) => { throw e; }
    );
    assert.equal(analyticsOk.statusCode, 200);
    assert.equal(analyticsOk.body.data.users.totalRegistered, 1);
    assert.equal(analyticsOk.body.data.profilesDatedRows.length, 1);

    // DB error propagates cleanly instead of returning fake metrics
    nextAdminClient = {
      from: () => createFakeQuery({ data: null, error: new Error('DB read error') }),
    };
    let caught = null;
    await adminController.getAnalytics(
      { query: { preset: '30d' }, user: { id: ADMIN_ID } },
      makeMockRes(),
      (err) => { caught = err; }
    );
    assert.equal(caught?.message, 'DB read error');

    serviceEnabled = false;
    const res503 = makeMockRes();
    await adminController.getAnalytics({ query: {}, user: { id: ADMIN_ID } }, res503, () => {});
    assert.equal(res503.statusCode, 503);
    assert.equal(res503.body.code, 'SERVICE_ROLE_NOT_CONFIGURED');
  }

  // 13. Admin verification document preview generates 60s signed URL and audits access
  {
    serviceEnabled = true;
    const docAudits = [];
    const docPath = `${WORKER_ID}/${RECORD_ID}/license.pdf`;
    nextAdminClient = {
      from: (table) => {
        if (table === 'verification_records') {
          return createFakeQuery({
            data: {
              id: RECORD_ID,
              user_id: WORKER_ID,
              verification_status: 'PENDING',
              document_path: docPath,
              document_name: 'license.pdf',
            },
            error: null,
          });
        }
        if (table === 'audit_logs') {
          return {
            insert: (row) => {
              docAudits.push(row);
              return Promise.resolve({ error: null });
            },
          };
        }
        return createFakeQuery({ data: null, error: null });
      },
      storage: {
        from(bucket) {
          assert.equal(bucket, 'verification-documents');
          return {
            createSignedUrl: async (pathArg, ttl) => ({
              data: { signedUrl: `https://signed.example/${pathArg}?token=abc&ttl=${ttl}` },
              error: null,
            }),
          };
        },
      },
    };

    const docRes = makeMockRes();
    await adminController.getVerificationDocumentUrl(
      { params: { id: RECORD_ID }, user: { id: ADMIN_ID } },
      docRes,
      (e) => { throw e; }
    );
    assert.equal(docRes.statusCode, 200);
    assert.equal(docRes.body.data.expiresIn, 60);
    assert.equal(docRes.body.data.documentName, 'license.pdf');
    assert.match(docRes.body.data.signedUrl, /ttl=60$/);
  }

  // 14. Admin notification reconciliation and support-ticket resolution
  {
    serviceEnabled = true;
    const rpcCalls = [];
    const ticketAudits = [];
    let updatedTicketPayload = null;
    nextAdminClient = {
      rpc: async (fnName, params) => {
        rpcCalls.push({ fnName, params });
        return {
          data: {
            processed_jobs: 2,
            total_notified: 5,
            failed_retries: 0,
          },
          error: null,
        };
      },
      from: (table) => {
        if (table === 'support_requests') {
          return {
            select() {
              return this;
            },
            order() {
              return this;
            },
            limit: async () => ({
              data: [
                {
                  id: RECORD_ID,
                  user_id: WORKER_ID,
                  status: 'OPEN',
                  subject: 'Need help',
                },
              ],
              error: null,
            }),
            update(payload) {
              updatedTicketPayload = payload;
              return {
                eq() {
                  return {
                    select() {
                      return {
                        maybeSingle: async () => ({
                          data: { id: RECORD_ID, user_id: WORKER_ID, subject: 'Need help', ...payload },
                          error: null,
                        }),
                      };
                    },
                  };
                },
              };
            },
          };
        }
        if (table === 'audit_logs') {
          return {
            insert: (row) => {
              ticketAudits.push(row);
              return Promise.resolve({ error: null });
            },
          };
        }
        return createFakeQuery({ data: null, error: null });
      },
    };

    const recRes = makeMockRes();
    await adminController.reconcileFailedJobNotifications(
      { body: { limit: 15 }, user: { id: ADMIN_ID } },
      recRes,
      (e) => { throw e; }
    );
    assert.equal(recRes.statusCode, 200);
    assert.equal(rpcCalls[0].fnName, 'reconcile_failed_job_notifications');
    assert.equal(rpcCalls[0].params.p_limit, 15);
    assert.equal(recRes.body.data.processed_jobs, 2);
    assert.equal(recRes.body.data.total_notified, 5);

    const listSupportRes = makeMockRes();
    await adminController.listSupportRequests(
      { user: { id: ADMIN_ID } },
      listSupportRes,
      (e) => { throw e; }
    );
    assert.equal(listSupportRes.statusCode, 200);
    assert.equal(listSupportRes.body.data.length, 1);

    const badStatusRes = makeMockRes();
    await adminController.updateSupportRequestStatus(
      { params: { id: RECORD_ID }, body: { status: 'BOGUS' }, user: { id: ADMIN_ID } },
      badStatusRes,
      (e) => { throw e; }
    );
    assert.equal(badStatusRes.statusCode, 400);

    const patchSupportRes = makeMockRes();
    await adminController.updateSupportRequestStatus(
      {
        params: { id: RECORD_ID },
        body: { status: 'RESOLVED', admin_notes: 'Guided user to signed upload' },
        user: { id: ADMIN_ID },
      },
      patchSupportRes,
      (e) => { throw e; }
    );
    assert.equal(patchSupportRes.statusCode, 200);
    assert.equal(updatedTicketPayload.status, 'RESOLVED');
    assert.equal(updatedTicketPayload.resolved_by, ADMIN_ID);
    assert.ok(ticketAudits.some((a) => a.action === 'ADMIN_SUPPORT_REQUEST_UPDATED'));
  }
});
