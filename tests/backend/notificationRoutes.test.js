const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const app = require('./helpers/offlineApp');
const {
  getNotificationDeliveryCapabilities,
  isNotificationEnabledByPreferenceRow,
  planExternalDelivery,
} = require('../../backend/src/modules/notifications/notificationService');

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

test('Notification API endpoints reject missing/invalid authentication with 401', async () => {
  await withServer(async (baseUrl) => {
    for (const spec of [
      { method: 'GET', path: '/api/notifications/capabilities' },
      { method: 'POST', path: '/api/notifications/push/device' },
      { method: 'DELETE', path: '/api/notifications/push/device' },
      {
        method: 'POST',
        path: '/api/notifications/jobs/11111111-1111-4111-8111-111111111111/dispatch',
      },
    ]) {
      const res = await fetch(`${baseUrl}${spec.path}`, {
        method: spec.method,
        headers: { Authorization: 'Bearer invalid.jwt' },
      });
      assert.equal(res.status, 401);
    }
  });
});

test('isNotificationEnabledByPreferenceRow and planExternalDelivery respect category toggles, frequency=OFF, and missing provider creds', () => {
  assert.equal(isNotificationEnabledByPreferenceRow(null, 'NEW_MATCHING_JOB'), true);
  assert.equal(
    isNotificationEnabledByPreferenceRow({ frequency: 'OFF', matching_jobs_enabled: true }, 'NEW_MATCHING_JOB'),
    false
  );
  assert.equal(
    isNotificationEnabledByPreferenceRow({ frequency: 'INSTANT', matching_jobs_enabled: false }, 'NEW_MATCHING_JOB'),
    false
  );
  assert.equal(
    isNotificationEnabledByPreferenceRow({ frequency: 'INSTANT', interview_updates_enabled: false }, 'INTERVIEW_SCHEDULED'),
    false
  );
  assert.equal(
    isNotificationEnabledByPreferenceRow({ frequency: 'INSTANT', hiring_updates_enabled: false }, 'HIRING_OFFER_RECEIVED'),
    false
  );
  assert.equal(
    isNotificationEnabledByPreferenceRow({ frequency: 'INSTANT', trust_safety_enabled: false }, 'DISPUTE_RESOLVED'),
    false
  );

  const plan = planExternalDelivery({
    userId: 'u1',
    notificationType: 'NEW_MATCHING_JOB',
    preferences: { frequency: 'INSTANT', email_enabled: true, email_opt_in:true, push_enabled: false },
  });
  assert.equal(plan.email.sent, false);
  assert.equal(plan.email.reason, 'PROVIDER_NOT_CONFIGURED');
  assert.equal(plan.push.consented, false);
  assert.equal(plan.push.reason, 'USER_OPTED_OUT');

  const caps = getNotificationDeliveryCapabilities();
  assert.equal(caps.inAppRealtime.configured, true);
  assert.equal(typeof caps.email.configured, 'boolean');
  assert.equal(typeof caps.push.configured, 'boolean');
});

