import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  Clock,
  PlusCircle,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ApplicationStatusBadge } from '../../applications/components/ApplicationStatusBadge';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { Modal } from '../../../shared/components/common/Modal';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { RequestReviewPanel } from '../../verification/components/RequestReviewPanel';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { fetchRecruiterDashboardData } from '../../job-seeker/services/dashboardService';
import { fetchMyModerationContext } from '../../verification/services/trustSafetyService';
import { formatDate, formatEnumLabel, formatJobLocation } from '../../../shared/utils/formatters';

/**
 * Recruiter Dashboard (/recruiter/dashboard):
 * Active job listings, total applicants, pending applications, filled vacancies,
 * and recent applicant activity.
 */
export function RecruiterDashboardPage() {
  const { user, profile, recruiterProfile } = useAuth();
  const { t, language } = useLanguage();
  const [activeTab, setActiveTab] = useState('applicants');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [data, setData] = useState({
    jobs: [],
    totalJobs: 0,
    publishedCount: 0,
    openVacancies: 0,
    filledVacancies: 0,
    applicationCount: 0,
    pendingApplicationCount: 0,
    recentApplications: [],
    conversationCount: 0,
  });
  const [moderationContext, setModerationContext] = useState({
    accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
    moderatedJobsById: {},
    appeals: [],
  });
  const [showReviewModal, setShowReviewModal] = useState(false);

  useEffect(() => {
    let active = true;
    if (!user?.id) return undefined;

    Promise.all([
      fetchRecruiterDashboardData(user.id),
      fetchMyModerationContext(user.id).catch(() => ({
        accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
        moderatedJobsById: {},
        appeals: [],
      })),
    ])
      .then(([result, modCtx]) => {
        if (!active) return;
        setData(result);
        setModerationContext(modCtx);
        setLoadError('');
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(error?.message || 'Unable to load recruiter dashboard.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user?.id]);

  if (isLoading) {
    return (
      <LoadingState
        fullHeight
        label={t('dashboard.loadingRecruiter', 'Loading your recruiter dashboard...')}
      />
    );
  }

  const recruiterName =
    recruiterProfile?.business_name || profile?.full_name || user?.email || 'Recruiter';

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${t('dashboard.recruiterWelcome', 'Recruiter Dashboard')} — ${recruiterName}`}
        description={t(
          'dashboardExtra.recruiterDesc',
          'Manage job listings, review incoming applications, schedule interviews, and track filled vacancies.'
        )}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/recruiter/applications">
              <Button variant="outline" size="sm" leftIcon={Users}>
                {t('dashboardExtra.reviewApplicants', 'Review Applicants')}
              </Button>
            </Link>
            <Link to="/recruiter/jobs/create">
              <Button variant="primary" size="sm" leftIcon={PlusCircle}>
                {t('nav.postJob', 'Post a Job')}
              </Button>
            </Link>
          </div>
        }
      />

      {loadError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-4 text-sm text-[var(--ws-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{loadError}</p>
        </div>
      ) : null}

      {moderationContext.accountIssue?.hasRestriction ||
      (moderationContext.appeals || []).some((a) => !a.job_id) ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-4 text-xs text-[var(--ws-warning-text)]">
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="font-semibold">
              {t('verif.accountModNotice', 'Account moderation notice')}
            </p>
            {moderationContext.accountIssue?.reason ? (
              <p className="opacity-90">{moderationContext.accountIssue.reason}</p>
            ) : null}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => setShowReviewModal(true)}>
            {t('verif.requestReviewTitle', 'Request a Review')}
          </Button>
          <Modal
            isOpen={showReviewModal}
            onClose={() => setShowReviewModal(false)}
            title={t('verif.requestReviewTitle', 'Request a Review')}
            maxWidth="max-w-lg"
          >
            <RequestReviewPanel
              jobId={null}
              decisionSummary={moderationContext.accountIssue?.reason || ''}
              appeals={moderationContext.appeals}
              onSubmitted={async () => {
                const modCtx = await fetchMyModerationContext(user.id).catch(() => null);
                if (modCtx) setModerationContext(modCtx);
              }}
              onCancel={() => setShowReviewModal(false)}
            />
          </Modal>
        </div>
      ) : null}

      {/* Recruiter KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          to="/recruiter/jobs"
          className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-4 transition-colors hover:border-[var(--ws-border-strong)]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ws-text-muted)]">
              {t('dashboardExtra.activeJobListings', 'Active Job Listings')}
            </span>
            <Briefcase className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[var(--ws-text)]">{data.publishedCount}</p>
          <p className="mt-1 text-xs text-[var(--ws-text-muted)]">
            {t('dashboardExtra.totalListings', '{count} total listings', {
              count: data.totalJobs,
            })}
          </p>
        </Link>

        <Link
          to="/recruiter/applications"
          className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-4 transition-colors hover:border-[var(--ws-border-strong)]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ws-text-muted)]">
              {t('dashboardExtra.totalApplicants', 'Total Applicants')}
            </span>
            <Users className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[var(--ws-text)]">
            {data.applicationCount}
          </p>
          <p className="mt-1 text-xs text-[var(--ws-accent-text)]">
            {t('dashboardExtra.openApplicantsQueue', 'Open applicants queue →')}
          </p>
        </Link>

        <Link
          to="/recruiter/applications"
          className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-4 transition-colors hover:border-[var(--ws-border-strong)]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ws-text-muted)]">
              {t('dashboardExtra.pendingApplications', 'Pending Applications')}
            </span>
            <Clock className="h-4 w-4 text-[var(--ws-warning-text)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[var(--ws-text)]">
            {data.pendingApplicationCount || 0}
          </p>
          <p className="mt-1 text-xs text-[var(--ws-text-muted)]">
            {t('dashboardExtra.awaitingStatus', 'Awaiting status or interview')}
          </p>
        </Link>

        <div className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ws-text-muted)]">
              {t('dashboardExtra.filledVacancies', 'Filled Vacancies')}
            </span>
            <CheckCircle2 className="h-4 w-4 text-[var(--ws-success-text)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[var(--ws-text)]">
            {data.filledVacancies || 0}
          </p>
          <p className="mt-1 text-xs text-[var(--ws-text-muted)]">
            {t('dashboardExtra.openVacanciesLeft', '{count} open vacancies remaining', {
              count: data.openVacancies,
            })}
          </p>
        </div>
      </div>

      {/* Tabbed Recruiter Activity (Progressive Disclosure) */}
      <Card>
        <div
          role="tablist"
          aria-label={t('dashboard.recruiterWelcome', 'Hiring overview tabs')}
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ws-border-subtle)] pb-3"
        >
          <div className="flex flex-wrap gap-1.5">
            {[
              {
                key: 'applicants',
                label: t(
                  'dashboardExtra.recentApplicantsTab',
                  'Recent Applicants ({count})',
                  { count: data.recentApplications?.length || 0 }
                ),
              },
              {
                key: 'jobs',
                label: t('dashboardExtra.jobListingsTab', 'Job Listings ({count})', {
                  count: data.jobs?.length || 0,
                }),
              },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={
                  activeTab === tab.key
                    ? 'rounded-md bg-[var(--ws-accent)] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer'
                    : 'rounded-md border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--ws-text-secondary)] hover:text-[var(--ws-text)] cursor-pointer'
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
          <Link
            to={activeTab === 'applicants' ? '/recruiter/applications' : '/recruiter/jobs'}
            className="text-xs font-medium text-[var(--ws-accent-text)] hover:underline"
          >
            {activeTab === 'applicants'
              ? t('dashboardExtra.viewAllApplicants', 'View all applicants →')
              : t('dashboardExtra.manageAllJobs', 'Manage all jobs →')}
          </Link>
        </div>

        <div className="mt-4">
          {activeTab === 'applicants' ? (
            !data.recentApplications?.length ? (
              <EmptyState
                icon={Users}
                title={t('dashboardExtra.noAppsYetTitle', 'No applications received yet.')}
                description={t(
                  'dashboardExtra.noAppsYetDesc',
                  'Incoming applicant submissions will appear here once candidates apply.'
                )}
              />
            ) : (
              <ul className="divide-y divide-[var(--ws-border-subtle)]">
                {data.recentApplications.map((app) => (
                  <li
                    key={app.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--ws-text)]">
                        {app.applicant_profile?.full_name || app.applicant_name || 'Applicant'}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[var(--ws-text-muted)]">
                        {app.jobs?.title || 'Job Opening'} · {formatDate(app.applied_at, language)}
                      </p>
                    </div>
                    <ApplicationStatusBadge status={app.status} />
                  </li>
                ))}
              </ul>
            )
          ) : null}

          {activeTab === 'jobs' ? (
            data.jobs.length === 0 ? (
              <EmptyState
                icon={Briefcase}
                title={t('dashboardExtra.noJobsCreatedTitle', 'No job listings created yet')}
                description={t(
                  'dashboardExtra.noJobsCreatedDesc',
                  'Post a job opening to start receiving applications.'
                )}
                action={
                  <Link to="/recruiter/jobs/create">
                    <Button variant="primary" size="sm" leftIcon={PlusCircle}>
                      {t('nav.postJob', 'Post a Job')}
                    </Button>
                  </Link>
                }
              />
            ) : (
              <ul className="divide-y divide-[var(--ws-border-subtle)]">
                {data.jobs.map((job) => (
                  <li
                    key={job.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--ws-text)]">
                        {job.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--ws-text-muted)]">
                        {t('dashboardExtra.filledCount', '{filled}/{total} filled', {
                          filled: job.filled_vacancies,
                          total: job.vacancies,
                        })}
                        {job.city || job.country_code
                          ? ` · ${formatJobLocation(
                              {
                                city: job.city,
                                countryCode: job.country_code,
                              },
                              language
                            )}`
                          : ''}
                      </p>
                    </div>
                    <Badge variant={job.status === 'PUBLISHED' ? 'success' : 'neutral'}>
                      {formatEnumLabel(job.status, t)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </div>
      </Card>
    </div>
  );
}
