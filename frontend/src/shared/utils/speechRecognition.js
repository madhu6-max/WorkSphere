import {
  getBaseLanguageTag,
  getLocaleForLanguage,
  normalizeLanguageTag,
} from './languageUtils.js';

export const SPEECH_RECOGNITION_LANGUAGES = [
  { tag: 'en', speechLocale: 'en-US', label: 'English', nativeName: 'English' },
  { tag: 'te', speechLocale: 'te-IN', label: 'Telugu', nativeName: 'తెలుగు' },
  { tag: 'hi', speechLocale: 'hi-IN', label: 'Hindi', nativeName: 'हिन्दी' },
  { tag: 'ta', speechLocale: 'ta-IN', label: 'Tamil', nativeName: 'தமிழ்' },
  { tag: 'kn', speechLocale: 'kn-IN', label: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { tag: 'ml', speechLocale: 'ml-IN', label: 'Malayalam', nativeName: 'മലയാളം' },
];

const SPEECH_ERROR_CODE_MAP = {
  'not-allowed': 'PERMISSION_DENIED',
  'service-not-allowed': 'PERMISSION_DENIED',
  'no-speech': 'NO_SPEECH',
  'audio-capture': 'NO_MICROPHONE',
  network: 'NETWORK_ERROR',
  'language-not-supported': 'LANGUAGE_NOT_SUPPORTED',
  aborted: 'ABORTED',
};

/**
 * Resolves the browser-native SpeechRecognition constructor when available.
 * Never throws in SSR, Node test, or locked-down browser environments.
 */
export function getSpeechRecognitionConstructor(
  win = typeof window !== 'undefined' ? window : globalThis
) {
  if (!win || typeof win !== 'object') return null;
  const ctor = win.SpeechRecognition || win.webkitSpeechRecognition || null;
  return typeof ctor === 'function' ? ctor : null;
}

/**
 * Returns true when the current browser exposes Web Speech API SpeechRecognition.
 */
export function isSpeechRecognitionSupported(
  win = typeof window !== 'undefined' ? window : globalThis
) {
  return Boolean(getSpeechRecognitionConstructor(win));
}

/**
 * Maps an app language tag (`en`, `te`, `hi`, `ta`, `kn`, `ml`) or BCP-47 tag
 * to the speech recognition BCP-47 locale tag expected by browsers.
 */
export function resolveSpeechRecognitionLocale(languageTag) {
  if (!languageTag || typeof languageTag !== 'string') return 'en-US';
  const normalized = normalizeLanguageTag(languageTag);
  const base = getBaseLanguageTag(normalized);
  const preset = SPEECH_RECOGNITION_LANGUAGES.find((item) => item.tag === base);

  if (normalized.includes('-')) {
    const [langPart, regionPart, ...rest] = normalized.split('-');
    if (langPart && regionPart && regionPart.length === 2 && rest.length === 0) {
      return `${langPart}-${regionPart.toUpperCase()}`;
    }
  }
  return preset?.speechLocale || getLocaleForLanguage(base) || 'en-US';
}

/**
 * Normalizes Web Speech API error strings into deterministic WORKSPHERE error codes.
 */
export function mapSpeechErrorCode(rawError) {
  const key = typeof rawError === 'string' ? rawError.trim().toLowerCase() : '';
  return SPEECH_ERROR_CODE_MAP[key] || 'RECOGNITION_ERROR';
}

/**
 * Resolves a localized user-facing fallback message for a speech recognition error code.
 */
export function getSpeechErrorMessage(errorCode, t) {
  const translate = typeof t === 'function' ? t : (_key, fallback) => fallback;
  switch (errorCode) {
    case 'UNSUPPORTED':
      return translate(
        'voiceSearch.unsupportedDesc',
        'Voice input is not available in this browser. Type your search as usual — text search works normally.'
      );
    case 'PERMISSION_DENIED':
      return translate(
        'voiceSearch.errorPermissionDenied',
        'Microphone access was blocked. Allow microphone permission in your browser settings or continue typing your search.'
      );
    case 'NO_SPEECH':
      return translate(
        'voiceSearch.errorNoSpeech',
        'No speech was detected. Try speaking clearly closer to your microphone, or type your search.'
      );
    case 'NO_MICROPHONE':
      return translate(
        'voiceSearch.errorNoMicrophone',
        'No microphone was found on this device. You can continue using text search.'
      );
    case 'NETWORK_ERROR':
      return translate(
        'voiceSearch.errorNetwork',
        'Speech recognition service could not be reached. Check your connection or type your search instead.'
      );
    case 'LANGUAGE_NOT_SUPPORTED':
      return translate(
        'voiceSearch.errorLanguageUnsupported',
        'Your browser does not support voice recognition in the selected language. Try switching voice language to English or type your search.'
      );
    case 'START_FAILED':
    case 'RECOGNITION_ERROR':
      return translate(
        'voiceSearch.errorGeneric',
        'Unable to transcribe speech right now. Please edit or type your search manually.'
      );
    default:
      return '';
  }
}

/**
 * Extracts clean final + interim transcript text from a SpeechRecognitionResultEvent.
 */
export function extractTranscriptFromEvent(event) {
  const results = event?.results;
  if (!results || typeof results.length !== 'number') {
    return { finalText: '', interimText: '', combinedText: '', isFinal: false };
  }

  const finalParts = [];
  const interimParts = [];

  for (let i = 0; i < results.length; i += 1) {
    const result = results[i];
    if (!result || typeof result.length !== 'number' || result.length === 0) {
      continue;
    }
    const primaryAlt = result[0];
    const phrase =
      typeof primaryAlt?.transcript === 'string'
        ? primaryAlt.transcript.replace(/\s+/g, ' ').trim()
        : '';
    if (!phrase) continue;

    if (result.isFinal) {
      finalParts.push(phrase);
    } else {
      interimParts.push(phrase);
    }
  }

  const finalText = finalParts.join(' ').trim();
  const interimText = interimParts.join(' ').trim();
  const combinedText = [finalText, interimText].filter(Boolean).join(' ').trim();

  return {
    finalText,
    interimText,
    combinedText,
    isFinal: Boolean(finalText && !interimText),
  };
}

/**
 * Merges recognized speech into an editable search string without auto-submitting.
 */
export function mergeTranscriptIntoQuery(existingQuery = '', spokenText = '', { append = false } = {}) {
  const cleanSpoken = typeof spokenText === 'string' ? spokenText.replace(/\s+/g, ' ').trim() : '';
  const cleanExisting = typeof existingQuery === 'string' ? existingQuery.trim() : '';

  if (!cleanSpoken) return typeof existingQuery === 'string' ? existingQuery : '';
  if (!append || !cleanExisting) return cleanSpoken;

  return `${cleanExisting} ${cleanSpoken}`.replace(/\s+/g, ' ').trim();
}

/**
 * Creates a guarded single-session Web Speech API recognition controller.
 * Ensures clean listener teardown and safe stop/abort without background mic leaks.
 */
export function createSpeechRecognitionSession({
  windowObj = typeof window !== 'undefined' ? window : globalThis,
  lang = 'en-US',
  continuous = false,
  interimResults = true,
  maxAlternatives = 1,
  onStart,
  onTranscript,
  onError,
  onEnd,
} = {}) {
  const SpeechRecognitionCtor = getSpeechRecognitionConstructor(windowObj);
  if (!SpeechRecognitionCtor) {
    return {
      started: false,
      errorCode: 'UNSUPPORTED',
      stop() {},
      abort() {},
    };
  }

  let ended = false;
  const recognition = new SpeechRecognitionCtor();
  recognition.lang = resolveSpeechRecognitionLocale(lang);
  recognition.continuous = Boolean(continuous);
  recognition.interimResults = Boolean(interimResults);
  recognition.maxAlternatives = Math.max(1, Number(maxAlternatives) || 1);

  const detachHandlers = () => {
    recognition.onstart = null;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
  };

  recognition.onstart = () => {
    if (ended) return;
    onStart?.();
  };

  recognition.onresult = (event) => {
    if (ended) return;
    const parsed = extractTranscriptFromEvent(event);
    onTranscript?.(parsed);
  };

  recognition.onerror = (event) => {
    if (ended) return;
    const mappedCode = mapSpeechErrorCode(event?.error);
    if (mappedCode === 'ABORTED') return;
    onError?.(mappedCode, event);
  };

  recognition.onend = () => {
    if (ended) return;
    ended = true;
    detachHandlers();
    onEnd?.();
  };

  const stop = () => {
    if (ended) return;
    try {
      recognition.stop?.();
    } catch {
      ended = true;
      detachHandlers();
      onEnd?.();
    }
  };

  const abort = () => {
    if (ended) return;
    ended = true;
    detachHandlers();
    try {
      if (typeof recognition.abort === 'function') {
        recognition.abort();
      } else {
        recognition.stop?.();
      }
    } catch {
      // Ignore already-stopped errors during unmount cleanup
    }
    onEnd?.();
  };

  try {
    recognition.start();
    return { started: true, errorCode: '', stop, abort };
  } catch {
    ended = true;
    detachHandlers();
    return {
      started: false,
      errorCode: 'START_FAILED',
      stop() {},
      abort() {},
    };
  }
}
