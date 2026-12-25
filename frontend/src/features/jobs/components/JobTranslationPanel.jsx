import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  Info,
  Languages,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  EXTERNAL_TRANSLATION_BOUNDARY,
  addJobTranslation,
  deleteJobTranslation,
  updateJobTranslation,
} from '../services/jobTranslationService';
import { getLanguageDirection } from '../../profile-settings/services/languageService';
import { cn } from '../../../shared/utils/cn';
import { formatLanguageLabel } from '../../../shared/utils/formatters';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Input } from '../../../shared/components/common/Input';
import { Select } from '../../../shared/components/common/Select';

/**
 * Displays original vs. translated job versions from `public.job_translations`
 * without ever overwriting the original `public.jobs` listing text.
 * Recruiters owning the job can add new translations where allowed by RLS.
 */
export function JobTranslationPanel({
  job,
  translations = [],
  selectedLangTag = 'ORIGINAL',
  onSelectLang,
  isOwner = false,
  onTranslationAdded,
  compact = false,
}) {
  const { languages, t } = useLanguage();
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingTranslationId, setEditingTranslationId] = useState('');
  const [busyDeleteId, setBusyDeleteId] = useState('');

  const existingTags = new Set(
    translations.map((tr) => tr.language_tag?.toLowerCase())
  );
  const availableTargetLanguages = languages.filter(
    (lang) => !existingTags.has(lang.language_tag?.toLowerCase())
  );

  const [targetLangTag, setTargetLangTag] = useState(
    () => availableTargetLanguages[0]?.language_tag || ''
  );
  const [translatedTitle, setTranslatedTitle] = useState('');
  const [translatedDescription, setTranslatedDescription] = useState('');
  const [translatedRequirements, setTranslatedRequirements] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const effectiveTargetTag = editingTranslationId
    ? targetLangTag
    : existingTags.has(targetLangTag?.toLowerCase())
      ? availableTargetLanguages[0]?.language_tag || ''
      : targetLangTag;

  const activeTranslation =
    selectedLangTag !== 'ORIGINAL'
      ? translations.find((tr) => tr.language_tag === selectedLangTag) || null
      : null;

  const handleOpenAdd = () => {
    setError('');
    setSuccessMsg('');
    setEditingTranslationId('');
    setTranslatedTitle('');
    setTranslatedDescription('');
    setTranslatedRequirements('');
    setTargetLangTag(availableTargetLanguages[0]?.language_tag || '');
    setShowAddForm((prev) => !prev);
  };

  const handleStartEdit = (tr) => {
    setError('');
    setSuccessMsg('');
    setEditingTranslationId(tr.id);
    setTargetLangTag(tr.language_tag);
    setTranslatedTitle(tr.translated_title || '');
    setTranslatedDescription(tr.translated_description || '');
    setTranslatedRequirements(tr.translated_requirements || '');
    setShowAddForm(true);
  };

  const handleDelete = async (tr) => {
    setError('');
    setSuccessMsg('');
    setBusyDeleteId(tr.id);
    try {
      await deleteJobTranslation({ translationId: tr.id, jobId: job.id });
      setSuccessMsg('Translation deleted.');
      if (selectedLangTag === tr.language_tag) {
        onSelectLang?.('ORIGINAL');
      }
      await onTranslationAdded?.();
    } catch (err) {
      setError(err?.message || 'Unable to delete translation.');
    } finally {
      setBusyDeleteId('');
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!effectiveTargetTag) {
      setError('Select an available target language.');
      return;
    }

    setIsSaving(true);
    try {
      const saved = editingTranslationId
        ? await updateJobTranslation({
            translationId: editingTranslationId,
            jobId: job.id,
            translatedTitle,
            translatedDescription,
            translatedRequirements,
          })
        : await addJobTranslation({
            jobId: job.id,
            languageTag: effectiveTargetTag,
            translatedTitle,
            translatedDescription,
            translatedRequirements,
          });
      setTranslatedTitle('');
      setTranslatedDescription('');
      setTranslatedRequirements('');
      setEditingTranslationId('');
      setShowAddForm(false);
      setSuccessMsg(
        `${t('jobDetail.translationSavedNotice', 'Translation saved to job listing.')} (${formatLanguageLabel(saved.language_tag, languages)})`
      );
      await onTranslationAdded?.(saved);
      onSelectLang?.(saved.language_tag);
    } catch (err) {
      setError(err?.message || 'Unable to save job translation.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Languages className="h-4 w-4 text-[#0A66C2]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[#0F2942]">
            {t('jobDetail.translationsTitle', 'Listing Language & Translations')}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTranslation ? (
            <Badge variant="primary">
              <Globe className="h-3 w-3" aria-hidden="true" />
              {t('jobDetail.viewingTranslation', 'Viewing translation')}:{' '}
              {formatLanguageLabel(activeTranslation.language_tag, languages)}
            </Badge>
          ) : (
            <Badge variant="neutral">
              {t('jobDetail.originalBadge', 'Original Listing')}
            </Badge>
          )}

          {isOwner && availableTargetLanguages.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={Plus}
              onClick={handleOpenAdd}
            >
              {showAddForm
                ? t('buttons.cancel', 'Cancel')
                : t('jobDetail.addTranslation', 'Add Translation')}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Version Switcher Pills */}
      {onSelectLang ? (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t('jobDetail.availableTranslations', 'Available Versions')}
        >
          <button
            type="button"
            aria-pressed={selectedLangTag === 'ORIGINAL'}
            onClick={() => onSelectLang('ORIGINAL')}
            className={cn(
              'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
              selectedLangTag === 'ORIGINAL'
                ? 'border-[#0A66C2] bg-[#EEF5FC] text-[#0F2942]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            )}
          >
            {t('jobDetail.originalBadge', 'Original Listing')}
          </button>

          {translations.map((tr) => (
            <button
              key={tr.id}
              type="button"
              aria-pressed={selectedLangTag === tr.language_tag}
              onClick={() => onSelectLang(tr.language_tag)}
              className={cn(
                'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                selectedLangTag === tr.language_tag
                  ? 'border-[#0A66C2] bg-[#EEF5FC] text-[#0F2942]'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              )}
            >
              {formatLanguageLabel(tr.language_tag, languages)}
            </button>
          ))}
        </div>
      ) : null}

      {translations.length === 0 && !showAddForm ? (
        <p className="text-xs text-slate-500">
          {t(
            'jobDetail.noTranslationsYet',
            'No additional translations have been added for this listing yet.'
          )}
        </p>
      ) : null}

      {activeTranslation ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-slate-500" dir={getLanguageDirection(activeTranslation.language_tag)}>
            {t(
              'jobDetail.originalPreservedNotice',
              'Original listing content is preserved untouched.'
            )}{' '}
            (<code>{activeTranslation.language_tag}</code>)
          </p>
          {isOwner ? (
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={Pencil}
                onClick={() => handleStartEdit(activeTranslation)}
              >
                {t('buttons.edit', 'Edit')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                leftIcon={Trash2}
                className="text-red-700 hover:bg-red-50 hover:text-red-800"
                disabled={busyDeleteId === activeTranslation.id}
                onClick={() => handleDelete(activeTranslation)}
              >
                {t('buttons.delete', 'Delete')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {successMsg ? (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
          <p>{successMsg}</p>
        </div>
      ) : null}

      {compact && translations.length > 0 && !onSelectLang ? (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 text-xs">
          {translations.map((tr) => (
            <li key={tr.id} className="space-y-1 p-3" dir={getLanguageDirection(tr.language_tag)}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#0F2942]">
                  {formatLanguageLabel(tr.language_tag, languages)}
                </span>
                <Badge variant="neutral">{tr.language_tag}</Badge>
              </div>
              {tr.translated_title ? (
                <p className="font-medium text-slate-900">{tr.translated_title}</p>
              ) : null}
              {tr.translated_description ? (
                <p className="whitespace-pre-line text-slate-600">
                  {tr.translated_description}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {/* Recruiter Add Translation Form */}
      {isOwner && showAddForm ? (
        <form onSubmit={handleSubmit} className="space-y-3 border-t border-slate-200 pt-3">
          {error ? (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
              <p>{error}</p>
            </div>
          ) : null}

          {!editingTranslationId ? (
            <Select
              name="translationLanguageTag"
              label={t('jobsUi.targetLanguage', 'Target language')}
              value={effectiveTargetTag}
              options={availableTargetLanguages.map((l) => ({
                value: l.language_tag,
                label: formatLanguageLabel(l),
              }))}
              onChange={(e) => setTargetLangTag(e.target.value)}
              required
            />
          ) : (
            <p className="text-xs font-semibold text-[#0F2942]">
              Editing translation: {formatLanguageLabel(effectiveTargetTag, languages)}
            </p>
          )}

          <Input
            name="translatedTitle"
            label={t('jobsUi.translatedTitle', 'Translated Job Title')}
            placeholder={job?.title || 'Translated title'}
            value={translatedTitle}
            onChange={(e) => setTranslatedTitle(e.target.value)}
            required
          />

          <div className="space-y-1.5">
            <label
              htmlFor={`tr-desc-${job.id}`}
              className="block text-start text-sm font-medium text-slate-700"
            >
              Translated Description <span className="text-red-600" aria-hidden="true">*</span>
            </label>
            <textarea
              id={`tr-desc-${job.id}`}
              rows={4}
              required
              value={translatedDescription}
              onChange={(e) => setTranslatedDescription(e.target.value)}
              placeholder={t('residualUi.translateDescPlaceholder', 'Translate job duties, schedule, and pay context accurately.')}
              className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`tr-req-${job.id}`}
              className="block text-start text-sm font-medium text-slate-700"
            >
              Translated Requirements{' '}
              <span className="text-xs font-normal text-slate-500">(Optional)</span>
            </label>
            <textarea
              id={`tr-req-${job.id}`}
              rows={2}
              value={translatedRequirements}
              onChange={(e) => setTranslatedRequirements(e.target.value)}
              placeholder={t('residualUi.translateReqPlaceholder', 'Optional translated experience or certification notes.')}
              className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20"
            />
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            <div className="space-y-1">
              <p>{EXTERNAL_TRANSLATION_BOUNDARY.reason}</p>
              <p>
                Note: Each language maintains one dedicated row in{' '}
                <code>public.job_translations</code>, keeping the original listing intact.
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowAddForm(false)}
              disabled={isSaving}
            >
              {t('buttons.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={isSaving}>
              {isSaving ? 'Saving...' : t('buttons.save', 'Save Translation')}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
