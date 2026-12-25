import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Scale,
  Star,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/hooks/useAuth';
import { useDisclosure } from '../../../shared/hooks/useDisclosure';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  cancelUnjoinedEmployment,
  confirmEmploymentCompletion,
  confirmEmploymentJoining,
  confirmHiringOffer,
} from '../services/applicationService';
import { fetchReviewsForEmployments } from '../../verification/services/trustSafetyService';
import { formatDate } from '../../../shared/utils/formatters';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { ContextualHelp } from '../../help-support/components/ContextualHelp';
import { DisputeModal } from '../../verification/components/DisputeModal';
import { ReviewModal } from '../../verification/components/ReviewModal';
import { StarRatingDisplay } from '../../verification/components/StarRating';
import { EmploymentStatusBadge } from './ApplicationStatusBadge';

/**
 * Shared Hiring Offer, Employment Lifecycle & Employment Review controls
 * backed by migrations 006, 007, and 008 RPCs.
 */
export function EmploymentLifecyclePanel({
  employment,
  roleView = 'WORKER',
  onUpdated,
}) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const userId = user?.id;
  const reviewModal = useDisclosure(false);
  const disputeModal = useDisclosure(false);

  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [reviews, setReviews] = useState([]);

  const employmentId = employment?.id;
  const status = employment?.employment_status;
  const isReviewEligible = status === 'JOINED' || status === 'COMPLETED';
  const isDisputeEligible = ['CONFIRMED', 'JOINED', 'COMPLETED', 'CANCELLED'].includes(status);

  const loadReviews = useCallback(async () => {
    if (!employmentId || !isReviewEligible) {
      setReviews([]);
      return;
    }
    try {
      const list = await fetchReviewsForEmployments([employmentId]);
      setReviews(list);
    } catch {
      // Non-blocking
    }
  }, [employmentId, isReviewEligible]);

  useEffect(() => {
    if (!employmentId || !isReviewEligible) return undefined;
    let active = true;

    fetchReviewsForEmployments([employmentId])
      .then((list) => {
        if (active) setReviews(list);
      })
      .catch(() => {
        // Non-blocking
      });

    return () => {
      active = false;
    };
  }, [employmentId, isReviewEligible]);

  if (!employment) return null;

  const isWorker = roleView === 'WORKER';
  const activeReviews = isReviewEligible ? reviews : [];

  const myJoiningConfirmed = isWorker
    ? employment.worker_joining_confirmed
    : employment.recruiter_joining_confirmed;
  const otherJoiningConfirmed = isWorker
    ? employment.recruiter_joining_confirmed
    : employment.worker_joining_confirmed;

  const myCompletionConfirmed = isWorker
    ? employment.worker_completion_confirmed
    : employment.recruiter_completion_confirmed;
  const otherCompletionConfirmed = isWorker
    ? employment.recruiter_completion_confirmed
    : employment.worker_completion_confirmed;

  const myReview = activeReviews.find((r) => r.reviewer_id === userId) || null;
  const receivedReview = activeReviews.find((r) => r.reviewee_id === userId) || null;

  const runAction = async (fn, defaultSuccess) => {
    setError('');
    setFeedback('');
    setIsBusy(true);
    try {
      const msg = await fn();
      setFeedback(typeof msg === 'string' && msg ? msg : defaultSuccess);
      await onUpdated?.();
    } catch (err) {
      setError(err?.message || 'Operation failed.');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Employment Record
          </span>
          <EmploymentStatusBadge status={status} />
          <ContextualHelp
            title={t('appsUi.lifecycleHelpTitle', 'Hiring offers & employment lifecycle')}
            summary="Recruiters issue formal hiring offers when vacancies allow. Both sides can confirm joining and completion. Once completed, mutual reviews can be submitted permanently."
            helpCategory="applications-hiring"
            label={t('appsUi.lifecycleHelpAria', 'Employment lifecycle help')}
          />
        </div>
        {employment.expected_start_date ? (
          <span className="inline-flex items-center gap-1 text-xs text-slate-600">
            <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            Expected start: {formatDate(employment.expected_start_date)}
          </span>
        ) : null}
      </div>

      {employment.actual_start_date || employment.completed_at ? (
        <div className="flex flex-wrap gap-4 text-xs text-slate-600">
          {employment.actual_start_date ? (
            <span>Joined: {formatDate(employment.actual_start_date)}</span>
          ) : null}
          {employment.completed_at ? (
            <span>Completed: {formatDate(employment.completed_at)}</span>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="flex items-start gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {feedback ? (
        <div role="status" className="flex items-start gap-2 rounded border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
          <p>{feedback}</p>
        </div>
      ) : null}

      {/* OFFERED */}
      {status === 'OFFERED' ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-600">
            {isWorker
              ? 'You received a hiring offer. Confirming reserves the vacancy.'
              : 'Hiring offer sent. Waiting for worker confirmation.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {isWorker ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={CheckCircle2}
                disabled={isBusy}
                onClick={() =>
                  runAction(
                    () => confirmHiringOffer(employment.id),
                    'Hiring offer confirmed.'
                  )
                }
              >
                Confirm Offer
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              leftIcon={XCircle}
              disabled={isBusy}
              onClick={() =>
                runAction(
                  () => cancelUnjoinedEmployment(employment.id),
                  'Offer cancelled.'
                )
              }
            >
              {isWorker ? 'Decline Offer' : 'Cancel Offer'}
            </Button>
          </div>
        </div>
      ) : null}

      {/* CONFIRMED */}
      {status === 'CONFIRMED' ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1">
              {myJoiningConfirmed ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              )}
              You: {myJoiningConfirmed ? 'Joining confirmed' : 'Pending'}
            </span>
            <span className="inline-flex items-center gap-1">
              {otherJoiningConfirmed ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              )}
              {isWorker ? 'Recruiter' : 'Worker'}:{' '}
              {otherJoiningConfirmed ? 'Joining confirmed' : 'Pending'}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {!myJoiningConfirmed ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={CheckCircle2}
                disabled={isBusy}
                onClick={() =>
                  runAction(
                    () => confirmEmploymentJoining(employment.id),
                    'Joining confirmation saved.'
                  )
                }
              >
                Confirm Joining
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              leftIcon={XCircle}
              disabled={isBusy}
              onClick={() =>
                runAction(
                  () => cancelUnjoinedEmployment(employment.id),
                  'Unjoined hire cancelled.'
                )
              }
            >
              Cancel Hire
            </Button>
          </div>
        </div>
      ) : null}

      {/* JOINED */}
      {status === 'JOINED' ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1">
              {myCompletionConfirmed ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              )}
              You: {myCompletionConfirmed ? 'Completion confirmed' : 'Active'}
            </span>
            <span className="inline-flex items-center gap-1">
              {otherCompletionConfirmed ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              )}
              {isWorker ? 'Recruiter' : 'Worker'}:{' '}
              {otherCompletionConfirmed ? 'Completion confirmed' : 'Active'}
            </span>
          </div>

          {!myCompletionConfirmed ? (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={CheckCircle2}
              disabled={isBusy}
              onClick={() =>
                runAction(
                  () => confirmEmploymentCompletion(employment.id),
                  'Completion confirmation saved.'
                )
              }
            >
              Confirm Employment Completion
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Employment Reviews (JOINED or COMPLETED) */}
      {isReviewEligible ? (
        <div className="space-y-2 border-t border-slate-200 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">
              Employment Review
            </span>

            {myReview ? (
              <Badge variant="success">{t('appsUi.reviewedImmutable', 'Reviewed (Immutable)')}</Badge>
            ) : (
              <Button
                variant="outline"
                size="sm"
                leftIcon={Star}
                onClick={reviewModal.open}
              >
                Leave Review
              </Button>
            )}
          </div>

          {myReview ? (
            <div className="rounded border border-slate-200 bg-white p-2.5 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-600">{t('appsUi.yourReviewPrefix', 'Your review:')}</span>
                <StarRatingDisplay rating={myReview.rating} />
              </div>
              {myReview.comment ? (
                <p className="text-slate-700">{myReview.comment}</p>
              ) : null}
            </div>
          ) : null}

          {receivedReview ? (
            <div className="rounded border border-slate-200 bg-white p-2.5 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-600">
                  Review from {isWorker ? 'recruiter' : 'worker'}:
                </span>
                <StarRatingDisplay rating={receivedReview.rating} />
              </div>
              {receivedReview.comment ? (
                <p className="text-slate-700">{receivedReview.comment}</p>
              ) : null}
            </div>
          ) : null}

          <ReviewModal
            isOpen={reviewModal.isOpen}
            onClose={reviewModal.close}
            employmentId={employment.id}
            roleLabel={isWorker ? 'recruiter' : 'worker'}
            onSubmitted={async () => {
              await loadReviews();
              await onUpdated?.();
            }}
          />
        </div>
      ) : null}

      {/* Employment Disputes (CONFIRMED / JOINED / COMPLETED / CANCELLED) */}
      {isDisputeEligible ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
          <div className="text-xs text-slate-600">
            <span className="font-semibold text-slate-700">
              {t('trust.disputeSectionLabel', 'Need formal resolution?')}
            </span>{' '}
            <Link
              to="/settings#settings-disputes"
              className="font-medium text-[var(--ws-accent-text)] hover:underline"
            >
              {t('trust.viewDisputesLink', 'Track disputes')}
            </Link>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={Scale}
            onClick={disputeModal.open}
          >
            {t('trust.openDisputeBtn', 'Open Dispute')}
          </Button>
          <DisputeModal
            isOpen={disputeModal.isOpen}
            onClose={disputeModal.close}
            employmentRecordId={employment.id}
            onSubmitted={async () => {
              setFeedback(
                t(
                  'trust.disputeSubmittedSuccess',
                  'Employment dispute submitted. Administrators will review the record and update both parties.'
                )
              );
              await onUpdated?.();
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
