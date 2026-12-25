import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, Info, Languages } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  adminSaveJobTranslation,
  fetchAdminTranslations,
} from '../services/adminService';
import { formatDate, formatEnumLabel, formatShortId, paginateItems } from '../../../shared/utils/formatters';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { Input } from '../../../shared/components/common/Input';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { Modal } from '../../../shared/components/common/Modal';
import { SearchBar } from '../../../shared/components/common/SearchBar';
import { Select } from '../../../shared/components/common/Select';
import { AdminPagination } from './AdminPagination';

const TARGET_LANGUAGES = [
  { tag: 'te', label: 'Telugu (te)' },
  { tag: 'hi', label: 'Hindi (hi)' },
  { tag: 'ta', label: 'Tamil (ta)' },
  { tag: 'kn', label: 'Kannada (kn)' },
  { tag: 'ml', label: 'Malayalam (ml)' },
  { tag: 'en', label: 'English (en)' },
];

/**
 * Admin Translation Management section backed by `public.jobs` and `public.job_translations`.
 * Displays original listings alongside existing and missing translations without ever
 * overwriting original job descriptions.
 */
export function AdminTranslationsSection({ canModerate = false }) {
  const { t, language } = useLanguage();
  const [payload, setPayload] = useState({
    scope: 'RLS_SCOPED',
    supportedLanguages: ['en', 'te', 'hi', 'ta', 'kn', 'ml'],
    items: [],
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [coverageFilter, setCoverageFilter] = useState('ALL');
  const [targetLangFilter, setTargetLangFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [selectedJob, setSelectedJob] = useState(null);
  const [editLang, setEditLang] = useState('te');
  const [translatedTitle, setTranslatedTitle] = useState('');
  const [translatedDesc, setTranslatedDesc] = useState('');
  const [translatedReqs, setTranslatedReqs] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const reloadTranslations = useCallback(async () => {
    const res = await fetchAdminTranslations();
    setPayload(res);
    return res;
  }, []);

  useEffect(() => {
    let active = true;
    fetchAdminTranslations()
      .then((res) => {
        if (!active) return;
        setPayload(res);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || t('admin.translationsLoadErr', 'Unable to load job translations.'));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  const populateLangFields = (job, langTag) => {
    const existing = (job?.translations || []).find((tr) => tr.language_tag === langTag);
    setEditLang(langTag);
    setTranslatedTitle(existing?.translated_title || '');
    setTranslatedDesc(existing?.translated_description || '');
    setTranslatedReqs(existing?.translated_requirements || '');
    setSaveError('');
    setSaveSuccess('');
  };

  const openModal = (job) => {
    const firstLang =
      job?.missing_languages?.[0] || job?.existing_languages?.[0] || 'te';
    setSelectedJob(job);
    setReviewNotes('');
    populateLangFields(job, firstLang);
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (payload.items || []).filter((job) => {
      if (coverageFilter === 'MISSING' && (job.missing_languages || []).length === 0) {
        return false;
      }
      if (coverageFilter === 'HAS_TRANSLATIONS' && (job.existing_languages || []).length === 0) {
        return false;
      }
      if (targetLangFilter !== 'ALL') {
        const hasTag = (job.existing_languages || []).includes(targetLangFilter);
        if (coverageFilter === 'MISSING' && hasTag) return false;
        if (coverageFilter === 'HAS_TRANSLATIONS' && !hasTag) return false;
      }
      if (!q) return true;
      return (
        (job.title || '').toLowerCase().includes(q) ||
        (job.city || '').toLowerCase().includes(q) ||
        (job.country_code || '').toLowerCase().includes(q) ||
        (job.id || '').toLowerCase().includes(q)
      );
    });
  }, [payload.items, coverageFilter, targetLangFilter, searchQuery]);

  const { safePage, pagedItems } = paginateItems(filteredItems, page, 10);

  const handleSaveTranslation = async (event) => {
    event.preventDefault();
    if (!selectedJob) return;
    setSaveError('');
    setSaveSuccess('');

    if (!translatedTitle.trim() && !translatedDesc.trim() && !translatedReqs.trim()) {
      setSaveError(
        t(
          'admin.translationContentRequired',
          'Provide at least a translated title, description, or requirements.'
        )
      );
      return;
    }

    setIsSaving(true);
    try {
      await adminSaveJobTranslation({
        jobId: selectedJob.id,
        languageTag: editLang,
        translatedTitle,
        translatedDescription: translatedDesc,
        translatedRequirements: translatedReqs,
        notes: reviewNotes,
      });
      const updated = await reloadTranslations();
      const refreshedJob = (updated.items || []).find((item) => item.id === selectedJob.id);
      if (refreshedJob) {
        setSelectedJob(refreshedJob);
      }
      setSaveSuccess(
        t('admin.translationSavedSuccess', 'Saved translation for {lang} without altering original job text.', {
          lang: editLang.toUpperCase(),
        })
      );
    } catch (err) {
      setSaveError(err?.message || t('admin.translationSaveErr', 'Unable to save job translation.'));
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <LoadingState fullHeight label={t('admin.loadingTranslations', 'Loading job translations...')} />;
  }

  if (error) {
    return (
      <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <p>{error}</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div
        className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs ${
          canModerate
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
            : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          {canModerate
            ? t(
                'admin.translationsBackendActiveNotice',
                'Authorized Admin translation management is active. Saving adds or corrects rows in public.job_translations while strictly preserving original job listings.'
              )
            : t(
                'admin.translationsRlsNotice',
                'Client RLS restricts job_translations writes to job owners only. Admin review and cross-recruiter translation edits require SUPABASE_SERVICE_ROLE_KEY on the Express backend.'
              )}
        </p>
      </div>

      <Card padding="sm">
        <div className="grid gap-3 md:grid-cols-3">
          <SearchBar
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            onClear={() => {
              setSearchQuery('');
              setPage(1);
            }}
            placeholder={t('admin.searchTranslationsPlaceholder', 'Search job title, city, country, or ID...')}
            ariaLabel={t('admin.searchTranslationsAria', 'Search job translations')}
          />
          <Select
            name="translationCoverageFilter"
            value={coverageFilter}
            options={[
              { value: 'ALL', label: t('admin.translationAllJobs', 'All listings ({count})', { count: payload.items.length }) },
              { value: 'MISSING', label: t('admin.translationMissingOnly', 'Missing translations') },
              { value: 'HAS_TRANSLATIONS', label: t('admin.translationHasExisting', 'Has saved translations') },
            ]}
            onChange={(e) => {
              setCoverageFilter(e.target.value);
              setPage(1);
            }}
          />
          <Select
            name="translationLangFilter"
            value={targetLangFilter}
            options={[
              { value: 'ALL', label: t('admin.translationAllTargetLangs', 'All target languages') },
              ...TARGET_LANGUAGES.map((l) => ({ value: l.tag, label: l.label })),
            ]}
            onChange={(e) => {
              setTargetLangFilter(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {filteredItems.length === 0 ? (
        <EmptyState
          icon={Languages}
          title={t('admin.noTranslationsMatched', 'No matching job translation records')}
          description={t('admin.noTranslationsMatchedDesc', 'Try adjusting the coverage or language filters above.')}
        />
      ) : (
        <div className="space-y-3">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-start text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-3">{t('admin.colListing', 'Listing')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colSourceLang', 'Source')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colSavedTranslations', 'Saved Translations')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colMissingLangs', 'Missing Targets')}</th>
                  <th scope="col" className="px-4 py-3 text-end">{t('admin.colActions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedItems.map((job) => (
                  <tr key={job.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{job.title}</p>
                      <p className="font-mono text-[11px] text-slate-400">
                        {formatShortId(job.id)} · {formatEnumLabel(job.status, t)} · {formatDate(job.created_at, language)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="neutral">{(job.source_language || 'en').toUpperCase()}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {job.existing_languages.length > 0 ? (
                          job.existing_languages.map((tag) => (
                            <Badge key={tag} variant="success">
                              {tag.toUpperCase()}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-slate-400">{t('common.none', 'None')}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {job.missing_languages.length > 0 ? (
                          job.missing_languages.map((tag) => (
                            <Badge key={tag} variant="warning">
                              {tag.toUpperCase()}
                            </Badge>
                          ))
                        ) : (
                          <Badge variant="success">{t('admin.allCovered', 'Complete')}</Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-end">
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={Eye}
                        onClick={() => openModal(job)}
                      >
                        {t('admin.reviewBtn', 'Review')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <AdminPagination
            page={safePage}
            totalItems={filteredItems.length}
            pageSize={10}
            onPageChange={setPage}
          />
        </div>
      )}

      <Modal
        isOpen={Boolean(selectedJob)}
        onClose={() => setSelectedJob(null)}
        title={selectedJob?.title || t('admin.translationDetailTitle', 'Job Translation Review')}
        description={
          selectedJob
            ? `${t('admin.originalLanguageNote', 'Original job listing is preserved read-only.')} (${formatShortId(selectedJob.id)})`
            : undefined
        }
        maxWidth="max-w-2xl"
      >
        {selectedJob ? (
          <div className="space-y-4 text-xs text-slate-700">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
              <p className="font-semibold text-[#0F2942]">
                {t('admin.originalContentHeading', 'Original Source Content (Read-Only)')}
              </p>
              <p className="font-semibold text-slate-900">{selectedJob.title}</p>
              <p className="whitespace-pre-wrap text-slate-600 line-clamp-4">
                {selectedJob.description}
              </p>
              {selectedJob.requirements ? (
                <p className="text-slate-500">
                  <strong>{t('jobs.requirementsLabel', 'Requirements')}:</strong> {selectedJob.requirements}
                </p>
              ) : null}
            </div>

            <form onSubmit={handleSaveTranslation} className="space-y-3 border-t border-slate-200 pt-3">
              <Select
                name="editTranslationLang"
                label={t('admin.targetLanguageLabel', 'Target language')}
                value={editLang}
                options={TARGET_LANGUAGES.map((l) => ({
                  value: l.tag,
                  label: `${l.label} — ${
                    selectedJob.existing_languages.includes(l.tag)
                      ? t('admin.savedStatus', 'Saved')
                      : t('admin.missingStatus', 'Missing')
                  }`,
                }))}
                onChange={(e) => populateLangFields(selectedJob, e.target.value)}
              />

              <Input
                name="translatedTitle"
                label={t('admin.translatedTitleLabel', 'Translated title')}
                value={translatedTitle}
                onChange={(e) => setTranslatedTitle(e.target.value)}
                disabled={!canModerate || isSaving}
              />

              <div className="space-y-1">
                <label
                  htmlFor="admin-translated-desc"
                  className="block text-xs font-medium text-slate-700"
                >
                  {t('admin.translatedDescriptionLabel', 'Translated description')}
                </label>
                <textarea
                  id="admin-translated-desc"
                  rows={4}
                  value={translatedDesc}
                  onChange={(e) => setTranslatedDesc(e.target.value)}
                  disabled={!canModerate || isSaving}
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0A66C2] focus:outline-none disabled:bg-slate-50"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="admin-translated-reqs"
                  className="block text-xs font-medium text-slate-700"
                >
                  {t('admin.translatedRequirementsLabel', 'Translated requirements (optional)')}
                </label>
                <textarea
                  id="admin-translated-reqs"
                  rows={2}
                  value={translatedReqs}
                  onChange={(e) => setTranslatedReqs(e.target.value)}
                  disabled={!canModerate || isSaving}
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0A66C2] focus:outline-none disabled:bg-slate-50"
                />
              </div>

              {canModerate ? (
                <Input
                  name="translationNotes"
                  label={t('admin.auditNoteOptional', 'Audit note (optional)')}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder={t('admin.translationNotePlaceholder', 'e.g. Verified human correction for regional clarity')}
                />
              ) : null}

              {saveError ? (
                <p role="alert" className="rounded border border-red-200 bg-red-50 p-2 text-red-800">
                  {saveError}
                </p>
              ) : null}
              {saveSuccess ? (
                <p role="status" className="flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 p-2 text-emerald-900">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  {saveSuccess}
                </p>
              ) : null}

              {canModerate ? (
                <div className="flex justify-end">
                  <Button type="submit" variant="primary" size="sm" disabled={isSaving}>
                    {isSaving
                      ? t('buttons.saving', 'Saving...')
                      : t('admin.saveTranslationBtn', 'Save Verified Translation')}
                  </Button>
                </div>
              ) : (
                <p className="rounded border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                  {t(
                    'admin.translationServiceKeyRequired',
                    'Saving cross-recruiter translations from Admin Console requires SUPABASE_SERVICE_ROLE_KEY on the backend.'
                  )}
                </p>
              )}
            </form>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
