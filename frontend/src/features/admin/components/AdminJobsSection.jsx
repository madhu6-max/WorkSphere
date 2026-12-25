import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Briefcase, CheckCircle2, ExternalLink, Eye, Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  JOB_STATUSES,
  adminUpdateJobStatus,
  fetchAdminJobsDirectory,
} from '../services/adminService';
import {
  formatDate,
  formatEnumLabel,
  formatJobLocation,
  formatShortId,
  paginateItems,
} from '../../../shared/utils/formatters';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { Modal } from '../../../shared/components/common/Modal';
import { SearchBar } from '../../../shared/components/common/SearchBar';
import { Select } from '../../../shared/components/common/Select';
import { AdminPagination } from './AdminPagination';

const PAGE_SIZE = 10;

const STATUS_BADGE = {
  PUBLISHED: 'success',
  DRAFT: 'neutral',
  PAUSED: 'warning',
  FILLED: 'primary',
  CLOSED: 'danger',
  EXPIRED: 'danger',
};

/**
 * Searchable and paginated Job Management directory for the Admin Console.
 */
export function AdminJobsSection({ canModerate = false }) {
  const { t, language } = useLanguage();
  const [jobs, setJobs] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [selectedJob, setSelectedJob] = useState(null);
  const [modStatus, setModStatus] = useState('PAUSED');
  const [modReason, setModReason] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState(false);
  const [modError, setModError] = useState('');
  const [modSuccess, setModSuccess] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);

  const reloadJobs = useCallback(async () => {
    const rows = await fetchAdminJobsDirectory();
    setJobs(rows);
  }, []);

  useEffect(() => {
    let active = true;

    fetchAdminJobsDirectory()
      .then((rows) => {
        if (!active) return;
        setJobs(rows);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Unable to load job listings.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((job) => {
      if (statusFilter !== 'ALL' && job.status !== statusFilter) return false;
      if (urgentOnly && !job.urgent) return false;
      if (!q) return true;
      return (
        (job.title || '').toLowerCase().includes(q) ||
        (job.city || '').toLowerCase().includes(q) ||
        (job.country_code || '').toLowerCase().includes(q) ||
        (job.id || '').toLowerCase().includes(q) ||
        (job.recruiter_id || '').toLowerCase().includes(q)
      );
    });
  }, [jobs, statusFilter, urgentOnly, searchQuery]);

  const { safePage, pagedItems: pagedJobs } = paginateItems(
    filteredJobs,
    page,
    PAGE_SIZE
  );

  if (isLoading) {
    return <LoadingState fullHeight label={t('adminPanel.loadingJobs', 'Loading job directory...')} />;
  }

  if (error) {
    return (
      <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <p>{error}</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div
        className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs ${
          canModerate
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
            : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          {canModerate
            ? t(
                'admin.jobsBackendActiveNotice',
                'Authorized Job Moderation is active. Status updates require a recorded reason and never alter recruiter ownership or delete historical records.'
              )
            : t(
                'admin.jobsRlsNotice',
                'Client SELECT returns PUBLISHED jobs plus your own drafts. Cross-recruiter pause/close/restore moderation requires SUPABASE_SERVICE_ROLE_KEY on the Express backend.'
              )}
        </p>
      </div>

      <Card padding="sm">
        <div className="grid gap-3 md:grid-cols-3">
          <SearchBar
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            onClear={() => {
              setSearchQuery('');
              setPage(1);
            }}
            placeholder={t('admin.searchJobsPlaceholder', 'Search job title, city, country, or ID...')}
            ariaLabel={t('admin.searchJobsAria', 'Search jobs directory')}
          />
          <Select
            name="adminJobStatusFilter"
            value={statusFilter}
            options={[
              { value: 'ALL', label: t('admin.allStatusesOption', 'All statuses ({count})', { count: jobs.length }) },
              ...JOB_STATUSES.map((s) => ({
                value: s,
                label: formatEnumLabel(s, t),
              })),
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          />
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={urgentOnly}
              onChange={(e) => {
                setUrgentOnly(e.target.checked);
                setPage(1);
              }}
              className="h-4 w-4 rounded border-slate-300 text-[#0A66C2]"
            />
            <span>{t('admin.urgentListingsOnly', 'Urgent listings only')}</span>
          </label>
        </div>
      </Card>

      {filteredJobs.length === 0 ? (
        <EmptyState
          icon={Briefcase}
          title={t('admin.noJobsMatched', 'No jobs matched your filters')}
          description={t(
            'admin.noJobsMatchedDesc',
            'Adjust search terms, status, or urgency filters to inspect listings.'
          )}
        />
      ) : (
        <div className="space-y-3">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-start text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-3">{t('admin.colListing', 'Listing')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colStatus', 'Status')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colLocation', 'Location')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colVacancies', 'Vacancies')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colCreated', 'Created')}</th>
                  <th scope="col" className="px-4 py-3 text-end">{t('admin.colActions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedJobs.map((job) => (
                  <tr key={job.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{job.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {[job.recruiter_business_name || job.recruiter_name, `ID: ${formatShortId(job.id)}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Badge variant={STATUS_BADGE[job.status] || 'neutral'}>
                          {formatEnumLabel(job.status, t)}
                        </Badge>
                        {job.urgent ? <Badge variant="warning">{t('jobs.urgentHiringBadge', 'Urgent')}</Badge> : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatJobLocation(
                        {
                          city: job.city,
                          stateRegion: job.state_region,
                          countryCode: job.country_code,
                        },
                        language
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {job.filled_vacancies ?? 0} / {job.vacancies ?? 1}
                    </td>
                    <td className="px-4 py-3 text-slate-500">{formatDate(job.created_at, language)}</td>
                    <td className="px-4 py-3 text-end">
                      <div className="inline-flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          leftIcon={Eye}
                          onClick={() => {
                            setModError('');
                            setModSuccess('');
                            setPendingConfirm(false);
                            setModStatus(job.status === 'PUBLISHED' ? 'PAUSED' : 'PUBLISHED');
                            setModReason('');
                            setSelectedJob(job);
                          }}
                        >
                          {t('admin.detailsBtn', 'Details')}
                        </Button>
                        <Link to={`/jobs/${job.id}`}>
                          <Button variant="ghost" size="sm" rightIcon={ExternalLink}>
                            {t('admin.openBtn', 'Open')}
                          </Button>
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <AdminPagination
            page={safePage}
            totalItems={filteredJobs.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Job Detail Modal */}
      <Modal
        isOpen={Boolean(selectedJob)}
        onClose={() => setSelectedJob(null)}
        title={selectedJob?.title || 'Job Listing Details'}
        description={selectedJob ? `Job ID: ${selectedJob.id}` : undefined}
        maxWidth="max-w-lg"
      >
        {selectedJob ? (
          <div className="space-y-4 text-xs text-slate-700">
            <dl className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">{t('adminPanel.statusCol', 'Status')}</dt>
                <dd>
                  <Badge variant={STATUS_BADGE[selectedJob.status] || 'neutral'}>
                    {formatEnumLabel(selectedJob.status, t)}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('adminPanel.typeModeCol', 'Type / Mode')}</dt>
                <dd>
                  {[
                    formatEnumLabel(selectedJob.employment_type, t),
                    formatEnumLabel(selectedJob.work_mode, t),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('adminPanel.publishedAtCol', 'Published At')}</dt>
                <dd>{formatDate(selectedJob.published_at, language) || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('adminPanel.expiresAtCol', 'Expires At')}</dt>
                <dd>{formatDate(selectedJob.expires_at) || 'No expiry set'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.recruiterOwnerLabel', 'Recruiter (Read-Only)')}</dt>
                <dd className="text-slate-900">
                  {selectedJob.recruiter_business_name || selectedJob.recruiter_name || formatShortId(selectedJob.recruiter_id)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.visibleReportsLabel', 'Visible Reports')}</dt>
                <dd>{selectedJob.visible_report_count}</dd>
              </div>
            </dl>

            <div className="space-y-3 border-t border-slate-200 pt-3">
              {modError ? (
                <p role="alert" className="rounded border border-red-200 bg-red-50 p-2 text-red-800">
                  {modError}
                </p>
              ) : null}
              {modSuccess ? (
                <p role="status" className="flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 p-2 text-emerald-900">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  {modSuccess}
                </p>
              ) : null}

              {canModerate ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setModError('');
                    setModSuccess('');
                    if (!modReason.trim() || modReason.trim().length < 5) {
                      setModError(
                        t('admin.actionReasonRequired', 'Please enter an administrative reason (minimum 5 characters).')
                      );
                      return;
                    }
                    if (!pendingConfirm) {
                      setPendingConfirm(true);
                      return;
                    }
                    setIsUpdating(true);
                    try {
                      await adminUpdateJobStatus({
                        jobId: selectedJob.id,
                        status: modStatus,
                        reason: modReason,
                      });
                      await reloadJobs();
                      setPendingConfirm(false);
                      setModSuccess(
                        t('admin.jobStatusUpdatedSuccess', 'Updated job status to {status} and logged audit record.', {
                          status: formatEnumLabel(modStatus, t),
                        })
                      );
                    } catch (err) {
                      setModError(err?.message || t('admin.jobStatusUpdateErr', 'Unable to update job status.'));
                    } finally {
                      setIsUpdating(false);
                    }
                  }}
                  className="space-y-2.5"
                >
                  <Select
                    name="adminJobModStatus"
                    label={t('admin.moderateJobStatusLabel', 'Moderate Listing Status')}
                    value={modStatus}
                    options={[
                      { value: 'PUBLISHED', label: t('admin.jobRestorePublished', 'Published (Approve / Restore)') },
                      { value: 'PAUSED', label: t('admin.jobHidePaused', 'Paused (Hide temporarily)') },
                      { value: 'CLOSED', label: t('admin.jobRejectClosed', 'Closed (Remove / Reject)') },
                      { value: 'DRAFT', label: t('admin.jobRevertDraft', 'Revert to Draft') },
                    ]}
                    onChange={(e) => {
                      setPendingConfirm(false);
                      setModStatus(e.target.value);
                    }}
                  />
                  <textarea
                    rows={2}
                    required
                    value={modReason}
                    onChange={(e) => setModReason(e.target.value)}
                    placeholder={t('admin.actionReasonPlaceholder', 'Required administrative reason (logged to audit_logs)...')}
                    className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0A66C2] focus:outline-none"
                  />
                  {pendingConfirm ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
                      <p className="font-semibold text-amber-900">
                        {t('admin.confirmJobModPrompt', 'Confirm updating this job listing status to {status}?', {
                          status: formatEnumLabel(modStatus, t),
                        })}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button type="submit" variant="primary" size="sm" disabled={isUpdating}>
                          {isUpdating ? t('buttons.saving', 'Updating...') : t('buttons.confirm', 'Confirm')}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isUpdating}
                          onClick={() => setPendingConfirm(false)}
                        >
                          {t('buttons.cancel', 'Cancel')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap justify-between gap-2">
                      <Button variant="danger" size="sm" disabled>
                        {t('admin.deleteDisabledBtn', 'Delete Listing (Disabled for Safety)')}
                      </Button>
                      <Button type="submit" variant="primary" size="sm" disabled={isUpdating}>
                        {t('admin.applyStatusUpdateBtn', 'Apply Status Update')}
                      </Button>
                    </div>
                  )}
                </form>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" disabled>
                      Pause / Close Listing (Requires Backend Service Key)
                    </Button>
                    <Button variant="danger" size="sm" disabled>
                      Remove Listing (Protected)
                    </Button>
                  </div>
                  <p className="rounded border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                    Cross-recruiter job suspension/closure requires <code>SUPABASE_SERVICE_ROLE_KEY</code> configured on the Express backend.
                  </p>
                </>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
