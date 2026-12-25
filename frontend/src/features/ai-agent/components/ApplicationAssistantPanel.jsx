import { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Info,
  MessageSquare,
  Sparkles,
} from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  AI_BACKEND_BOUNDARY,
  buildRuleBasedApplicationGuidance,
  requestBackendAi,
} from '../services/aiService';
import { formatEnumLabel, formatJobLocation } from '../../../shared/utils/formatters';
import { localizeSkill } from '../../../shared/utils/referenceLocalization';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';

/**
 * Ethical Application Preparation Assistant grounded in a real Supabase job listing
 * and the authenticated worker's saved skills/resumes/availability.
 * Never fabricates credentials or auto-submits applications.
 */
export function ApplicationAssistantPanel({
  job,
  workerContext = null,
  resumes = [],
  currentCoverMessage = '',
  onApplyCoverDraft,
  onSaveConversation,
  compact = false,
}) {
  const { t, language } = useLanguage();
  const [focusMode, setFocusMode] = useState('READINESS');
  const [editableDraft, setEditableDraft] = useState('');
  const [liveAiGuidance, setLiveAiGuidance] = useState(null);
  const [liveError, setLiveError] = useState('');
  const [isQueryingLive, setIsQueryingLive] = useState(false);
  const [appliedNotice, setAppliedNotice] = useState('');
  const [lastJobId, setLastJobId] = useState(job?.id || null);

  if ((job?.id || null) !== lastJobId) {
    setLastJobId(job?.id || null);
    setLiveAiGuidance(null);
    setLiveError('');
    setAppliedNotice('');
    setEditableDraft('');
  }

  const deterministic = job
    ? buildRuleBasedApplicationGuidance({
        job,
        workerContext,
        resumes,
        coverDraft: currentCoverMessage,
        language,
      })
    : null;

  if (!job || !deterministic) {
    return (
      <Card padding="md">
        <p className="text-xs text-slate-600">
          {t(
            'assistant.appSelectJobPrompt',
            'Select a published job listing to review requirements, check missing application info, and prepare a tailored cover draft and interview notes.'
          )}
        </p>
      </Card>
    );
  }

  const activeGuidance = liveAiGuidance || deterministic;
  const activeDraftValue = editableDraft || activeGuidance.coverLetterDraft || '';

  const handleGenerateRuleBasedRefresh = () => {
    setLiveAiGuidance(null);
    setLiveError('');
    setAppliedNotice('');
    const fresh = buildRuleBasedApplicationGuidance({
      job,
      workerContext,
      resumes,
      coverDraft: currentCoverMessage,
      language,
    });
    setEditableDraft(fresh?.coverLetterDraft || '');

    if (onSaveConversation && fresh) {
      onSaveConversation({
        conversationType: 'APPLICATION_ASSIST',
        userMessage: `Prepare application for: ${job.title} (${focusMode})`,
        assistantMessage: [
          `[Rule-Based Application Readiness]`,
          fresh.resumeGuidance,
          fresh.missingApplicationInfo.length > 0
            ? `Missing / Check:\n- ${fresh.missingApplicationInfo.join('\n- ')}`
            : 'All basic readiness checks look good.',
          `Draft Cover Letter:\n${fresh.coverLetterDraft}`,
        ].join('\n\n'),
        source: 'RULE_BASED',
      });
    }
  };

  const handleTryLiveAi = async () => {
    setLiveError('');
    setAppliedNotice('');
    setIsQueryingLive(true);
    try {
      const response = await requestBackendAi(
        AI_BACKEND_BOUNDARY.endpoints.applicationGuidance,
        {
          focusMode,
          language,
          jobSummary: {
            title: job.title,
            description: job.description || '',
            requirements: job.requirements || '',
            employmentType: job.employment_type || '',
            workMode: job.work_mode || '',
            resumeRequirement: job.resume_requirement || 'OPTIONAL',
            location: formatJobLocation(
              {
                city: job.city,
                stateRegion: job.state_region,
                countryCode: job.country_code,
              },
              language
            ),
            requiredSkills: (job.job_skills || [])
              .map((js) => js.skills?.name)
              .filter(Boolean),
          },
          workerSummary: {
            skills: (workerContext?.workerSkillList || [])
              .map((s) => localizeSkill(s, language).name || s.name)
              .filter(Boolean),
            preferredCity: workerContext?.workerProfile?.preferred_city || '',
            availabilityStatus:
              workerContext?.availability?.availability_status ||
              workerContext?.workerProfile?.availability_status ||
              '',
            hasResumeUploaded: resumes.length > 0,
            coverDraft: currentCoverMessage || '',
          },
        }
      );

      if (response?.guidance) {
        const g = response.guidance;
        setLiveAiGuidance({
          ...deterministic,
          ...g,
          sourceType: 'LIVE_AI',
        });
        if (g.coverLetterDraft) {
          setEditableDraft(g.coverLetterDraft);
        }
        if (onSaveConversation) {
          onSaveConversation({
            conversationType: 'APPLICATION_ASSIST',
            userMessage: `[Live AI] Application guidance for: ${job.title}`,
            assistantMessage: g.coverLetterDraft || g.resumeGuidance || 'Live AI guidance generated.',
            source: 'LIVE_AI',
          });
        }
      } else {
        setLiveError('Live AI application guidance endpoint returned an empty response.');
      }
    } catch (err) {
      setLiveError(
        err?.message ||
          `Live AI provider unavailable. ${AI_BACKEND_BOUNDARY.requiredBackendNote}`
      );
    } finally {
      setIsQueryingLive(false);
    }
  };

  const handleInsertCoverDraft = () => {
    if (!activeDraftValue.trim()) return;
    onApplyCoverDraft?.(activeDraftValue);
    setAppliedNotice(
      t(
        'assistant.coverAppliedNotice',
        'Inserted editable draft into your cover message. Review and edit before submitting.'
      )
    );
  };

  return (
    <div className={compact ? 'space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs' : 'space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-[#0F2942]">
            {t('assistant.applicationAssistTitle', 'Application Preparation Assistant')}
          </p>
          <p className="text-xs text-slate-600">
            {t(
              'assistant.applicationAssistSubtitle',
              'Understand requirements, check missing items, draft an honest cover message, and prepare for interviews. Never auto-submits.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {deterministic.matchScore !== null ? (
            <Badge variant={deterministic.matchScore >= 70 ? 'success' : 'primary'}>
              {deterministic.matchScore}% {t('dashboard.matchSuffix', 'Match')}
            </Badge>
          ) : null}
          <Badge variant={liveAiGuidance ? 'success' : 'neutral'}>
            {liveAiGuidance
              ? t('assistant.liveAiBadge', 'Live AI')
              : t('assistant.ruleBasedBadge', 'Rule-Based (Grounded)')}
          </Badge>
        </div>
      </div>

      {/* Focus Area Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { key: 'READINESS', label: t('assistant.focusReadiness', 'All & Readiness') },
          { key: 'REQUIREMENTS', label: t('assistant.focusRequirements', 'Requirements & Skills') },
          { key: 'COVER_LETTER', label: t('assistant.focusCover', 'Cover Letter Draft') },
          { key: 'INTERVIEW_PREP', label: t('assistant.focusInterview', 'Interview Prep') },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFocusMode(tab.key)}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
              focusMode === tab.key
                ? 'border-[#0F2942] bg-[#0F2942] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          leftIcon={ClipboardCheck}
          onClick={handleGenerateRuleBasedRefresh}
        >
          {t('assistant.prepareChecklistBtn', 'Prepare Application Checklist')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={Sparkles}
          disabled={isQueryingLive}
          onClick={handleTryLiveAi}
        >
          {isQueryingLive
            ? t('common.loading', 'Checking...')
            : t('assistant.tryLiveAiBtn', 'Try Live AI')}
        </Button>
      </div>

      {liveError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <p>{liveError}</p>
        </div>
      ) : null}

      {appliedNotice ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <p>{appliedNotice}</p>
        </div>
      ) : null}

      {/* Resume Requirement & Missing Application Info */}
      {(focusMode === 'READINESS' || focusMode === 'REQUIREMENTS') ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-2">
            <p className="flex items-center gap-1.5 font-semibold text-[#0F2942]">
              <FileText className="h-3.5 w-3.5 text-[#0A66C2]" aria-hidden="true" />
              {t('jobDetail.resumeReq', 'Resume Requirement')}:{' '}
              <Badge variant={job.resume_requirement === 'MANDATORY' ? 'warning' : 'neutral'}>
                {formatEnumLabel(job.resume_requirement || 'OPTIONAL', t)}
              </Badge>
            </p>
            <p className="text-slate-600 leading-relaxed">{activeGuidance.resumeGuidance}</p>

            {activeGuidance.missingApplicationInfo?.length > 0 ? (
              <div className="border-t border-slate-100 pt-2">
                <p className="font-semibold text-amber-800">
                  {t('assistant.missingInfoHeading', 'Check before applying:')}
                </p>
                <ul className="mt-1 list-disc space-y-1 ps-4 text-amber-900">
                  {activeGuidance.missingApplicationInfo.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="font-medium text-emerald-700">
                {t('assistant.readinessGood', 'Your profile & resume readiness satisfy basic checks for this listing.')}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-2">
            <p className="font-semibold text-[#0F2942]">
              {t('assistant.skillsReqHeading', 'Requirements & Your Verified Skills')}
            </p>
            {activeGuidance.relevantSkills?.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {activeGuidance.relevantSkills.map((name) => (
                  <Badge key={name} variant="success">
                    ✓ {name}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-slate-500">
                {t('assistant.noSkillOverlapNote', 'No direct profile skill tags overlapped — explain practical experience clearly below.')}
              </p>
            )}
            {activeGuidance.requirementsBreakdown?.length > 0 ? (
              <ul className="list-disc space-y-1 ps-4 text-slate-600 border-t border-slate-100 pt-2">
                {activeGuidance.requirementsBreakdown.map((reqItem, idx) => (
                  <li key={idx}>{reqItem}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Editable Cover Letter Draft */}
      {(focusMode === 'READINESS' || focusMode === 'COVER_LETTER') ? (
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor={`cover-draft-${job.id}`} className="flex items-center gap-1.5 font-semibold text-[#0F2942]">
              <MessageSquare className="h-3.5 w-3.5 text-[#0A66C2]" aria-hidden="true" />
              {t('assistant.coverDraftHeading', 'Editable Cover Message Draft (Grounded in Your Real Profile)')}
            </label>
            {onApplyCoverDraft ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={Check}
                onClick={handleInsertCoverDraft}
              >
                {t('assistant.useDraftBtn', 'Use Draft in Application')}
              </Button>
            ) : null}
          </div>
          <textarea
            id={`cover-draft-${job.id}`}
            rows={compact ? 4 : 5}
            value={activeDraftValue}
            onChange={(e) => setEditableDraft(e.target.value)}
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
          />
          <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <Info className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            {t(
              'assistant.neverSubmitsNotice',
              'You remain in full control. Review and adjust this draft before submitting your application.'
            )}
          </p>
        </div>
      ) : null}

      {/* Interview Preparation Tips */}
      {(focusMode === 'READINESS' || focusMode === 'INTERVIEW_PREP') &&
      activeGuidance.interviewPrepTips?.length > 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1.5">
          <p className="font-semibold text-[#0F2942]">
            {t('assistant.interviewPrepHeading', 'Interview & Preparation Checklist')}
          </p>
          <ul className="list-disc space-y-1 ps-4 text-slate-700">
            {activeGuidance.interviewPrepTips.map((tip, idx) => (
              <li key={idx}>{tip}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
