import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Info,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  AI_BACKEND_BOUNDARY,
  buildRuleBasedJobDraft,
  requestBackendAi,
} from '../services/aiService';
import {
  localizeJobCategory,
  localizeSkill,
} from '../../../shared/utils/referenceLocalization';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card, CardHeader } from '../../../shared/components/common/Card';

const RECRUITER_PROMPT_EXAMPLES = [
  {
    key: 'assistant.recruiterExampleDriver',
    label: 'Delivery driver needed in Hyderabad',
    text: 'Need 2 delivery drivers in Hyderabad for local grocery parcels. Full time morning shift 8 AM to 5 PM with Sunday off. Salary 18000 per month plus fuel support. Must hold valid driving license.',
  },
  {
    key: 'assistant.recruiterExampleNurse',
    label: 'Home healthcare caregiver',
    text: 'Looking for experienced patient caregiver in Chennai, day shift 9 AM to 6 PM. Assist elderly patient with mobility and daily care. Salary 22000 per month, weekly rest day.',
  },
  {
    key: 'assistant.recruiterExampleElectrician',
    label: 'Residential electrician (urgent)',
    text: 'Urgent hiring for 3 licensed electricians for building wiring maintenance in Bengaluru. Tools provided, daily or monthly pay 25000 INR.',
  },
];

function matchLiveCategory(suggestedName, categoriesCatalogue, language) {
  if (!suggestedName) return null;
  const target = suggestedName.trim().toLowerCase();
  if (!target) return null;
  return (
    categoriesCatalogue.find((c) => {
      const en = (c.name || '').trim().toLowerCase();
      const loc = localizeJobCategory(c, language).name.trim().toLowerCase();
      return en === target || loc === target || en.includes(target) || target.includes(en);
    }) || null
  );
}

function matchLiveSkills(suggestedNames, skillsCatalogue, language) {
  if (!Array.isArray(suggestedNames) || suggestedNames.length === 0) return [];
  const matched = [];
  const seen = new Set();
  for (const rawName of suggestedNames) {
    const target = String(rawName || '').trim().toLowerCase();
    if (!target) continue;
    const found = skillsCatalogue.find((s) => {
      const en = (s.name || '').trim().toLowerCase();
      const loc = localizeSkill(s, language).name.trim().toLowerCase();
      return en === target || loc === target || (target.length >= 3 && en.includes(target));
    });
    if (found && !seen.has(found.id)) {
      seen.add(found.id);
      matched.push(found);
    }
  }
  return matched;
}

/**
 * Recruiter AI Job Drafting Assistant.
 * Converts rough notes into editable structured job postings, checks missing or
 * misleading/discriminatory fields, suggests localized categories and skills,
 * and requires explicit recruiter confirmation before applying.
 */
