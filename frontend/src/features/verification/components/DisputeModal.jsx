import { useState } from 'react';
import { AlertCircle, Info, Scale } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  DISPUTE_CATEGORIES,
  submitEmploymentDispute,
} from '../services/trustSafetyService';
import { formatEnumLabel } from '../../../shared/utils/formatters';
import { Button } from '../../../shared/components/common/Button';
import { Input } from '../../../shared/components/common/Input';
import { Modal } from '../../../shared/components/common/Modal';
import { Select } from '../../../shared/components/common/Select';

/**
 * Modal for submitting an employment dispute to `public.employment_disputes`.
 */
export function DisputeModal({
  isOpen,
  onClose,
  employmentRecordId,
  jobTitle = '',
  onSubmitted,
}) {
  const { t } = useLanguage();
  const [category, setCategory] = useState(DISPUTE_CATEGORIES[0]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      const created = await submitEmploymentDispute({
        employmentRecordId,
        category,
        title,
        description,
      });
      setTitle('');
      setDescription('');
      await onSubmitted?.(created);
      onClose?.();
    } catch (err) {
      setError(
        err?.message ||
          t('trust.disputeSubmitError', 'Unable to submit employment dispute.')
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
      title={t('trust.openDisputeTitle', 'Open Employment Dispute')}
      description={
        jobTitle
          ? `${t('trust.disputeContextPrefix', 'Employment')}: ${jobTitle}`
          : undefined
      }
      maxWidth="max-w-lg"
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
          name="disputeCategory"
          label={t('trust.disputeCategoryLabel', 'Dispute Category')}
          value={category}
          options={DISPUTE_CATEGORIES.map((cat) => ({
            value: cat,
            label: formatEnumLabel(cat, t),
          }))}
          onChange={(e) => setCategory(e.target.value)}
          required
        />

        <Input
          name="disputeTitle"
          label={t('trust.disputeTitleLabel', 'Summary Title')}
          placeholder={t(
            'trust.disputeTitlePlaceholder',
            'e.g. Agreed daily pay not settled after shift completion'
          )}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />

        <div>
          <label
            htmlFor="dispute-description"
            className="block text-sm font-medium text-slate-700"
          >
            {t('trust.disputeDescriptionLabel', 'Detailed Explanation')}
          </label>
          <textarea
            id="dispute-description"
            rows={4}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t(
              'trust.disputeDescriptionPlaceholder',
              'Describe dates, agreed terms, and what resolution you are requesting (at least 15 characters).'
            )}
            className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
          />
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          <p>
            {t(
              'trust.disputeLifecycleNote',
              'Disputes remain preserved in your record and are resolved exclusively by authorized WORKSPHERE administrators via the secure dispute resolution workflow.'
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
            variant="primary"
            size="sm"
            leftIcon={Scale}
            disabled={isSubmitting}
          >
            {isSubmitting
              ? t('buttons.saving', 'Submitting...')
              : t('trust.submitDisputeBtn', 'Submit Dispute')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
