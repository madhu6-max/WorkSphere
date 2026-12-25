import { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, FileText, Info, ShieldCheck, Upload } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  VERIFICATION_TYPES,
  submitVerificationRequest,
  validateVerificationDocumentFile,
} from '../services/trustSafetyService';
import { formatEnumLabel } from '../../../shared/utils/formatters';
import { Button } from '../../../shared/components/common/Button';
import { Input } from '../../../shared/components/common/Input';
import { Select } from '../../../shared/components/common/Select';

/**
 * Verification Submission & Resubmission Form backed by Express `/api/trust/verifications`.
 * Enforces role eligibility, prevents self-approval, and preserves private document boundaries.
 */
export function VerificationRequestForm({
  hasWorkerRole = true,
  hasRecruiterRole = false,
  existingRecords = [],
  documentStorageConfigured = false,
  onSubmitted,
}) {
  const { t } = useLanguage();

  const availableTypes = useMemo(
    () =>
      VERIFICATION_TYPES.filter((opt) => {
        if (opt.roleScope === 'ANY') return true;
        if (opt.roleScope === 'WORKER') return hasWorkerRole;
        if (opt.roleScope === 'RECRUITER') return hasRecruiterRole;
        return false;
      }),
    [hasWorkerRole, hasRecruiterRole]
  );

  const [verificationType, setVerificationType] = useState(
    () => availableTypes[0]?.value || 'IDENTITY_BASIC'
  );
  const [jurisdiction, setJurisdiction] = useState('');
  const [details, setDetails] = useState('');
  const [documentFile, setDocumentFile] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [renderTimestamp] = useState(() => Date.now());

  const effectiveType = availableTypes.some((o) => o.value === verificationType)
    ? verificationType
    : availableTypes[0]?.value || 'IDENTITY_BASIC';

  const latestOfType = existingRecords.find(
    (r) => r.verification_type === effectiveType
  );
  const isBlockedByActive =
    latestOfType &&
    (latestOfType.verification_status === 'PENDING' ||
      (latestOfType.verification_status === 'VERIFIED' &&
        (!latestOfType.expires_at ||
          new Date(latestOfType.expires_at).getTime() > renderTimestamp)));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setIsSubmitting(true);
    try {
      const created = await submitVerificationRequest({
        verificationType: effectiveType,
        jurisdiction,
        details,
        documentFile,
      });
      setDetails('');
      setJurisdiction('');
      setDocumentFile(null);
      setSuccess(
        t(
          'trust.verificationSubmittedSuccess',
          'Verification request submitted with PENDING status. An administrator must review and verify it.'
        )
      );
      await onSubmitted?.(created);
    } catch (err) {
      setError(
        err?.message ||
          t(
            'trust.verificationSubmitError',
            'Unable to submit verification request.'
          )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-[#0F2942]">
            {latestOfType?.verification_status === 'REJECTED' ||
            latestOfType?.verification_status === 'EXPIRED'
              ? t('trust.resubmitVerificationHeading', 'Resubmit Verification Request')
              : t('trust.requestVerificationHeading', 'Request Account Verification')}
          </h4>
          <p className="mt-0.5 text-xs text-slate-600">
            {t(
              'trust.requestVerificationSubtitle',
              'Submit verification metadata for admin review. Accounts are never auto-verified or marked verified from profile edits alone.'
            )}
          </p>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {success ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <p>{success}</p>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          name="verificationType"
          label={t('trust.verificationTypeLabel', 'Verification Type')}
          value={effectiveType}
          options={availableTypes.map((opt) => ({
            value: opt.value,
            label: formatEnumLabel(opt.value, t),
          }))}
          onChange={(e) => setVerificationType(e.target.value)}
          required
        />

        <Input
          name="jurisdiction"
          label={t('trust.jurisdictionLabel', 'City / Country / Registration Region')}
          placeholder={t(
            'trust.jurisdictionPlaceholder',
            'e.g. Hyderabad, Telangana, India'
          )}
          value={jurisdiction}
          onChange={(e) => setJurisdiction(e.target.value)}
        />
      </div>

      <div>
        <label
          htmlFor="verification-details-input"
          className="block text-sm font-medium text-slate-700"
        >
          {t('trust.verificationDetailsLabel', 'Verification Declaration & Context')}
        </label>
        <textarea
          id="verification-details-input"
          rows={3}
          required
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder={t(
            'trust.verificationDetailsPlaceholder',
            'Describe your work trade, business/organization registration context, or public contact website for administrator review. Do not paste sensitive raw ID numbers here.'
          )}
          className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
        />
      </div>

      {documentStorageConfigured ? (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-slate-800">
                {t('trust.supportingDocLabel', 'Supporting Verification Document (Optional)')}
              </p>
              <p className="text-[11px] text-slate-500">
                {t(
                  'trust.supportingDocHint',
                  'Private PDF, JPG, PNG, or WEBP up to 5 MB. Visible only to you while active and authorized administrators.'
                )}
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {documentFile
                  ? t('trust.changeDocBtn', 'Change File')
                  : t('trust.attachDocBtn', 'Attach Document')}
              </span>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                disabled={isSubmitting || Boolean(isBlockedByActive)}
                onChange={(e) => {
                  const chosen = e.target.files?.[0] || null;
                  e.target.value = '';
                  setError('');
                  if (!chosen) return;
                  const errMsg = validateVerificationDocumentFile(chosen);
                  if (errMsg) {
                    setError(errMsg);
                    return;
                  }
                  setDocumentFile(chosen);
                }}
                className="sr-only"
              />
            </label>
          </div>
          {documentFile ? (
            <div className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
              <span className="inline-flex items-center gap-1.5 truncate">
                <FileText className="h-3.5 w-3.5 shrink-0 text-[#0A66C2]" aria-hidden="true" />
                <span className="truncate">{documentFile.name}</span>
              </span>
              <button
                type="button"
                onClick={() => setDocumentFile(null)}
                className="shrink-0 text-[11px] font-semibold text-red-700 hover:underline cursor-pointer"
              >
                {t('buttons.remove', 'Remove')}
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <p>
            {t(
              'trust.documentUploadNotice',
              'Sensitive document file uploads require Migration 020 (`verification-documents` private Storage bucket) and backend service configuration. No external government or criminal background check is run automatically.'
            )}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-slate-500">
          {isBlockedByActive
            ? latestOfType?.verification_status === 'PENDING'
              ? t(
                  'trust.pendingTypeNotice',
                  'This verification type already has a pending request awaiting admin review.'
                )
              : t(
                  'trust.alreadyVerifiedTypeNotice',
                  'This verification type is currently active and verified.'
                )
            : t(
                'trust.adminOnlyApprovalNotice',
                'Only authorized platform administrators can approve or reject verification requests.'
              )}
        </span>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          leftIcon={ShieldCheck}
          isLoading={isSubmitting}
          disabled={isSubmitting || Boolean(isBlockedByActive)}
        >
          {t('trust.submitVerificationBtn', 'Submit for Admin Review')}
        </Button>
      </div>
    </form>
  );
}
