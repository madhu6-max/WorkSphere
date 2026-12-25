import { useCallback, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { useSpeechRecognition } from '../../../shared/hooks/useSpeechRecognition';
import { cn } from '../../../shared/utils/cn';
import { mergeTranscriptIntoQuery } from '../../../shared/utils/speechRecognition';
import { Button } from '../../../shared/components/common/Button';
import {
  VoiceSearchButton,
  VoiceSearchFeedback,
} from '../../../shared/components/common/VoiceSearchControls';

/**
 * Reusable localized job keyword + location search form used on Landing and Jobs pages.
 * Includes optional browser-native voice-to-text search that populates editable query text.
 */
export function JobSearchForm({
  initialQuery = '',
  initialLocation = '',
  onSearch,
  submitLabel,
  className,
}) {
  const { t } = useLanguage();
  const [query, setQuery] = useState(initialQuery);
  const [location, setLocation] = useState(initialLocation);

  const handleSpeechTranscript = useCallback((spokenText, meta) => {
    if (!spokenText) return;
    if (meta?.isFinal) {
      setQuery((prev) => mergeTranscriptIntoQuery(prev, spokenText, { append: false }));
    } else {
      setQuery(spokenText);
    }
  }, []);

  const speech = useSpeechRecognition({
    onResult: handleSpeechTranscript,
    continuous: false,
    interimResults: true,
  });

  const keywordPlaceholder = t(
    'landing.searchKeywordPlaceholder',
    'Job title, skill, trade, or keyword'
  );
  const locationPlaceholder = t(
    'landing.searchLocationPlaceholder',
    'City, country, or Remote'
  );
  const buttonText = submitLabel || t('landing.searchJobsBtn', 'Search Jobs');

  const handleSubmit = (event) => {
    event.preventDefault();
    if (speech.isListening) {
      speech.stopListening();
    }
    onSearch?.({
      q: query.trim(),
      location: location.trim(),
    });
  };

  return (
    <div className="space-y-2">
      <form
        onSubmit={handleSubmit}
        role="search"
        aria-label={buttonText}
        className={cn(
          'flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm md:flex-row md:items-center',
          className
        )}
      >
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={keywordPlaceholder}
            aria-label={keywordPlaceholder}
            className="w-full rounded-lg border border-transparent bg-transparent py-2.5 ps-10 pe-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-200 focus:bg-slate-50 focus:outline-none"
          />
          <div className="absolute end-2 top-1/2 -translate-y-1/2">
            <VoiceSearchButton
              isSupported={speech.isSupported}
              isListening={speech.isListening}
              onClick={speech.toggleListening}
              size="sm"
            />
          </div>
        </div>

        <div className="hidden h-7 w-px bg-slate-200 md:block" aria-hidden="true" />

        <div className="relative flex-1 md:max-w-xs">
          <MapPin
            className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder={locationPlaceholder}
            aria-label={locationPlaceholder}
            className="w-full rounded-lg border border-transparent bg-transparent py-2.5 ps-10 pe-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-200 focus:bg-slate-50 focus:outline-none"
          />
        </div>

        <Button type="submit" variant="secondary" size="lg" className="w-full md:w-auto">
          {buttonText}
        </Button>
      </form>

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
      />
    </div>
  );
}
