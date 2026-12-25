import { isPrototypeId } from '../../profile-settings/services/prototypeStore';
import { RecruiterContactInbox } from '../../recruitment-contact/components/RecruiterContactInbox';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  Edit3,
  ExternalLink,
  Gavel,
  Languages,
  MapPin,
  MoreHorizontal,
  PauseCircle,
  PlayCircle,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  Users,
  XCircle,
  Zap,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { Modal } from '../../../shared/components/common/Modal';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { JobForm } from '../components/JobForm';
import { JobTranslationPanel } from '../components/JobTranslationPanel';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  fetchJobCatalogues,
  fetchRecruiterJobs,
  updateRecruiterJob,
  updateRecruiterJobStatus,
} from '../services/jobService';
import { fetchJobTranslations } from '../services/jobTranslationService';
import { RequestReviewPanel } from '../../verification/components/RequestReviewPanel';
import {
  analyzeJobSafetyBackend,
  fetchMyJobsSafetyBackend,
  fetchMyModerationContext,
  fetchRecruiterVerificationWorkspace,
} from '../../verification/services/trustSafetyService';
import { mapAppealStatusToSimpleLabel } from '../../verification/utils/contextualVerification';
import { cn } from '../../../shared/utils/cn';
import {
  buildCurrencyMap,
  formatDate,
  formatEnumLabel,
  formatJobLocation,
  formatSalaryRange,
} from '../../../shared/utils/formatters';
import { localizeJobCategory } from '../../../shared/utils/referenceLocalization';

const STATUS_TABS = ['ALL', 'PUBLISHED', 'DRAFT', 'PAUSED', 'FILLED', 'CLOSED', 'EXPIRED'];

const STATUS_BADGE_VARIANT = {
  PUBLISHED: 'success',
  DRAFT: 'neutral',
  PAUSED: 'warning',
  FILLED: 'primary',
  CLOSED: 'danger',
  EXPIRED: 'danger',
};

/**
 * Recruiter Job Management (/recruiter/jobs) connected to public.jobs,
 * job_skills, and applications count.
 */
