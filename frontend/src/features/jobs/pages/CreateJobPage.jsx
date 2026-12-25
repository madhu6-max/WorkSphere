import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { JobForm } from '../components/JobForm';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  createRecruiterJob,
  fetchJobCatalogues,
  savePrototypeRecruiterJob,
} from '../services/jobService';
import {
  getPrototypeRecruiterVerification,
  isPrototypeId,
} from '../../profile-settings/services/prototypeStore';
import { fetchRecruiterVerificationWorkspace } from '../../verification/services/trustSafetyService';
import {
  SUPPORTED_CURRENCIES,
  formatEnumLabel,
} from '../../../shared/utils/formatters';

const STATUS_BADGE = {
  VERIFIED: 'success',
  APPROVED: 'success',
  PENDING: 'warning',
  SUBMITTED: 'warning',
  UNDER_REVIEW: 'warning',
  CHANGES_REQUESTED: 'warning',
  REJECTED: 'danger',
  EXPIRED: 'danger',
  UNVERIFIED: 'neutral',
  UNSUBMITTED: 'neutral',
  NOT_SUBMITTED: 'neutral',
};

// Strictly isolated for explicit `proto-*` demo/test accounts ONLY.
// Real Supabase-backed users NEVER fall back to prototype categories or local job storage.
const PROTO_ONLY_CATALOGUES = {
  categories: [
    { id: 'proto-cat-tech', name: 'Technology' },
    { id: 'proto-cat-biz', name: 'Business' },
    { id: 'proto-cat-health', name: 'Healthcare' },
    { id: 'proto-cat-const', name: 'Construction' },
    { id: 'proto-cat-driving', name: 'Driving' },
    { id: 'proto-cat-hosp', name: 'Hospitality' },
    { id: 'proto-cat-edu', name: 'Education' },
    { id: 'proto-cat-retail', name: 'Retail' },
    { id: 'proto-cat-design', name: 'Design' },
    { id: 'proto-cat-agri', name: 'Agriculture' },
  ],
  skills: [],
  countries: [
    { country_code: 'IN', country_name: 'India', default_currency: 'INR' },
    { country_code: 'US', country_name: 'United States', default_currency: 'USD' },
    { country_code: 'GB', country_name: 'United Kingdom', default_currency: 'GBP' },
  ],
  currencies: SUPPORTED_CURRENCIES,
};

/**
 * Recruiter Job Creation (/recruiter/jobs/create).
 * Uses real Supabase + Express backend workflows for all authenticated users.
 * Prototype storage and labels are strictly isolated to explicit `proto-*` demo accounts.
 */
