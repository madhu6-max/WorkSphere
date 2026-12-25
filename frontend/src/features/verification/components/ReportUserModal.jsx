import { useState } from 'react';
import { AlertCircle, Flag, Info } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  USER_REPORT_REASONS,
  submitUserReport,
} from '../services/trustSafetyService';
import { Button } from '../../../shared/components/common/Button';
import { Modal } from '../../../shared/components/common/Modal';
import { Select } from '../../../shared/components/common/Select';

/**
 * Reusable modal for submitting a safety report against a user account (public.job_reports).
 */
export function ReportUserModal({
  isOpen,
  onClose,
  targetUserId,
  targetLabel = '',
  onReported,
}) {
  const { t } = useLanguage();
  const [reason, setReason] = useState(USER_REPORT_REASONS[0]);
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      const created = await submitUserReport({
        targetUserId,
        reason,
        description,
      });
      setDescription('');
      await onReported?.(created);
      onClose?.();
    } catch (err) {
      setError(
        err?.message ||
          t('trust.reportSubmitError', 'Unable to submit safety report.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isSubmitting) onClose?.();
      }}
      title={t('trust.reportUserTitle', 'Report Account')}
      description={
        targetLabel
          ? `${t('trust.reportingTargetPrefix', 'Reporting')}: ${targetLabel}`
          : undefined
      }
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
              aria-hidden="true"
            />
            <p>{error}</p>
          </div>
        ) : null}

        <Select
          name="userReportReason"
          label={t('trust.reportReasonLabel', 'Reason for report')}
          value={reason}
          options={USER_REPORT_REASONS.map((r, idx) => ({
            value: r,
            label: t(`trust.userReason_${idx}`, r),
          }))}
          onChange={(e) => setReason(e.target.value)}
          required
        />

        <div>
          <label
            htmlFor="user-report-details"
            className="block text-sm font-medium text-slate-700"
          >
            {t('trust.reportDetailsLabel', 'Additional details')}{' '}
            <span className="text-xs font-normal text-slate-500">
              ({t('common.optional', 'Optional')})
            </span>
          </label>
          <textarea
            id="user-report-details"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t(
              'trust.userReportDetailsPlaceholder',
              'Describe what happened (e.g. upfront fee request, impersonation, or harassment). Moderators review submitted reports confidentially.'
            )}
            className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
          />
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          <p>
            {t(
              'trust.reportConfidentialNote',
              'Reports are reviewed by authorized administrators. You can view your own report status in Settings or Trust & Safety.'
            )}
          </p>
        </div>

        <div className="flex justify-end gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={isSubmitting}
          >
            {t('buttons.cancel', 'Cancel')}
          </Button>
          <Button
            type="submit"
            variant="danger"
            size="sm"
            leftIcon={Flag}
            disabled={isSubmitting}
          >
            {isSubmitting
              ? t('buttons.saving', 'Submitting...')
              : t('trust.submitReportBtn', 'Submit Report')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