export function RecruiterJobsPage() {
  const { user, profile, recruiterProfile } = useAuth();
  const { t, language } = useLanguage();
  const location = useLocation();
  const [jobs, setJobs] = useState([]);
  const [catalogues, setCatalogues] = useState(null);
  const [activeTab, setActiveTab] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [createdJobId, setCreatedJobId] = useState(() => location.state?.createdId || null);
  const [statusMessage, setStatusMessage] = useState(() => {
    if (location.state?.createdTitle) {
      return `"${location.state.createdTitle}" was saved as ${formatEnumLabel(
        location.state.createdStatus
      )}.`;
    }
    return '';
  });
  const [busyJobId, setBusyJobId] = useState(null);
  const [editingJob, setEditingJob] = useState(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [translationModalJob, setTranslationModalJob] = useState(null);
  const [modalTranslations, setModalTranslations] = useState([]);
  const [isLoadingModalTranslations, setIsLoadingModalTranslations] = useState(false);
  const [safetyData, setSafetyData] = useState({
    serviceConfigured: false,
    riskByJobId: {},
    duplicatesByJobId: {},
  });
  const [analyzingJobId, setAnalyzingJobId] = useState(null);
  const [isVerifiedRecruiter, setIsVerifiedRecruiter] = useState(true);
  const [openActionsJobId, setOpenActionsJobId] = useState(null);
  const [moderationContext, setModerationContext] = useState({
    accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
    moderatedJobsById: {},
    appeals: [],
  });
  const [reviewModalJob, setReviewModalJob] = useState(null);

  const userId = user?.id;

  const loadJobs = useCallback(async () => {
    if (!userId) return;
    const [jobsData, catData, safetyRes, verifWs, modCtx] = await Promise.all([
      fetchRecruiterJobs(userId),
      catalogues ? Promise.resolve(catalogues) : fetchJobCatalogues(),
      fetchMyJobsSafetyBackend(),
      fetchRecruiterVerificationWorkspace(userId).catch(() => ({ isFullyVerified: false })),
      fetchMyModerationContext(userId).catch(() => ({
        accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
        moderatedJobsById: {},
        appeals: [],
      })),
    ]);
    setJobs(jobsData);
    if (!catalogues) setCatalogues(catData);
    setSafetyData(safetyRes);
    setIsVerifiedRecruiter(Boolean(verifWs?.isFullyVerified));
    setModerationContext(modCtx);
  }, [userId, catalogues]);

  useEffect(() => {
    if (!openActionsJobId) return undefined;
    const handlePointer = (e) => {
      if (!e.target?.closest?.('[data-job-actions-menu]')) {
        setOpenActionsJobId(null);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpenActionsJobId(null);
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openActionsJobId]);

  useEffect(() => {
    let active = true;
    if (!user?.id) return undefined;

    Promise.all([
      fetchRecruiterJobs(user.id),
      fetchJobCatalogues(),
      fetchMyJobsSafetyBackend(),
      fetchRecruiterVerificationWorkspace(user.id).catch(() => ({ isFullyVerified: false })),
      fetchMyModerationContext(user.id).catch(() => ({
        accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
        moderatedJobsById: {},
        appeals: [],
      })),
    ])
      .then(([jobsData, catData, safetyRes, verifWs, modCtx]) => {
        if (!active) return;
        setJobs(jobsData);
        setCatalogues(catData);
        setSafetyData(safetyRes);
        setIsVerifiedRecruiter(Boolean(verifWs?.isFullyVerified));
        setModerationContext(modCtx);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Unable to load your job listings.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user?.id]);

  const currencyMap = useMemo(
    () => buildCurrencyMap(catalogues?.currencies),
    [catalogues?.currencies]
  );

  const statusCounts = useMemo(() => {
    const counts = { ALL: jobs.length };
    STATUS_TABS.slice(1).forEach((status) => {
      counts[status] = jobs.filter((j) => j.status === status).length;
    });
    return counts;
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    if (activeTab === 'ALL') return jobs;
    return jobs.filter((j) => j.status === activeTab);
  }, [jobs, activeTab]);

  const handleStatusChange = async (job, nextStatus) => {
    setError('');
    setStatusMessage('');
    setBusyJobId(job.id);
    try {
      await updateRecruiterJobStatus({
        jobId: job.id,
        nextStatus,
        existingPublishedAt: job.published_at,
      });
      await loadJobs();
      setCreatedJobId(job.id);
      setStatusMessage(
        `Updated "${job.title}" status to ${formatEnumLabel(nextStatus)}.`
      );
    } catch (err) {
      setError(err?.message || 'Unable to update job status.');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleOpenTranslations = async (job) => {
    setTranslationModalJob(job);
    setModalTranslations([]);
    setIsLoadingModalTranslations(true);
    try {
      const list = await fetchJobTranslations(job.id);
      setModalTranslations(list);
    } catch (err) {
      setError(err?.message || 'Unable to load job translations.');
    } finally {
      setIsLoadingModalTranslations(false);
    }
  };

  const handleEditSubmit = async ({
    formValues,
    skillItems,
    scheduleItems,
    targetStatus,
  }) => {
    if (!editingJob) return;
    setEditError('');
    setIsSavingEdit(true);
    try {
      await updateRecruiterJob({
        jobId: editingJob.id,
        formValues,
        skillItems,
        scheduleItems,
        nextStatus: targetStatus,
        existingPublishedAt: editingJob.published_at,
      });
      await loadJobs();
      setStatusMessage(`Saved changes to "${formValues.title.trim()}".`);
      setEditingJob(null);
    } catch (err) {
      setEditError(err?.message || 'Unable to update job listing.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  if (isLoading) {
    return <LoadingState fullHeight label={t('jobs.loadingListings', 'Loading your job listings...')} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('jobs.managePageTitle', 'Manage Jobs')}
        description={t('jobs.managePageSubtitle', 'Track vacancies, applications, and statuses across your job postings.')}
        actions={
          <Link to="/recruiter/jobs/create">
            <Button variant="primary" size="sm" leftIcon={PlusCircle}>
              {t('nav.postJob', 'Post a Job')}
            </Button>
          </Link>
        }
      />

      {user?.id && !isPrototypeId(user.id) && <RecruiterContactInbox userId={user.id} />}

      {!isVerifiedRecruiter ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-4 text-xs text-[var(--ws-warning-text)]"
        >
          <p>
            {t(
              'verifFlow.manageJobsGateNotice',
              'Publishing jobs requires your account verification to be approved. You can still save drafts.'
            )}
          </p>
          <Link to="/recruiter/verification">
            <Button variant="primary" size="sm">
              {t('verifFlow.continueVerificationBtn', 'Complete Verification')}
            </Button>
          </Link>
        </div>
      ) : null}

      {statusMessage ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--ws-success-border)] bg-[var(--ws-success-bg)] p-3.5 text-sm text-[var(--ws-success-text)]">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{statusMessage}</p>
          </div>
          {createdJobId ? (
            <Link
              to={`/jobs/${createdJobId}`}
              className="text-xs font-semibold text-[var(--ws-accent-text)] hover:underline"
            >
              {t('jobs.viewCreatedListing', 'View Listing →')}
            </Link>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-4 text-sm text-[var(--ws-danger-text)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[var(--ws-border)] pb-3" role="tablist" aria-label={t('jobsUi.filterJobsAria', 'Filter jobs by status')}>
        {STATUS_TABS.map((status) => (
          <button
            key={status}
            type="button"
            role="tab"
            aria-selected={activeTab === status}
            onClick={() => setActiveTab(status)}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
              activeTab === status
                ? 'bg-[var(--ws-accent)] text-white'
                : 'border border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)]'
            )}
          >
            {status === 'ALL' ? t('common.all', 'All') : formatEnumLabel(status, t)} ({statusCounts[status] ?? 0})
          </button>
        ))}
      </div>

      {filteredJobs.length === 0 ? (
        <EmptyState
          icon={Briefcase}
          title={
            jobs.length === 0
              ? t('recruiterJobs.emptyTitle', 'No job postings yet')
              : t('recruiterJobs.emptyStatusTitle', 'No {status} jobs', {
                  status: formatEnumLabel(activeTab, t).toLowerCase(),
                })
          }
          description={
            jobs.length === 0
              ? t(
                  'recruiterJobs.emptyDesc',
                  'Create your first job listing to start receiving applications from skilled workers.'
                )
              : t(
                  'recruiterJobs.emptyStatusDesc',
                  'Switch status tabs above or create a new job posting.'
                )
          }
          action={
            <Link to="/recruiter/jobs/create">
              <Button variant="primary" size="sm" leftIcon={PlusCircle}>
                {t('nav.postJob', 'Post a Job')}
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredJobs.map((job) => {
            const currencySymbol = job.currency_code
              ? currencyMap[job.currency_code]?.symbol || ''
              : '';
            const salaryText = formatSalaryRange({
              salaryMin: job.salary_min,
              salaryMax: job.salary_max,
              currencyCode: job.currency_code,
              currencySymbol,
              paymentFrequency: job.payment_frequency,
            });
            const locationText = formatJobLocation(
              {
                locality: job.locality,
                city: job.city,
                stateRegion: job.state_region,
                countryCode: job.country_code,
              },
              language
            );
            const isBusy = busyJobId === job.id;
            const isEditable = job.status !== 'FILLED';
            const riskInfo = safetyData.riskByJobId[job.id] || null;
            const dupList = safetyData.duplicatesByJobId[job.id] || [];
            const jobAppeals = (moderationContext.appeals || []).filter((a) => a.job_id === job.id);
            const latestJobAppeal = jobAppeals[0] || null;
            const modRecord = moderationContext.moderatedJobsById?.[job.id] || null;
            const isModeratedJob = Boolean(
              modRecord ||
                jobAppeals.length > 0 ||
                riskInfo?.risk_level === 'HIGH' ||
                riskInfo?.review_status === 'REJECTED' ||
                dupList.some((d) => d.review_status === 'CONFIRMED')
            );

            return (
              <Card key={job.id} padding="md">
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={STATUS_BADGE_VARIANT[job.status] || 'neutral'}>
                        {formatEnumLabel(job.status, t)}
                      </Badge>
                      {job.urgent ? (
                        <Badge variant="warning">
                          <Zap className="h-3 w-3" aria-hidden="true" />
                          {t('jobs.urgentHiringBadge', 'Urgent')}
                        </Badge>
                      ) : null}
                      {job.job_categories?.name || job.custom_category ? (
                        <Badge variant="neutral">
                          {(job.job_categories
                            ? localizeJobCategory(job.job_categories, language).name
                            : '') || job.custom_category}
                        </Badge>
                      ) : null}
                    </div>

                    <h2 className="mt-2.5 text-base font-semibold text-[var(--ws-text)] sm:text-lg">
                      <Link to={`/jobs/${job.id}`} className="hover:text-[var(--ws-accent-text)] hover:underline">
                        {job.title}
                      </Link>
                    </h2>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ws-text-muted)]">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-[var(--ws-text-subtle)]" aria-hidden="true" />
                        {locationText}
                      </span>
                      <span className="font-medium text-[var(--ws-text)]">{salaryText}</span>
                      <span>
                        {t('recruiterJobs.vacanciesFilled', 'Vacancies: {filled}/{total} filled', {
                          filled: job.filled_vacancies,
                          total: job.vacancies,
                        })}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5 text-[var(--ws-text-subtle)]" aria-hidden="true" />
                        <strong>{job.application_count}</strong>{' '}
                        {job.application_count === 1
                          ? t('recruiterJobs.applicationSingular', 'application')
                          : t('recruiterJobs.applicationPlural', 'applications')}
                      </span>
                      {job.created_at ? (
                        <span className="text-[var(--ws-text-muted)]">
                          {formatDate(job.created_at, language)}
                        </span>
                      ) : null}
                    </div>

                    {/* Risk & Duplicate Check Indicators (human review advisory only) */}
                    {(riskInfo && riskInfo.risk_level !== 'LOW') || dupList.length > 0 ? (
                      <div className="mt-3 space-y-1 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs text-amber-900">
                        <p className="flex items-center gap-1.5 font-semibold">
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                          {t(
                            'trust.recruiterSafetyAdvisoryTitle',
                            'Listing Safety & Duplicate Advisory (For Review Only)'
                          )}
                        </p>
                        {riskInfo && riskInfo.detected_signals?.length > 0 ? (
                          <ul className="list-disc space-y-0.5 pl-5 text-[11px] text-amber-800">
                            {riskInfo.detected_signals.map((sig, idx) => (
                              <li key={idx}>{sig.message || sig.code}</li>
                            ))}
                          </ul>
                        ) : null}
                        {dupList.length > 0 ? (
                          <p className="text-[11px] text-amber-800">
                            {t('trust.possibleDuplicateDetected', 'Possible duplicate similarity detected')}:{' '}
                            {dupList[0].similarity_score}%
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Contextual Moderation Notice & Request a Review Action (shown ONLY when this job received a moderation decision) */}
                    {isModeratedJob ? (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-3 text-xs text-[var(--ws-warning-text)]">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold">{t('jobsUi.modDecisionOnJob', 'Moderation decision on this job')}</span>
                            {latestJobAppeal ? (
                              <Badge variant={mapAppealStatusToSimpleLabel(latestJobAppeal.status).badgeVariant}>
                                Review: {mapAppealStatusToSimpleLabel(latestJobAppeal.status).label}
                              </Badge>
                            ) : null}
                          </div>
                          {modRecord?.reason ? (
                            <p className="text-[11px] opacity-90">{modRecord.reason}</p>
                          ) : null}
                          {latestJobAppeal?.admin_notes ? (
                            <p className="text-[11px] font-medium">
                              Administrator response: {latestJobAppeal.admin_notes}
                            </p>
                          ) : null}
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          leftIcon={Gavel}
                          onClick={() =>
                            setReviewModalJob({
                              id: job.id,
                              title: job.title,
                              decisionSummary:
                                modRecord?.reason ||
                                riskInfo?.detected_signals?.[0]?.message ||
                                'This job received a moderation restriction or safety decision.',
                            })
                          }
                        >
                          Request a Review
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  {/* Row Actions: Primary Actions + Secondary Actions Dropdown */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isEditable ? (
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={Edit3}
                        disabled={isBusy}
                        onClick={() => {
                          setOpenActionsJobId(null);
                          setEditError('');
                          setEditingJob(job);
                        }}
                      >
                        {t('buttons.edit', 'Edit')}
                      </Button>
                    ) : null}

                    {(job.status === 'DRAFT' || job.status === 'PAUSED') ? (
                      <Button
                        variant="primary"
                        size="sm"
                        leftIcon={PlayCircle}
                        disabled={isBusy || (!isVerifiedRecruiter && !job.is_prototype)}
                        title={
                          !isVerifiedRecruiter && !job.is_prototype
                            ? t('recruiterJobs.verifyToPublish', 'Complete verification to publish')
                            : undefined
                        }
                        onClick={() => handleStatusChange(job, 'PUBLISHED')}
                      >
                        {t('buttons.publish', 'Publish')}
                      </Button>
                    ) : null}

                    <Link to={`/jobs/${job.id}`}>
                      <Button variant="ghost" size="sm" rightIcon={ExternalLink}>
                        {t('buttons.view', 'View')}
                      </Button>
                    </Link>

                    <div className="relative" data-job-actions-menu>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        leftIcon={MoreHorizontal}
                        rightIcon={ChevronDown}
                        aria-expanded={openActionsJobId === job.id}
                        aria-haspopup="menu"
                        disabled={isBusy}
                        onClick={() =>
                          setOpenActionsJobId((prev) => (prev === job.id ? null : job.id))
                        }
                      >
                        {t('recruiterJobs.moreActions', 'More')}
                      </Button>

                      {openActionsJobId === job.id ? (
                        <div
                          role="menu"
                          className="absolute end-0 z-20 mt-1.5 w-48 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-elevated)] py-1 shadow-md text-start"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenActionsJobId(null);
                              handleOpenTranslations(job);
                            }}
                            className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-[var(--ws-text)] hover:bg-[var(--ws-surface-subtle)] cursor-pointer"
                          >
                            <Languages className="h-3.5 w-3.5 text-[var(--ws-text-muted)]" />
                            {t('jobDetail.availableTranslations', 'Translations')}
                          </button>

                          {job.status === 'PUBLISHED' ? (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenActionsJobId(null);
                                handleStatusChange(job, 'PAUSED');
                              }}
                              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-[var(--ws-text)] hover:bg-[var(--ws-surface-subtle)] cursor-pointer"
                            >
                              <PauseCircle className="h-3.5 w-3.5 text-[var(--ws-text-muted)]" />
                              {t('buttons.pause', 'Pause')}
                            </button>
                          ) : null}

                          {job.is_prototype && (job.status === 'PUBLISHED' || job.status === 'PAUSED') ? (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenActionsJobId(null);
                                handleStatusChange(job, 'FILLED');
                              }}
                              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-[var(--ws-text)] hover:bg-[var(--ws-surface-subtle)] cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-[var(--ws-success-text)]" />
                              {t('recruiterJobs.markFilled', 'Mark Filled')}
                            </button>
                          ) : null}

                          <button
                            type="button"
                            role="menuitem"
                            disabled={analyzingJobId === job.id}
                            onClick={async () => {
                              setOpenActionsJobId(null);
                              setError('');
                              setAnalyzingJobId(job.id);
                              try {
                                const res = await analyzeJobSafetyBackend(job.id);
                                setSafetyData((prev) => ({
                                  ...prev,
                                  serviceConfigured: true,
                                  riskByJobId: {
                                    ...prev.riskByJobId,
                                    ...(res?.riskAssessment ? { [job.id]: res.riskAssessment } : {}),
                                  },
                                  duplicatesByJobId: {
                                    ...prev.duplicatesByJobId,
                                    [job.id]: res?.duplicateChecks || [],
                                  },
                                }));
                                setStatusMessage(
                                  t(
                                    'trust.safetyCheckCompleted',
                                    'Listing risk & duplicate safety check updated.'
                                  )
                                );
                              } catch (err) {
                                setError(
                                  err?.message ||
                                    t('trust.safetyCheckError', 'Unable to run safety check.')
                                );
                              } finally {
                                setAnalyzingJobId(null);
                              }
                            }}
                            className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-[var(--ws-text)] hover:bg-[var(--ws-surface-subtle)] cursor-pointer"
                          >
                            <ShieldCheck className="h-3.5 w-3.5 text-[var(--ws-accent-text)]" />
                            {analyzingJobId === job.id
                              ? t('trust.checkingSafetyBtn', 'Checking...')
                              : t('trust.checkSafetyBtn', 'Safety Check')}
                          </button>

                          {isModeratedJob ? (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenActionsJobId(null);
                                setReviewModalJob({
                                  id: job.id,
                                  title: job.title,
                                  decisionSummary:
                                    modRecord?.reason ||
                                    riskInfo?.detected_signals?.[0]?.message ||
                                    'This job received a moderation restriction or safety decision.',
                                });
                              }}
                              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-[var(--ws-text)] hover:bg-[var(--ws-surface-subtle)] cursor-pointer"
                            >
                              <Gavel className="h-3.5 w-3.5 text-[var(--ws-text-muted)]" />
                              {t('verif.requestReviewTitle', 'Request a Review')}
                            </button>
                          ) : null}

                          {(job.status === 'DRAFT' ||
                            job.status === 'PUBLISHED' ||
                            job.status === 'PAUSED') ? (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenActionsJobId(null);
                                handleStatusChange(job, 'CLOSED');
                              }}
                              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-[var(--ws-danger-text)] hover:bg-[var(--ws-danger-bg)] cursor-pointer"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              {t('buttons.closeJob', 'Close')}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Edit Job Modal */}
      <Modal
        isOpen={Boolean(editingJob)}
        onClose={() => {
          if (!isSavingEdit) setEditingJob(null);
        }}
        title={
          editingJob
            ? `${t('recruiterJobs.editJobTitle', 'Edit Job')} — ${editingJob.title}`
            : t('recruiterJobs.editJobTitle', 'Edit Job')
        }
        description={t('residualUi.editJobModalDesc', 'Update job details, requirements, skills, and vacancies. Filled vacancy counts are protected by hiring operations.')}
        maxWidth="max-w-4xl"
      >
        {editingJob && catalogues ? (
          <div className="max-h-[75vh] overflow-y-auto pr-1">
            <JobForm
              key={editingJob.id}
              mode="edit"
              initialJob={editingJob}
              catalogues={catalogues}
              recruiterProfile={recruiterProfile}
              userProfile={profile}
              userEmail={user?.email || ''}
              isVerifiedRecruiter={isVerifiedRecruiter}
              isSubmitting={isSavingEdit}
              submitError={editError}
              onSubmit={handleEditSubmit}
              onCancel={() => setEditingJob(null)}
            />
          </div>
        ) : null}
      </Modal>

      {/* Job Translations Modal */}
      <Modal
        isOpen={Boolean(translationModalJob)}
        onClose={() => setTranslationModalJob(null)}
        title={
          translationModalJob
            ? `${t('recruiterJobs.jobTranslationsTitle', 'Job Translations')} — ${translationModalJob.title}`
            : t('recruiterJobs.jobTranslationsTitle', 'Job Translations')
        }
        description={t('residualUi.jobTranslationsModalDesc', 'View existing translations and add new localized versions in public.job_translations.')}
        maxWidth="max-w-2xl"
      >
        {translationModalJob ? (
          isLoadingModalTranslations ? (
            <LoadingState label={t('jobsUi.loadingTranslations', 'Loading translations...')} />
          ) : (
            <div className="max-h-[75vh] overflow-y-auto pe-1">
              <JobTranslationPanel
                job={translationModalJob}
                translations={modalTranslations}
                isOwner
                compact
                onTranslationAdded={(created) => {
                  setModalTranslations((prev) => [...prev, created]);
                }}
              />
            </div>
          )
        ) : null}
      </Modal>

      {/* Contextual Request a Review Modal */}
      <Modal
        isOpen={Boolean(reviewModalJob)}
        onClose={() => setReviewModalJob(null)}
        title={t('verif.requestReviewTitle', 'Request a Review')}
        maxWidth="max-w-lg"
      >
        {reviewModalJob ? (
          <RequestReviewPanel
            jobId={reviewModalJob.id}
            jobTitle={reviewModalJob.title}
            decisionSummary={reviewModalJob.decisionSummary}
            appeals={moderationContext.appeals}
            onSubmitted={async () => {
              await loadJobs();
            }}
            onCancel={() => setReviewModalJob(null)}
          />
        ) : null}
      </Modal>
    </div>
  );
}
