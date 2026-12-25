import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { translate } from '../../frontend/src/i18n/translations.js';
import {
  SPEECH_RECOGNITION_LANGUAGES,
  createSpeechRecognitionSession,
  extractTranscriptFromEvent,
  getSpeechErrorMessage,
  getSpeechRecognitionConstructor,
  isSpeechRecognitionSupported,
  mapSpeechErrorCode,
  mergeTranscriptIntoQuery,
  resolveSpeechRecognitionLocale,
} from '../../frontend/src/shared/utils/speechRecognition.js';

function createMockSpeechRecognitionClass() {
  const instances = [];

  class MockSpeechRecognition {
    constructor() {
      this.lang = '';
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.started = false;
      this.stopped = false;
      this.aborted = false;
      this.onstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      instances.push(this);
    }

    start() {
      if (MockSpeechRecognition.throwOnStart) {
        throw new Error('Failed to start capture');
      }
      this.started = true;
      this.onstart?.();
    }

    stop() {
      this.stopped = true;
      this.onend?.();
    }

    abort() {
      this.aborted = true;
      this.onend?.();
    }
  }

  MockSpeechRecognition.throwOnStart = false;
  return { MockSpeechRecognition, instances };
}

test('detects Web Speech API support for standard, webkit, and unsupported windows', () => {
  const { MockSpeechRecognition } = createMockSpeechRecognitionClass();

  assert.equal(isSpeechRecognitionSupported({}), false);
  assert.equal(isSpeechRecognitionSupported(null), false);
  assert.equal(getSpeechRecognitionConstructor({ SpeechRecognition: 'not-a-fn' }), null);

  assert.equal(
    getSpeechRecognitionConstructor({ SpeechRecognition: MockSpeechRecognition }),
    MockSpeechRecognition
  );
  assert.equal(isSpeechRecognitionSupported({ SpeechRecognition: MockSpeechRecognition }), true);

  assert.equal(
    getSpeechRecognitionConstructor({ webkitSpeechRecognition: MockSpeechRecognition }),
    MockSpeechRecognition
  );
  assert.equal(
    isSpeechRecognitionSupported({ webkitSpeechRecognition: MockSpeechRecognition }),
    true
  );
});

test('maps all 6 supported languages and BCP-47 variants cleanly', () => {
  assert.equal(SPEECH_RECOGNITION_LANGUAGES.length, 6);
  assert.equal(resolveSpeechRecognitionLocale('en'), 'en-US');
  assert.equal(resolveSpeechRecognitionLocale('te'), 'te-IN');
  assert.equal(resolveSpeechRecognitionLocale('hi'), 'hi-IN');
  assert.equal(resolveSpeechRecognitionLocale('ta'), 'ta-IN');
  assert.equal(resolveSpeechRecognitionLocale('kn'), 'kn-IN');
  assert.equal(resolveSpeechRecognitionLocale('ml'), 'ml-IN');
  assert.equal(resolveSpeechRecognitionLocale('en-in'), 'en-IN');
  assert.equal(resolveSpeechRecognitionLocale(''), 'en-US');
});

test('handles starting, transcription, stopping, and cleanup without background leaks', () => {
  const { MockSpeechRecognition, instances } = createMockSpeechRecognitionClass();
  const events = [];

  const session = createSpeechRecognitionSession({
    windowObj: { SpeechRecognition: MockSpeechRecognition },
    lang: 'te',
    continuous: false,
    interimResults: true,
    onStart: () => events.push('start'),
    onTranscript: (payload) => events.push(['transcript', payload]),
    onError: (code) => events.push(['error', code]),
    onEnd: () => events.push('end'),
  });

  assert.equal(session.started, true);
  assert.equal(instances.length, 1);
  const rec = instances[0];
  assert.equal(rec.lang, 'te-IN');
  assert.equal(rec.continuous, false);
  assert.equal(rec.interimResults, true);
  assert.deepEqual(events, ['start']);

  // Interim speech phrase
  rec.onresult({
    results: [
      Object.assign([{ transcript: 'electrician hyder' }], { isFinal: false, length: 1 }),
    ],
  });
  // Final recognized speech phrase
  rec.onresult({
    results: [
      Object.assign([{ transcript: '  electrician   hyderabad  ' }], { isFinal: true, length: 1 }),
    ],
  });

  assert.deepEqual(events[1], [
    'transcript',
    {
      finalText: '',
      interimText: 'electrician hyder',
      combinedText: 'electrician hyder',
      isFinal: false,
    },
  ]);
  assert.deepEqual(events[2], [
    'transcript',
    {
      finalText: 'electrician hyderabad',
      interimText: '',
      combinedText: 'electrician hyderabad',
      isFinal: true,
    },
  ]);

  // Explicit stop triggers clean end and detaches handlers
  session.stop();
  assert.equal(rec.stopped, true);
  assert.equal(rec.onstart, null);
  assert.equal(rec.onresult, null);
  assert.equal(rec.onerror, null);
  assert.equal(rec.onend, null);
  assert.equal(events.at(-1), 'end');

  // Subsequent abort does not fire duplicate end events
  session.abort();
  assert.equal(events.filter((e) => e === 'end').length, 1);
});

