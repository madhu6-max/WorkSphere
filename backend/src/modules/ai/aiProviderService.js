const { config, hasAiProviderConfig } = require('../../config/env');

class AiUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AiUnavailableError';
    this.statusCode = 503;
    this.code = 'AI_PROVIDER_UNAVAILABLE';
  }
}

function getAiProviderStatus() {
  if (!hasAiProviderConfig()) {
    return {
      available: false,
      provider: null,
      model: null,
      message:
        'No generative AI provider API key (GEMINI_API_KEY) is configured on the server.',
    };
  }

  return {
    available: true,
    provider: config.aiProvider || 'gemini',
    model: config.geminiModel,
    message: 'Generative AI backend provider is configured.',
  };
}

/**
 * Provider-independent structured AI generation wrapper.
 * Supports optional multi-turn conversation history for genuine open-ended dialogue.
 * Throws AiUnavailableError (HTTP 503) when no provider credentials exist on the server.
 */
async function generateStructuredAi({
  systemInstruction,
  userPrompt,
  history = [],
  temperature = 0.2,
  maxOutputTokens,
}) {
  if (!hasAiProviderConfig()) {
    throw new AiUnavailableError(
      'AI provider is not configured on the backend server. Set GEMINI_API_KEY in backend/.env to enable live AI responses.'
    );
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:generateContent`;

  const contents = [];
  if (Array.isArray(history)) {
    for (const turn of history.slice(-12)) {
      const text = typeof turn?.content === 'string' ? turn.content.trim().slice(0, 1200) : '';
      if (!text) continue;
      contents.push({
        role: turn.role === 'assistant' || turn.role === 'model' ? 'model' : 'user',
        parts: [{ text }],
      });
    }
  }
  contents.push({
    role: 'user',
    parts: [{ text: userPrompt }],
  });

  const generationConfig = {
    temperature,
    responseMimeType: 'application/json',
  };
  if (Number.isFinite(maxOutputTokens) && maxOutputTokens > 0) {
    generationConfig.maxOutputTokens = Math.min(4096, Math.round(maxOutputTokens));
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.geminiApiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents,
        generationConfig,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new AiUnavailableError(
        `AI provider request failed with status ${response.status}.`
      );
    }

    const data = await response.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    if (!rawText) {
      throw new AiUnavailableError('AI provider returned an empty response.');
    }

    return JSON.parse(rawText);
  } catch (err) {
    if (err instanceof AiUnavailableError) throw err;
    throw new AiUnavailableError('Unable to reach the configured AI provider.');
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Wraps raw 16-bit mono little-endian PCM into a standard playable RIFF/WAVE container.
 */
function pcm16ToWavBase64(pcmBase64, sampleRate = 24000, channels = 1) {
  const pcmBuffer = Buffer.from(pcmBase64, 'base64');
  const byteRate = sampleRate * channels * 2;
  const blockAlign = channels * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]).toString('base64');
}

/**
 * Generates native-language speech audio using the configured free-tier Gemini TTS model.
 * Never logs API keys or user audio; converts raw PCM to playable audio/wav if needed.
 */
async function generateSpeechAudio({ text, languageName = 'English' }) {
  if (!hasAiProviderConfig()) {
    throw new AiUnavailableError(
      'AI voice provider is not configured on the backend server. Set GEMINI_API_KEY in backend/.env to enable fallback speech synthesis.'
    );
  }

  const model = config.geminiTtsModel || 'gemini-3.8-flash-lite-tts';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.geminiApiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: String(text || '').slice(0, 1200) }],
          },
        ],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: 'Kore',
              },
            },
          },
        },
      }),
      signal: controller.signal,
    });

    if (response.status === 429) {
      throw new AiUnavailableError(
        `Free-tier voice synthesis quota reached for ${languageName}. Text chat remains available.`
      );
    }
    if (!response.ok) {
      throw new AiUnavailableError(
        `Voice synthesis provider returned status ${response.status}.`
      );
    }

    const data = await response.json();
    const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!inline?.data) {
      throw new AiUnavailableError('Voice synthesis provider returned empty audio.');
    }

    const rawMime = String(inline.mimeType || 'audio/wav').toLowerCase();
    if (rawMime.includes('pcm') || rawMime.includes('l16')) {
      const rateMatch = rawMime.match(/rate=(\d+)/);
      const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
      return {
        audioBase64: pcm16ToWavBase64(inline.data, sampleRate, 1),
        mimeType: 'audio/wav',
        provider: config.aiProvider || 'gemini',
        model,
      };
    }

    return {
      audioBase64: inline.data,
      mimeType: rawMime.split(';')[0] || 'audio/wav',
      provider: config.aiProvider || 'gemini',
      model,
    };
  } catch (err) {
    if (err instanceof AiUnavailableError) throw err;
    throw new AiUnavailableError('Unable to reach the configured voice synthesis provider.');
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Transcribes short spoken audio clips across English, Hindi, Telugu, Tamil, Kannada,
 * and Malayalam via the configured Gemini model without translating or altering names.
 */
async function transcribeSpeechAudio({ audioBase64, mimeType, languageName = 'English' }) {
  if (!hasAiProviderConfig()) {
    throw new AiUnavailableError(
      'AI speech recognition provider is not configured on the backend server. Set GEMINI_API_KEY in backend/.env to enable fallback transcription.'
    );
  }

  const model = config.geminiSttModel || config.geminiModel || 'gemini-3.1-flash-lite';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.geminiApiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Transcribe the spoken audio accurately in its original language (expected hint: ${languageName}, mixed English/Indic allowed). Preserve names verbatim. Do not translate or answer. Return ONLY the plain transcript text.`,
              },
              {
                inlineData: {
                  mimeType: String(mimeType || 'audio/webm').split(';')[0],
                  data: audioBase64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.0,
        },
      }),
      signal: controller.signal,
    });

    if (response.status === 429) {
      throw new AiUnavailableError(
        'Free-tier speech recognition quota reached. Please type your message instead.'
      );
    }
    if (!response.ok) {
      throw new AiUnavailableError(
        `Speech recognition provider returned status ${response.status}.`
      );
    }

    const data = await response.json();
    const transcript = (data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
    return {
      transcript,
      provider: config.aiProvider || 'gemini',
      model,
    };
  } catch (err) {
    if (err instanceof AiUnavailableError) throw err;
    throw new AiUnavailableError('Unable to reach the configured speech recognition provider.');
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  AiUnavailableError,
  getAiProviderStatus,
  generateStructuredAi,
  generateSpeechAudio,
  transcribeSpeechAudio,
  pcm16ToWavBase64,
};