test('createServerNotification respects notification_preferences and handles DB errors cleanly', async (t) => {
  const supaPath = path.resolve(__dirname, '../../backend/src/config/supabase.js');
  const notifSvcPath = path.resolve(__dirname, '../../backend/src/modules/notifications/notificationService.js');
  const ctrlPath = path.resolve(__dirname, '../../backend/src/modules/notifications/notificationController.js');

  const origSupa = require.cache[supaPath];
  const origSvc = require.cache[notifSvcPath];
  const origCtrl = require.cache[ctrlPath];

  let nextAdminClient = null;
  let nextUserClient = null;

  require.cache[supaPath] = {
    id: supaPath,
    filename: supaPath,
    loaded: true,
    exports: {
      getSupabaseAdminClient: () => nextAdminClient,
      createSupabaseUserClient: () => nextUserClient,
    },
  };
  delete require.cache[notifSvcPath];
  delete require.cache[ctrlPath];

  const notifService = require('../../backend/src/modules/notifications/notificationService');
  const notifController = require('../../backend/src/modules/notifications/notificationController');

  t.after(() => {
    if (origSupa) require.cache[supaPath] = origSupa;
    else delete require.cache[supaPath];
    if (origSvc) require.cache[notifSvcPath] = origSvc;
    else delete require.cache[notifSvcPath];
    if (origCtrl) require.cache[ctrlPath] = origCtrl;
    else delete require.cache[ctrlPath];
  });

  // Disabled category suppresses insert without throwing
  let insertedRows = [];
  nextAdminClient = {
    from(table) {
      if (table === 'notification_preferences') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { frequency: 'INSTANT', message_alerts_enabled: false },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        insert: async (row) => {
          insertedRows.push(row);
          return { error: null };
        },
      };
    },
  };

  const skipped = await notifService.createServerNotification({
    userId: '11111111-1111-4111-8111-111111111111',
    notificationType: 'NEW_MESSAGE',
    title: 'New message',
    message: 'You received a message.',
  });
  assert.equal(skipped.created, false);
  assert.equal(skipped.skippedByPreference, true);
  assert.equal(insertedRows.length, 0);

  // DB insert error returns { created: false } gracefully
  nextAdminClient = {
    from(table) {
      if (table === 'notification_preferences') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        };
      }
      return {
        insert: () => ({ select: () => ({ maybeSingle: async () => ({ error: { message: 'db down' } }) }) }),
      };
    },
  };
  const failed = await notifService.createServerNotification({
    userId: '11111111-1111-4111-8111-111111111111',
    notificationType: 'NEW_MATCHING_JOB',
    title: 'New job',
    message: 'Matching role',
  });
  assert.equal(failed.created, false);

  // A zero-row result (preference/active-account trigger suppression) is not success.
  let resultRow = null;
  nextAdminClient = {
    from(table) {
      if (table === 'notification_preferences') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({data:null,error:null}) }) }) };
      }
      return { insert: () => ({ select: () => ({ maybeSingle: async () => ({data:resultRow,error:null}) }) }) };
    },
  };
  const payload={userId:'11111111-1111-4111-8111-111111111111',notificationType:'NEW_MESSAGE',title:'Message',message:'New message'};
  assert.deepEqual(await notifService.createServerNotification(payload),{created:false,reason:'SUPPRESSED_BY_DATABASE'});
  resultRow={id:'22222222-2222-4222-8222-222222222222'};
  const inserted=await notifService.createServerNotification(payload);
  assert.equal(inserted.created,true);
  assert.equal(inserted.notificationId,resultRow.id);
  nextAdminClient={ from(table) {
    assert.equal(table,'notification_preferences');
    return {select:()=>({eq:()=>({maybeSingle:async()=>({error:{message:'unavailable'}})})})};
  }};
  assert.deepEqual(await notifService.createServerNotification(payload),{created:false,reason:'PREFERENCE_LOOKUP_FAILED'});

  // Controller dispatch validates UUID (400), forbids non-owner (403), and returns count (200)
  const badUuid = makeMockRes();
  await notifController.dispatchJobNotifications(
    { params: { jobId: 'bad-id' }, accessToken: 'tok' },
    badUuid,
    (e) => { throw e; }
  );
  assert.equal(badUuid.statusCode, 400);

  nextUserClient = {
    async rpc() {
      return { data: null, error: { code: '42501', message: 'Only the owning recruiter' } };
    },
  };
  const forbidden = makeMockRes();
  await notifController.dispatchJobNotifications(
    { params: { jobId: '11111111-1111-4111-8111-111111111111' }, accessToken: 'tok' },
    forbidden,
    (e) => { throw e; }
  );
  assert.equal(forbidden.statusCode, 403);

  nextUserClient = {
    async rpc() {
      return { data: 3, error: null };
    },
  };
  const okRes = makeMockRes();
  await notifController.dispatchJobNotifications(
    { params: { jobId: '11111111-1111-4111-8111-111111111111' }, accessToken: 'tok' },
    okRes,
    (e) => { throw e; }
  );
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.data.notifiedCount, 3);
});
