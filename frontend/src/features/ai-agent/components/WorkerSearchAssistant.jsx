import { useCallback, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Info,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { useSpeechRecognition } from '../../../shared/hooks/useSpeechRecognition';
import {
  AI_BACKEND_BOUNDARY,
  parseNaturalLanguageJobQuery,
  requestBackendAi,
} from '../services/aiService';
import { searchPublishedJobs } from '../../jobs/services/jobService';
import {
  formatEnumLabel,
  formatJobLocation,
  formatSalaryRange,
} from '../../../shared/utils/formatters';
import { computeJobMatch } from '../../jobs/utils/jobMatching';
import { localizeJobCategory } from '../../../shared/utils/referenceLocalization';
import { mergeTranscriptIntoQuery } from '../../../shared/utils/speechRecognition';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card, CardHeader } from '../../../shared/components/common/Card';
import {
  VoiceSearchButton,
  VoiceSearchFeedback,
} from '../../../shared/components/common/VoiceSearchControls';

const EXAMPLE_PROMPTS = [
  {
    key: 'assistant.searchExamplePartTime',
    text: 'I want a part-time job near my city',
  },
  {
    key: 'assistant.searchExampleSkills',
    text: 'Find jobs suitable for my skills',
  },
  {
    key: 'assistant.searchExampleWeekend',
    text: 'I need a weekend job',
  },
  {
    key: 'assistant.searchExampleSalary',
    text: 'Driver or delivery jobs paying 18000 to 30000 per month',
  },
  {
    key: 'assistant.searchExampleUrgent',
    text: 'Urgent jobs starting soon in electrician or repair work',
  },
  {
    key: 'assistant.searchExampleRemoteIt',
    text: 'I am looking for remote IT work',
  },
];

/**
 * Natural-language Worker Job Search Assistant.
 * Converts worker requests into structured filters, previews actual matching jobs
 * from Supabase (never inventing listings), and preserves full user control.
 */
