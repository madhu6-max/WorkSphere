import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  Info,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  fetchMyVerificationDocumentUrl,
  submitVerificationRequest,
  validateVerificationDocumentFile,
} from '../services/trustSafetyService';
import {
  mapVerificationRecordToSimpleStatus,
  matchRecordForRequirement,
} from '../utils/contextualVerification';
import { containsRawGovernmentIdPattern } from '../utils/recruiterVerification';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Input } from '../../../shared/components/common/Input';
import { Select } from '../../../shared/components/common/Select';

/**
 * Reusable guided verification checklist item & inline upload/resubmission widget.
 * Explains why a document is requested, displays plain-English statuses
 * (Not started, Submitted, Under review, Approved, Changes needed), shows exact
 * correction instructions when changes are requested, and supports secure private uploads.
 */
export function ContextualVerificationPanel({
  requirements = [],
  records = [],
  documentStorageConfigured = false,
  countryCode = '',
  jurisdiction = '',
  categoryName = '',
  workMode = '',
  onSubmitted,
  compact = false,
}) {
  const { t } = useLanguage();
  const [activeCode, setActiveCode] = useState(null);
  const [docType, setDocType] = useState('');
  const [issuingAuthority, setIssuingAuthority] = useState('');
  const [details, setDetails] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [documentFile, setDocumentFile] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [openingId, setOpeningId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [nowMs] = useState(() => Date.now());

  const itemsWithStatus = useMemo(
    () =>
      (requirements || []).map((reqItem) => {
        const record = matchRecordForRequirement(reqItem, records);
        const statusInfo = mapVerificationRecordToSimpleStatus(record, nowMs, t);
        return { reqItem, record, statusInfo };
      }),
    [requirements, records, nowMs, t]
  );

  const openEditor = (reqItem, existingRecord) => {
    setError('');
    setSuccess('');
    setActiveCode(reqItem.code);
    setDocType(
      existingRecord?.submission_payload?.documentType ||
        reqItem.acceptedDocumentTypes?.[0] ||
        ''
    );
    setIssuingAuthority(existingRecord?.submission_payload?.issuingAuthority || '');
    setDetails(existingRecord?.notes || '');
    setExpiresAt(existingRecord?.expires_at ? String(existingRecord.expires_at).slice(0, 10) : '');
    setDocumentFile(null);
  };

  const handleOpenDocPreview = async (record) => {
    setError('');
    setOpeningId(record.id);
    try {
      const signedUrl = await fetchMyVerificationDocumentUrl(record);
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err?.message || 'Unable to open document preview.');
    } finally {
      setOpeningId('');
    }
  };

  const handleSubmit = async (e, reqItem) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const cleanDetails = details.trim();
    if (cleanDetails.length < 10) {
      setError('Please enter a short description of your evidence (at least 10 characters).');
      return;
    }
    if (containsRawGovernmentIdPattern(`${cleanDetails} ${issuingAuthority}`)) {
      setError('Do not enter raw government ID numbers such as Aadhaar, PAN, or SSN.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await submitVerificationRequest({
        verificationType: reqItem.verificationType,
        details: cleanDetails,
        jurisdiction,
        countryCode: reqItem.countryCode || countryCode,
        categoryName,
        categoryBucket: reqItem.categoryBucket || '',
        workMode,
        documentType: docType,
        issuingAuthority: issuingAuthority.trim(),
        expiresAt: expiresAt ? new Date(`${expiresAt}T00:00:00Z`).toISOString() : null,
        submissionPayload: {
          countryCode: countryCode || undefined,
          jurisdiction: jurisdiction || undefined,
          categoryBucket: reqItem.categoryBucket || undefined,
          categoryName: categoryName || undefined,
          workMode: workMode || undefined,
          documentType: docType || undefined,
          issuingAuthority: issuingAuthority.trim() || undefined,
        },
        documentFile,
      });

      setActiveCode(null);
      setDocumentFile(null);
      setSuccess(`${reqItem.title} submitted for review.`);
      await onSubmitted?.(created);
    } catch (err) {
      setError(err?.message || 'Unable to submit verification evidence.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (itemsWithStatus.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-3 text-xs text-[var(--ws-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {success ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-[var(--ws-success-border)] bg-[var(--ws-success-bg)] p-3 text-xs text-[var(--ws-success-text)]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{success}</p>
        </div>
      ) : null}

      <ul className="space-y-3">
        {itemsWithStatus.map(({ reqItem, record, statusInfo }) => {
          const isEditing = activeCode === reqItem.code && reqItem.verificationType !== 'COMBINED_RECRUITER_VERIFICATION';
          const canUploadOrResubmit =
            statusInfo.key === 'NOT_STARTED' || statusInfo.key === 'CHANGES_NEEDED';
          const canPreviewFile =
            record?.document_path &&
            ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'].includes(statusInfo.key);

          return (
            <li
              key={reqItem.code}
              className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-4 text-xs space-y-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--ws-text)]">
                      {reqItem.title}
                    </span>
                    <Badge variant={reqItem.optional ? 'neutral' : 'primary'}>
                      {reqItem.optional
                        ? t('common.optional', 'Optional')
                        : t('common.required', 'Required')}
                    </Badge>
                    <Badge variant={statusInfo.badgeVariant}>{statusInfo.label}</Badge>
                  </div>
                  <p className="text-xs text-[var(--ws-text-secondary)]">
                    <span className="font-medium text-[var(--ws-text)]">
                      {t('verif.whyRequested', 'Why requested:')}
                    </span>{' '}
                    {reqItem.whyRequested}
                  </p>
                  {!compact && reqItem.acceptedDocumentTypes?.length > 0 ? (
                    <p className="text-[11px] text-[var(--ws-text-muted)]">
                      {t('verif.acceptedDocs', 'Accepted documents:')}{' '}
                      {reqItem.acceptedDocumentTypes.join(' · ')}
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {canPreviewFile ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      leftIcon={Eye}
                      isLoading={openingId === record.id}
                      onClick={() => handleOpenDocPreview(record)}
                    >
                      {t('verif.viewFile', 'View file')}
                    </Button>
                  ) : null}
                  {canUploadOrResubmit && reqItem.verificationType === 'COMBINED_RECRUITER_VERIFICATION' ? (
                    <Link className="font-medium underline" to="/recruiter/verification">
                      {t('verif.openRecruiterVerif', 'Open recruiter verification')}
                    </Link>
                  ) : canUploadOrResubmit && !isEditing ? (
                    <Button
                      type="button"
                      variant={statusInfo.key === 'CHANGES_NEEDED' ? 'primary' : 'outline'}
                      size="sm"
                      leftIcon={statusInfo.key === 'CHANGES_NEEDED' ? RefreshCw : ShieldCheck}
                      onClick={() => openEditor(reqItem, record)}
                    >
                      {statusInfo.key === 'CHANGES_NEEDED'
                        ? t('verif.resubmit', 'Resubmit')
                        : t('verif.submit', 'Submit')}
                    </Button>
                  ) : null}
                </div>
              </div>

              {statusInfo.key === 'CHANGES_NEEDED' && statusInfo.reason ? (
                <div className="rounded-lg border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-3 text-xs text-[var(--ws-warning-text)]">
                  <p className="font-semibold">{t('verif.changesNeeded', 'Changes needed')}</p>
                  <p className="mt-0.5">{statusInfo.reason}</p>
                </div>
              ) : null}

              {isEditing ? (
                <form
                  onSubmit={(e) => handleSubmit(e, reqItem)}
                  className="mt-2 space-y-3 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3.5"
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    {reqItem.acceptedDocumentTypes?.length > 0 ? (
                      <Select
                        label={t('verif.docType', 'Document type')}
                        value={docType}
                        onChange={(e) => setDocType(e.target.value)}
                        options={reqItem.acceptedDocumentTypes.map((label) => ({
                          value: label,
                          label,
                        }))}
                      />
                    ) : null}
                    <Input
                      label={t('verif.issuingAuthority', 'Issuing authority or office (optional)')}
                      placeholder={t('attrUi.issuingAuthorityPlaceholder', 'e.g., Municipal office, State registry')}
                      value={issuingAuthority}
                      onChange={(e) => setIssuingAuthority(e.target.value)}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`verif-details-${reqItem.code}`}
                      className="block text-xs font-medium text-[var(--ws-text)]"
                    >
                      {t('verif.detailsLabel', 'Details for reviewer *')}
                    </label>
                    <textarea
                      id={`verif-details-${reqItem.code}`}
                      rows={2}
                      required
                      value={details}
                      onChange={(e) => setDetails(e.target.value)}
                      placeholder={t('attrUi.evidenceNotesPlaceholder', 'Describe the uploaded document or authorization context. Do not paste sensitive personal ID numbers.')}
                      className="mt-1 block w-full rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 py-2 text-xs text-[var(--ws-text)] placeholder:text-[var(--ws-text-subtle)] focus:border-[var(--ws-accent)] focus:outline-none"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
                    <Input
                      label={t('verif.expiryDate', 'Expiry date (if applicable)')}
                      type="date"
                      value={expiresAt}
                      onChange={(e) => setExpiresAt(e.target.value)}
                    />

                    {documentStorageConfigured ? (
                      <div className="space-y-1.5">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 py-2 text-xs font-medium text-[var(--ws-text)] hover:bg-[var(--ws-surface-subtle)]">
                          <Upload className="h-3.5 w-3.5 text-[var(--ws-accent-text)]" aria-hidden="true" />
                          <span>
                            {documentFile
                              ? t('verif.changeDoc', 'Change document')
                              : t('verif.uploadDoc', 'Upload private document')}
                          </span>
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              e.target.value = '';
                              setError('');
                              if (!file) return;
                              const msg = validateVerificationDocumentFile(file);
                              if (msg) {
                                setError(msg);
                                return;
                              }
                              setDocumentFile(file);
                            }}
                            className="sr-only"
                          />
                        </label>
                        {documentFile ? (
                          <p className="flex items-center gap-1 truncate text-[11px] text-[var(--ws-text-secondary)]">
                            <FileText className="h-3 w-3 shrink-0" />
                            <span className="truncate">{documentFile.name}</span>
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <p className="flex items-start gap-1.5 text-[11px] text-[var(--ws-text-muted)]">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {t(
                            'verif.storageNote',
                            'Document file storage activates when backend Storage is configured; details can still be submitted now.'
                          )}
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setActiveCode(null)}
                    >
                      {t('buttons.cancel', 'Cancel')}
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      isLoading={isSubmitting}
                      disabled={isSubmitting}
                    >
                      {statusInfo.key === 'CHANGES_NEEDED'
                        ? t('verif.submitCorrections', 'Submit corrections')
                        : t('verif.submitForReview', 'Submit for review')}
                    </Button>
                  </div>
                </form>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
