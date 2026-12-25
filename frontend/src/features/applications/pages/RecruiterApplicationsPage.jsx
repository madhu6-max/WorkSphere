import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  Calendar,
  CheckCircle2,
  Eye,
  FileText,
  Flag,
  Info,
  MessageSquare,
  PlusCircle,
  Send,
  ShieldAlert,
  ShieldCheck,
  User,
  Users,
  Video,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ApplicationStatusBadge,
  EmploymentStatusBadge,
} from '../components/ApplicationStatusBadge';
import { EmploymentLifecyclePanel } from '../components/EmploymentLifecyclePanel';
import { InterviewScheduleModal } from '../../interviews/components/InterviewScheduleModal';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { Input } from '../../../shared/components/common/Input';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { Modal } from '../../../shared/components/common/Modal';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { Select } from '../../../shared/components/common/Select';
import { BlockUserModal } from '../../verification/components/BlockUserModal';
import { ReportUserModal } from '../../verification/components/ReportUserModal';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  APPLICATION_STATUSES,
  createHiringOffer,
  fetchApplicationApplicantProfile,
  fetchRecruiterApplications,
  updateApplicationStatus,
  updateInterview,
} from '../services/applicationService';
import { findOrCreateConversation } from '../../messaging/services/messagingService';
import { createSignedResumeUrl } from '../services/resumeService';
import {
  fetchBlockedUsers,
  unblockUser,
} from '../../verification/services/trustSafetyService';
import {
  formatDate,
  formatDateTimeInZone,
  formatEnumLabel,
  formatShortId,
} from '../../../shared/utils/formatters';
import { localizeInterest, localizeSkill } from '../../../shared/utils/referenceLocalization';

function normalizeEmploymentRecord(raw) {
  if (!raw) return null;
  return Array.isArray(raw) ? raw[0] || null : raw;
}

/**
 * Recruiter Applications (/recruiter/applications):
 *  - Filters by recruiter-owned job and application status
 *  - Applicant detail modal with cover message, private signed resume access,
 *    interview scheduling (public.interviews), and atomic hiring offer /
 *    employment lifecycle actions (migrations 006 & 007).
 */
