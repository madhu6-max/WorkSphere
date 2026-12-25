import { useCallback } from 'react';
import { Search, X } from 'lucide-react';
import { useLanguage } from '../../hooks/useLanguage';
import { useSpeechRecognition } from '../../hooks/useSpeechRecognition';
import { cn } from '../../utils/cn';
import { mergeTranscriptIntoQuery } from '../../utils/speechRecognition';
import {
  VoiceSearchButton,
  VoiceSearchFeedback,
} from './VoiceSearchControls';

/**
 * Reusable accessible search bar input with RTL-ready logical padding
 * and optional Web Speech API voice search support (`enableVoiceSearch`).
 */
export function SearchBar({
  value,
  onChange,
  onSubmit,
  onClear,
  placeholder = 'Search jobs, skills, or keywords...',
  ariaLabel = 'Search',
  buttonLabel,
  enableVoiceSearch = false,
  floatingVoiceFeedback = false,
  className,
  inputClassName,
}) {
  const { t } = useLanguage();

  const handleVoiceResult = useCallback(
    (spokenText, meta) => {
      if (!enableVoiceSearch || !spokenText) return;
      const nextVal = meta?.isFinal
        ? mergeTranscriptIntoQuery(value || '', spokenText, { append: false })
        : spokenText;
      onChange?.({ target: { value: nextVal } });
    },
    [enableVoiceSearch, value, onChange]
  );

  const speech = useSpeechRecognition({
    onResult: handleVoiceResult,
    continuous: false,
    interimResults: true,
  });

  const handleFormSubmit = (event) => {
    if (onSubmit) {
      event.preventDefault();
      if (enableVoiceSearch && speech.isListening) {
        speech.stopListening();
      }
      onSubmit(value);
    }
  };

  const endPadding =
    enableVoiceSearch && value && onClear
      ? 'pe-16'
      : enableVoiceSearch || (value && onClear)
      ? 'pe-10'
      : 'pe-3';

  return (
    <div className={cn('relative w-full space-y-1.5', className)}>
      <form
        onSubmit={handleFormSubmit}
        className="flex w-full items-center gap-2"
        role="search"
      >
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={value}
            onChange={onChange}
            placeholder={
              placeholder || t('jobs.searchPlaceholder', 'Search jobs, skills, or keywords...')
            }
            aria-label={ariaLabel || t('buttons.search', 'Search')}
            className={cn(
              'block w-full rounded-lg border border-slate-300 bg-white py-2.5 ps-10 text-sm text-slate-900',
              endPadding,
              'placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20',
              inputClassName
            )}
          />

          <div className="absolute end-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
            {value && onClear ? (
              <button
                type="button"
                onClick={onClear}
                aria-label={t('buttons.clearSearch', 'Clear search')}
                className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}

            {enableVoiceSearch ? (
              <VoiceSearchButton
                isSupported={speech.isSupported}
                isListening={speech.isListening}
                onClick={speech.toggleListening}
                size="sm"
              />
            ) : null}
          </div>
        </div>

        {buttonLabel ? (
          <button
            type="submit"
            className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2"
          >
            {buttonLabel}
          </button>
        ) : null}
      </form>

      {enableVoiceSearch ? (
        <VoiceSearchFeedback
          isSupported={speech.isSupported}
          isListening={speech.isListening}
          speechLocale={speech.speechLocale}
          onChangeSpeechLang={speech.setSpeechLang}
          onStop={speech.stopListening}
          interimTranscript={speech.interimTranscript}
          lastTranscript={speech.lastTranscript}
          errorMessage={speech.errorMessage}
          showUnsupportedNote={speech.showUnsupportedNote}
          onDismissError={speech.clearError}
          showReviewHint={!floatingVoiceFeedback}
          compact={floatingVoiceFeedback}
          className={
            floatingVoiceFeedback
              ? 'absolute inset-x-0 top-full z-30 mt-1.5 rounded-lg bg-white p-1.5 shadow-lg ring-1 ring-slate-200'
              : ''
          }
        />
      ) : null}
    </div>
  );
}
