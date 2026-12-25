import { AlertCircle, Mic, MicOff, Shield, Square, X } from 'lucide-react';
import { useLanguage } from '../../hooks/useLanguage';
import { cn } from '../../utils/cn';
import { SPEECH_RECOGNITION_LANGUAGES } from '../../utils/speechRecognition';

/**
 * Subtle accessible microphone button paired with editable search inputs.
 * Checks browser support before enabling capture; when unsupported, stays
 * aria-disabled and toggles a translated non-blocking explanation on click.
 */
export function VoiceSearchButton({
  isSupported,
  isListening,
  onClick,
  size = 'md',
  className,
}) {
  const { t } = useLanguage();

  const label = !isSupported
    ? t('voiceSearch.unsupportedLabel', 'Voice search unavailable in this browser')
    : isListening
    ? t('voiceSearch.stopListeningLabel', 'Stop voice input')
    : t('voiceSearch.startListeningLabel', 'Search with voice');

  const sizeClass = size === 'sm' ? 'h-7 w-7' : 'h-8 w-8';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={isSupported ? isListening : undefined}
      aria-disabled={!isSupported ? 'true' : undefined}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-1',
        sizeClass,
        !isSupported
          ? 'border-slate-200 bg-slate-50 text-slate-400 hover:bg-slate-100 hover:text-slate-600'
          : isListening
          ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
          : 'border-slate-200 bg-white text-slate-600 hover:border-[#1D4ED8]/40 hover:bg-[#EEF5FC] hover:text-[#1D4ED8]',
        className
      )}
    >
      {!isSupported ? (
        <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
      ) : isListening ? (
        <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
      ) : (
        <Mic className="h-3.5 w-3.5" aria-hidden="true" />
      )}
    </button>
  );
}

/**
 * Non-blocking voice status bar displaying listening indicator, speech-language
 * selector, stop control, browser privacy explanation, and fallback alerts.
 */
export function VoiceSearchFeedback({
  isSupported,
  isListening,
  speechLocale,
  onChangeSpeechLang,
  onStop,
  interimTranscript = '',
  lastTranscript = '',
  errorMessage = '',
  showUnsupportedNote = false,
  onDismissError,
  showReviewHint = true,
  compact = false,
  className,
}) {
  const { t } = useLanguage();

  const shouldRender =
    isListening ||
    Boolean(errorMessage) ||
    (!isSupported && showUnsupportedNote) ||
    Boolean(showReviewHint && lastTranscript);

  if (!shouldRender) {
    return null;
  }

  return (
    <div className={cn('space-y-1.5 text-start', className)}>
      {isListening ? (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1D4ED8]/25 bg-[#EEF5FC] px-3 py-2 text-xs text-[#0F2942]',
            compact ? 'text-[11px]' : ''
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-600 animate-pulse"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                {t('voiceSearch.listeningStatus', 'Listening... Speak a job title, skill, or location.')}
              </p>
              {interimTranscript ? (
                <p className="mt-0.5 truncate text-slate-700">“{interimTranscript}”</p>
              ) : (
                <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-600">
                  <Shield className="h-3 w-3 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
                  <span>
                    {t(
                      'voiceSearch.privacyNote',
                      'Requires browser microphone permission. WORKSPHERE never records or stores audio.'
                    )}
                  </span>
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {typeof onChangeSpeechLang === 'function' ? (
              <label className="inline-flex items-center gap-1">
                <span className="sr-only">
                  {t('voiceSearch.languageSelectLabel', 'Speech recognition language')}
                </span>
                <select
                  value={speechLocale}
                  onChange={(e) => onChangeSpeechLang(e.target.value)}
                  aria-label={t('voiceSearch.languageSelectLabel', 'Speech recognition language')}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                >
                  {SPEECH_RECOGNITION_LANGUAGES.map((item) => (
                    <option key={item.speechLocale} value={item.speechLocale}>
                      {item.nativeName} ({item.label})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button
              type="button"
              onClick={onStop}
              className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
              {t('voiceSearch.stopBtn', 'Stop')}
            </button>
          </div>
        </div>
      ) : null}

      {!isListening && (errorMessage || (!isSupported && showUnsupportedNote)) ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <p>
              {errorMessage ||
                t(
                  'voiceSearch.unsupportedDesc',
                  'Voice input is not available in this browser. Type your search as usual — text search works normally.'
                )}
            </p>
          </div>
          {typeof onDismissError === 'function' ? (
            <button
              type="button"
              onClick={onDismissError}
              aria-label={t('buttons.close', 'Close')}
              className="rounded p-0.5 text-amber-700 hover:bg-amber-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      {!isListening && !errorMessage && showReviewHint && lastTranscript ? (
        <p className="text-[11px] text-slate-600">
          {t(
            'voiceSearch.reviewBeforeSearch',
            'Voice text added to search box — review or edit it before searching.'
          )}
        </p>
      ) : null}
    </div>
  );
}