test('aborts cleanly during component unmount cleanup', () => {
  const { MockSpeechRecognition, instances } = createMockSpeechRecognitionClass();
  let endCalls = 0;

  const session = createSpeechRecognitionSession({
    windowObj: { webkitSpeechRecognition: MockSpeechRecognition },
    lang: 'hi',
    onEnd: () => {
      endCalls += 1;
    },
  });

  assert.equal(session.started, true);
  session.abort();

  assert.equal(instances[0].aborted, true);
  assert.equal(instances[0].onresult, null);
  assert.equal(endCalls, 1);
});

test('maps permission denial, empty results, and recognition errors with translated fallbacks', () => {
  assert.equal(mapSpeechErrorCode('not-allowed'), 'PERMISSION_DENIED');
  assert.equal(mapSpeechErrorCode('service-not-allowed'), 'PERMISSION_DENIED');
  assert.equal(mapSpeechErrorCode('no-speech'), 'NO_SPEECH');
  assert.equal(mapSpeechErrorCode('audio-capture'), 'NO_MICROPHONE');
  assert.equal(mapSpeechErrorCode('network'), 'NETWORK_ERROR');
  assert.equal(mapSpeechErrorCode('language-not-supported'), 'LANGUAGE_NOT_SUPPORTED');
  assert.equal(mapSpeechErrorCode('aborted'), 'ABORTED');
  assert.equal(mapSpeechErrorCode('something-else'), 'RECOGNITION_ERROR');

  // Empty/malformed event yields empty strings without throwing
  assert.deepEqual(extractTranscriptFromEvent(null), {
    finalText: '',
    interimText: '',
    combinedText: '',
    isFinal: false,
  });
  assert.deepEqual(
    extractTranscriptFromEvent({
      results: [Object.assign([{ transcript: '   ' }], { isFinal: true, length: 1 })],
    }),
    { finalText: '', interimText: '', combinedText: '', isFinal: false }
  );

  // Merge keeps existing query intact when spoken text is empty
  assert.equal(mergeTranscriptIntoQuery('driver', '   '), 'driver');
  assert.equal(mergeTranscriptIntoQuery('driver', '  plumber  '), 'plumber');
  assert.equal(mergeTranscriptIntoQuery('driver', ' night shift ', { append: true }), 'driver night shift');

  // Translated error messages across all 6 languages are non-empty and localized
  for (const tag of ['en', 'te', 'hi', 'ta', 'kn', 'ml']) {
    const tFn = (k, fb) => translate(tag, k, fb);
    for (const code of [
      'UNSUPPORTED',
      'PERMISSION_DENIED',
      'NO_SPEECH',
      'NO_MICROPHONE',
      'NETWORK_ERROR',
      'LANGUAGE_NOT_SUPPORTED',
      'RECOGNITION_ERROR',
    ]) {
      const msg = getSpeechErrorMessage(code, tFn);
      assert.ok(typeof msg === 'string' && msg.trim().length > 10, `${tag} ${code} message`);
    }
  }
});

test('handles unsupported browser and start failures gracefully', () => {
  const unsupportedSession = createSpeechRecognitionSession({ windowObj: {} });
  assert.equal(unsupportedSession.started, false);
  assert.equal(unsupportedSession.errorCode, 'UNSUPPORTED');

  const { MockSpeechRecognition } = createMockSpeechRecognitionClass();
  MockSpeechRecognition.throwOnStart = true;

  const failedStartSession = createSpeechRecognitionSession({
    windowObj: { SpeechRecognition: MockSpeechRecognition },
  });
  assert.equal(failedStartSession.started, false);
  assert.equal(failedStartSession.errorCode, 'START_FAILED');
});

test('VoiceSearchControls, hook cleanup, and search integrations satisfy accessibility & privacy checks', () => {
  const root = process.cwd();
  const controlsSrc = fs.readFileSync(
    path.join(root, 'frontend/src/shared/components/common/VoiceSearchControls.jsx'),
    'utf8'
  );
  const hookSrc = fs.readFileSync(
    path.join(root, 'frontend/src/shared/hooks/useSpeechRecognition.js'),
    'utf8'
  );

  assert.match(controlsSrc, /aria-pressed=\{isSupported \? isListening : undefined\}/);
  assert.match(controlsSrc, /aria-disabled=\{!isSupported \? 'true' : undefined\}/);
  assert.match(controlsSrc, /role="status"/);
  assert.match(controlsSrc, /aria-live="polite"/);
  assert.match(controlsSrc, /role="alert"/);
  assert.match(hookSrc, /sessionRef\.current\.abort\(\)/);
  assert.match(hookSrc, /isListeningRef\.current \|\| sessionRef\.current/);
});
