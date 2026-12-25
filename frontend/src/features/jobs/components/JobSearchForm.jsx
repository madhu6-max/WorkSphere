import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { History, MapPin, Search, X } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { useSpeechRecognition } from '../../../shared/hooks/useSpeechRecognition';
import { cn } from '../../../shared/utils/cn';
import { mergeTranscriptIntoQuery } from '../../../shared/utils/speechRecognition';
import { Button } from '../../../shared/components/common/Button';
import {
  VoiceSearchButton,
  VoiceSearchFeedback,
} from '../../../shared/components/common/VoiceSearchControls';
import {
  clearRecentSearches,
  filterRecentSearches,
  loadRecentSearches,
  normalizeSearchTerm,
  recordRecentSearch,
  removeRecentSearch,
} from '../services/recentSearchHistory';

/**
 * Reusable localized job keyword + location search form used on the Find Jobs page.
 * Includes browser-native voice-to-text search and optional account-scoped automatic
 * Recent Searches history stored locally in the current browser.
 */
export function JobSearchForm({
  initialQuery = '',
  initialLocation = '',
  onSearch,
  submitLabel,
  userId = '',
  enableRecentSearches = false,
  className,
}) {
  const { t } = useLanguage();
  const [query, setQuery] = useState(initialQuery);
  const [location, setLocation] = useState(initialLocation);
  const [historyItems, setHistoryItems] = useState(() =>
    enableRecentSearches && userId ? loadRecentSearches(userId) : []
  );
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef(null);
  const keywordInputRef = useRef(null);

  const isHistoryEnabled = Boolean(enableRecentSearches && userId);
  const [loadedForUserId, setLoadedForUserId] = useState(isHistoryEnabled ? userId : '');

  // Synchronously reset/reload history when the authenticated account changes (prevents cross-user leakage)
  if (loadedForUserId !== (isHistoryEnabled ? userId : '')) {
    const nextUser = isHistoryEnabled ? userId : '';
    setLoadedForUserId(nextUser);
    setHistoryItems(nextUser ? loadRecentSearches(nextUser) : []);
    setActiveIndex(-1);
    setIsDropdownOpen(false);
  }

  // Close dropdown on outside click
  useEffect(() => {
    if (!isDropdownOpen) return undefined;
    const handleOutsideClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isDropdownOpen]);

  const filteredHistory = useMemo(
    () => (isHistoryEnabled ? filterRecentSearches(historyItems, query) : []),
    [isHistoryEnabled, historyItems, query]
  );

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

  const commitSearch = useCallback(
    (rawQ, rawLocation) => {
      const cleanQ = normalizeSearchTerm(rawQ);
      const cleanLocation = normalizeSearchTerm(rawLocation);
      if (isHistoryEnabled && (cleanQ || cleanLocation)) {
        const updated = recordRecentSearch(userId, {
          q: cleanQ,
          location: cleanLocation,
        });
        setHistoryItems(updated);
      }
      setIsDropdownOpen(false);
      setActiveIndex(-1);
      onSearch?.({ q: cleanQ, location: cleanLocation });
    },
    [isHistoryEnabled, userId, onSearch]
  );

  const handleSubmit = (event) => {
    event.preventDefault();
    if (speech.isListening) {
      speech.stopListening();
    }
    commitSearch(query, location);
  };

  const handleSelectHistory = (entry) => {
    setQuery(entry.q);
    setLocation(entry.location);
    commitSearch(entry.q, entry.location);
  };

  const handleDeleteEntry = (event, entryId) => {
    event.preventDefault();
    event.stopPropagation();
    const updated = removeRecentSearch(userId, entryId);
    setHistoryItems(updated);
    setActiveIndex(-1);
    keywordInputRef.current?.focus();
  };

  const handleClearAll = (event) => {
    event.preventDefault();
    event.stopPropagation();
    clearRecentSearches(userId);
    setHistoryItems([]);
    setActiveIndex(-1);
    keywordInputRef.current?.focus();
  };

  const handleKeywordKeyDown = (event) => {
    if (!isHistoryEnabled) return;
    if (event.key === 'Escape') {
      setIsDropdownOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (event.key === 'ArrowDown') {
      if (!isDropdownOpen) {
        setIsDropdownOpen(true);
      }
      if (filteredHistory.length > 0) {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % filteredHistory.length);
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      if (isDropdownOpen && filteredHistory.length > 0) {
        event.preventDefault();
        setActiveIndex((prev) => (prev <= 0 ? filteredHistory.length - 1 : prev - 1));
      }
      return;
    }
    if (event.key === 'Enter' && isDropdownOpen && activeIndex >= 0 && filteredHistory[activeIndex]) {
      event.preventDefault();
      handleSelectHistory(filteredHistory[activeIndex]);
    }
  };

  const showDropdown = isHistoryEnabled && isDropdownOpen;
  const activeOptionId =
    showDropdown && activeIndex >= 0 && filteredHistory[activeIndex]
      ? `ws-recent-opt-${activeIndex}`
      : undefined;

  return (
    <div ref={containerRef} className="space-y-2">
      <form
        onSubmit={handleSubmit}
        role="search"
        aria-label={buttonText}
        className={cn(
          'flex flex-col gap-2 rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-2 shadow-sm md:flex-row md:items-center',
          className
        )}
      >
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ws-text-subtle)]"
            aria-hidden="true"
          />
          <input
            ref={keywordInputRef}
            type="text"
            value={query}
            onFocus={() => {
              if (isHistoryEnabled) setIsDropdownOpen(true);
            }}
            onClick={() => {
              if (isHistoryEnabled) setIsDropdownOpen(true);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(-1);
              if (isHistoryEnabled && !isDropdownOpen) {
                setIsDropdownOpen(true);
              }
            }}
            onKeyDown={handleKeywordKeyDown}
            placeholder={keywordPlaceholder}
            aria-label={keywordPlaceholder}
            role={isHistoryEnabled ? 'combobox' : undefined}
            aria-autocomplete={isHistoryEnabled ? 'list' : undefined}
            aria-expanded={isHistoryEnabled ? showDropdown : undefined}
            aria-controls={isHistoryEnabled ? 'ws-recent-searches-listbox' : undefined}
            aria-activedescendant={activeOptionId}
            autoComplete="off"
            className="w-full rounded-lg border border-transparent bg-transparent py-2.5 ps-10 pe-11 text-sm text-[var(--ws-text)] placeholder:text-[var(--ws-text-subtle)] transition-colors duration-150 focus:border-[var(--ws-border-strong)] focus:bg-[var(--ws-surface-subtle)] focus:outline-none"
          />
          <div className="absolute end-2 top-1/2 -translate-y-1/2">
            <VoiceSearchButton
              isSupported={speech.isSupported}
              isListening={speech.isListening}
              onClick={speech.toggleListening}
              size="sm"
            />
          </div>

          {showDropdown ? (
            <div
              data-recent-search-dropdown
              className="absolute start-0 end-0 top-full z-40 mt-2 overflow-hidden rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-elevated)] shadow-[var(--ws-shadow-md)]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--ws-border-subtle)] px-3 py-2">
                <span
                  data-recent-search-heading
                  className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ws-text-muted)]"
                >
                  {t('searchHistory.title', 'Recent Searches')}
                </span>
                {historyItems.length > 0 ? (
                  <button
                    type="button"
                    data-recent-search-clear
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleClearAll}
                    aria-label={t('searchHistory.clearAllAria', 'Clear all recent searches')}
                    className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--ws-text-muted)] transition-colors duration-150 hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-danger-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)] cursor-pointer"
                  >
                    {t('searchHistory.clearAll', 'Clear all')}
                  </button>
                ) : null}
              </div>

              {historyItems.length === 0 ? (
                <p className="px-3 py-3 text-xs text-[var(--ws-text-muted)]">
                  {t(
                    'searchHistory.empty',
                    'Your submitted searches will appear here automatically.'
                  )}
                </p>
              ) : filteredHistory.length === 0 ? (
                <p className="px-3 py-3 text-xs text-[var(--ws-text-muted)]">
                  {t(
                    'searchHistory.noMatches',
                    'No recent searches match your typing.'
                  )}
                </p>
              ) : (
                <ul
                  id="ws-recent-searches-listbox"
                  role="listbox"
                  aria-label={t('searchHistory.title', 'Recent Searches')}
                  className="max-h-64 divide-y divide-[var(--ws-border-subtle)] overflow-y-auto"
                >
                  {filteredHistory.map((entry, idx) => {
                    const isActive = idx === activeIndex;
                    const labelText = entry.q || t('searchHistory.anyKeyword', 'All jobs');
                    const removeAria = t(
                      'searchHistory.removeAria',
                      'Remove {query} from recent searches',
                      { query: entry.location ? `${labelText}, ${entry.location}` : labelText }
                    );

                    return (
                      <li
                        key={entry.id}
                        id={`ws-recent-opt-${idx}`}
                        role="option"
                        aria-selected={isActive}
                        data-recent-search-item
                        className={cn(
                          'flex items-center justify-between gap-2 px-3 py-2 text-sm transition-colors duration-150',
                          isActive
                            ? 'bg-[var(--ws-accent-subtle)]'
                            : 'hover:bg-[var(--ws-surface-subtle)]'
                        )}
                      >
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => handleSelectHistory(entry)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-start cursor-pointer focus-visible:outline-none"
                        >
                          <History
                            className="h-3.5 w-3.5 shrink-0 text-[var(--ws-text-subtle)]"
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1 truncate font-medium text-[var(--ws-text)]">
                            {labelText}
                          </span>
                          {entry.location ? (
                            <span className="inline-flex shrink-0 items-center gap-1 truncate text-xs text-[var(--ws-text-muted)] max-w-[40%]">
                              <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{entry.location}</span>
                            </span>
                          ) : null}
                        </button>
                        <button
                          type="button"
                          data-recent-search-remove
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => handleDeleteEntry(e, entry.id)}
                          aria-label={removeAria}
                          title={t('searchHistory.removeTitle', 'Remove search')}
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--ws-text-subtle)] transition-colors duration-150 hover:bg-[var(--ws-danger-bg)] hover:text-[var(--ws-danger-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : null}
        </div>

        <div className="hidden h-7 w-px bg-[var(--ws-border)] md:block" aria-hidden="true" />

        <div className="relative flex-1 md:max-w-xs">
          <MapPin
            className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ws-text-subtle)]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder={locationPlaceholder}
            aria-label={locationPlaceholder}
            className="w-full rounded-lg border border-transparent bg-transparent py-2.5 ps-10 pe-3 text-sm text-[var(--ws-text)] placeholder:text-[var(--ws-text-subtle)] transition-colors duration-150 focus:border-[var(--ws-border-strong)] focus:bg-[var(--ws-surface-subtle)] focus:outline-none"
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