export function WorkerSearchAssistant({
  categoriesCatalogue = [],
  workerContext = null,
  onApplyFilters = null,
  onQueryParsed = null,
}) {
  const { t, language } = useLanguage();

  const [promptText, setPromptText] = useState('');
  const [parsedResult, setParsedResult] = useState(null);
  const [previewJobs, setPreviewJobs] = useState([]);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [hasLoadedPreview, setHasLoadedPreview] = useState(false);
  const [isQueryingLiveAi, setIsQueryingLiveAi] = useState(false);
  const [liveAiError, setLiveAiError] = useState('');

  const handleVoiceTranscript = useCallback((spokenText, meta) => {
    if (!spokenText) return;
    if (meta?.isFinal) {
      setPromptText((prev) =>
        mergeTranscriptIntoQuery(prev, spokenText, { append: false })
      );
    } else {
      setPromptText(spokenText);
    }
  }, []);

  const speech = useSpeechRecognition({
    onResult: handleVoiceTranscript,
    continuous: false,
    interimResults: true,
  });

  const runLiveJobPreview = async (pf) => {
    setIsLoadingPreview(true);
    setPreviewError('');
    try {
      const { jobs } = await searchPublishedJobs({
        q: pf.q || '',
        city: pf.city || '',
        categoryId: pf.categoryId || '',
        employmentType: pf.employmentType || '',
        workMode: pf.workMode || '',
        salaryMin: pf.salaryMin || '',
        salaryMax: pf.salaryMax || '',
        paymentFrequency: pf.paymentFrequency || '',
        urgentOnly: Boolean(pf.urgentOnly),
        excludeRecruiterId: workerContext?.userId || '',
        excludeUnavailable: true,
        sortBy: 'newest',
        page: 1,
        pageSize: 12,
      });

      const enriched = (jobs || []).map((job) => {
        if (!workerContext) return { job, match: null };
        const match = computeJobMatch(job, workerContext);
        return { job, match };
      });

      const filtered = enriched.filter(({ match }) => {
        if (!match) return true;
        if (pf.requireSkillsMatch && (match.factors?.S?.score ?? 0) < 40) return false;
        if (pf.requireLocationCompat && (match.factors?.L?.score ?? 0) < 50) return false;
        if (pf.requireAvailCompat && (match.factors?.A?.score ?? 0) < 50) return false;
        return true;
      });

      filtered.sort((a, b) => {
        if (pf.urgentOnly) {
          if (Boolean(a.job.urgent) !== Boolean(b.job.urgent)) {
            return a.job.urgent ? -1 : 1;
          }
        }
        if (a.match && b.match) {
          return b.match.totalScore - a.match.totalScore;
        }
        return new Date(b.job.created_at) - new Date(a.job.created_at);
      });

      setPreviewJobs(filtered.slice(0, 4));
      setHasLoadedPreview(true);
    } catch (err) {
      setPreviewError(
        err?.message ||
          t('assistant.previewLoadError', 'Unable to fetch live jobs for these filters.')
      );
      setPreviewJobs([]);
      setHasLoadedPreview(true);
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleRuleBasedParse = (customPrompt) => {
    const activePrompt = customPrompt !== undefined ? customPrompt : promptText;
    if (customPrompt !== undefined) setPromptText(customPrompt);
    setLiveAiError('');
    const result = parseNaturalLanguageJobQuery({
      promptText: activePrompt,
      categoriesCatalogue,
      workerContext,
      language,
    });
    setParsedResult(result);
    onQueryParsed?.({ ...result, promptText: activePrompt });
    runLiveJobPreview(result.parsedFilters);
  };

  const handleLiveAiParse = async () => {
    if (!promptText.trim()) return;
    setLiveAiError('');
    setIsQueryingLiveAi(true);
    try {
      const response = await requestBackendAi(
        AI_BACKEND_BOUNDARY.endpoints.searchIntent,
        {
          promptText: promptText.trim(),
          language,
          preferredCity: workerContext?.profile?.city || '',
          workerCurrency: workerContext?.workerProfile?.preferred_currency || '',
        }
      );

      if (response?.filters) {
        const f = response.filters;
        const matchedCat = f.categoryKeyword
          ? categoriesCatalogue.find((c) => {
              const kw = String(f.categoryKeyword).toLowerCase();
              return (
                (c.name || '').toLowerCase().includes(kw) ||
                localizeJobCategory(c, language).name.toLowerCase().includes(kw)
              );
            })
          : null;

        const normalizedFilters = {
          q: f.keywords || '',
          employmentType: f.employmentType || '',
          workMode: f.workMode || '',
          city: f.city || '',
          categoryId: matchedCat?.id || '',
          salaryMin: f.salaryMin ? String(f.salaryMin) : '',
          salaryMax: f.salaryMax ? String(f.salaryMax) : '',
          paymentFrequency: f.paymentFrequency || '',
          targetCurrency: '',
          urgentOnly: Boolean(f.urgentOnly),
          requireSkillsMatch: Boolean(f.requireSkillsMatch),
          requireLocationCompat: false,
          requireAvailCompat: Boolean(f.requireAvailCompat),
          sortBy: 'best_match',
        };

        const result = {
          sourceType: 'LIVE_AI',
          parsedFilters: normalizedFilters,
          explanations: [
            f.explanation ||
              t(
                'assistant.liveAiInterpretedNote',
                'Interpreted by the live server AI provider. Review filters before applying.'
              ),
          ],
          rawPrompt: promptText.trim(),
        };
        setParsedResult(result);
        onQueryParsed?.({ ...result, promptText: promptText.trim() });
        runLiveJobPreview(normalizedFilters);
      } else {
        setLiveAiError(
          t('assistant.liveAiEmptySearch', 'Live AI search endpoint returned empty filters.')
        );
      }
    } catch (err) {
      setLiveAiError(
        err?.message ||
          `${t('assistant.liveAiUnavailable', 'Live AI provider is currently unavailable.')} ${AI_BACKEND_BOUNDARY.requiredBackendNote}`
      );
    } finally {
      setIsQueryingLiveAi(false);
    }
  };

  const pf = parsedResult?.parsedFilters;
  const matchedCatObj = pf?.categoryId
    ? categoriesCatalogue.find((c) => c.id === pf.categoryId)
    : null;
  const matchedCatName = matchedCatObj
    ? localizeJobCategory(matchedCatObj, language).name
    : '';

  return (
    <Card className="border-[#0A66C2]/25 bg-gradient-to-b from-[#EEF5FC]/40 to-white">
      <CardHeader
        title={t('assistant.workerSearchTitle', 'Natural-Language Job Discovery Assistant')}
        description={t(
          'assistant.workerSearchDesc',
          'Describe the work, schedule, salary range, or location you want. Converts your request into structured WORKSPHERE filters and previews matching live jobs.'
        )}
        action={
          <Badge variant={parsedResult?.sourceType === 'LIVE_AI' ? 'primary' : 'info'}>
            {parsedResult?.sourceType === 'LIVE_AI'
              ? t('assistant.liveAiBadge', 'Live Gemini Search')
              : t('assistant.ruleBasedHelperBadge', 'Rule-Based Parser')}
          </Badge>
        }
      />

      <div className="space-y-4">
        <div
          role="note"
          className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-600"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0A66C2]" aria-hidden="true" />
          <span>
            {t(
              'assistant.workerSearchHonestNote',
              'Only genuine published jobs stored in Supabase are shown. You stay in control of every filter.'
            )}
          </span>
        </div>

        {/* Example quick prompts */}
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-600">
            {t('assistant.tryExamplePrompt', 'Try an example request:')}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLE_PROMPTS.map((sample) => {
              const label = t(sample.key, sample.text);
              return (
                <button
                  key={sample.key}
                  type="button"
                  onClick={() => handleRuleBasedParse(label)}
                  className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:border-[#0A66C2]/50 hover:bg-[#EEF5FC] hover:text-[#0A66C2] transition-colors cursor-pointer"
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (speech.isListening) speech.stopListening();
                    handleRuleBasedParse();
                  }
                }}
                placeholder={t(
                  'assistant.workerSearchPlaceholder',
                  'e.g., Part-time weekend delivery jobs near Hyderabad paying 15000 per month'
                )}
                aria-label={t('assistant.workerSearchPlaceholder', 'Describe the job you are looking for')}
                className="w-full rounded-lg border border-slate-300 bg-white py-2.5 ps-9 pe-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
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
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="primary"
                size="md"
                leftIcon={Sparkles}
                onClick={() => handleRuleBasedParse()}
              >
                {t('assistant.convertToFiltersBtn', 'Find Jobs')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={handleLiveAiParse}
                isLoading={isQueryingLiveAi}
                disabled={isQueryingLiveAi || !promptText.trim()}
              >
                {t('assistant.liveAiSearchBtn', 'Ask Live AI')}
              </Button>
            </div>
          </div>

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

        {liveAiError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                {t('assistant.liveAiUnavailableTitle', 'Live AI Provider Not Configured')}
              </p>
              <p className="mt-0.5 text-amber-800">{liveAiError}</p>
            </div>
          </div>
        ) : null}

        {parsedResult ? (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
            {/* Explanations */}
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#0F2942]">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#0A66C2]" aria-hidden="true" />
                {t('assistant.interpretedFiltersTitle', 'Structured Filters Extracted')}
              </p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-slate-600">
                {parsedResult.explanations.map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>
            </div>

            {/* Active Filter Badges */}
            <div className="flex flex-wrap gap-2">
              {pf?.q ? <Badge variant="primary">{t('jobs.keywordLabel', 'Keyword')}: {pf.q}</Badge> : null}
              {matchedCatName ? <Badge variant="info">{t('jobs.categoryLabel', 'Category')}: {matchedCatName}</Badge> : null}
              {pf?.employmentType ? (
                <Badge variant="default">
                  {t('jobs.typeLabel', 'Type')}: {formatEnumLabel(pf.employmentType, language)}
                </Badge>
              ) : null}
              {pf?.workMode ? (
                <Badge variant="default">
                  {t('jobs.modeLabel', 'Mode')}: {formatEnumLabel(pf.workMode, language)}
                </Badge>
              ) : null}
              {pf?.city ? <Badge variant="default">{t('jobs.cityLabel', 'City')}: {pf.city}</Badge> : null}
              {(pf?.salaryMin || pf?.salaryMax) ? (
                <Badge variant="success">
                  {t('jobs.salaryLabel', 'Salary')}:{' '}
                  {[pf.salaryMin ? `≥ ${pf.salaryMin}` : '', pf.salaryMax ? `≤ ${pf.salaryMax}` : '']
                    .filter(Boolean)
                    .join(' ')}
                  {pf.paymentFrequency ? ` / ${formatEnumLabel(pf.paymentFrequency, language)}` : ''}
                </Badge>
              ) : null}
              {pf?.urgentOnly ? <Badge variant="warning">{t('jobs.urgentLabel', 'Urgent Hiring')}</Badge> : null}
              {pf?.requireSkillsMatch ? (
                <Badge variant="primary">{t('assistant.skillsFilterBadge', 'Profile Skills Match')}</Badge>
              ) : null}
              {pf?.requireAvailCompat ? (
                <Badge variant="info">{t('assistant.availFilterBadge', 'Availability Match')}</Badge>
              ) : null}
              {pf?.requireLocationCompat ? (
                <Badge variant="info">{t('assistant.locationFilterBadge', 'Location Match')}</Badge>
              ) : null}
            </div>

            {/* Real Supabase Matching Preview */}
            <div className="border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#0F2942]">
                  {t('assistant.liveMatchingPreviewTitle', 'Matching Live Jobs on WORKSPHERE')}
                </p>
                {onApplyFilters ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    rightIcon={ArrowRight}
                    onClick={() => onApplyFilters(pf)}
                  >
                    {t('assistant.applyFiltersToSearchBtn', 'Open Full Results in Job Search')}
                  </Button>
                ) : null}
              </div>

              {isLoadingPreview ? (
                <p className="mt-2 text-xs text-slate-500">
                  {t('common.loading', 'Loading matching jobs...')}
                </p>
              ) : previewError ? (
                <p className="mt-2 text-xs text-red-700">{previewError}</p>
              ) : hasLoadedPreview && previewJobs.length === 0 ? (
                <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  {t(
                    'assistant.noLivePreviewJobs',
                    'No active published jobs matched every filter right now. Try broadening the keywords, salary, or city filter.'
                  )}
                </p>
              ) : previewJobs.length > 0 ? (
                <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                  {previewJobs.map(({ job, match }) => (
                    <Link
                      key={job.id}
                      to={`/jobs/${job.id}`}
                      className="block rounded-lg border border-slate-200 bg-slate-50/70 p-3 transition-colors hover:border-[#0A66C2]/50 hover:bg-white"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-[#0F2942] line-clamp-1">
                          {job.title}
                        </p>
                        <div className="flex shrink-0 items-center gap-1">
                          {job.urgent ? (
                            <Badge variant="warning">
                              <Zap className="mr-0.5 h-3 w-3" aria-hidden="true" />
                              {t('jobs.urgentBadge', 'Urgent')}
                            </Badge>
                          ) : null}
                          {match ? (
                            <Badge variant={match.totalScore >= 70 ? 'success' : 'info'}>
                              {match.totalScore}%
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                      <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-600">
                        <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          {formatJobLocation(
                            {
                              locality: job.locality,
                              city: job.city,
                              stateRegion: job.state_region,
                              countryCode: job.country_code,
                            },
                            language
                          )}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[11px] font-medium text-slate-800">
                        {formatSalaryRange({
                          salaryMin: job.salary_min,
                          salaryMax: job.salary_max,
                          currencyCode: job.currency_code,
                          paymentFrequency: job.payment_frequency,
                          locale: language,
                        })}
                      </p>
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
