import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  ExternalLink,
  Eye,
  FileText,
  Flag,
  Info,
  MapPin,
  MessageSquare,
  Search,
  ShieldAlert,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { ApplicationStatusBadge } from '../components/ApplicationStatusBadge';
import { EmploymentLifecyclePanel } from '../components/EmploymentLifecyclePanel';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { ContextualHelp } from '../../help-support/components/ContextualHelp';
import { BlockUserModal } from '../../verification/components/BlockUserModal';
import { ReportUserModal } from '../../verification/components/ReportUserModal';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  APPLICATION_STATUSES,
  fetchWorkerApplications,
  withdrawApplication,
} from '../services/applicationService';
import { findOrCreateConversation } from '../../messaging/services/messagingService';
import { createSignedResumeUrl } from '../services/resumeService';
import {
  fetchBlockedUsers,
  unblockUser,
} from '../../verification/services/trustSafetyService';
import { cn } from '../../../shared/utils/cn';
import {
  formatDate,
  formatDateTimeInZone,
  formatEnumLabel,
  formatJobLocation,
} from '../../../shared/utils/formatters';

function normalizeEmploymentRecord(raw) {
  if (!raw) return null;
  return Array.isArray(raw) ? raw[0] || null : raw;
}

/**
 * Worker Applications (/applications) displaying submitted applications,
 * interviews, signed resume views, and hiring/employment lifecycle controls.
 */
