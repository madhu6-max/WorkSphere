import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SPEECH_RECOGNITION_LANGUAGES,
  createSpeechRecognitionSession,
  getSpeechErrorMessage,
  isSpeechRecognitionSupported,
  resolveSpeechRecognitionLocale,
} from '../utils/speechRecognition';
import { useAccessibility } from './useAccessibility';
import { useLanguage } from './useLanguage';

/**
 * React hook managing browser-native Web Speech API recognition.
 * - Initializes voice language from the active interface language
 * - Prevents duplicate sessions
 * - Stops recognition cleanly on unmount (no background mic capture)
 * - Announces status transitions for screen readers via AccessibilityContext
 */
export function useSpeechRecognition({
  onResult,
  continuous = false,
  interimResults = true,
} = {}) {
  const { language, t } = useLanguage();
  const { announce } = useAccessibility();

  const isSupported = useMemo(() => isSpeechRecognitionSupported(), []);
  const [selectedLangOverride, setSelectedLangOverride] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [lastTranscript, setLastTranscript] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [showUnsupportedNote, setShowUnsupportedNote] = useState(false);

  const sessionRef = useRef(null);
  const isListeningRef = useRef(false);
  const onResultRef = useRef(onResult);
  const hadFinalResultRef = useRef(false);

  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  const activeSpeechLocale = useMemo(
    () => resolveSpeechRecognitionLocale(selectedLangOverride || language),
    [selectedLangOverride, language]
  );

  const stopListening = useCallback(() => {
    if (!sessionRef.current) {
      isListeningRef.current = false;
      setIsListening(false);
      return;
    }
    sessionRef.current.stop();
  }, []);

  const clearError = useCallback(() => {
    setErrorCode('');
    setShowUnsupportedNote(false);
  }, []);

  const startListening = useCallback(() => {
    if (!isSupported) {
      setShowUnsupportedNote(true);
      setErrorCode('UNSUPPORTED');
      announce(
        getSpeechErrorMessage('UNSUPPORTED', t)
      );
      return false;
    }

    // Prevent duplicate recognition sessions
    if (isListeningRef.current || sessionRef.current) {
      return false;
    }

    setErrorCode('');
    setShowUnsupportedNote(false);
    setInterimTranscript('');
    hadFinalResultRef.current = false;

    const session = createSpeechRecognitionSession({
      lang: activeSpeechLocale,
      continuous,
      interimResults,
      onStart: () => {
        isListeningRef.current = true;
        setIsListening(true);
        announce(t('voiceSearch.listeningAnnouncement', 'Listening for voice search query.'));
      },
      onTranscript: ({ finalText, interimText, combinedText }) => {
        setInterimTranscript(interimText);
        if (finalText) {
          hadFinalResultRef.current = true;
          setLastTranscript(finalText);
          setInterimTranscript('');
          onResultRef.current?.(finalText, { isFinal: true, combinedText });
        } else if (interimText) {
          onResultRef.current?.(interimText, { isFinal: false, combinedText });
        }
      },
      onError: (mappedCode) => {
        setErrorCode(mappedCode);
        const msg = getSpeechErrorMessage(mappedCode, t);
        if (msg) announce(msg);
      },
      onEnd: () => {
        sessionRef.current = null;
        isListeningRef.current = false;
        setIsListening(false);
        setInterimTranscript('');
      },
    });

    if (!session.started) {
      setErrorCode(session.errorCode || 'START_FAILED');
      sessionRef.current = null;
      isListeningRef.current = false;
      setIsListening(false);
      return false;
    }

    sessionRef.current = session;
    isListeningRef.current = true;
    setIsListening(true);
    return true;
  }, [isSupported, activeSpeechLocale, continuous, interimResults, announce, t]);

  const toggleListening = useCallback(() => {
    if (isListeningRef.current || sessionRef.current) {
      stopListening();
    } else {
      startListening();
    }
  }, [startListening, stopListening]);

  // Always abort recognition cleanly on unmount so microphone is never left active
  useEffect(() => {
    return () => {
      if (sessionRef.current) {
        sessionRef.current.abort();
        sessionRef.current = null;
      }
      isListeningRef.current = false;
    };
  }, []);

  const errorMessage = useMemo(
    () => (errorCode ? getSpeechErrorMessage(errorCode, t) : ''),
    [errorCode, t]
  );

  const changeSpeechLang = useCallback((nextLang) => {
    setSelectedLangOverride(nextLang);
    if (sessionRef.current) {
      sessionRef.current.stop();
    }
  }, []);

  return {
    isSupported,
    isListening,
    speechLocale: activeSpeechLocale,
    speechLanguages: SPEECH_RECOGNITION_LANGUAGES,
    selectedLangOverride,
    setSpeechLang: changeSpeechLang,
    interimTranscript,
    lastTranscript,
    errorCode,
    errorMessage,
    showUnsupportedNote,
    startListening,
    stopListening,
    toggleListening,
    clearError,
  };
}
