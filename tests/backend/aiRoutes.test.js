const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

// Clear cached env/supabase modules and ensure test isolation before requiring app
const envPath = require.resolve('../../backend/src/config/env');
const supabaseCfgPath = require.resolve('../../backend/src/config/supabase');

delete require.cache[envPath];
delete require.cache[supabaseCfgPath];

// Explicitly ensure no live Gemini API key leaks from host environment into unit tests
process.env.GEMINI_API_KEY = '';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
process.env.SUPABASE_PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY || 'test-publishable-key';

const {
  sanitizeAllowListedFields,
  sanitizeLanguageTag,
  sanitizeStringArray,
} = require('../../backend/src/shared/validators');
const { createRateLimiter } = require('../../backend/src/middleware/rateLimit');

// Stub supabase config BEFORE requiring auth/routes/app so tests never hit external Supabase network
require.cache[supabaseCfgPath] = {
  id: supabaseCfgPath,
  filename: supabaseCfgPath,
  loaded: true,
  exports: {
    getSupabaseAnonClient() {
      return {
        auth: {
          async getUser(token) {
            if (token === 'valid-worker-token') {
              return {
                data: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'worker@example.com' } },
                error: null,
              };
            }
            if (token === 'suspended-worker-token') {
              return {
                data: {
                  user: {
                    id: '22222222-2222-4222-8222-222222222222',
                    email: 'suspended@example.com',
                    banned_until: new Date(Date.now() + 3600_000).toISOString(),
                  },
                },
                error: null,
              };
            }
            return { data: { user: null }, error: { message: 'Invalid JWT' } };
          },
        },
      };
    },
    createSupabaseUserClient() {
      return null;
    },
    getSupabaseAdminClient() {
      return null;
    },
  },
};

const app = require('../../backend/src/server');

async function withServer(fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('validators sanitize languages, string arrays, and allow-listed objects safely', () => {
  assert.equal(sanitizeLanguageTag('te-IN'), 'te');
  assert.equal(sanitizeLanguageTag('ML'), 'ml');
  assert.equal(sanitizeLanguageTag('xx'), 'en');
  assert.equal(sanitizeLanguageTag(null), 'en');

  assert.deepEqual(
    sanitizeStringArray(['  React\n ', 123, '', 'Driving'], { maxItems: 2, maxItemLength: 10 }),
    ['React', 'Driving']
  );

  const sanitized = sanitizeAllowListedFields(
    { title: '  Electrician ', secretToken: 'leak', vacancies: 3 },
    ['title', 'vacancies'],
    50
  );
  assert.deepEqual(sanitized, { title: 'Electrician', vacancies: 3 });
  assert.equal('secretToken' in sanitized, false);
});

test('rate limiter enforces maxRequests per user/IP and emits 429', () => {
  const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2, bucket: 'unit-test' });
  const req = { ip: '127.0.0.1', user: { id: 'u1' } };

  const makeRes = () => {
    const headers = {};
    return {
      headers,
      statusCode: 200,
      body: null,
      setHeader(k, v) {
        headers[k] = v;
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
  };

  let nextCalls = 0;
  limiter(req, makeRes(), () => { nextCalls += 1; });
  limiter(req, makeRes(), () => { nextCalls += 1; });
  const blockedRes = makeRes();
  limiter(req, blockedRes, () => { nextCalls += 1; });

  assert.equal(nextCalls, 2);
  assert.equal(blockedRes.statusCode, 429);
  assert.equal(blockedRes.body?.code, 'RATE_LIMIT_EXCEEDED');
});

test('GET /api/health succeeds and CORS denies disallowed origin', async () => {
  await withServer(async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.success, true);

    const corsRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://malicious.example.com' },
    });
    assert.equal(corsRes.status, 403);
  });
});

test('AI endpoints reject missing and invalid Bearer tokens with 401', async () => {
  await withServer(async (baseUrl) => {
    const endpoints = [
      { method: 'GET', path: '/api/ai/status' },
      { method: 'POST', path: '/api/ai/contact-turn' },
      { method: 'POST', path: '/api/ai/job-draft' },
      { method: 'POST', path: '/api/ai/search-intent' },
      { method: 'POST', path: '/api/ai/career-guidance' },
      { method: 'POST', path: '/api/ai/application-guidance' },
    ];

    for (const ep of endpoints) {
      const noAuth = await fetch(`${baseUrl}${ep.path}`, { method: ep.method });
      assert.equal(noAuth.status, 401, `${ep.path} missing token should return 401`);

      const badAuth = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: { Authorization: 'Bearer invalid-token' },
      });
      assert.equal(badAuth.status, 401, `${ep.path} invalid token should return 401`);
    }
  });
});

