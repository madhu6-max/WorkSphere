import { RecruitmentContactAssistant } from '../../recruitment-contact/components/RecruitmentContactAssistant';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Flag,
  GitCompare,
  MapPin,
  MessageSquare,
  Phone,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  Zap,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApplicationAssistantPanel } from '../../ai-agent/components/ApplicationAssistantPanel';
import { ApplicationStatusBadge } from '../../applications/components/ApplicationStatusBadge';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card, CardHeader } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { Modal } from '../../../shared/components/common/Modal';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { JobLocationMapPreview } from '../components/JobLocationMapPreview';
import { JobTranslationPanel } from '../components/JobTranslationPanel';
import { ReportJobModal } from '../../verification/components/ReportJobModal';
import { RequestReviewPanel } from '../../verification/components/RequestReviewPanel';
import { useAuth } from '../../auth/hooks/useAuth';
import { useDisclosure } from '../../../shared/hooks/useDisclosure';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  fetchMyJobApplication,
  submitJobApplication,
} from '../../applications/services/applicationService';
import {
  fetchJobCatalogues,
  fetchJobDetail,
  saveJob,
  unsaveJob,
} from '../services/jobService';
import { fetchWorkerMatchingContext } from '../services/matchingService';
import { fetchJobTranslations } from '../services/jobTranslationService';
import { getLanguageDirection } from '../../profile-settings/services/languageService';
import {
  addJobToComparison,
  fetchComparisonJobIds,
  removeJobFromComparison,
} from '../services/comparisonService';
import { findOrCreateConversation } from '../../messaging/services/messagingService';
import {
  createSignedResumeUrl,
  fetchMyResumes,
  uploadMyResume,
} from '../../applications/services/resumeService';
import {
  fetchMyJobReport,
  fetchMyModerationContext,
} from '../../verification/services/trustSafetyService';
import { cn } from '../../../shared/utils/cn';
import {
  formatDate,
  formatEnumLabel,
  formatJobLocation,
  formatSalaryRange,
} from '../../../shared/utils/formatters';
import { computeJobMatch } from '../utils/jobMatching';
import {
  localizeJobCategory,
  localizeSkill,
} from '../../../shared/utils/referenceLocalization';
import { sortSchedulesMonFirst } from '../utils/scheduleUtils';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Job Details (/jobs/:id) with real Apply Now workflow, resume enforcement,
 * duplicate prevention, and private Storage signed-URL previews.
 */
