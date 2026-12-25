import { useState } from 'react';
import { AlertCircle, Info } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { submitEmploymentReview } from '../services/trustSafetyService';
import { Button } from '../../../shared/components/common/Button';
import { Modal } from '../../../shared/components/common/Modal';
import { StarRatingInput } from './StarRating';

/**
 * Accessible modal for submitting an immutable employment review via
 * `submit_employment_review(p_employment_id, p_rating, p_comment)`.
 */
export function ReviewModal({
  isOpen,
  onClose,
  employmentId,
  roleLabel = 'counterparty',
  onSubmitted,
}) {
  const { t } = useLanguage();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!rating || rating < 1 || rating > 5) {
      setError('Please select a rating from 1 to 5 stars.');
      return;
    }

    setIsSubmitting(true);
    try {
      await submitEmploymentReview({
        employmentId,
        rating,
        comment,
      });
      setComment('');
      setRating(5);
      await onSubmitted?.();
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Unable to submit review.');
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
      title={t('appsUi.submitReviewTitle', 'Submit Employment Review')}
      description={`Rate your experience working with this ${roleLabel}.`}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <p>{error}</p>
          </div>
        ) : null}

        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">
            Rating <span className="text-red-600">*</span>
          </p>
          <StarRatingInput value={rating} onChange={setRating} />
        </div>

        <div>
          <label htmlFor="review-comment" className="block text-sm font-medium text-slate-700">
            Written feedback <span className="text-xs font-normal text-slate-500">(Optional)</span>
          </label>
          <textarea
            id="review-comment"
            rows={4}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={t('appsUi.reviewFeedbackPlaceholder', 'Share fair, factual feedback about communication, reliability, or working conditions.')}
            className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
          />
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          <p>
            Reviews are permanent and cannot be edited or deleted after submission.
          </p>
        </div>

        <div className="flex justify-end gap-2.5">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isSubmitting}>
            {t('buttons.cancel', 'Cancel')}
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={isSubmitting}>
            {isSubmitting ? t('buttons.saving', 'Submitting...') : t('buttons.submit', 'Submit Review')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
