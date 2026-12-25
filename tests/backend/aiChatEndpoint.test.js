const test = require('node:test');
const assert = require('node:assert/strict');
function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

const aiController = require('../../backend/src/modules/ai/aiController');
const aiProvider = require('../../backend/src/modules/ai/aiProviderService');
const app = require('../../backend/src/server');

test('POST /api/ai/chat rejects unauthenticated requests with 401', async () => {
  const server = app.listen(0);
  try {
    const port = server.address().port;
    const res = await fetch(`http://127.0.0.1:${port}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hello' }),
    });
    assert.equal(res.status, 401);
  } finally {
    server.close();
  }
});

test('chatWithAgent validates empty input and returns honest 503 when Gemini is unconfigured', async () => {
  const badRes = createMockRes();
  await aiController.chatWithAgent(
    { body: { message: '   ' }, user: { id: 'u1' } },
    badRes,
    (e) => { throw e; }
  );
  assert.equal(badRes.statusCode, 400);

  const origKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const res = createMockRes();
    await aiController.chatWithAgent(
      { body: { message: 'Explain this field in Telugu', uiLanguage: 'en', responseLanguage: 'te' }, user: { id: 'u1' } },
      res,
      (e) => { throw e; }
    );
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.code, 'AI_PROVIDER_UNAVAILABLE');
  } finally {
    if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
  }
});

test('chatWithAgent filters blocked form fields, unsafe external routes, and supports LIVE_AI responses', async () => {
  const origFn = aiProvider.generateStructuredAi;
  const modPath = require.resolve('../../backend/src/modules/ai/aiProviderService');
  const ctrlPath = require.resolve('../../backend/src/modules/ai/aiController');

  const fakeResult = {
    reply: 'ఇక్కడ మీ అనుభవ స్థాయిని ఎంచుకోండి.',
    responseLanguage: 'te',
    formSuggestions: [
      { field: 'experienceBand', label: 'Experience level', value: 'FRESHER', reason: 'User stated fresher' },
      { field: 'password', label: 'Password', value: 'secret123', reason: 'Should be blocked' },
      { field: 'unknownField', label: 'Hack', value: 'evil', reason: 'Should be blocked' },
    ],
    suggestedActions: [
      { type: 'NAVIGATE', label: 'Profile', target: '/profile', requiresConfirmation: false },
      { type: 'NAVIGATE', label: 'Evil', target: 'https://evil.example/steal', requiresConfirmation: false },
    ],
    followUpQuestion: 'What is your highest education?',
    honestUncertainty: false,
  };

  require.cache[modPath].exports.generateStructuredAi = async () => fakeResult;
  delete require.cache[ctrlPath];
  const freshCtrl = require(ctrlPath);

  try {
    const res = createMockRes();
    await freshCtrl.chatWithAgent(
      {
        user: { id: 'u1' },
        body: {
          message: 'I am a fresher. Explain this field in Telugu.',
          uiLanguage: 'en',
          responseLanguage: 'te',
          history: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello!' }],
          pageContext: {
            route: '/onboarding',
            step: 3,
            stepLabel: 'Background',
            fields: [
              { key: 'experienceBand', label: 'Experience level', type: 'select' },
              { key: 'password', label: 'Password', type: 'password' },
            ],
            currentValues: { experienceBand: 'FRESHER' },
          },
        },
      },
      res,
      (e) => { throw e; }
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.source, 'LIVE_AI');
    assert.equal(res.body.responseLanguage, 'te');
    assert.equal(res.body.formSuggestions.length, 1);
    assert.equal(res.body.formSuggestions[0].field, 'experienceBand');
    assert.equal(res.body.suggestedActions.length, 1);
    assert.equal(res.body.suggestedActions[0].target, '/profile');
  } finally {
    require.cache[modPath].exports.generateStructuredAi = origFn;
    delete require.cache[ctrlPath];
  }
});
