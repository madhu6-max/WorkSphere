import { useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, MessageSquare } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { submitModerationAppeal } from '../services/trustSafetyService';
import { mapAppealStatusToSimpleLabel } from '../utils/contextualVerification';
import { formatDate } from '../../../shared/utils/formatters';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';

/**
 * Simple, contextual moderation review request panel & history list.
 * Appears ONLY when a specific job or the user's account has a moderation restriction or decision.
 * Automatically binds `jobId` (null for account-level review) without confusing dropdowns or jargon.
 */
export function RequestReviewPanel({
  jobId = null,
  jobTitle = '',
  decisionSummary = '',
  appeals = [],
  onSubmitted,
  onCancel,
}) {
  const { language, t } = useLanguage();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const contextAppeals = (appeals || []).filter((item) =>
    jobId ? item.job_id === jobId : !item.job_id
  );
  const openAppeal = contextAppeals.find((a) =>
    ['PENDING', 'UNDER_REVIEW'].includes(String(a.status || '').toUpperCase())
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const cleanMessage = message.trim();
    if (cleanMessage.length < 10) {
      setError('Please write at least 10 characters explaining what happened or what you corrected.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await submitModerationAppeal({
        jobId: jobId || null,
        jobTitle,
        message: cleanMessage,
      });
      setMessage('');
      setSuccess('Your review request was sent to an administrator.');
      await onSubmitted?.(created);
    } catch (err) {
      setError(err?.message || 'Unable to submit your review request right now.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3.5 text-sm">
        <p className="font-semibold text-[var(--ws-text)]">
          {jobId
            ? `Job: ${jobTitle || t('verif.accountModDecision', 'Moderated job listing')}`
            : t('verif.accountModDecision', 'Account moderation decision')}
        </p>
        {decisionSummary ? (
          <p className="mt-1 text-xs text-[var(--ws-text-secondary)]">{decisionSummary}</p>
        ) : null}
      </div>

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

      {!openAppeal ? (
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <h3 className="text-base font-semibold text-[var(--ws-text)]">
              {t('verif.requestReviewTitle', 'Request a Review')}
            </h3>
            <p className="mt-0.5 text-xs text-[var(--ws-text-muted)]">
              {t(
                'verif.requestReviewDesc',
                'We will ask an administrator to check this decision again.'
              )}
            </p>
          </div>

          <div>
            <label
              htmlFor={jobId ? `review-msg-${jobId}` : 'review-msg-account'}
              className="block text-sm font-medium text-[var(--ws-text)]"
            >
              {t(
                'verif.tellUsWhatHappened',
                'Tell us what happened or what you corrected.'
              )}
            </label>
            <textarea
              id={jobId ? `review-msg-${jobId}` : 'review-msg-account'}
              rows={4}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t(
                'verif.reviewPlaceholder',
                'Explain why you think this decision should be reconsidered.'
              )}
              className="mt-1.5 block w-full rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3.5 py-2.5 text-sm text-[var(--ws-text)] placeholder:text-[var(--ws-text-subtle)] focus:border-[var(--ws-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--ws-accent)]/20"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {onCancel ? (
              <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
                {t('buttons.cancel', 'Cancel')}
              </Button>
            ) : null}
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={isSubmitting}
              disabled={isSubmitting}
            >
              {t('verif.submitReviewBtn', 'Submit Review Request')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-start gap-2.5 rounded-lg border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-3 text-xs text-[var(--ws-warning-text)]">
          <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              {t('verif.reviewAlreadySubmitted', 'Review already submitted')}
            </p>
            <p className="mt-0.5">
              {t(
                'verif.reviewPendingDesc',
                'An administrator is checking your request. You will see their response below once completed.'
              )}
            </p>
          </div>
        </div>
      )}

      {contextAppeals.length > 0 ? (
        <div className="space-y-2.5 border-t border-[var(--ws-border)] pt-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--ws-text-muted)]">
            {t('verif.reviewStatusHeading', 'Review Status & Responses')}
          </h4>
          <ul className="space-y-2.5">
            {contextAppeals.map((appeal) => {
              const statusInfo = mapAppealStatusToSimpleLabel(appeal.status, t);
              return (
                <li
                  key={appeal.id}
                  className="space-y-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[var(--ws-text-muted)]">
                      {t('enums.SUBMITTED', 'Submitted')} {formatDate(appeal.created_at, language)}
                    </span>
                    <Badge variant={statusInfo.badgeVariant}>{statusInfo.label}</Badge>
                  </div>
                  {appeal.details ? (
                    <p className="text-[var(--ws-text)]">{appeal.details}</p>
                  ) : null}
                  {appeal.admin_notes ? (
                    <div className="flex items-start gap-2 rounded-md border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-2.5 text-[var(--ws-text)]">
                      <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ws-accent-text)]" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">
                          {t('verif.adminResponse', 'Administrator response')}
                        </p>
                        <p className="mt-0.5 text-[var(--ws-text-secondary)]">{appeal.admin_notes}</p>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