export function JobDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, profile, hasWorkerRole } = useAuth();
  const { t, language } = useLanguage();
  const applyModal = useDisclosure(false);
  const reportModal = useDisclosure(false);
  const reviewModal = useDisclosure(false);
  const [moderationContext, setModerationContext] = useState({
    accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
    moderatedJobsById: {},
    appeals: [],
  });
  const [isStartingChat, setIsStartingChat] = useState(false);
  const [showContactAgent,setShowContactAgent]=useState(false);
  const [existingReport, setExistingReport] = useState(null);
  const [jobTranslations, setJobTranslations] = useState([]);
  const [selectedTranslationLang, setSelectedTranslationLang] = useState('ORIGINAL');
  const [matchContext, setMatchContext] = useState(null);

  const [state, setState] = useState({
    isLoading: true,
    error: '',
    job: null,
    schedules: [],
    isSaved: false,
    recruiterInfo: null,
    existingApplication: null,
    isExpired: false,
  });
  const [currencies, setCurrencies] = useState([]);
  const [myResumes, setMyResumes] = useState([]);
  const [isTogglingSave, setIsTogglingSave] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [isCompared, setIsCompared] = useState(false);
  const [comparisonIds, setComparisonIds] = useState([]);
  const [isTogglingCompare, setIsTogglingCompare] = useState(false);

  // Apply modal form state
  const [selectedResumeId, setSelectedResumeId] = useState('');
  const [coverMessage, setCoverMessage] = useState('');
  const [isUploadingResume, setIsUploadingResume] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [isSubmittingApp, setIsSubmittingApp] = useState(false);
  const [applyError, setApplyError] = useState('');
  const [applySuccess, setApplySuccess] = useState('');
  const [showApplyAssistant, setShowApplyAssistant] = useState(false);

  useEffect(() => {
    let active = true;

    Promise.all([
      fetchJobDetail(id, user?.id),
      fetchJobCatalogues(),
      user?.id ? fetchMyJobApplication(id, user.id) : Promise.resolve(null),
      user?.id ? fetchMyResumes(user.id) : Promise.resolve([]),
      user?.id ? fetchComparisonJobIds(user.id) : Promise.resolve([]),
      user?.id ? fetchMyJobReport(id, user.id).catch(() => null) : Promise.resolve(null),
      fetchJobTranslations(id).catch(() => []),
      user?.id ? fetchWorkerMatchingContext(user.id).catch(() => null) : Promise.resolve(null),
      user?.id
        ? fetchMyModerationContext(user.id).catch(() => ({
            accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
            moderatedJobsById: {},
            appeals: [],
          }))
        : Promise.resolve({
            accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
            moderatedJobsById: {},
            appeals: [],
          }),
    ])
      .then(([detail, catalogues, existingApp, resumes, compareIds, myReport, translations, mCtx, modCtx]) => {
        if (!active) return;
        setCurrencies(catalogues.currencies || []);
        setMyResumes(resumes || []);
        const nextCompareIds = compareIds || [];
        setComparisonIds(nextCompareIds);
        setIsCompared(nextCompareIds.includes(id));
        setExistingReport(myReport || null);
        setJobTranslations(translations || []);
        setMatchContext(mCtx || null);
        setModerationContext(modCtx);
        if (resumes?.length > 0 && detail?.job?.resume_requirement === 'MANDATORY') {
          setSelectedResumeId(resumes[0].id);
        }

        if (!detail) {
          setState({
            isLoading: false,
            error: '',
            job: null,
            schedules: [],
            isSaved: false,
            recruiterInfo: null,
            existingApplication: null,
            isExpired: false,
          });
          return;
        }
        setState({
          isLoading: false,
          error: '',
          job: detail.job,
          schedules: detail.schedules,
          isSaved: detail.isSaved,
          recruiterInfo: detail.recruiterInfo,
          existingApplication: existingApp,
          isExpired: Boolean(
            detail.job?.expires_at && new Date(detail.job.expires_at) <= new Date()
          ),
        });
      })
      .catch((error) => {
        if (!active) return;
        setState((prev) => ({
          ...prev,
          isLoading: false,
          error: error?.message || 'Unable to load job details.',
        }));
      });

    return () => {
      active = false;
    };
  }, [id, user?.id]);

  const jobCurrencyCode = state.job?.currency_code;

  const currencySymbol = useMemo(() => {
    if (!jobCurrencyCode) return '';
    return currencies.find((c) => c.currency_code === jobCurrencyCode)?.symbol || '';
  }, [currencies, jobCurrencyCode]);

  const availMatch = useMemo(() => {
    if (!state.job || !matchContext) return null;
    const jobWithSched = { ...state.job, job_schedules: state.schedules || [] };
    return computeJobMatch(jobWithSched, matchContext)?.factors?.A || null;
  }, [state.job, state.schedules, matchContext]);

  const sortedSchedules = useMemo(
    () => sortSchedulesMonFirst(state.schedules || []),
    [state.schedules]
  );

  const handleToggleSave = async () => {
    if (!user?.id || !state.job) return;
    setSaveError('');
    setIsTogglingSave(true);
    try {
      if (state.isSaved) {
        await unsaveJob(user.id, state.job.id);
        setState((prev) => ({ ...prev, isSaved: false }));
      } else {
        await saveJob(user.id, state.job.id);
        setState((prev) => ({ ...prev, isSaved: true }));
      }
    } catch (error) {
      setSaveError(error?.message || 'Unable to update saved job.');
    } finally {
      setIsTogglingSave(false);
    }
  };

  const handleToggleCompare = async () => {
    if (!user?.id || !state.job) return;
    setSaveError('');
    setIsTogglingCompare(true);
    try {
      if (isCompared) {
        await removeJobFromComparison(state.job.id, user.id);
        setIsCompared(false);
        setComparisonIds((prev) => prev.filter((cid) => cid !== state.job.id));
      } else {
        await addJobToComparison(state.job.id, user.id);
        setIsCompared(true);
        setComparisonIds((prev) =>
          prev.includes(state.job.id) ? prev : [...prev, state.job.id]
        );
      }
    } catch (error) {
      setSaveError(error?.message || 'Unable to update comparison list.');
    } finally {
      setIsTogglingCompare(false);
    }
  };

  const handleResumeUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploadError('');
    setIsUploadingResume(true);
    try {
      const uploaded = await uploadMyResume(file);
      setMyResumes((prev) => [uploaded, ...prev]);
      setSelectedResumeId(uploaded.id);
    } catch (err) {
      setUploadError(err?.message || 'Unable to upload resume.');
    } finally {
      setIsUploadingResume(false);
    }
  };

  const handlePreviewResume = async (storagePath) => {
    try {
      const signedUrl = await createSignedResumeUrl(storagePath, 60);
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setUploadError(err?.message || 'Unable to open resume preview.');
    }
  };

  const handleApplySubmit = async (event) => {
    event.preventDefault();
    setApplyError('');
    setApplySuccess('');

    if (state.job?.resume_requirement === 'MANDATORY' && !selectedResumeId) {
      setApplyError('This job requires a resume. Select or upload a resume before submitting.');
      return;
    }

    setIsSubmittingApp(true);
    try {
      const created = await submitJobApplication({
        job: state.job,
        resumeId: selectedResumeId || null,
        coverMessage,
        workerId: user?.id,
        workerProfileSummary: {
          full_name: profile?.full_name || user?.user_metadata?.full_name || user?.email || 'Applicant',
        },
      });
      setState((prev) => ({ ...prev, existingApplication: created }));
      setApplySuccess('Application submitted successfully.');
      setCoverMessage('');
      applyModal.close();
    } catch (err) {
      setApplyError(err?.message || 'Unable to submit application.');
    } finally {
      setIsSubmittingApp(false);
    }
  };

  const handleMessageRecruiter = async () => {
    if (!user?.id || !state.job?.recruiter_id) return;
    setSaveError('');
    setIsStartingChat(true);
    try {
      const conv = await findOrCreateConversation({
        jobId: state.job.id,
        workerId: user.id,
        recruiterId: state.job.recruiter_id,
      });
      navigate(`/messages?conversationId=${conv.id}`);
    } catch (err) {
      setSaveError(err?.message || 'Unable to start conversation with recruiter.');
    } finally {
      setIsStartingChat(false);
    }
  };

  if (state.isLoading) {
    return <LoadingState fullHeight label={t('jobDetail.loadingJob', 'Loading job listing...')} />;
  }

  if (state.error) {
    return (
      <div className="space-y-4">
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{state.error}</p>
        </div>
        <Link to="/jobs">
          <Button variant="outline" size="sm" leftIcon={ArrowLeft}>
            {t('jobDetail.allJobs', 'All Jobs')}
          </Button>
        </Link>
      </div>
    );
  }

  if (!state.job) {
    return (
      <EmptyState
        title={t('jobDetail.notFoundTitle', 'Job not found or not accessible')}
        description={t(
          'jobDetail.notFoundDesc',
          'This listing may have been closed, paused, or removed, or you may not have permission to view it.'
        )}
        action={
          <Link to="/jobs">
            <Button variant="primary" size="sm" leftIcon={ArrowLeft}>
              {t('jobDetail.backToJobSearch', 'Back to Job Search')}
            </Button>
          </Link>
        }
      />
    );
  }

  const { job, schedules, isSaved, recruiterInfo, existingApplication, isExpired } = state;
  const categoryLabel =
    (job.job_categories ? localizeJobCategory(job.job_categories, language).name : '') ||
    job.custom_category;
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

  const openVacancies = Math.max(0, (job.vacancies || 1) - (job.filled_vacancies || 0));
  const skills = job.job_skills || [];
  const isOwner = Boolean(user?.id && user.id === job.recruiter_id);
  const jobModRecord = isOwner ? moderationContext.moderatedJobsById?.[job.id] || null : null;
  const jobAppeals = isOwner ? (moderationContext.appeals || []).filter((a) => a.job_id === job.id) : [];
  const isOwnerModeratedJob = Boolean(isOwner && (jobModRecord || jobAppeals.length > 0));
  const activeTranslation =
    selectedTranslationLang !== 'ORIGINAL'
      ? jobTranslations.find((tr) => tr.language_tag === selectedTranslationLang) || null
      : null;
  const displayedTitle = activeTranslation?.translated_title || job.title;
  const displayedDescription =
    activeTranslation?.translated_description || job.description;
  const displayedRequirements =
    activeTranslation?.translated_requirements ?? job.requirements;
  const displayedTextDir = activeTranslation
    ? getLanguageDirection(activeTranslation.language_tag)
    : undefined;

  const canApply =
    !isOwner &&
    hasWorkerRole &&
    !existingApplication &&
    job.status === 'PUBLISHED' &&
    openVacancies > 0 &&
    !isExpired;

  return (
    <div className="space-y-6">
      <PageHeader
        title={displayedTitle}
        description={[categoryLabel, locationText].filter(Boolean).join(' · ')}
        badge={
          <div className="flex flex-wrap items-center gap-1.5">
            {job.urgent ? (
              <Badge variant="warning">
                <Zap className="h-3 w-3" aria-hidden="true" />
                {t('jobs.urgentHiringBadge', 'Urgent Hiring')}
              </Badge>
            ) : null}
            <Badge variant={job.status === 'PUBLISHED' ? 'success' : 'neutral'}>
              {formatEnumLabel(job.status, t)}
            </Badge>
          </div>
        }
        actions={
          <>
            <Link to="/jobs">
              <Button variant="outline" size="sm" leftIcon={ArrowLeft}>
                {t('jobDetail.allJobs', 'All Jobs')}
              </Button>
            </Link>
            <Button
              variant={isCompared ? 'secondary' : 'outline'}
              size="sm"
              disabled={isTogglingCompare}
              onClick={handleToggleCompare}
              leftIcon={GitCompare}
            >
              {isCompared ? t('buttons.comparing', 'Comparing') : t('buttons.compare', 'Compare')}
            </Button>
            {comparisonIds.length > 0 ? (
              <Link to="/compare">
                <Button variant="outline" size="sm">
                  {t('nav.compare', 'Compare')} ({comparisonIds.length})
                </Button>
              </Link>
            ) : null}
            <Button
              variant={isSaved ? 'secondary' : 'outline'}
              size="sm"
              disabled={isTogglingSave}
              onClick={handleToggleSave}
              leftIcon={Bookmark}
            >
              {isSaved ? t('buttons.saved', 'Saved') : t('buttons.saveJob', 'Save Job')}
            </Button>
            {canApply ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={Send}
                onClick={() => {
                  setApplyError('');
                  applyModal.open();
                }}
              >
                {t('buttons.applyNow', 'Apply Now')}
              </Button>
            ) : null}
          </>
        }
      />

      {applySuccess ? (
        <div role="status" className="flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <p>{applySuccess}</p>
          </div>
          <Link to="/applications" className="shrink-0 text-xs font-semibold text-emerald-800 underline">
            View My Applications →
          </Link>
        </div>
      ) : null}

      {saveError ? (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{saveError}</p>
        </div>
      ) : null}

      {isOwnerModeratedJob ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-4 text-xs text-[var(--ws-warning-text)]">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">{t('jobsUi.modDecisionOnJob', 'This job has a moderation decision')}</p>
            {jobModRecord?.reason ? <p className="opacity-90">{jobModRecord.reason}</p> : null}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={reviewModal.open}>
            Request a Review
          </Button>
          <Modal
            isOpen={reviewModal.isOpen}
            onClose={reviewModal.close}
            title={t('verif.requestReviewTitle', 'Request a Review')}
            maxWidth="max-w-lg"
          >
            <RequestReviewPanel
              jobId={job.id}
              jobTitle={job.title}
              decisionSummary={jobModRecord?.reason || ''}
              appeals={moderationContext.appeals}
              onSubmitted={async () => {
                const modCtx = await fetchMyModerationContext(user.id).catch(() => null);
                if (modCtx) setModerationContext(modCtx);
              }}
              onCancel={reviewModal.close}
            />
          </Modal>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Main Job Information */}
        <div className="space-y-6 lg:col-span-8">
          <JobTranslationPanel
            job={job}
            translations={jobTranslations}
            selectedLangTag={selectedTranslationLang}
            onSelectLang={setSelectedTranslationLang}
            isOwner={isOwner}
            onTranslationAdded={(created) => {
              setJobTranslations((prev) => [...prev, created]);
            }}
          />

          <Card dir={displayedTextDir}>
            <CardHeader title={t('jobDetail.description', 'Job Description')} />
            <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-700">
              {displayedDescription}
            </p>

            {displayedRequirements ? (
              <div className="mt-6 border-t border-slate-100 pt-5">
                <h3 className="text-sm font-semibold text-slate-900">
                  {t('jobDetail.requirements', 'Requirements')}
                </h3>
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                  {displayedRequirements}
                </p>
              </div>
            ) : null}

            {job.experience_required ? (
              <div className="mt-4 text-sm text-slate-700">
                <span className="font-semibold text-slate-900">{t('jobsUi.experiencePrefix', 'Experience:')} </span>
                {job.experience_required}
              </div>
            ) : null}
          </Card>

          {skills.length > 0 ? (
            <Card>
              <CardHeader title={t('jobDetail.requiredSkills', 'Required & Preferred Skills')} />
              <div className="mt-4 flex flex-wrap gap-2">
                {skills.map((js) => (
                  <span
                    key={js.id}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium',
                      js.is_required
                        ? 'border-[#0A66C2]/30 bg-[#EEF5FC] text-[#0F2942]'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    )}
                  >
                    <span>{js.skills ? localizeSkill(js.skills, language).name : 'Skill'}</span>
                    <span className="text-[10px] text-slate-500">
                      ({js.is_required ? t('common.required', 'Required') : t('common.optional', 'Preferred')})
                    </span>
                  </span>
                ))}
              </div>
            </Card>
          ) : null}

          {job.working_hours || job.holidays || schedules.length > 0 ? (
            <Card>
              <CardHeader title={t('jobDetail.schedule', 'Working Hours & Schedule')} />
              <div className="mt-3 space-y-2 text-sm text-slate-700">
                {job.working_hours ? (
                  <p>
                    <span className="font-medium text-slate-900">{t('jobsUi.hoursPrefix', 'Hours:')} </span>
                    {job.working_hours}
                  </p>
                ) : null}
                {job.holidays ? (
                  <p>
                    <span className="font-medium text-slate-900">{t('jobsUi.holidaysPrefix', 'Holidays:')} </span>
                    {job.holidays}
                  </p>
                ) : null}
                {sortedSchedules.length > 0 ? (
                  <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {sortedSchedules.map((sch) => (
                      <li key={sch.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <div>
                          <span className="font-medium text-slate-800">
                            {DAY_NAMES[sch.day_of_week] ?? `Day ${sch.day_of_week}`}
                          </span>
                          {sch.notes ? (
                            <span className="ms-2 text-[11px] text-slate-500">
                              ({sch.notes})
                            </span>
                          ) : null}
                        </div>
                        <span className="text-slate-600">
                          {sch.is_holiday
                            ? 'Holiday / Off'
                            : [sch.start_time, sch.end_time].filter(Boolean).map((t) => String(t).slice(0, 5)).join(' – ') || 'Scheduled'}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </Card>
          ) : null}

          {job.accommodation_provided || job.relocation_support || job.work_permit_support ? (
            <Card>
              <CardHeader title={t('jobDetail.benefits', 'Worker Support & Benefits')} />
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {job.accommodation_provided ? (
                  <li className="flex items-center gap-2 text-sm text-slate-700">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    Accommodation provided
                  </li>
                ) : null}
                {job.relocation_support ? (
                  <li className="flex items-center gap-2 text-sm text-slate-700">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    Relocation support
                  </li>
                ) : null}
                {job.work_permit_support ? (
                  <li className="flex items-center gap-2 text-sm text-slate-700">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    Work permit support
                  </li>
                ) : null}
              </ul>
            </Card>
          ) : null}

          {job.latitude !== null &&
          job.latitude !== undefined &&
          job.longitude !== null &&
          job.longitude !== undefined ? (
            <JobLocationMapPreview jobs={[job]} />
          ) : null}
        </div>

        {/* Right Summary Sidebar */}
        <div className="space-y-6 lg:col-span-4">
          <Card>
            <h2 className="text-base font-semibold text-[#0F2942]">
              {t('jobDetail.summaryTitle', 'Job Summary')}
            </h2>

            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  {t('jobDetail.compensation', 'Compensation')}
                </dt>
                <dd className="mt-0.5 font-semibold text-slate-900">{salaryText}</dd>
              </div>

              {job.employment_type || job.work_mode ? (
                <div>
                  <dt className="text-xs font-medium text-slate-500">
                    {t('jobDetail.arrangement', 'Arrangement')}
                  </dt>
                  <dd className="mt-1 flex flex-wrap gap-1.5">
                    {job.employment_type ? (
                      <Badge variant="primary">{formatEnumLabel(job.employment_type, t)}</Badge>
                    ) : null}
                    {job.work_mode ? (
                      <Badge variant="navy">{formatEnumLabel(job.work_mode, t)}</Badge>
                    ) : null}
                  </dd>
                </div>
              ) : null}

              <div>
                <dt className="text-xs font-medium text-slate-500">
                  {t('jobDetail.location', 'Location')}
                </dt>
                <dd className="mt-0.5 flex items-start gap-1.5 text-slate-700">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                  <span>
                    {locationText}
                    {job.postal_code ? ` (${job.postal_code})` : ''}
                  </span>
                </dd>
              </div>

              <div>
                <dt className="text-xs font-medium text-slate-500">
                  {t('jobDetail.vacancies', 'Vacancies')}
                </dt>
                <dd className="mt-0.5 flex items-center gap-1.5 text-slate-700">
                  <Users className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  <span>
                    {openVacancies} / {job.vacancies}
                  </span>
                </dd>
              </div>

              <div>
                <dt className="text-xs font-medium text-slate-500">
                  {t('jobDetail.resumeReq', 'Resume Requirement')}
                </dt>
                <dd className="mt-0.5 flex items-center gap-1.5 text-slate-700">
                  <FileText className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  <span>{formatEnumLabel(job.resume_requirement || 'OPTIONAL', t)}</span>
                </dd>
              </div>

              {availMatch ? (
                <div className="border-t border-slate-100 pt-3">
                  <dt className="text-xs font-medium text-slate-500">
                    {t('jobDetail.availCompat', 'Your Availability Compatibility')}
                  </dt>
                  <dd className="mt-1 space-y-1">
                    <Badge
                      variant={
                        availMatch.isNeutral
                          ? 'neutral'
                          : availMatch.score >= 70
                          ? 'success'
                          : 'warning'
                      }
                    >
                      {availMatch.isNeutral
                        ? t('jobDetail.neutralNotPenalized', 'Neutral (not penalized)')
                        : `${availMatch.score}% ${t('jobDetail.compatibleSuffix', 'Compatible')}`}
                    </Badge>
                    <p className="text-xs leading-relaxed text-slate-600">
                      {availMatch.explanation}
                    </p>
                  </dd>
                </div>
              ) : null}

              {job.start_date || job.end_date || job.expires_at ? (
                <div className="border-t border-slate-100 pt-3 space-y-1.5">
                  {job.start_date ? (
                    <p className="flex items-center gap-1.5 text-xs text-slate-600">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      {t('jobDetail.startDate', 'Start date')}:{' '}
                      <strong>{formatDate(job.start_date, language)}</strong>
                    </p>
                  ) : null}
                  {job.end_date ? (
                    <p className="flex items-center gap-1.5 text-xs text-slate-600">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      {t('jobDetail.endDate', 'End date')}:{' '}
                      <strong>{formatDate(job.end_date, language)}</strong>
                    </p>
                  ) : null}
                  {job.expires_at ? (
                    <p className="flex items-center gap-1.5 text-xs text-slate-600">
                      <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      {t('jobDetail.applyBefore', 'Apply before')}:{' '}
                      <strong>{formatDate(job.expires_at, language)}</strong>
                    </p>
                  ) : null}
                </div>
              ) : null}
            </dl>

            {/* Application Action Box */}
            <div className="mt-5 border-t border-slate-100 pt-4">
              {isOwner ? (
                <div className="space-y-2">
                  <p className="text-xs text-slate-500">
                    You posted this job. Applicants cannot apply to their own listings.
                  </p>
                  <Link to="/recruiter/jobs">
                    <Button variant="outline" size="sm" className="w-full">
                      Manage in Recruiter Hub
                    </Button>
                  </Link>
                </div>
              ) : existingApplication ? (
                <div className="space-y-2.5 rounded-lg border border-blue-200 bg-[#EEF5FC] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0F2942]">
                      Application Submitted
                    </span>
                    <ApplicationStatusBadge status={existingApplication.status} />
                  </div>
                  <p className="text-xs text-slate-600">
                    Applied on {formatDate(existingApplication.applied_at)}.
                  </p>
                  <Link to="/applications">
                    <Button variant="outline" size="sm" className="w-full">
                      Track in My Applications
                    </Button>
                  </Link>
                </div>
              ) : !hasWorkerRole ? (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                  <p>{t('jobsUi.enableSeekerToApply', 'Enable the Job Seeker role in onboarding to apply for jobs.')}</p>
                  <Link to="/onboarding">
                    <Button variant="outline" size="sm" className="w-full">
                      Enable Job Seeker Role
                    </Button>
                  </Link>
                </div>
              ) : job.status !== 'PUBLISHED' || openVacancies <= 0 || isExpired ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  {job.status !== 'PUBLISHED'
                    ? `Applications closed (status: ${formatEnumLabel(job.status)}).`
                    : isExpired
                    ? 'The application deadline for this job has passed.'
                    : 'All vacancies for this job have been filled.'}
                </div>
              ) : (
                <Button
                  variant="primary"
                  className="w-full"
                  leftIcon={Send}
                  onClick={() => {
                    setApplyError('');
                    applyModal.open();
                  }}
                >
                  {t('buttons.applyNow', 'Apply Now')}
                </Button>
              )}
            </div>
          </Card>

          {/* Recruiter Information (respecting existing RLS) */}
          <Card>
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#0F2942]">
                {t('jobDetail.recruiterDetails', 'Recruiter Details')}
              </h2>
            </div>

            {recruiterInfo?.blocked ? (
              <p className="mt-2 text-xs text-slate-500">
                {t(
                  'trust.recruiterBlockedNotice',
                  'Employer interactions are restricted because a user block exists.'
                )}
              </p>
            ) : recruiterInfo ? (
              <div className="mt-3 space-y-2.5 text-xs text-slate-600">
                <p className="text-sm font-semibold text-slate-900">
                  {recruiterInfo.business_name || 'Individual Recruiter'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="navy">{recruiterInfo.recruiter_type}</Badge>
                  <Badge
                    variant={
                      recruiterInfo.verification_status === 'VERIFIED'
                        ? 'success'
                        : recruiterInfo.verification_status === 'REJECTED'
                        ? 'danger'
                        : 'warning'
                    }
                  >
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    {recruiterInfo.verification_status === 'VERIFIED'
                      ? 'Verified Recruiter'
                      : `Verification: ${formatEnumLabel(recruiterInfo.verification_status || 'UNVERIFIED')}`}
                  </Badge>
                </div>
                {recruiterInfo.verification_status === 'VERIFIED' ? (
                  <p className="text-[11px] leading-snug text-slate-500">
                    {t(
                      'trust.platformReviewedVerifNote',
                      'Verified through WorkSphere multi-level platform & admin review (external government e-KYC APIs not integrated).'
                    )}
                  </p>
                ) : null}
                {(recruiterInfo.city || recruiterInfo.country_code) ? (
                  <p className="text-xs text-slate-500">
                    {[recruiterInfo.city, recruiterInfo.country_code].filter(Boolean).join(', ')}
                  </p>
                ) : null}
                {recruiterInfo.description ? (
                  <p className="pt-1 leading-relaxed">{recruiterInfo.description}</p>
                ) : null}
                {recruiterInfo.website && /^https?:\/\//i.test(recruiterInfo.website) ? (
                  <a
                    href={recruiterInfo.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block font-medium text-[#0A66C2] hover:underline"
                  >
                    {recruiterInfo.website}
                  </a>
                ) : null}

                {(typeof recruiterInfo.completed_hires_count === 'number' ||
                  typeof recruiterInfo.review_count === 'number') ? (
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px]">
                    <div>
                      <span className="text-slate-500">{t('jobsUi.completedHires', 'Completed Hires')}</span>
                      <p className="font-semibold text-slate-900">
                        {recruiterInfo.completed_hires_count ?? 0}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">{t('jobsUi.employerRating', 'Employer Rating')}</span>
                      <p className="font-semibold text-slate-900">
                        {recruiterInfo.review_count > 0 && recruiterInfo.average_rating
                          ? `${recruiterInfo.average_rating} / 5 (${recruiterInfo.review_count})`
                          : 'No reviews yet'}
                      </p>
                    </div>
                  </div>
                ) : null}

                {Array.isArray(recruiterInfo.recent_reviews) &&
                recruiterInfo.recent_reviews.length > 0 ? (
                  <ul className="space-y-1.5 border-t border-slate-100 pt-2">
                    {recruiterInfo.recent_reviews.slice(0, 3).map((rev) => (
                      <li
                        key={rev.id}
                        className="rounded border border-slate-100 bg-slate-50 p-2 text-[11px]"
                      >
                        <span className="font-semibold text-slate-800">
                          {rev.rating} / 5
                        </span>
                        {rev.comment ? (
                          <p className="mt-0.5 text-slate-600">{rev.comment}</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}

                {isOwner ? (
                  <p className="text-[11px] text-slate-500">
                    Manage your details on{' '}
                    <Link to="/recruiter/profile" className="font-medium text-[#0A66C2] hover:underline">
                      Recruiter Profile
                    </Link>
                    .
                  </p>
                ) : (job.status === 'PUBLISHED' || existingApplication) ? (
                  <div className="space-y-2 pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      leftIcon={MessageSquare}
                      disabled={isStartingChat}
                      onClick={handleMessageRecruiter}
                    >
                      {t('jobDetail.messageRecruiterBtn', 'Message Recruiter')}
                    </Button>
                    {(() => {
                      const rawPhone = String(recruiterInfo.contact_phone || recruiterInfo.phone || '').trim();
                      const cleanDigits = rawPhone.replace(/[^\d+]/g, '');
                      const waDigits = cleanDigits.replace(/\D/g, '');
                      if (cleanDigits.length < 7) {
                        return (
                          <p className="rounded-lg border border-[var(--ws-border-subtle)] bg-[var(--ws-surface-subtle)] p-2 text-[11px] leading-snug text-[var(--ws-text-muted)]">
                            {t(
                              'marketplace.contactNoDirectPhone',
                              'No public phone number is shared for this listing. Use Apply Now, Message Recruiter, or the Recruitment Contact Agent.'
                            )}
                          </p>
                        );
                      }
                      return (
                        <div className="space-y-1.5">
                          <div className="grid grid-cols-2 gap-1.5">
                            <a
                              href={`tel:${cleanDigits}`}
                              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 text-xs font-medium text-[var(--ws-text)] hover:bg-[var(--ws-surface-subtle)]"
                            >
                              <Phone className="h-3.5 w-3.5 text-[var(--ws-accent-text)]" aria-hidden="true" />
                              {t('marketplace.callRecruiterBtn', 'Call Recruiter')}
                            </a>
                            <a
                              href={`https://wa.me/${waDigits}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-[var(--ws-teal-border)] bg-[var(--ws-teal-subtle)] px-2 text-xs font-medium text-[var(--ws-teal-text)] hover:opacity-90"
                            >
                              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                              {t('marketplace.whatsappRecruiterBtn', 'WhatsApp Recruiter')}
                            </a>
                          </div>
                          <p className="text-[10px] leading-snug text-[var(--ws-text-muted)]">
                            {t(
                              'marketplace.contactConsentNote',
                              'Direct call and WhatsApp buttons appear only when authorized recruiter contact data is available. External messages are never sent automatically.'
                            )}
                          </p>
                        </div>
                      );
                    })()}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="mt-2 space-y-3">
                <p className="text-xs leading-relaxed text-slate-500">
                  Public employer summary is unavailable until database integration is finalized.
                </p>
                {!isOwner && (job.status === 'PUBLISHED' || existingApplication) ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    leftIcon={MessageSquare}
                    disabled={isStartingChat}
                    onClick={handleMessageRecruiter}
                  >
                    {t('jobDetail.messageRecruiterBtn', 'Message Recruiter')}
                  </Button>
                ) : null}
              </div>
            )}

            {!isOwner && hasWorkerRole && user?.id && job.status === 'PUBLISHED' && !job.is_prototype && (
              <div className="mt-3"><Button variant="outline" size="sm" className="w-full" onClick={()=>setShowContactAgent(true)}>{t('contactAgent.title', 'Recruiter Contact Agent')}</Button></div>
            )}
            {showContactAgent && <RecruitmentContactAssistant job={job} onClose={()=>setShowContactAgent(false)} />}
            {/* Job Reporting */}
            {!isOwner && user?.id ? (
              <div className="mt-4 border-t border-slate-100 pt-3">
                {existingReport ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs text-amber-900">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{t('jobsUi.reportSubmitted', 'Report Submitted')}</span>
                      <Badge
                        variant={
                          existingReport.report_status === 'RESOLVED'
                            ? 'success'
                            : existingReport.report_status === 'DISMISSED'
                            ? 'neutral'
                            : 'warning'
                        }
                      >
                        {formatEnumLabel(existingReport.report_status, t)}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-amber-800">
                      Reason: {formatEnumLabel(existingReport.reason, t)} ·{' '}
                      {formatDate(existingReport.created_at, language)}
                    </p>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full text-red-700 hover:bg-red-50 hover:text-red-800"
                    leftIcon={Flag}
                    onClick={reportModal.open}
                  >
                    {t('jobDetail.reportJobBtn', 'Report Suspicious or Inappropriate Job')}
                  </Button>
                )}
              </div>
            ) : null}
          </Card>
        </div>
      </div>

      {/* Apply Now Modal */}
      <Modal
        isOpen={applyModal.isOpen}
        onClose={() => {
          if (!isSubmittingApp && !isUploadingResume) applyModal.close();
        }}
        title={`Apply to ${job.title}`}
        description={
          job.resume_requirement === 'MANDATORY'
            ? 'This job requires a resume (PDF, DOC, or DOCX, max 5 MB).'
            : job.resume_requirement === 'NOT_REQUIRED'
            ? 'No resume is required for this job.'
            : 'Attaching a resume is optional for this job.'
        }
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleApplySubmit} className="space-y-4">
          {applyError ? (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <p>{applyError}</p>
            </div>
          ) : null}

          {uploadError ? (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <p>{uploadError}</p>
            </div>
          ) : null}

          {/* Resume Selection */}
          {job.resume_requirement !== 'NOT_REQUIRED' ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium text-slate-700">
                  Select Resume{' '}
                  {job.resume_requirement === 'MANDATORY' ? (
                    <span className="text-red-600">*</span>
                  ) : (
                    <span className="text-xs font-normal text-slate-500">(Optional)</span>
                  )}
                </label>

                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#0A66C2] hover:underline">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isUploadingResume ? 'Uploading...' : 'Upload new'}</span>
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    disabled={isUploadingResume}
                    onChange={handleResumeUpload}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="space-y-2 max-h-44 overflow-y-auto rounded-lg border border-slate-200 p-2.5">
                {job.resume_requirement !== 'MANDATORY' ? (
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-slate-200 px-3 py-2 text-xs hover:bg-slate-50">
                    <input
                      type="radio"
                      name="resumeChoice"
                      value=""
                      checked={selectedResumeId === ''}
                      onChange={() => setSelectedResumeId('')}
                      className="h-4 w-4 text-[#0A66C2]"
                    />
                    <span className="font-medium text-slate-700">{t('jobsUi.applyWithoutResume', 'Apply without a resume')}</span>
                  </label>
                ) : null}

                {myResumes.length === 0 ? (
                  <p className="py-2 text-center text-xs text-slate-500">
                    No uploaded resumes yet. Upload a PDF, DOC, or DOCX (max 5 MB) above.
                  </p>
                ) : (
                  myResumes.map((resume) => (
                    <div
                      key={resume.id}
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs',
                        selectedResumeId === resume.id
                          ? 'border-[#0A66C2] bg-[#EEF5FC]'
                          : 'border-slate-200 bg-white'
                      )}
                    >
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                        <input
                          type="radio"
                          name="resumeChoice"
                          value={resume.id}
                          checked={selectedResumeId === resume.id}
                          onChange={() => setSelectedResumeId(resume.id)}
                          className="h-4 w-4 text-[#0A66C2]"
                        />
                        <span className="truncate font-medium text-slate-800">
                          {resume.file_name}
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => handlePreviewResume(resume.storage_path)}
                        className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#0A66C2] hover:underline cursor-pointer"
                      >
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        Preview
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}

          {/* Cover Message & Optional Application Assistant */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="cover-message" className="block text-sm font-medium text-slate-700">
                {t('jobs.coverMessageLabel', 'Cover message')}{' '}
                <span className="text-xs font-normal text-slate-500">
                  ({t('common.optional', 'Optional')})
                </span>
              </label>
              <button
                type="button"
                onClick={() => setShowApplyAssistant((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0A66C2] hover:underline cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {showApplyAssistant
                  ? t('assistant.hideApplyHelp', 'Hide Application Assistant')
                  : t('assistant.openApplyHelp', 'Prepare Cover Note & Check Fit')}
              </button>
            </div>

            {showApplyAssistant ? (
              <ApplicationAssistantPanel
                job={job}
                workerContext={matchContext}
                resumes={myResumes}
                currentCoverMessage={coverMessage}
                compact
                onApplyCoverDraft={(draft) => setCoverMessage(draft)}
              />
            ) : null}

            <textarea
              id="cover-message"
              rows={4}
              value={coverMessage}
              onChange={(e) => setCoverMessage(e.target.value)}
              placeholder={t(
                'jobs.coverMessagePlaceholder',
                'Introduce yourself, mention relevant skills or availability, and why you fit this role.'
              )}
              className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={applyModal.close}
              disabled={isSubmittingApp || isUploadingResume}
            >
              {t('buttons.cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              leftIcon={Send}
              disabled={isSubmittingApp || isUploadingResume}
            >
              {isSubmittingApp ? t('buttons.saving', 'Submitting...') : t('buttons.submit', 'Submit Application')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Report Job Modal */}
      <ReportJobModal
        isOpen={reportModal.isOpen}
        onClose={reportModal.close}
        job={job}
        onReported={(report) => setExistingReport(report)}
      />
    </div>
  );
}
