import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  Briefcase,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  fetchMyTrustAndReviews,
  fetchMyVerifications,
} from '../services/trustSafetyService';
import {
  mapVerificationRecordToSimpleStatus,
  resolveClientAccountRequirements,
} from '../utils/contextualVerification';
import { formatDate } from '../../../shared/utils/formatters';
import { Badge } from '../../../shared/components/common/Badge';
import { Card, CardHeader } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { ContextualVerificationPanel } from './ContextualVerificationPanel';
import { StarRatingDisplay } from './StarRating';

/**
 * Reusable Trust, Verification & Employment Reviews panel for Worker & Recruiter profiles.
 */
export function TrustAndReviewsSection({
  userId,
  recruiterVerificationStatus = null,
  roleLabel = 'Profile',
}) {
  const { user, profile, recruiterProfile, hasWorkerRole, hasRecruiterRole } = useAuth();
  const { t, language } = useLanguage();
  const [data, setData] = useState(null);
  const [documentStorageConfigured, setDocumentStorageConfigured] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const isOwnAccount = Boolean(user?.id && user.id === userId);

  const loadData = useCallback(async () => {
    if (!userId) return;
    const [trustRes, verifRes] = await Promise.all([
      fetchMyTrustAndReviews(userId),
      fetchMyVerifications(userId).catch(() => ({
        records: [],
        documentStorageConfigured: false,
      })),
    ]);
    setData({
      ...trustRes,
      verificationRecords:
        verifRes.records?.length > 0
          ? verifRes.records
          : trustRes.verificationRecords || [],
    });
    setDocumentStorageConfigured(Boolean(verifRes.documentStorageConfigured));
    setError('');
  }, [userId]);

  useEffect(() => {
    let active = true;
    if (!userId) return undefined;

    Promise.all([
      fetchMyTrustAndReviews(userId),
      fetchMyVerifications(userId).catch(() => ({
        records: [],
        documentStorageConfigured: false,
      })),
    ])
      .then(([trustRes, verifRes]) => {
        if (!active) return;
        setData({
          ...trustRes,
          verificationRecords:
            verifRes.records?.length > 0
              ? verifRes.records
              : trustRes.verificationRecords || [],
        });
        setDocumentStorageConfigured(Boolean(verifRes.documentStorageConfigured));
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err?.message ||
            t('trust.loadError', 'Unable to load trust and review details.')
        );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId, t]);

  const accountRequirements = useMemo(
    () =>
      resolveClientAccountRequirements({
        hasWorkerRole,
        hasRecruiterRole,
        recruiterType: recruiterProfile?.recruiter_type || 'INDIVIDUAL',
        countryCode: recruiterProfile?.country_code || profile?.country_code || '',
        jurisdiction: recruiterProfile?.city || profile?.city || '',
      }),
    [
      hasWorkerRole,
      hasRecruiterRole,
      recruiterProfile?.recruiter_type,
      recruiterProfile?.country_code,
      recruiterProfile?.city,
      profile?.country_code,
      profile?.city,
    ]
  );

  if (isLoading) {
    return (
      <LoadingState
        label={t('trust.loadingDetails', 'Loading verification and reviews...')}
      />
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
      >
        <AlertCircle
          className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
          aria-hidden="true"
        />
        <p>{error}</p>
      </div>
    );
  }

  const verifiedRecord = (data?.verificationRecords || []).find(
    (v) => v.verification_status === 'VERIFIED'
  );
  const latestRecord = data?.verificationRecords?.[0] || null;
  const displayRecord = verifiedRecord || latestRecord || (
    recruiterVerificationStatus && recruiterVerificationStatus !== 'UNVERIFIED'
      ? { verification_status: recruiterVerificationStatus }
      : null
  );
  const primaryStatusInfo = mapVerificationRecordToSimpleStatus(displayRecord);

  const statusExplanation = {
    APPROVED: t(
      'trust.verifExplVerified',
      'Identity or business verification has been approved by an administrator.'
    ),
    SUBMITTED: t(
      'trust.verifExplPending',
      'Submitted and waiting for an administrator to start review.'
    ),
    UNDER_REVIEW: 'An administrator is currently reviewing your submitted documents.',
    CHANGES_NEEDED:
      primaryStatusInfo.reason ||
      'An administrator requested corrections or updated evidence before approval.',
    NOT_STARTED: t(
      'trust.verifExplUnverified',
      'Account has not submitted verification yet.'
    ),
  }[primaryStatusInfo.key] || '';

  return (
    <div className="space-y-6">
      {/* Trust Indicators Summary */}
      <Card>
        <CardHeader
          title={`${roleLabel} — ${t('trust.sectionTitle', 'Verification & Reviews')}`}
          subtitle={t(
            'trust.sectionSubtitle',
            'Indicators based on verification status, completed work, and feedback.'
          )}
          action={
            isOwnAccount && hasRecruiterRole ? (
              <Link
                to="/recruiter/verification"
                className="text-xs font-semibold text-[var(--ws-accent-text)] hover:underline"
              >
                Recruiter verification →
              </Link>
            ) : null
          }
        />

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--ws-text-muted)]">
                {t('trust.verificationLabel', 'Verification')}
              </span>
              <ShieldCheck className="h-4 w-4 text-[var(--ws-text)]" aria-hidden="true" />
            </div>
            <div className="mt-2">
              <Badge variant={primaryStatusInfo.badgeVariant}>
                {primaryStatusInfo.label}
              </Badge>
            </div>
            <p className="mt-1.5 text-[11px] text-[var(--ws-text-secondary)]">{statusExplanation}</p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">
                {t('trust.receivedRatingLabel', 'Received Rating')}
              </span>
              <Star className="h-4 w-4 text-amber-500" aria-hidden="true" />
            </div>
            <div className="mt-2">
              {data.reviewCount > 0 ? (
                <StarRatingDisplay
                  rating={data.averageRating}
                  count={data.reviewCount}
                  size="md"
                />
              ) : (
                <p className="text-xs font-semibold text-slate-700">
                  {t('trust.noReviewsYet', 'No reviews yet')}
                </p>
              )}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-600">
              {t(
                'trust.ratingSourceNote',
                'Based on verified JOINED / COMPLETED employments.'
              )}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">
                {t('trust.completedWorkLabel', 'Completed Work')}
              </span>
              <Briefcase className="h-4 w-4 text-[#0A66C2]" aria-hidden="true" />
            </div>
            <p className="mt-2 text-xl font-bold text-[#0F2942]">
              {data.completedEmploymentCount}
            </p>
            <p className="mt-1 text-[11px] text-slate-600">
              {t(
                'trust.completedWorkNote',
                'Confirmed completed employment records.'
              )}
            </p>
          </div>
        </div>

        {/* Guided Contextual Verification Checklist */}
        {isOwnAccount ? (
          <div className="mt-5 space-y-3 border-t border-[var(--ws-border)] pt-4">
            <h3 className="text-sm font-semibold text-[var(--ws-text)]">
              Account Verification ({accountRequirements.countryName})
            </h3>
            <ContextualVerificationPanel
              requirements={accountRequirements.requirements}
              records={data.verificationRecords}
              documentStorageConfigured={documentStorageConfigured}
              countryCode={accountRequirements.countryCode}
              jurisdiction={accountRequirements.jurisdiction || ''}
              onSubmitted={loadData}
            />
          </div>
        ) : null}
      </Card>

      {/* Received Reviews */}
      <Card>
        <CardHeader
          title={t('trust.reviewsReceivedTitle', 'Reviews Received')}
          subtitle={t(
            'trust.reviewsReceivedSubtitle',
            'Feedback submitted by verified employment counterparties.'
          )}
          action={<Award className="h-4 w-4 text-[#0A66C2]" aria-hidden="true" />}
        />

        <div className="mt-4">
          {data.receivedReviews.length === 0 ? (
            <EmptyState
              icon={Star}
              title={t('trust.noReviewsReceivedTitle', 'No reviews received yet')}
              description={t(
                'trust.noReviewsReceivedDesc',
                'Reviews from workers or recruiters appear here after joining or completing an employment record.'
              )}
            />
          ) : (
            <ul className="divide-y divide-slate-200">
              {data.receivedReviews.map((rev) => (
                <li key={rev.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StarRatingDisplay rating={rev.rating} />
                    <span className="text-xs text-slate-500">
                      {formatDate(rev.created_at, language)}
                    </span>
                  </div>
                  {rev.comment ? (
                    <p className="text-sm leading-relaxed text-slate-700">
                      {rev.comment}
                    </p>
                  ) : (
                    <p className="text-xs italic text-slate-400">
                      {t('trust.noWrittenComment', 'No written comment provided.')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}
