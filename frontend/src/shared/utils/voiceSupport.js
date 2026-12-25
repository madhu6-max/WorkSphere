import {
  getBaseLanguageTag,
  normalizeInterfaceLanguageTag,
} from './languageUtils.js';

export const AI_VOICE_LANGUAGES = [
  { tag: 'en', locale: 'en-IN', label: 'English', nativeName: 'English' },
  { tag: 'hi', locale: 'hi-IN', label: 'Hindi', nativeName: 'हिन्दी' },
  { tag: 'te', locale: 'te-IN', label: 'Telugu', nativeName: 'తెలుగు' },
  { tag: 'ta', locale: 'ta-IN', label: 'Tamil', nativeName: 'தமிழ்' },
  { tag: 'kn', locale: 'kn-IN', label: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { tag: 'ml', locale: 'ml-IN', label: 'Malayalam', nativeName: 'മലയാളം' },
];

const SCRIPT_RANGES = [
  { tag: 'te', regex: /[\u0C00-\u0C7F]/ },
  { tag: 'hi', regex: /[\u0900-\u097F]/ },
  { tag: 'ta', regex: /[\u0B80-\u0BFF]/ },
  { tag: 'kn', regex: /[\u0C80-\u0CFF]/ },
  { tag: 'ml', regex: /[\u0D00-\u0D7F]/ },
];

const EXPLICIT_LANG_PATTERNS = [
  { tag: 'te', regex: /\b(in telugu|explain in telugu|reply in telugu|telugu lo|telugulo)\b|తెలుగులో/i },
  { tag: 'hi', regex: /\b(in hindi|explain in hindi|reply in hindi|hindi me|hindi mein)\b|हिंदी में|हिन्दी में/i },
  { tag: 'ta', regex: /\b(in tamil|explain in tamil|reply in tamil|tamil la|tamizh)\b|தமிழில்/i },
  { tag: 'kn', regex: /\b(in kannada|explain in kannada|reply in kannada|kannada dalli)\b|ಕನ್ನಡದಲ್ಲಿ/i },
  { tag: 'ml', regex: /\b(in malayalam|explain in malayalam|reply in malayalam|malayalathil)\b|മലയാളത്തിൽ/i },
  { tag: 'en', regex: /\b(in english|explain in english|reply in english|english lo|english mein)\b/i },
];

export function resolveAiVoiceLocale(tag) {
  const base = normalizeInterfaceLanguageTag(tag);
  return AI_VOICE_LANGUAGES.find((item) => item.tag === base)?.locale || 'en-IN';
}

/**
 * Detects an explicit language request ("explain this field in Telugu") or
 * Indic script in mixed-language queries without forcing a site language change.
 */
export function detectRequestedResponseLanguage(text, fallbackLang = 'en') {
  const cleanFallback = normalizeInterfaceLanguageTag(fallbackLang);
  if (!text || typeof text !== 'string') return cleanFallback;

  for (const rule of EXPLICIT_LANG_PATTERNS) {
    if (rule.regex.test(text)) return rule.tag;
  }

  for (const script of SCRIPT_RANGES) {
    if (script.regex.test(text)) return script.tag;
  }

  return cleanFallback;
}

export function isSpeechSynthesisSupported(
  win = typeof window !== 'undefined' ? window : globalThis
) {
  return Boolean(
    win &&
      typeof win === 'object' &&
      win.speechSynthesis &&
      typeof win.speechSynthesis.speak === 'function' &&
      typeof win.SpeechSynthesisUtterance === 'function'
  );
}

export function getAvailableSynthesisVoices(
  win = typeof window !== 'undefined' ? window : globalThis
) {
  if (!isSpeechSynthesisSupported(win)) return [];
  try {
    const list = win.speechSynthesis.getVoices?.() || [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Finds a voice strictly matching the requested language base tag.
 * NEVER silently substitutes an unrelated language voice (e.g. English for Telugu).
 */
export function findExactLanguageVoice(langTag, voices = []) {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const base = normalizeInterfaceLanguageTag(langTag);
  const preferredLocale = resolveAiVoiceLocale(base).toLowerCase();

  const exactLocale = voices.find(
    (v) => typeof v?.lang === 'string' && v.lang.trim().toLowerCase().replace(/_/g, '-') === preferredLocale
  );
  if (exactLocale) return exactLocale;

  const sameBase = voices.find((v) => {
    if (typeof v?.lang !== 'string') return false;
    const vBase = getBaseLanguageTag(v.lang);
    return vBase === base;
  });
  return sameBase || null;
}

export function getVoiceCapabilities(
  langTag,
  win = typeof window !== 'undefined' ? window : globalThis
) {
  const base = normalizeInterfaceLanguageTag(langTag);
  const locale = resolveAiVoiceLocale(base);
  const sttSupported = Boolean(
    win && typeof win === 'object' && (win.SpeechRecognition || win.webkitSpeechRecognition)
  );
  const ttsSupported = isSpeechSynthesisSupported(win);
  const voices = ttsSupported ? getAvailableSynthesisVoices(win) : [];
  const matchedVoice = ttsSupported ? findExactLanguageVoice(base, voices) : null;

  return {
    language: base,
    locale,
    sttSupported,
    ttsSupported,
    voicesLoaded: voices.length > 0,
    ttsVoiceAvailable: Boolean(matchedVoice),
    ttsVoiceName: matchedVoice?.name || null,
    ttsVoiceLang: matchedVoice?.lang || null,
  };
}

export function sanitizeTextForSpeech(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[`*_#>-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let activeAudioEl = null;
let activeAudioUrl = null;
let activeAbortController = null;

/**
 * Stops any active browser speechSynthesis OR backend fallback <audio> playback
 * and releases allocated Blob object URLs immediately.
 */
export function stopActiveSpeech(
  win = typeof window !== 'undefined' ? window : globalThis
) {
  if (activeAbortController) {
    try { activeAbortController.abort(); } catch { /* ignore */ }
    activeAbortController = null;
  }
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.src = '';
    } catch { /* ignore */ }
    activeAudioEl = null;
  }
  if (activeAudioUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try { URL.revokeObjectURL(activeAudioUrl); } catch { /* ignore */ }
    activeAudioUrl = null;
  }
  if (isSpeechSynthesisSupported(win)) {
    try { win.speechSynthesis.cancel(); } catch { /* ignore */ }
  }
}

function base64ToBlob(base64, mimeType = 'audio/wav') {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

/**
 * Unified six-language TTS player shared by both the Universal AI Agent and
 * the Recruitment Contact Agent.
 * 1) Uses browser Web Speech API when an EXACT base-language voice exists.
 * 2) NEVER silently substitutes an unrelated language voice (e.g. English for Telugu).
 * 3) Optionally falls back to authenticated POST /api/ai/tts (free-tier Gemini TTS)
 *    when the browser lacks a native voice for the requested language.
 */
export async function playSixLanguageSpeech({
  text,
  language = 'en',
  voices = null,
  allowBackendFallback = true,
  apiFetch = null,
  onStart,
  onEnd,
  onError,
  win = typeof window !== 'undefined' ? window : globalThis,
}) {
  const targetLang = normalizeInterfaceLanguageTag(language);
  const clean = sanitizeTextForSpeech(text);
  if (!clean) return { ok: false, reason: 'EMPTY_TEXT', source: 'NONE' };

  stopActiveSpeech(win);

  const resolvedVoices = Array.isArray(voices) && voices.length > 0
    ? voices
    : getAvailableSynthesisVoices(win);
  const matchedVoice = isSpeechSynthesisSupported(win)
    ? findExactLanguageVoice(targetLang, resolvedVoices)
    : null;

  if (matchedVoice) {
    try {
      const utterance = new win.SpeechSynthesisUtterance(clean);
      utterance.voice = matchedVoice;
      utterance.lang = matchedVoice.lang || resolveAiVoiceLocale(targetLang);
      utterance.onstart = () => onStart?.({ source: 'BROWSER_TTS', voiceName: matchedVoice.name || '' });
      utterance.onend = () => onEnd?.({ source: 'BROWSER_TTS' });
      utterance.onerror = () => {
        onEnd?.({ source: 'BROWSER_TTS' });
        onError?.({ reason: 'BROWSER_TTS_ERROR' });
      };
      win.speechSynthesis.speak(utterance);
      return { ok: true, source: 'BROWSER_TTS', voiceName: matchedVoice.name || '', language: targetLang };
    } catch {
      // Fall through to backend TTS if allowed
    }
  }

  if (!allowBackendFallback || typeof apiFetch !== 'function') {
    return { ok: false, reason: 'NO_EXACT_BROWSER_VOICE', source: 'NONE', language: targetLang };
  }

  const controller = new AbortController();
  activeAbortController = controller;
  try {
    const res = await apiFetch('/api/ai/tts', {
      method: 'POST',
      body: { text: clean.slice(0, 1200), language: targetLang },
      signal: controller.signal,
    });
    if (!res?.audioBase64) {
      return { ok: false, reason: 'BACKEND_TTS_EMPTY', source: 'NONE', language: targetLang };
    }
    const blob = base64ToBlob(res.audioBase64, res.mimeType || 'audio/wav');
    const url = URL.createObjectURL(blob);
    activeAudioUrl = url;
    const audio = new win.Audio(url);
    activeAudioEl = audio;
    audio.onplay = () => onStart?.({ source: 'BACKEND_TTS', provider: res.provider || 'gemini', model: res.model || '' });
    audio.onended = () => {
      stopActiveSpeech(win);
      onEnd?.({ source: 'BACKEND_TTS' });
    };
    audio.onerror = () => {
      stopActiveSpeech(win);
      onEnd?.({ source: 'BACKEND_TTS' });
      onError?.({ reason: 'AUDIO_PLAYBACK_ERROR' });
    };
    await audio.play();
    return {
      ok: true,
      source: 'BACKEND_TTS',
      provider: res.provider || 'gemini',
      model: res.model || '',
      language: targetLang,
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { ok: false, reason: 'ABORTED', source: 'NONE', language: targetLang };
    }
    return {
      ok: false,
      reason: 'BACKEND_TTS_UNAVAILABLE',
      message: err?.message || '',
      source: 'NONE',
      language: targetLang,
    };
  }
}

/**
 * Optional backend STT helper for short recorded audio clips when native
 * browser SpeechRecognition does not support the requested Indic language.
 */
export async function transcribeAudioViaBackend({
  audioBase64,
  mimeType = 'audio/webm',
  language = 'en',
  apiFetch,
  signal,
}) {
  if (!audioBase64 || typeof apiFetch !== 'function') {
    return { ok: false, transcript: '', reason: 'INVALID_INPUT' };
  }
  const targetLang = normalizeInterfaceLanguageTag(language);
  const res = await apiFetch('/api/ai/stt', {
    method: 'POST',
    body: { audioBase64, mimeType, language: targetLang },
    signal,
  });
  return {
    ok: true,
    transcript: res?.transcript || '',
    language: res?.language || targetLang,
    provider: res?.provider || 'gemini',
    model: res?.model || '',
  };
}
