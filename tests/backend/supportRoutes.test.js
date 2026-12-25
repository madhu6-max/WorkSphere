const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const app = require('./helpers/offlineApp');

function makeMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name] = value;
      return this;
    },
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

test('Support API endpoints reject missing and invalid auth tokens with 401', async () => {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const addr = server.address();
  try {
    const getRes = await fetch(`http://127.0.0.1:${addr.port}/api/support/me`);
    assert.equal(getRes.status, 401);

    const postRes = await fetch(`http://127.0.0.1:${addr.port}/api/support`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid.jwt.token',
      },
      body: JSON.stringify({
        contact_name: 'Worker User',
        reply_email: 'worker@example.com',
        topic: 'getting-started',
        subject: 'Help with login',
        message: 'This is a detailed support message exceeding twenty characters.',
      }),
    });
    assert.equal(postRes.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('supportController validates fields, uses server req.user.id, reports emailRelayConfigured honestly, and rate-limits bursts', async (t) => {
  const supaPath = path.resolve(__dirname, '../../backend/src/config/supabase.js');
  const envPath = path.resolve(__dirname, '../../backend/src/config/env.js');
  const auditPath = path.resolve(__dirname, '../../backend/src/shared/auditService.js');
  const ctrlPath = path.resolve(__dirname, '../../backend/src/modules/support/supportController.js');

  const origSupa = require.cache[supaPath];
  const origEnv = require.cache[envPath];
  const origAudit = require.cache[auditPath];
  const origCtrl = require.cache[ctrlPath];

  const insertedRows = [];
  const auditEvents = [];
  let simulateMissingTable = false;

  require.cache[envPath] = {
    id: envPath,
    filename: envPath,
    loaded: true,
    exports: {
      hasEmailProviderConfig: () => false,
    },
  };

  require.cache[auditPath] = {
    id: auditPath,
    filename: auditPath,
    loaded: true,
    exports: {
      recordAuditLog: async (evt) => {
        auditEvents.push(evt);
      },
    },
  };

  require.cache[supaPath] = {
    id: supaPath,
    filename: supaPath,
    loaded: true,
    exports: {
      createSupabaseUserClient: () => ({
        from(table) {
          assert.equal(table, 'support_requests');
          const chain = {
            select() {
              return chain;
            },
            eq() {
              return chain;
            },
            order: async () => {
              if (simulateMissingTable) {
                return { data: null, error: { code: '42P01', message: 'relation "public.support_requests" does not exist' } };
              }
              return { data: insertedRows, error: null };
            },
            insert(payload) {
              return {
                select() {
                  return {
                    single: async () => {
                      if (simulateMissingTable) {
                        return { data: null, error: { code: '42P01', message: 'relation "public.support_requests" does not exist' } };
                      }
                      const row = {
                        id: `ticket-${insertedRows.length + 1}`,
                        created_at: '2026-12-16T00:00:00Z',
                        updated_at: '2026-12-16T00:00:00Z',
                        resolved_at: null,
                        ...payload,
                      };
                      insertedRows.push(row);
                      return { data: row, error: null };
                    },
                  };
                },
              };
            },
          };
          return chain;
        },
      }),
    },
  };

  delete require.cache[ctrlPath];
  const supportController = require('../../backend/src/modules/support/supportController');

  t.after(() => {
    delete require.cache[ctrlPath];
    if (origSupa) require.cache[supaPath] = origSupa;
    else delete require.cache[supaPath];
    if (origEnv) require.cache[envPath] = origEnv;
    else delete require.cache[envPath];
    if (origAudit) require.cache[auditPath] = origAudit;
    else delete require.cache[auditPath];
    if (origCtrl) require.cache[ctrlPath] = origCtrl;
  });

  const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const SPOOFED_USER = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

  // 1. Validation rejects short/invalid payload with 400
  const badRes = makeMockRes();
  await supportController.submitSupportRequest(
    {
      accessToken: 'tok',
      user: { id: USER_A },
      body: {
        contact_name: 'A',
        reply_email: 'not-an-email',
        topic: '',
        subject: 'Hi',
        message: 'Too short',
      },
    },
    badRes,
    (err) => {
      throw err;
    }
  );
  assert.equal(badRes.statusCode, 400);
  assert.equal(badRes.body.code, 'INVALID_NAME');

  // 2. Valid create binds req.user.id (ignores spoofed user_id) and exposes emailRelayConfigured: false
  const okRes = makeMockRes();
  await supportController.submitSupportRequest(
    {
      accessToken: 'tok',
      user: { id: USER_A },
      body: {
        user_id: SPOOFED_USER,
        status: 'RESOLVED',
        contact_name: 'Madhu Worker',
        reply_email: 'madhu@example.com',
        topic: 'getting-started',
        subject: 'Issue uploading resume',
        message: 'I received a permission error while uploading a PDF resume.',
      },
    },
    okRes,
    (err) => {
      throw err;
    }
  );
  assert.equal(okRes.statusCode, 201);
  assert.equal(okRes.body.data.user_id, USER_A);
  assert.equal(okRes.body.data.status, 'OPEN');
  assert.equal(okRes.body.emailRelayConfigured, false);
  assert.equal(auditEvents.length, 1);
  assert.equal(auditEvents[0].action, 'USER_SUPPORT_REQUEST_SUBMITTED');

  // 3. List my requests succeeds
  const listRes = makeMockRes();
  await supportController.listMySupportRequests(
    { accessToken: 'tok', user: { id: USER_A } },
    listRes,
    (err) => {
      throw err;
    }
  );
  assert.equal(listRes.statusCode, 200);
  assert.equal(listRes.body.persistenceConfigured, true);
  assert.equal(listRes.body.data.length, 1);

  // 4. Missing migration table handled gracefully without 500 crash
  simulateMissingTable = true;
  const missingListRes = makeMockRes();
  await supportController.listMySupportRequests(
    { accessToken: 'tok', user: { id: USER_A } },
    missingListRes,
    (err) => {
      throw err;
    }
  );
  assert.equal(missingListRes.statusCode, 200);
  assert.equal(missingListRes.body.persistenceConfigured, false);
  simulateMissingTable = false;

  // 5. POST / route mounts 10/min rateLimitMiddleware that triggers 429 on burst
  const supportRouter = require('../../backend/src/modules/support/supportRoutes');
  const postLayer = supportRouter.stack.find(
    (layer) => layer.route?.path === '/' && layer.route?.methods?.post
  );
  assert.ok(postLayer, 'POST / support route must exist');
  const rateLimitLayer = postLayer.route.stack.find(
    (s) => s.handle?.name === 'rateLimitMiddleware'
  );
  assert.ok(rateLimitLayer, 'POST / support route must mount rateLimitMiddleware');

  const USER_BURST = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  for (let i = 0; i < 10; i += 1) {
    const r = makeMockRes();
    let passed = false;
    rateLimitLayer.handle(
      { user: { id: USER_BURST }, ip: '127.0.0.1' },
      r,
      () => {
        passed = true;
      }
    );
    assert.equal(passed, true, `Request ${i + 1} should pass rate limiter`);
  }
  const limitedRes = makeMockRes();
  let passed11 = false;
  rateLimitLayer.handle(
    { user: { id: USER_BURST }, ip: '127.0.0.1' },
    limitedRes,
    () => {
      passed11 = true;
    }
  );
  assert.equal(passed11, false);
  assert.equal(limitedRes.statusCode, 429);
  assert.equal(limitedRes.body.code, 'RATE_LIMIT_EXCEEDED');
});
