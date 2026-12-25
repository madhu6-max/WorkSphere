const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../../backend/src/server');
const aiProvider = require('../../backend/src/modules/ai/aiProviderService');
const aiController = require('../../backend/src/modules/ai/aiController');

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

test('POST /api/ai/tts and POST /api/ai/stt enforce authentication (401)', async () => {
  const server = app.listen(0);
  try {
    const port = server.address().port;
    const ttsRes = await fetch(`http://127.0.0.1:${port}/api/ai/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'hello', language: 'te' }),
    });
    assert.equal(ttsRes.status, 401);

    const sttRes = await fetch(`http://127.0.0.1:${port}/api/ai/stt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64: 'AAAA', mimeType: 'audio/webm', language: 'hi' }),
    });
    assert.equal(sttRes.status, 401);
  } finally {
    server.close();
  }
});

test('pcm16ToWavBase64 wraps raw PCM with valid RIFF/WAVE header', () => {
  const rawPcm = Buffer.alloc(4800, 0).toString('base64');
  const wavB64 = aiProvider.pcm16ToWavBase64(rawPcm, 24000, 1);
  const wavBuf = Buffer.from(wavB64, 'base64');
  assert.equal(wavBuf.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wavBuf.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(wavBuf.length, 44 + 4800);
});

test('synthesizeSpeech and transcribeSpeech validate inputs and honor 503 when unconfigured', async () => {
  const badTts = createMockRes();
  await aiController.synthesizeSpeech({ body: { text: '' } }, badTts, (e) => { throw e; });
  assert.equal(badTts.statusCode, 400);

  const badMime = createMockRes();
  await aiController.transcribeSpeech(
    { body: { audioBase64: 'AAAA', mimeType: 'text/html' } },
    badMime,
    (e) => { throw e; }
  );
  assert.equal(badMime.statusCode, 400);
  assert.equal(badMime.body.code, 'INVALID_AUDIO_TYPE');

  const tooLarge = createMockRes();
  await aiController.transcribeSpeech(
    { body: { audioBase64: 'A'.repeat(2_200_000), mimeType: 'audio/webm' } },
    tooLarge,
    (e) => { throw e; }
  );
  assert.equal(tooLarge.statusCode, 413);

  const origKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const unconfTts = createMockRes();
    await aiController.synthesizeSpeech(
      { body: { text: 'నమస్కారం', language: 'te' } },
      unconfTts,
      (e) => { throw e; }
    );
    assert.equal(unconfTts.statusCode, 503);
    assert.equal(unconfTts.body.code, 'AI_PROVIDER_UNAVAILABLE');
  } finally {
    if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
  }
});

test('synthesizeSpeech and transcribeSpeech support all six languages with mocked provider', async () => {
  const modPath = require.resolve('../../backend/src/modules/ai/aiProviderService');
  const ctrlPath = require.resolve('../../backend/src/modules/ai/aiController');
  const origTts = aiProvider.generateSpeechAudio;
  const origStt = aiProvider.transcribeSpeechAudio;

  require.cache[modPath].exports.generateSpeechAudio = async ({ text }) => ({
    audioBase64: Buffer.from(`WAV:${text}`).toString('base64'),
    mimeType: 'audio/wav',
    provider: 'gemini',
    model: 'gemini-3.8-flash-lite-tts',
  });
  require.cache[modPath].exports.transcribeSpeechAudio = async ({ languageName }) => ({
    transcript: `transcript-${languageName}`,
    provider: 'gemini',
    model: 'gemini-3.1-flash-lite',
  });
  delete require.cache[ctrlPath];
  const freshCtrl = require(ctrlPath);

  try {
    for (const lang of ['en', 'hi', 'te', 'ta', 'kn', 'ml']) {
      const ttsRes = createMockRes();
      await freshCtrl.synthesizeSpeech({ body: { text: 'test', language: lang } }, ttsRes, (e) => { throw e; });
      assert.equal(ttsRes.statusCode, 200);
      assert.equal(ttsRes.body.language, lang);
      assert.equal(ttsRes.body.mimeType, 'audio/wav');
      assert.ok(ttsRes.body.audioBase64.length > 0);

      const sttRes = createMockRes();
      await freshCtrl.transcribeSpeech(
        { body: { audioBase64: 'AAAA', mimeType: 'audio/webm', language: lang } },
        sttRes,
        (e) => { throw e; }
      );
      assert.equal(sttRes.statusCode, 200);
      assert.equal(sttRes.body.language, lang);
      assert.ok(sttRes.body.transcript.startsWith('transcript-'));
    }
  } finally {
    require.cache[modPath].exports.generateSpeechAudio = origTts;
    require.cache[modPath].exports.transcribeSpeechAudio = origStt;
    delete require.cache[ctrlPath];
  }
});