export function ApplicationsPage() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const userId = user?.id;

  const [applications, setApplications] = useState([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [resumeError, setResumeError] = useState('');
  const [messagingAppId, setMessagingAppId] = useState(null);
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [blockTarget, setBlockTarget] = useState(null);
  const [reportTarget, setReportTarget] = useState(null);
  const [isUnblocking, setIsUnblocking] = useState(false);
  const [confirmWithdrawAppId, setConfirmWithdrawAppId] = useState('');
  const [withdrawingAppId, setWithdrawingAppId] = useState('');
  const [withdrawError, setWithdrawError] = useState('');

  const loadApplications = useCallback(async () => {
    if (!userId) return;
    const rows = await fetchWorkerApplications(userId);
    setApplications(rows);
  }, [userId]);

  const handleWithdrawApplication = async (applicationId) => {
    setWithdrawError('');
    setWithdrawingAppId(applicationId);
    try {
      await withdrawApplication(applicationId);
      setConfirmWithdrawAppId('');
      await loadApplications();
    } catch (err) {
      setWithdrawError(
        err?.message || 'Unable to withdraw this application.'
      );
    } finally {
      setWithdrawingAppId('');
    }
  };

  const refreshBlockedUsers = useCallback(async () => {
    if (!userId) return;
    try {
      const list = await fetchBlockedUsers(userId);
      setBlockedUsers(list);
    } catch {
      // Non-fatal
    }
  }, [userId]);

  useEffect(() => {
    let active = true;
    if (!userId) return undefined;

    Promise.all([
      fetchWorkerApplications(userId),
      fetchBlockedUsers(userId).catch(() => []),
    ])
      .then(([rows, blocks]) => {
        if (!active) return;
        setApplications(rows);
        setBlockedUsers(blocks);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Unable to load your applications.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const blockedIdSet = useMemo(
    () => new Set(blockedUsers.map((entry) => entry.blocked_user_id)),
    [blockedUsers]
  );

  const handleUnblockRecruiter = async (recruiterId) => {
    if (!recruiterId || isUnblocking) return;
    setIsUnblocking(true);
    setResumeError('');
    try {
      await unblockUser(recruiterId);
      await refreshBlockedUsers();
    } catch (err) {
      setResumeError(err?.message || 'Unable to unblock recruiter.');
    } finally {
      setIsUnblocking(false);
    }
  };

  const filteredApplications = useMemo(() => {
    if (statusFilter === 'ALL') return applications;
    return applications.filter((app) => app.status === statusFilter);
  }, [applications, statusFilter]);

  const handleViewResume = async (storagePath) => {
    setResumeError('');
    try {
      const signedUrl = await createSignedResumeUrl(storagePath, 60);
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setResumeError(err?.message || 'Unable to open resume file.');
    }
  };

  const handleMessageRecruiter = async (app) => {
    if (!userId || !app?.jobs?.recruiter_id) return;
    setResumeError('');
    setMessagingAppId(app.id);
    try {
      const conv = await findOrCreateConversation({
        jobId: app.job_id,
        workerId: userId,
        recruiterId: app.jobs.recruiter_id,
      });
      navigate(`/messages?conversationId=${conv.id}`);
    } catch (err) {
      setResumeError(err?.message || 'Unable to start conversation.');
    } finally {
      setMessagingAppId(null);
    }
  };

  if (isLoading) {
    return <LoadingState fullHeight label={t('applications.loadingWorker', 'Loading your applications...')} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('applications.workerTitle', 'My Applications')}
        description={t(
          'applications.workerSubtitle',
          'Track submitted applications, scheduled interviews, hiring offers, and employment status.'
        )}
        actions={
          <div className="flex items-center gap-2">
            <ContextualHelp
              title={t('contextual.applicationsTitle', 'Understanding application statuses')}
              summary={t(
                'contextual.applicationsSummary',
                'Track status transitions from APPLIED and SHORTLISTED to INTERVIEW, OFFERED, JOINED, and COMPLETED. Use Details to view interviews or confirm offers.'
              )}
              helpCategory="applications-hiring"
              label={t('contextual.applicationsHelpLabel', 'Applications help')}
            />
            <Link to="/jobs">
              <Button variant="primary" size="sm" leftIcon={Search}>
                {t('nav.findJobs', 'Find More Jobs')}
              </Button>
            </Link>
          </div>
        }
      />

      {error ? (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {resumeError ? (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{resumeError}</p>
        </div>
      ) : null}

      {/* Status Filter Bar */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3" role="tablist" aria-label={t('appsUi.filterAppsAria', 'Filter applications by status')}>
        {['ALL', ...APPLICATION_STATUSES].map((status) => {
          const count =
            status === 'ALL'
              ? applications.length
              : applications.filter((a) => a.status === status).length;
          return (
            <button
              key={status}
              type="button"
              role="tab"
              aria-selected={statusFilter === status}
              onClick={() => setStatusFilter(status)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                statusFilter === status
                  ? 'bg-[#0F2942] text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              )}
            >
              {status === 'ALL' ? t('common.all', 'All') : formatEnumLabel(status, t)} ({count})
            </button>
          );
        })}
      </div>

      {/* Application Withdrawal Transparency Note */}
      <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0A66C2]" aria-hidden="true" />
        <p>
          {t(
            'applications.withdrawNotice',
            'You can withdraw active applications (Applied, Shortlisted, Interview) before offer confirmation. For confirmed unjoined offers, use the employment controls below.'
          )}
        </p>
      </div>

      {withdrawError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
        >
          <span>{withdrawError}</span>
          <button
            type="button"
            onClick={() => setWithdrawError('')}
            className="font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {filteredApplications.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={
            applications.length === 0
              ? t('applications.emptyWorkerTitle', 'No applications submitted yet')
              : `${t('common.none', 'None')} (${formatEnumLabel(statusFilter, t)})`
          }
          description={t(
            'applications.emptyWorkerDesc',
            'Browse published jobs and submit an application to track its progress here.'
          )}
          action={
            <Link to="/jobs">
              <Button variant="primary" size="sm" leftIcon={Search}>
                {t('buttons.browseJobs', 'Browse Jobs')}
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredApplications.map((app) => {
            const job = app.jobs;
            const employment = normalizeEmploymentRecord(app.employment_records);
            const interviews = app.interviews || [];

            return (
              <Card key={app.id} padding="md" className="space-y-4">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <ApplicationStatusBadge status={app.status} />
                      {job?.employment_type ? (
                        <Badge variant="neutral">{formatEnumLabel(job.employment_type, t)}</Badge>
                      ) : null}
                      {job?.work_mode ? (
                        <Badge variant="neutral">{formatEnumLabel(job.work_mode, t)}</Badge>
                      ) : null}
                    </div>

                    <h2 className="mt-2 text-base font-semibold text-[#0F2942] sm:text-lg">
                      {job ? (
                        <Link to={`/jobs/${job.id}`} className="hover:text-[#0A66C2] hover:underline">
                          {job.title}
                        </Link>
                      ) : (
                        'Job Listing'
                      )}
                    </h2>

                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      {job ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          {formatJobLocation(
                            {
                              city: job.city,
                              stateRegion: job.state_region,
                              countryCode: job.country_code,
                            },
                            language
                          )}
                        </span>
                      ) : null}
                      <span>{formatDate(app.applied_at, language)}</span>
                      {app.updated_at ? <span>· {formatDate(app.updated_at, language)}</span> : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {job?.recruiter_id && job.recruiter_id !== userId ? (
                      <>
                        {blockedIdSet.has(job.recruiter_id) ? (
                          <Button
                            variant="outline"
                            size="sm"
                            leftIcon={ShieldCheck}
                            disabled={isUnblocking}
                            onClick={() => handleUnblockRecruiter(job.recruiter_id)}
                          >
                            {isUnblocking ? 'Unblocking...' : 'Unblock Recruiter'}
                          </Button>
                        ) : (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              leftIcon={MessageSquare}
                              disabled={messagingAppId === app.id}
                              onClick={() => handleMessageRecruiter(app)}
                            >
                              {messagingAppId === app.id ? 'Opening...' : 'Message'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              leftIcon={ShieldAlert}
                              className="text-red-700 hover:bg-red-50 hover:text-red-800"
                              onClick={() =>
                                setBlockTarget({
                                  id: job.recruiter_id,
                                  label: `Recruiter for ${job.title}`,
                                })
                              }
                            >
                              Block
                            </Button>
                          </>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={Flag}
                          onClick={() =>
                            setReportTarget({
                              id: job.recruiter_id,
                              label: `Recruiter for ${job.title}`,
                            })
                          }
                        >
                          {t('trust.reportUserBtn', 'Report')}
                        </Button>
                      </>
                    ) : null}
                    {['APPLIED', 'SHORTLISTED', 'INTERVIEW'].includes(app.status) &&
                    !['CONFIRMED', 'JOINED', 'COMPLETED'].includes(
                      employment?.employment_status
                    ) ? (
                      confirmWithdrawAppId === app.id ? (
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="danger"
                            size="sm"
                            isLoading={withdrawingAppId === app.id}
                            disabled={Boolean(withdrawingAppId)}
                            onClick={() => handleWithdrawApplication(app.id)}
                          >
                            {withdrawingAppId === app.id
                              ? t('applications.withdrawingBtn', 'Withdrawing...')
                              : t('applications.withdrawConfirmBtn', 'Confirm Withdrawal')}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={Boolean(withdrawingAppId)}
                            onClick={() => setConfirmWithdrawAppId('')}
                          >
                            {t('applications.withdrawCancelBtn', 'Cancel')}
                          </Button>
                        </div>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setWithdrawError('');
                            setConfirmWithdrawAppId(app.id);
                          }}
                        >
                          {t('applications.withdrawBtn', 'Withdraw Application')}
                        </Button>
                      )
                    ) : null}
                    {job ? (
                      <Link to={`/jobs/${job.id}`}>
                        <Button variant="outline" size="sm" rightIcon={ExternalLink}>
                          View Job
                        </Button>
                      </Link>
                    ) : null}
                  </div>
                </div>

                {app.cover_message ? (
                  <div className="rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                    <span className="font-semibold text-slate-800">{t('appsUi.coverMessagePrefix', 'Cover message:')} </span>
                    {app.cover_message}
                  </div>
                ) : null}

                {app.resumes ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3.5 py-2 text-xs">
                    <span className="flex items-center gap-2 font-medium text-slate-700">
                      <FileText className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      Resume attached: {app.resumes.file_name}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleViewResume(app.resumes.storage_path)}
                      className="inline-flex items-center gap-1 font-semibold text-[#0A66C2] hover:underline cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Open Private Resume
                    </button>
                  </div>
                ) : null}

                {/* Interviews */}
                {interviews.length > 0 ? (
                  <div className="space-y-2 rounded-lg border border-slate-200 p-3.5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                      Scheduled Interviews ({interviews.length})
                    </p>
                    <ul className="divide-y divide-slate-100">
                      {interviews.map((iv) => (
                        <li key={iv.id} className="py-2 first:pt-0 last:pb-0 text-xs text-slate-700 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                              <Calendar className="h-3.5 w-3.5 text-[#0A66C2]" aria-hidden="true" />
                              {formatDateTimeInZone(iv.scheduled_at, language, iv.time_zone)}
                              {iv.time_zone ? ` (${iv.time_zone})` : ''}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <Badge variant="primary">
                                <Video className="h-3 w-3" aria-hidden="true" />
                                {formatEnumLabel(iv.interview_mode)}
                              </Badge>
                              <Badge variant="neutral">{formatEnumLabel(iv.status)}</Badge>
                            </div>
                          </div>
                          {iv.meeting_link ? (
                            <p>
                              Link:{' '}
                              <a
                                href={iv.meeting_link}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#0A66C2] underline"
                              >
                                {iv.meeting_link}
                              </a>
                            </p>
                          ) : null}
                          {iv.location ? <p>Location: {iv.location}</p> : null}
                          {iv.notes ? <p className="text-slate-600">Notes: {iv.notes}</p> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {/* Hiring Offer & Employment Lifecycle */}
                {employment ? (
                  <EmploymentLifecyclePanel
                    employment={employment}
                    roleView="WORKER"
                    onUpdated={loadApplications}
                  />
                ) : null}
              </Card>
            );
          })}
        </div>
      )}

      <BlockUserModal
        isOpen={Boolean(blockTarget)}
        onClose={() => setBlockTarget(null)}
        targetUserId={blockTarget?.id}
        targetLabel={blockTarget?.label || 'this recruiter'}
        onBlocked={async () => {
          await refreshBlockedUsers();
        }}
      />

      <ReportUserModal
        isOpen={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        targetUserId={reportTarget?.id}
        targetLabel={reportTarget?.label || 'this recruiter'}
      />
    </div>
  );
}