export function CreateJobPage() {
  const navigate = useNavigate();
  const { user, profile, recruiterProfile } = useAuth();
  const { t } = useLanguage();
  const userId = user?.id;
  const isProtoUser = isPrototypeId(userId);
  const protoVerif = isProtoUser ? getPrototypeRecruiterVerification(userId) : null;

  const [catalogues, setCatalogues] = useState(
    isProtoUser ? PROTO_ONLY_CATALOGUES : { categories: [], skills: [], countries: [], currencies: SUPPORTED_CURRENCIES }
  );
  const [verificationState, setVerificationState] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [backendError, setBackendError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      setIsLoading(true);
      setLoadError('');
      setBackendError('');

      if (isProtoUser) {
        setCatalogues(PROTO_ONLY_CATALOGUES);
        setVerificationState(null);
        setIsLoading(false);
        return;
      }

      // Real Supabase users: never silently substitute prototype catalogues or ignore backend failures
      const [verifRes, catRes] = await Promise.allSettled([
        fetchRecruiterVerificationWorkspace(userId),
        fetchJobCatalogues(),
      ]);

      if (!active) return;

      if (catRes.status === 'fulfilled' && catRes.value) {
        setCatalogues(catRes.value);
      } else {
        setCatalogues({ categories: [], skills: [], countries: [], currencies: SUPPORTED_CURRENCIES });
        setLoadError(
          catRes.reason?.message ||
            'Unable to load job categories and skills from Supabase. Check your connection and retry.'
        );
      }

      if (verifRes.status === 'fulfilled') {
        setVerificationState(verifRes.value);
      } else {
        setVerificationState(null);
        setBackendError(
          verifRes.reason?.message ||
            'Unable to verify recruiter status with the backend server. Ensure the backend API is running and configured.'
        );
      }

      setIsLoading(false);
    }

    load();
    return () => {
      active = false;
    };
  }, [userId, isProtoUser]);

  const isLiveVerified =
    !isProtoUser &&
    Boolean(verificationState?.isFullyVerified) &&
    recruiterProfile?.verification_status === 'VERIFIED';

  const isProtoVerified = isProtoUser && protoVerif?.status === 'APPROVED';

  const isVerifiedAcrossAllLevels = isLiveVerified || isProtoVerified;

  const liveVerificationStatus =
    recruiterProfile?.verification_status ||
    verificationState?.aggregateStatus ||
    'UNVERIFIED';

  const combinedProtoStatus = protoVerif?.status || 'NOT_SUBMITTED';

  const handleSubmit = async ({ formValues, skillItems, scheduleItems, targetStatus }) => {
    setSubmitError('');
    setIsSubmitting(true);
    try {
      let created = null;

      if (!isProtoUser) {
        created = await createRecruiterJob({
          formValues,
          skillItems,
          scheduleItems,
          status: targetStatus,
        });
      } else {
        const catObj = catalogues?.categories?.find((c) => c.id === formValues.category_id);
        const skillNames = (skillItems || []).map((item) => {
          const found = catalogues?.skills?.find((s) => s.id === item.skill_id);
          return found?.name || item.name || String(item.skill_id || '');
        });
        created = await savePrototypeRecruiterJob({
          recruiterId: user.id,
          recruiterName:
            recruiterProfile?.business_name || profile?.full_name || user?.email || 'Recruiter',
          formValues,
          skillNames: skillNames.filter(Boolean),
          categoryName: catObj?.name || formValues.custom_category || 'General',
          status: targetStatus,
        });
      }

      navigate('/recruiter/jobs', {
        replace: true,
        state: {
          createdId: created?.id || null,
          createdStatus: targetStatus,
          createdTitle: formValues.title.trim(),
        },
      });
    } catch (error) {
      setSubmitError(error?.message || 'Unable to save job posting. Please check your inputs.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return <LoadingState fullHeight label={t('jobsUi.loadingJobCreate', 'Loading job creation workspace...')} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('jobs.createPageTitle', 'Post a Job')}
        description={t('jobsUi.createJobDesc', 'Save a draft or publish a job listing directly to the WORKSPHERE discovery feed.')}
        badge={
          isProtoUser ? (
            <Badge variant={isProtoVerified ? 'success' : 'warning'}>
              {isProtoVerified ? 'Recruiter Verified (Demo)' : 'Demo / Test Account'}
            </Badge>
          ) : isLiveVerified ? (
            <Badge variant="success">{t('verifFlow.statusApproved', 'Verified Recruiter')}</Badge>
          ) : (
            <Badge variant={STATUS_BADGE[liveVerificationStatus] || 'warning'}>
              {formatEnumLabel(liveVerificationStatus, t)}
            </Badge>
          )
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/recruiter/verification">
              <Button variant="outline" size="sm" leftIcon={ShieldCheck}>
                {t('nav.verification', 'Verification Status')}
              </Button>
            </Link>
            <Link to="/recruiter/jobs">
              <Button variant="ghost" size="sm" leftIcon={ArrowLeft}>
                {t('nav.manageJobs', 'Manage Jobs')}
              </Button>
            </Link>
          </div>
        }
      />

      {loadError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-4 text-sm text-[var(--ws-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{loadError}</p>
        </div>
      ) : null}

      {backendError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-4 text-sm text-[var(--ws-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{backendError}</p>
        </div>
      ) : null}

      {/* Verification Status Notice (accurate for real Supabase vs explicit demo accounts) */}
      {!isVerifiedAcrossAllLevels ? (
        <Card padding="md" className="border-[var(--ws-warning-border)] bg-[var(--ws-surface)]">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Clock className="h-4 w-4 text-[var(--ws-warning-text)]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[var(--ws-text)]">
                  {isProtoUser
                    ? 'Demo Account — Recruiter Verification:'
                    : t('verif.recruiterVerifStatus', 'Recruiter Verification Status:')}
                </h2>
                <Badge
                  variant={
                    STATUS_BADGE[isProtoUser ? combinedProtoStatus : liveVerificationStatus] || 'neutral'
                  }
                >
                  {formatEnumLabel(isProtoUser ? combinedProtoStatus : liveVerificationStatus, t)}
                </Badge>
              </div>
              <p className="text-xs text-[var(--ws-text-muted)]">
                {isProtoUser
                  ? 'This isolated demo account saves listings to local browser storage only.'
                  : 'You can save drafts directly to the database. Complete recruiter verification to publish listings and notify matched candidates.'}
              </p>
            </div>
            <Link to="/recruiter/verification" className="shrink-0">
              <Button variant="outline" size="sm" rightIcon={ArrowRight}>
                {t('buttons.openVerification', 'Open Verification')}
              </Button>
            </Link>
          </div>
        </Card>
      ) : null}

      <JobForm
        mode="create"
        catalogues={catalogues}
        recruiterProfile={recruiterProfile}
        userProfile={profile}
        userEmail={user?.email || ''}
        isVerifiedRecruiter={isVerifiedAcrossAllLevels}
        isLiveMode={!isProtoUser}
        verificationRecords={verificationState?.records || []}
        documentStorageConfigured={Boolean(verificationState?.documentStorageConfigured)}
        onVerificationUpdated={async () => {
          if (isProtoUser) return;
          try {
            const refreshed = await fetchRecruiterVerificationWorkspace(userId);
            setVerificationState(refreshed);
            setBackendError('');
          } catch (err) {
            setBackendError(err?.message || 'Unable to refresh verification status.');
          }
        }}
        isSubmitting={isSubmitting}
        submitError={submitError}
        onSubmit={handleSubmit}
        onCancel={() => navigate('/recruiter/jobs')}
      />
    </div>
  );
}