test('AI endpoints validate inputs (400) and return honest 503 when GEMINI_API_KEY is unconfigured', async () => {
  const authHeaders = {
    Authorization: 'Bearer valid-worker-token',
    'Content-Type': 'application/json',
  };

  await withServer(async (baseUrl) => {
    const statusRes = await fetch(`${baseUrl}/api/ai/status`, {
      headers: { Authorization: 'Bearer valid-worker-token' },
    });
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.available, false);
    assert.equal(statusJson.provider, null);

    const noContactConsent = await fetch(`${baseUrl}/api/ai/contact-turn`, {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({jobId:'11111111-1111-4111-8111-111111111111',question:'What is the pay?',consent:false}),
    });
    assert.equal(noContactConsent.status, 400);
    const dbUnavailable = await fetch(`${baseUrl}/api/ai/contact-turn`, {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({jobId:'11111111-1111-4111-8111-111111111111',question:'What is the pay?',consent:true}),
    });
    assert.equal(dbUnavailable.status, 503);

    // Invalid inputs -> 400
    const badDraft = await fetch(`${baseUrl}/api/ai/job-draft`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ notes: 'a', language: 'te' }),
    });
    assert.equal(badDraft.status, 400);

    const badSearch = await fetch(`${baseUrl}/api/ai/search-intent`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ prompt: 'a' }),
    });
    assert.equal(badSearch.status, 400);

    const badCareer = await fetch(`${baseUrl}/api/ai/career-guidance`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ question: 'hi' }),
    });
    assert.equal(badCareer.status, 400);

    const badApp = await fetch(`${baseUrl}/api/ai/application-guidance`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ jobSummary: { title: '' } }),
    });
    assert.equal(badApp.status, 400);

    // Valid inputs with unconfigured GEMINI_API_KEY -> 503 AI_PROVIDER_UNAVAILABLE (never fabricated)
    const validDraft = await fetch(`${baseUrl}/api/ai/job-draft`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ notes: 'Need electrician for home wiring', language: 'te' }),
    });
    assert.equal(validDraft.status, 503);
    assert.equal((await validDraft.json()).code, 'AI_PROVIDER_UNAVAILABLE');

    const validSearch = await fetch(`${baseUrl}/api/ai/search-intent`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ prompt: 'part time driver near me', language: 'hi' }),
    });
    assert.equal(validSearch.status, 503);

    const validCareer = await fetch(`${baseUrl}/api/ai/career-guidance`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ question: 'Which skills am I missing?', language: 'ta' }),
    });
    assert.equal(validCareer.status, 503);

    const validApp = await fetch(`${baseUrl}/api/ai/application-guidance`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        jobSummary: { title: 'Residential Electrician', resumeRequirement: 'OPTIONAL' },
        workerSummary: { skills: ['Electrical Wiring & Repair'] },
        focusMode: 'COVER_LETTER',
        language: 'ml',
      }),
    });
    assert.equal(validApp.status, 503);
  });
});

test('CORS allows PUT preflight, malformed JSON returns 400 INVALID_JSON, and suspended JWT returns 403', async () => {
  await withServer(async (baseUrl) => {
    const preflight = await fetch(`${baseUrl}/api/admin/translations/job-1`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'PUT',
      },
    });
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get('access-control-allow-methods') || '', /\bPUT\b/);

    const badJson = await fetch(`${baseUrl}/api/ai/job-draft`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-worker-token',
        'Content-Type': 'application/json',
      },
      body: '{"notes":',
    });
    assert.equal(badJson.status, 400);
    assert.equal((await badJson.json()).code, 'INVALID_JSON');

    const suspendedRes = await fetch(`${baseUrl}/api/ai/status`, {
      headers: { Authorization: 'Bearer suspended-worker-token' },
    });
    assert.equal(suspendedRes.status, 403);
    assert.equal((await suspendedRes.json()).code, 'ACCOUNT_SUSPENDED');
  });
});