export function RecruiterJobAssistant({
  currentValues = {},
  skillsCatalogue = [],
  categoriesCatalogue = [],
  onApplySuggestions = null,
  onDraftGenerated = null,
}) {
  const { t, language } = useLanguage();

  const [notes, setNotes] = useState('');
  const [draftResult, setDraftResult] = useState(null);

  // Recruiter-editable suggestion fields before confirmation
  const [editedTitle, setEditedTitle] = useState('');
  const [editedDescription, setEditedDescription] = useState('');
  const [editedRequirements, setEditedRequirements] = useState('');

  const [applyTitle, setApplyTitle] = useState(true);
  const [applyDescription, setApplyDescription] = useState(true);
  const [applyRequirements, setApplyRequirements] = useState(true);
  const [applyCategory, setApplyCategory] = useState(true);
  const [selectedSkillIds, setSelectedSkillIds] = useState([]);

  const [isQueryingLiveAi, setIsQueryingLiveAi] = useState(false);
  const [liveAiError, setLiveAiError] = useState('');
  const [appliedNotice, setAppliedNotice] = useState('');

  const hydrateEditableDraft = (result) => {
    setDraftResult(result);
    setEditedTitle(result.improvedTitle || '');
    setEditedDescription(result.structuredDescription || '');
    setEditedRequirements(result.suggestedRequirementsNote || '');
    setSelectedSkillIds((result.matchedSkills || []).map((s) => s.id));
    setApplyTitle(Boolean(result.improvedTitle));
    setApplyDescription(Boolean(result.structuredDescription));
    setApplyRequirements(Boolean(result.suggestedRequirementsNote && currentValues?.requirements?.trim() === '' ? false : result.suggestedRequirementsNote));
    setApplyCategory(Boolean(result.matchedCategory));
  };

  const handleRuleBasedDraft = (promptOverride) => {
    const activeNotes = (promptOverride ?? notes).trim();
    if (promptOverride !== undefined) {
      setNotes(promptOverride);
    }
    setLiveAiError('');
    setAppliedNotice('');
    const result = buildRuleBasedJobDraft({
      recruiterNotes: activeNotes,
      currentValues,
      skillsCatalogue,
      categoriesCatalogue,
      language,
    });
    hydrateEditableDraft(result);
    onDraftGenerated?.({ ...result, notes: activeNotes });
  };

  const handleLiveAiDraft = async () => {
    setLiveAiError('');
    setAppliedNotice('');
    setIsQueryingLiveAi(true);

    try {
      const response = await requestBackendAi(
        AI_BACKEND_BOUNDARY.endpoints.jobDraft,
        {
          notes: notes.trim(),
          currentValues,
          language,
        }
      );

      if (response?.draft) {
        const d = response.draft;
        const matchedCat =
          matchLiveCategory(d.suggestedCategoryName, categoriesCatalogue, language) ||
          null;
        const matchedSkills = matchLiveSkills(
          d.suggestedSkillNames,
          skillsCatalogue,
          language
        );

        const normalized = {
          sourceType: 'LIVE_AI',
          improvedTitle: d.improvedTitle || currentValues.title || '',
          structuredDescription: d.structuredDescription || '',
          suggestedRequirementsNote: d.suggestedRequirements || '',
          matchedCategory: matchedCat,
          suggestedCategoryName: d.suggestedCategoryName || '',
          matchedSkills,
          suggestedSkillNames: Array.isArray(d.suggestedSkillNames) ? d.suggestedSkillNames : [],
          missingFields: Array.isArray(d.missingFields) ? d.missingFields : [],
          warnings: Array.isArray(d.warnings) ? d.warnings : [],
        };
        hydrateEditableDraft(normalized);
        onDraftGenerated?.({ ...normalized, notes: notes.trim() });
      } else {
        setLiveAiError(
          t('assistant.liveAiEmptyResponse', 'Live AI endpoint returned an unexpected empty draft.')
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

  const toggleSkillId = (skillId) => {
    setSelectedSkillIds((prev) =>
      prev.includes(skillId) ? prev.filter((id) => id !== skillId) : [...prev, skillId]
    );
  };

  const handleApplyToForm = () => {
    if (!draftResult || !onApplySuggestions) return;
    onApplySuggestions({
      title: applyTitle ? editedTitle.trim() : undefined,
      description: applyDescription ? editedDescription.trim() : undefined,
      requirements: applyRequirements ? editedRequirements.trim() : undefined,
      category_id:
        applyCategory && draftResult.matchedCategory
          ? draftResult.matchedCategory.id
          : undefined,
      skillIds: selectedSkillIds,
    });
    setAppliedNotice(
      t(
        'assistant.draftAppliedNotice',
        'Reviewed suggestions applied to your job form. Please verify salary, dates, and location before saving or publishing.'
      )
    );
  };

  const localizedCategoryName = draftResult?.matchedCategory
    ? localizeJobCategory(draftResult.matchedCategory, language).name
    : draftResult?.suggestedCategoryName || '';

  return (
    <Card className="border-[#0A66C2]/25 bg-gradient-to-b from-[#EEF5FC]/50 to-white">
      <CardHeader
        title={t('assistant.recruiterCardTitle', 'Job Posting Drafting Assistant')}
        description={t(
          'assistant.recruiterCardDescription',
          'Structure rough employer notes into a clear, inclusive job post and detect missing or misleading details. Suggestions never publish automatically.'
        )}
        action={
          <Badge variant={draftResult?.sourceType === 'LIVE_AI' ? 'primary' : 'info'}>
            {draftResult?.sourceType === 'LIVE_AI'
              ? t('assistant.liveAiBadge', 'Live Gemini Draft')
              : t('assistant.ruleBasedHelperBadge', 'Rule-Based Helper')}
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
              'assistant.recruiterDisclaimer',
              'Only information you provide is structured here. Salary amounts, certifications, shifts, and benefits are never invented.'
            )}
          </span>
        </div>

        {/* Example rough notes */}
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-600">
            {t('assistant.sampleNotesLabel', 'Quick example notes:')}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {RECRUITER_PROMPT_EXAMPLES.map((sample) => (
              <button
                key={sample.key}
                type="button"
                onClick={() => handleRuleBasedDraft(sample.text)}
                className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:border-[#0A66C2]/50 hover:bg-[#EEF5FC] hover:text-[#0A66C2] transition-colors cursor-pointer"
              >
                {t(sample.key, sample.label)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label
            htmlFor="recruiter-ai-notes"
            className="block text-sm font-medium text-slate-700"
          >
            {t('assistant.roughNotesLabel', 'Rough Job Notes or Existing Draft')}
          </label>
          <textarea
            id="recruiter-ai-notes"
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t(
              'assistant.roughNotesPlaceholder',
              'Example: Need 2 delivery drivers in Hyderabad for daytime parcel routes. Salary 18000 per month, Sunday holiday, valid license required.'
            )}
            className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={Sparkles}
            onClick={() => handleRuleBasedDraft()}
          >
            {t('assistant.structureDraftBtn', 'Structure & Check Listing (Rule-Based)')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleLiveAiDraft}
            isLoading={isQueryingLiveAi}
            disabled={isQueryingLiveAi || (!notes.trim() && !currentValues?.title?.trim())}
          >
            {t('assistant.requestLiveAiDraftBtn', 'Draft with Live AI (Server)')}
          </Button>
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

        {appliedNotice ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <p>{appliedNotice}</p>
          </div>
        ) : null}

        {draftResult ? (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
            {/* Quality / Compliance / Misleading Info Warnings */}
            {draftResult.warnings?.length > 0 ? (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50/90 p-3 text-xs text-red-900"
              >
                <p className="flex items-center gap-1.5 font-semibold text-red-900">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                  {t(
                    'assistant.warningsTitle',
                    'Clarity, Compliance & Misleading Information Warnings'
                  )}
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-red-800">
                  {draftResult.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Missing Information Check */}
            {draftResult.missingFields?.length > 0 ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900">
                <p className="flex items-center gap-1.5 font-semibold text-amber-900">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {t('assistant.missingFieldsTitle', 'Missing or Incomplete Details Detected')}
                </p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-amber-800">
                  {draftResult.missingFields.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {t(
                  'assistant.allCoreDetailsPresent',
                  'All core job posting details look well structured.'
                )}
              </p>
            )}

            {/* Editable Title Suggestion */}
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                {onApplySuggestions ? (
                  <input
                    type="checkbox"
                    checked={applyTitle}
                    onChange={(e) => setApplyTitle(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#0A66C2]"
                  />
                ) : null}
                {t('assistant.suggestedTitleLabel', 'Editable Job Title Suggestion')}
              </label>
              <input
                type="text"
                value={editedTitle}
                onChange={(e) => setEditedTitle(e.target.value)}
                aria-label={t('assistant.suggestedTitleLabel', 'Editable Job Title Suggestion')}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
              />
            </div>

            {/* Editable Description Suggestion */}
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                {onApplySuggestions ? (
                  <input
                    type="checkbox"
                    checked={applyDescription}
                    onChange={(e) => setApplyDescription(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#0A66C2]"
                  />
                ) : null}
                {t('assistant.suggestedDescLabel', 'Editable Structured Description')}
              </label>
              <textarea
                rows={5}
                value={editedDescription}
                onChange={(e) => setEditedDescription(e.target.value)}
                aria-label={t('assistant.suggestedDescLabel', 'Editable Structured Description')}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
              />
            </div>

            {/* Editable Requirements Suggestion */}
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                {onApplySuggestions ? (
                  <input
                    type="checkbox"
                    checked={applyRequirements}
                    onChange={(e) => setApplyRequirements(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#0A66C2]"
                  />
                ) : null}
                {t('assistant.suggestedReqLabel', 'Requirements & Inclusive Eligibility Note')}
              </label>
              <textarea
                rows={3}
                value={editedRequirements}
                onChange={(e) => setEditedRequirements(e.target.value)}
                aria-label={t('assistant.suggestedReqLabel', 'Requirements & Inclusive Eligibility Note')}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
              />
            </div>

            {/* Category & Skills Suggestions */}
            {(localizedCategoryName || draftResult.matchedSkills?.length > 0) ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {localizedCategoryName ? (
                  <div>
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      {onApplySuggestions && draftResult.matchedCategory ? (
                        <input
                          type="checkbox"
                          checked={applyCategory}
                          onChange={(e) => setApplyCategory(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-[#0A66C2]"
                        />
                      ) : null}
                      {t('assistant.suggestedCategoryLabel', 'Suggested Category')}
                    </label>
                    <p className="mt-1 text-xs text-slate-800">{localizedCategoryName}</p>
                  </div>
                ) : null}

                {draftResult.matchedSkills?.length > 0 ? (
                  <div>
                    <p className="text-xs font-semibold text-slate-700">
                      {t('assistant.suggestedSkillsLabel', 'Matched Catalogue Skills')}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {draftResult.matchedSkills.map((skill) => {
                        const checked = selectedSkillIds.includes(skill.id);
                        const localized = localizeSkill(skill, language).name;
                        return (
                          <button
                            key={skill.id}
                            type="button"
                            onClick={() => toggleSkillId(skill.id)}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors cursor-pointer ${
                              checked
                                ? 'border-[#0A66C2] bg-[#EEF5FC] text-[#0A66C2]'
                                : 'border-slate-200 bg-white text-slate-600'
                            }`}
                          >
                            {checked ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                            {localized}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : draftResult.suggestedSkillNames?.length > 0 ? (
                  <div>
                    <p className="text-xs font-semibold text-slate-700">
                      {t('assistant.suggestedSkillsLabel', 'Suggested Skills')}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {draftResult.suggestedSkillNames.map((name) => (
                        <Badge key={name} variant="default">
                          {name}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {onApplySuggestions ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <span className="text-xs text-slate-500">
                  {t(
                    'assistant.confirmBeforePublishNote',
                    'Review edits above, then apply to your draft form. Nothing is published yet.'
                  )}
                </span>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={handleApplyToForm}
                >
                  {t('assistant.applyReviewedBtn', 'Apply Reviewed Suggestions to Form')}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}