export function RecruiterApplicationsPage() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const userId = user?.id;

  const [jobs, setJobs] = useState([]);
  const [applications, setApplications] = useState([]);
  const [jobFilter, setJobFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [resumeError, setResumeError] = useState('');

  const [selectedAppId, setSelectedAppId] = useState(null);
  const [interviewTarget, setInterviewTarget] = useState(null);
  const [recruiterNotesDraft, setRecruiterNotesDraft] = useState('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusActionError, setStatusActionError] = useState('');
  const [statusActionSuccess, setStatusActionSuccess] = useState('');
  const [interviewActionId, setInterviewActionId] = useState('');
  const [interviewActionError, setInterviewActionError] = useState('');
  const [expectedStartDate, setExpectedStartDate] = useState('');
  const [isSendingOffer, setIsSendingOffer] = useState(false);
  const [offerError, setOfferError] = useState('');
  const [offerSuccess, setOfferSuccess] = useState('');
  const [messagingAppId, setMessagingAppId] = useState(null);
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [blockTarget, setBlockTarget] = useState(null);
  const [applicantDetailState, setApplicantDetailState] = useState({
    loading: false,
    appId: null,
    data: null,
    error: '',
  });

  const handleLoadApplicantDetail = useCallback(async (applicationId) => {
    setApplicantDetailState({
      loading: true,
      appId: applicationId,
      data: null,
      error: '',
    });
    try {
      const detail = await fetchApplicationApplicantProfile(applicationId);
      setApplicantDetailState({
        loading: false,
        appId: applicationId,
        data: detail,
        error: '',
      });
    } catch (err) {
      setApplicantDetailState({
        loading: false,
        appId: applicationId,
        data: null,
        error: err?.message || '',
      });
    }
  }, []);
  const [reportTarget, setReportTarget] = useState(null);
  const [isUnblocking, setIsUnblocking] = useState(false);

  const loadData = useCallback(async () => {
    if (!userId) return;
    const result = await fetchRecruiterApplications(userId);
    setJobs(result.jobs);
    setApplications(result.applications);
  }, [userId]);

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
      fetchRecruiterApplications(userId),
      fetchBlockedUsers(userId).catch(() => []),
    ])
      .then(([result, blocks]) => {
        if (!active) return;
        setJobs(result.jobs);
        setApplications(result.applications);
        setBlockedUsers(blocks);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Unable to load candidate applications.');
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

  const handleUnblockApplicant = async (workerId) => {
    if (!workerId || isUnblocking) return;
    setIsUnblocking(true);
    setResumeError('');
    try {
      await unblockUser(workerId);
      await refreshBlockedUsers();
    } catch (err) {
      setResumeError(err?.message || 'Unable to unblock applicant.');
    } finally {
      setIsUnblocking(false);
    }
  };

  const filteredApplications = useMemo(() => {
    return applications.filter((app) => {
      if (jobFilter !== 'ALL' && app.job_id !== jobFilter) return false;
      if (statusFilter !== 'ALL' && app.status !== statusFilter) return false;
      return true;
    });
  }, [applications, jobFilter, statusFilter]);

  const selectedApp = useMemo(
    () => applications.find((a) => a.id === selectedAppId) || null,
    [applications, selectedAppId]
  );

  const handleViewResume = async (app) => {
    if (!app?.resumes?.storage_path) return;
    setResumeError('');
    try {
      const signedUrl = await createSignedResumeUrl(app.resumes.storage_path, 60);
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setResumeError(
        err?.message || 'Unable to access resume. Verify the application is not WITHDRAWN.'
      );
    }
  };

  const handleMessageApplicant = async (app) => {
    if (!userId || !app?.worker_id || !app?.job_id) return;
    setResumeError('');
    setMessagingAppId(app.id);
    try {
      const conv = await findOrCreateConversation({
        jobId: app.job_id,
        workerId: app.worker_id,
        recruiterId: userId,
      });
      navigate(`/messages?conversationId=${conv.id}`);
    } catch (err) {
      setResumeError(err?.message || 'Unable to start conversation.');
    } finally {
      setMessagingAppId(null);
    }
  };

  const handleMakeOffer = async (event) => {
    event.preventDefault();
    if (!selectedApp) return;
    setOfferError('');
    setOfferSuccess('');
    setIsSendingOffer(true);
    try {
      await createHiringOffer(selectedApp.id, expectedStartDate || null);
      await loadData();
      setExpectedStartDate('');
      setOfferSuccess('Hiring offer created and sent to worker.');
    } catch (err) {
      setOfferError(err?.message || 'Unable to create hiring offer.');
    } finally {
      setIsSendingOffer(false);
    }
  };

  const handleStatusTransition = async (targetStatus) => {
    if (!selectedApp) return;
    setStatusActionError('');
    setStatusActionSuccess('');
    setIsUpdatingStatus(true);
    try {
      await updateApplicationStatus({
        applicationId: selectedApp.id,
        status: targetStatus,
        recruiterNotes: recruiterNotesDraft,
      });
      await loadData();
      setStatusActionSuccess(
        `Application updated to ${formatEnumLabel(targetStatus, t)}.`
      );
    } catch (err) {
      setStatusActionError(
        err?.message || 'Unable to update application status.'
      );
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleInterviewStatusChange = async (interviewId, nextStatus) => {
    setInterviewActionError('');
    setInterviewActionId(interviewId);
    try {
      await updateInterview({
        interviewId,
        status: nextStatus,
      });
      await loadData();
    } catch (err) {
      setInterviewActionError(
        err?.message || 'Unable to update interview record.'
      );
    } finally {
      setInterviewActionId('');
    }
  };

  if (isLoading) {
    return <LoadingState fullHeight label={t('applications.loadingRecruiter', 'Loading applications for your jobs...')} />;
  }

  const selectedEmployment = selectedApp
    ? normalizeEmploymentRecord(selectedApp.employment_records)
    : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('applications.recruiterTitle', 'Manage Applications')}
        description={t(
          'applications.recruiterSubtitle',
          'Review applicants, private resumes, interviews, and hiring offers.'
        )}
        actions={
          <Link to="/recruiter/jobs">
            <Button variant="outline" size="sm" leftIcon={Briefcase}>
              {t('nav.manageJobs', 'Manage Jobs')}
            </Button>
          </Link>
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

      {/* Filters */}
      <Card padding="sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            name="jobFilter"
            label={t('applications.jobFilter', 'Filter by Job')}
            value={jobFilter}
            options={[
              { value: 'ALL', label: `${t('applications.allJobs', 'All jobs')} (${applications.length})` },
              ...jobs.map((j) => ({ value: j.id, label: j.title })),
            ]}
            onChange={(e) => setJobFilter(e.target.value)}
          />

          <Select
            name="statusFilter"
            label={t('applications.statusFilter', 'Filter by Application Status')}
            value={statusFilter}
            options={[
              { value: 'ALL', label: t('applications.allStatuses', 'All statuses') },
              ...APPLICATION_STATUSES.map((s) => ({
                value: s,
                label: formatEnumLabel(s, t),
              })),
            ]}
            onChange={(e) => setStatusFilter(e.target.value)}
          />
        </div>
      </Card>

      {/* Workflow & Privacy Notice */}
      <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0A66C2]" aria-hidden="true" />
        <p>
          {t(
            'applications.recruiterActionHint',
            'Advance applicants through Shortlisted, Interview, or Rejected, save private recruiter notes, reschedule or cancel interviews, and issue hiring offers.'
          )}
        </p>
      </div>

      {filteredApplications.length === 0 ? (
        <EmptyState
          icon={Users}
          title={
            jobs.length === 0
              ? t('dashboard.noJobsCreated', 'No jobs posted yet')
              : t('applications.emptyRecruiterTitle', 'No applications received yet')
          }
          description={
            jobs.length === 0
              ? t('dashboard.noJobsCreatedDesc', 'Post a job listing to begin receiving worker applications.')
              : t('applications.emptyRecruiterDesc', 'Adjust the job or status filters above to see other applicants.')
          }
          action={
            jobs.length === 0 ? (
              <Link to="/recruiter/jobs/create">
                <Button variant="primary" size="sm" leftIcon={PlusCircle}>
                  {t('nav.postJob', 'Post a Job')}
                </Button>
              </Link>
            ) : null
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredApplications.map((app) => {
            const employment = normalizeEmploymentRecord(app.employment_records);
            const interviews = app.interviews || [];
            const canViewResume = Boolean(
              app.resumes?.storage_path && app.status !== 'WITHDRAWN'
            );

            return (
              <Card key={app.id} padding="md">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <ApplicationStatusBadge status={app.status} />
                      {employment ? (
                        <EmploymentStatusBadge status={employment.employment_status} />
                      ) : null}
                      <Badge variant="neutral">
                        <User className="h-3 w-3" aria-hidden="true" />
                        {app.applicant_profile?.full_name ||
                          `${t('applications.applicantPrefix', 'Applicant')} #${formatShortId(app.worker_id)}`}
                      </Badge>
                      {app.applicant_profile?.experience_years != null ? (
                        <Badge variant="neutral">
                          {app.applicant_profile.experience_years} {t('applications.yrsExp', 'yrs exp')}
                        </Badge>
                      ) : null}
                      {app.applicant_profile?.availability_status ? (
                        <Badge variant="neutral">
                          {formatEnumLabel(app.applicant_profile.availability_status, t)}
                        </Badge>
                      ) : null}
                    </div>

                    <h2 className="text-base font-semibold text-[#0F2942]">
                      {app.jobs?.title || 'Job Listing'}
                    </h2>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>Applied: {formatDate(app.applied_at)}</span>
                      <span>Interviews: {interviews.length}</span>
                      {app.resumes ? (
                        <span className="inline-flex items-center gap-1 text-slate-700">
                          <FileText className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          {app.resumes.file_name}
                        </span>
                      ) : (
                        <span>{t('appsUi.noResumeAttached', 'No resume attached')}</span>
                      )}
                    </div>

                    {Array.isArray(app.applicant_profile?.skills) &&
                    app.applicant_profile.skills.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {app.applicant_profile.skills.slice(0, 4).map((skill) => {
                          const loc = localizeSkill(skill, language);
                          return (
                            <span
                              key={skill.skill_id || skill.name}
                              className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                            >
                              {loc.name || skill.name}
                            </span>
                          );
                        })}
                      </div>
                    ) : null}

                    {app.cover_message ? (
                      <p className="line-clamp-2 text-xs leading-relaxed text-slate-600">
                        {app.cover_message}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {canViewResume ? (
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={Eye}
                        onClick={() => handleViewResume(app)}
                      >
                        Resume
                      </Button>
                    ) : null}
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={MessageSquare}
                      disabled={messagingAppId === app.id || blockedIdSet.has(app.worker_id)}
                      onClick={() => handleMessageApplicant(app)}
                    >
                      {blockedIdSet.has(app.worker_id)
                        ? 'Blocked'
                        : messagingAppId === app.id
                        ? 'Opening...'
                        : 'Message'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={Calendar}
                      disabled={['WITHDRAWN', 'REJECTED', 'COMPLETED'].includes(app.status)}
                      onClick={() =>
                        setInterviewTarget({ app, interview: null })
                      }
                    >
                      Schedule Interview
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setOfferError('');
                        setOfferSuccess('');
                        setStatusActionError('');
                        setStatusActionSuccess('');
                        setInterviewActionError('');
                        setRecruiterNotesDraft(app.recruiter_notes || '');
                        setSelectedAppId(app.id);
                        handleLoadApplicantDetail(app.id);
                      }}
                    >
                      {t('applications.applicantDetailsBtn', 'Applicant Details')}
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Applicant Detail & Hiring Modal */}
      <Modal
        isOpen={Boolean(selectedApp)}
        onClose={() => {
          if (!isSendingOffer) setSelectedAppId(null);
        }}
        title={
          selectedApp
            ? `Applicant #${formatShortId(selectedApp.worker_id)} — ${selectedApp.jobs?.title || ''}`
            : 'Applicant Details'
        }
        description={
          selectedApp ? `Applied on ${formatDate(selectedApp.applied_at)}` : undefined
        }
        maxWidth="max-w-2xl"
      >
        {selectedApp ? (
          <div className="max-h-[75vh] space-y-5 overflow-y-auto pr-1 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <ApplicationStatusBadge status={selectedApp.status} />
                {selectedEmployment ? (
                  <EmploymentStatusBadge status={selectedEmployment.employment_status} />
                ) : null}
                {blockedIdSet.has(selectedApp.worker_id) ? (
                  <Badge variant="danger">{t('residualUi.blockedBadge', 'Blocked')}</Badge>
                ) : null}
                <span className="text-xs text-slate-500">
                  Worker ID: <code>{selectedApp.worker_id}</code>
                </span>
              </div>
              {selectedApp.worker_id && selectedApp.worker_id !== userId ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {blockedIdSet.has(selectedApp.worker_id) ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      leftIcon={ShieldCheck}
                      disabled={isUnblocking}
                      onClick={() => handleUnblockApplicant(selectedApp.worker_id)}
                    >
                      {isUnblocking ? 'Unblocking...' : 'Unblock User'}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      leftIcon={ShieldAlert}
                      className="text-red-700 hover:bg-red-50 hover:text-red-800"
                      onClick={() =>
                        setBlockTarget({
                          id: selectedApp.worker_id,
                          label: `Applicant #${formatShortId(selectedApp.worker_id)}`,
                        })
                      }
                    >
                      Block Applicant
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    leftIcon={Flag}
                    onClick={() =>
                      setReportTarget({
                        id: selectedApp.worker_id,
                        label: `Applicant #${formatShortId(selectedApp.worker_id)}`,
                      })
                    }
                  >
                    {t('trust.reportUserBtn', 'Report')}
                  </Button>
                </div>
              ) : null}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('applications.applicantEvaluationTitle', 'Applicant Evaluation Profile')}
                </h3>
                {applicantDetailState.data?.availability_status &&
                applicantDetailState.appId === selectedApp.id ? (
                  <Badge variant="neutral">
                    {formatEnumLabel(applicantDetailState.data.availability_status, t)}
                  </Badge>
                ) : null}
              </div>

              {applicantDetailState.loading && applicantDetailState.appId === selectedApp.id ? (
                <p className="mt-2 text-slate-500">
                  {t('applications.loadingApplicantProfile', 'Loading applicant evaluation summary...')}
                </p>
              ) : applicantDetailState.data && applicantDetailState.appId === selectedApp.id ? (
                <div className="mt-2.5 space-y-2.5">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <p>
                      <span className="font-semibold text-slate-900">
                        {t('applications.applicantNameLabel', 'Applicant')}:
                      </span>{' '}
                      {applicantDetailState.data.full_name ||
                        `${t('applications.applicantPrefix', 'Applicant')} #${formatShortId(selectedApp.worker_id)}`}
                    </p>
                    {applicantDetailState.data.experience_years != null ? (
                      <p>
                        <span className="font-semibold text-slate-900">
                          {t('applications.experienceLabel', 'Experience')}:
                        </span>{' '}
                        {applicantDetailState.data.experience_years}{' '}
                        {t('applications.yrsExp', 'yrs exp')}
                      </p>
                    ) : null}
                    {applicantDetailState.data.preferred_city || applicantDetailState.data.preferred_country ? (
                      <p>
                        <span className="font-semibold text-slate-900">
                          {t('applications.preferredLocationLabel', 'Preferred location')}:
                        </span>{' '}
                        {[
                          applicantDetailState.data.preferred_city,
                          applicantDetailState.data.preferred_country,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                    ) : null}
                    {applicantDetailState.data.willing_to_relocate != null ? (
                      <p>
                        <span className="font-semibold text-slate-900">
                          {t('applications.relocationLabel', 'Relocation')}:
                        </span>{' '}
                        {applicantDetailState.data.willing_to_relocate
                          ? t('common.yes', 'Yes')
                          : t('common.no', 'No')}
                      </p>
                    ) : null}
                  </div>

                  {applicantDetailState.data.profile_visibility === false ? (
                    <p className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-600">
                      {t(
                        'applications.applicantVisibilityHidden',
                        'Applicant enabled limited profile visibility. Private contact details, location, and bio remain hidden; job-relevant skills and availability are shown.'
                      )}
                    </p>
                  ) : applicantDetailState.data.bio ? (
                    <p className="whitespace-pre-line rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-700">
                      {applicantDetailState.data.bio}
                    </p>
                  ) : null}

                  {Array.isArray(applicantDetailState.data.preferred_days) &&
                  applicantDetailState.data.preferred_days.length > 0 ? (
                    <p className="text-slate-600">
                      <span className="font-semibold text-slate-900">
                        {t('applications.preferredDaysLabel', 'Preferred days')}:
                      </span>{' '}
                      {applicantDetailState.data.preferred_days
                        .map((d) => formatEnumLabel(d, t))
                        .join(', ')}
                      {applicantDetailState.data.preferred_hours
                        ? ` (${applicantDetailState.data.preferred_hours})`
                        : ''}
                    </p>
                  ) : null}

                  {Array.isArray(applicantDetailState.data.skills) &&
                  applicantDetailState.data.skills.length > 0 ? (
                    <div>
                      <p className="mb-1 font-semibold text-slate-900">
                        {t('applications.applicantSkillsLabel', 'Skills')}:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {applicantDetailState.data.skills.map((skill) => {
                          const loc = localizeSkill(skill, language);
                          return (
                            <Badge key={skill.skill_id || skill.name} variant="neutral">
                              {loc.name || skill.name}
                              {skill.skill_level
                                ? ` · ${formatEnumLabel(skill.skill_level, t)}`
                                : ''}
                            </Badge>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  {Array.isArray(applicantDetailState.data.interests) &&
                  applicantDetailState.data.interests.length > 0 ? (
                    <div>
                      <p className="mb-1 font-semibold text-slate-900">
                        {t('applications.applicantInterestsLabel', 'Interests')}:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {applicantDetailState.data.interests.map((interest) => {
                          const loc = localizeInterest(interest, language);
                          return (
                            <Badge key={interest.interest_id || interest.name} variant="neutral">
                              {loc.name || interest.name}
                            </Badge>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  <p className="text-[11px] text-slate-500">
                    {t(
                      'applications.privateContactProtected',
                      'Direct phone and email remain private under platform privacy rules.'
                    )}
                  </p>
                </div>
              ) : (
                <p className="mt-2 text-slate-600">
                  {applicantDetailState.error ||
                    t(
                      'applications.applicantDetailsRlsNotice',
                      'Detailed applicant evaluation requires database Migration 021 (get_application_applicant_profile). Direct contact fields remain protected.'
                    )}
                </p>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Cover Message
              </h3>
              <p className="mt-1.5 whitespace-pre-line rounded-lg border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-700">
                {selectedApp.cover_message || 'No cover message provided.'}
              </p>
            </div>

            {/* Resume */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Resume Attachment
              </h3>
              {selectedApp.resumes ? (
                <div className="mt-1.5 flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs">
                  <span className="truncate font-medium text-slate-800">
                    {selectedApp.resumes.file_name}
                  </span>
                  {selectedApp.status !== 'WITHDRAWN' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={Eye}
                      onClick={() => handleViewResume(selectedApp)}
                    >
                      Open Signed URL
                    </Button>
                  ) : (
                    <Badge variant="neutral">{t('residualUi.accessBlockedWithdrawn', 'Access blocked (Withdrawn)')}</Badge>
                  )}
                </div>
              ) : (
                <p className="mt-1 text-xs text-slate-500">
                  No resume attached to this application.
                </p>
              )}
            </div>

            {/* Recruiter Review Status & Notes */}
            <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('applications.recruiterNotesLabel', 'Recruiter Notes')}
                </h3>
                <ApplicationStatusBadge status={selectedApp.status} />
              </div>

              {statusActionError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
                  <p>{statusActionError}</p>
                </div>
              ) : null}

              {statusActionSuccess ? (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-900"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  <p>{statusActionSuccess}</p>
                </div>
              ) : null}

              {['APPLIED', 'SHORTLISTED', 'INTERVIEW'].includes(selectedApp.status) ? (
                <>
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={recruiterNotesDraft}
                    onChange={(e) => setRecruiterNotesDraft(e.target.value)}
                    placeholder={t(
                      'applications.recruiterNotesPlaceholder',
                      'Add private review notes (optional, up to 2,000 characters)'
                    )}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
                  />
                  <div className="flex flex-wrap gap-2">
                    {selectedApp.status === 'APPLIED' ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={isUpdatingStatus}
                        onClick={() => handleStatusTransition('SHORTLISTED')}
                      >
                        {t('applications.shortlistBtn', 'Shortlist')}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isUpdatingStatus}
                        onClick={() => handleStatusTransition(selectedApp.status)}
                      >
                        {t('applications.saveNotesBtn', 'Save Notes')}
                      </Button>
                    )}

                    {['APPLIED', 'SHORTLISTED'].includes(selectedApp.status) ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isUpdatingStatus}
                        onClick={() => handleStatusTransition('INTERVIEW')}
                      >
                        {t('applications.moveToInterviewBtn', 'Move to Interview')}
                      </Button>
                    ) : null}

                    {!['CONFIRMED', 'JOINED', 'COMPLETED'].includes(
                      selectedEmployment?.employment_status
                    ) ? (
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        disabled={isUpdatingStatus}
                        onClick={() => handleStatusTransition('REJECTED')}
                      >
                        {t('applications.rejectBtn', 'Reject')}
                      </Button>
                    ) : null}
                  </div>
                </>
              ) : selectedApp.recruiter_notes ? (
                <p className="text-xs text-slate-700">{selectedApp.recruiter_notes}</p>
              ) : (
                <p className="text-xs text-slate-500">
                  No recruiter notes recorded for this status.
                </p>
              )}
            </div>

            {/* Interviews */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Interviews ({(selectedApp.interviews || []).length})
                </h3>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={Calendar}
                  disabled={['WITHDRAWN', 'REJECTED', 'COMPLETED'].includes(selectedApp.status)}
                  onClick={() =>
                    setInterviewTarget({ app: selectedApp, interview: null })
                  }
                >
                  Schedule Interview
                </Button>
              </div>

              {interviewActionError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
                  <p>{interviewActionError}</p>
                </div>
              ) : null}

              {(selectedApp.interviews || []).length === 0 ? (
                <p className="text-xs text-slate-500">{t('appsUi.noInterviewsYet', 'No interviews scheduled yet.')}</p>
              ) : (
                <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                  {selectedApp.interviews.map((iv) => {
                    const isMutable = ['SCHEDULED', 'RESCHEDULED'].includes(iv.status);
                    const isIvBusy = interviewActionId === iv.id;
                    return (
                      <li key={iv.id} className="space-y-2 p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            {formatDateTimeInZone(iv.scheduled_at, language, iv.time_zone)}
                            {iv.time_zone ? ` (${iv.time_zone})` : ''}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="primary">
                              <Video className="h-3 w-3" aria-hidden="true" />
                              {formatEnumLabel(iv.interview_mode)}
                            </Badge>
                            <Badge variant="neutral">{formatEnumLabel(iv.status, t)}</Badge>
                          </div>
                        </div>
                        {iv.meeting_link ? (
                          <p className="text-slate-600">Link: {iv.meeting_link}</p>
                        ) : null}
                        {iv.location ? <p className="text-slate-600">Location: {iv.location}</p> : null}
                        {iv.notes ? <p className="text-slate-600">Notes: {iv.notes}</p> : null}
                        {isMutable &&
                        !['WITHDRAWN', 'REJECTED', 'COMPLETED'].includes(selectedApp.status) ? (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={Boolean(interviewActionId)}
                              onClick={() =>
                                setInterviewTarget({ app: selectedApp, interview: iv })
                              }
                            >
                              {t('applications.rescheduleBtn', 'Reschedule')}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              isLoading={isIvBusy}
                              disabled={Boolean(interviewActionId)}
                              onClick={() =>
                                handleInterviewStatusChange(iv.id, 'COMPLETED')
                              }
                            >
                              {t('applications.markCompletedBtn', 'Mark Completed')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-red-700 hover:bg-red-50 hover:text-red-800"
                              disabled={Boolean(interviewActionId)}
                              onClick={() =>
                                handleInterviewStatusChange(iv.id, 'CANCELLED')
                              }
                            >
                              {t('applications.cancelInterviewBtn', 'Cancel Interview')}
                            </Button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Hiring Offer & Employment Lifecycle */}
            <div className="space-y-2 border-t border-slate-200 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Hiring Offer &amp; Employment Lifecycle
              </h3>

              {offerError ? (
                <div role="alert" className="flex items-start gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
                  <p>{offerError}</p>
                </div>
              ) : null}

              {offerSuccess ? (
                <div role="status" className="flex items-start gap-2 rounded border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-900">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  <p>{offerSuccess}</p>
                </div>
              ) : null}

              {selectedEmployment ? (
                <EmploymentLifecyclePanel
                  employment={selectedEmployment}
                  roleView="RECRUITER"
                  onUpdated={loadData}
                />
              ) : ['SHORTLISTED', 'INTERVIEW'].includes(selectedApp.status) ? (
                <form
                  onSubmit={handleMakeOffer}
                  className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5"
                >
                  <p className="text-xs text-slate-600">
                    This application is eligible for an atomic hiring offer via{' '}
                    <code>create_hiring_offer</code>.
                  </p>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <Input
                      name="expectedStartDate"
                      type="date"
                      label={t('appsUi.expectedStartDate', 'Expected start date (optional)')}
                      containerClassName="flex-1"
                      value={expectedStartDate}
                      onChange={(e) => setExpectedStartDate(e.target.value)}
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      leftIcon={Send}
                      disabled={isSendingOffer}
                    >
                      {isSendingOffer ? 'Sending Offer...' : 'Send Hiring Offer'}
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <code>create_hiring_offer</code> requires application status{' '}
                  <code>SHORTLISTED</code> or <code>INTERVIEW</code> (current status:{' '}
                  <code>{selectedApp.status}</code>). Use the status controls above to{' '}
                  <code>SHORTLISTED</code> or <code>INTERVIEW</code> first when applicable.
                </p>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Schedule / Reschedule Interview Modal */}
      <InterviewScheduleModal
        key={interviewTarget?.interview?.id || interviewTarget?.app?.id || 'closed'}
        isOpen={Boolean(interviewTarget?.app)}
        onClose={() => setInterviewTarget(null)}
        applicationId={interviewTarget?.app?.id}
        jobTitle={interviewTarget?.app?.jobs?.title}
        existingInterview={interviewTarget?.interview || null}
        onScheduled={loadData}
      />

      {/* Block Applicant Modal */}
      <BlockUserModal
        isOpen={Boolean(blockTarget)}
        onClose={() => setBlockTarget(null)}
        targetUserId={blockTarget?.id}
        targetLabel={blockTarget?.label || 'this applicant'}
        onBlocked={async () => {
          await refreshBlockedUsers();
        }}
      />

      <ReportUserModal
        isOpen={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        targetUserId={reportTarget?.id}
        targetLabel={reportTarget?.label || 'this applicant'}
      />
    </div>
  );
}
