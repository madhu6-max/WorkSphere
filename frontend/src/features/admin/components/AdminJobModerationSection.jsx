import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CopyCheck,
  Eye,
  FileWarning,
  Info,
  ShieldAlert,
} from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  DUPLICATE_REVIEW_STATUSES,
  REPORT_STATUSES,
  RISK_LEVELS,
  RISK_REVIEW_STATUSES,
  adminUpdateDuplicateReview,
  adminUpdateReportStatus,
  adminUpdateRiskReview,
  fetchAdminJobModerationData,
} from '../services/adminService';
import { formatDate, formatEnumLabel, paginateItems } from '../../../shared/utils/formatters';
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

/**
 * Job Moderation queues for Reports (`reports`), Risk Assessments (`risk`),
 * and Duplicate Job Checks (`duplicates`), with search, filters, pagination,
 * detail inspection, and honest disabled-action notices under current RLS.
 */
export function AdminJobModerationSection({ mode = 'reports', canModerate = false }) {
  const { t, language } = useLanguage();
  const [data, setData] = useState({
    reports: [],
    riskAssessments: [],
    duplicateChecks: [],
    jobs: [],
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [reportScopeFilter, setReportScopeFilter] = useState('ALL');
  const [riskLevelFilter, setRiskLevelFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [decisionStatus, setDecisionStatus] = useState('');
  const [decisionNotes, setDecisionNotes] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [decisionSuccess, setDecisionSuccess] = useState('');
  const [isSavingDecision, setIsSavingDecision] = useState(false);

  const reloadQueue = useCallback(async () => {
    const res = await fetchAdminJobModerationData();
    setData(res);
  }, []);

  const openDetailModal = (type, item) => {
    setDecisionError('');
    setDecisionSuccess('');
    setPendingConfirm(false);
    setDecisionNotes('');
    setDecisionStatus(
      type === 'report'
        ? item.report_status || 'RESOLVED'
        : item.review_status || 'APPROVED'
    );
    setSelectedDetail({ type, item });
  };

  useEffect(() => {
    let active = true;

    fetchAdminJobModerationData()
      .then((res) => {
        if (!active) return;
        setData(res);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Unable to load job moderation data.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.reports.filter((r) => {
      const scope = r.report_scope || (r.job_id ? 'JOB_REPORT' : 'USER_REPORT');
      if (reportScopeFilter !== 'ALL' && scope !== reportScopeFilter) return false;
      if (statusFilter !== 'ALL' && r.report_status !== statusFilter) return false;
      if (!q) return true;
      return (
        (r.reason || '').toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q) ||
        (r.jobs?.title || '').toLowerCase().includes(q) ||
        (r.reporter_name || '').toLowerCase().includes(q) ||
        (r.reported_user_name || '').toLowerCase().includes(q) ||
        (r.job_id || '').toLowerCase().includes(q)
      );
    });
  }, [data.reports, reportScopeFilter, statusFilter, searchQuery]);

  const filteredRisks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.riskAssessments.filter((r) => {
      if (riskLevelFilter !== 'ALL' && r.risk_level !== riskLevelFilter) return false;
      if (statusFilter !== 'ALL' && r.review_status !== statusFilter) return false;
      if (!q) return true;
      return (
        (r.jobs?.title || '').toLowerCase().includes(q) ||
        (r.job_id || '').toLowerCase().includes(q) ||
        JSON.stringify(r.detected_signals || []).toLowerCase().includes(q)
      );
    });
  }, [data.riskAssessments, riskLevelFilter, statusFilter, searchQuery]);

  const filteredDuplicates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.duplicateChecks.filter((d) => {
      if (statusFilter !== 'ALL' && d.review_status !== statusFilter) return false;
      if (!q) return true;
      return (
        (d.job_id || '').toLowerCase().includes(q) ||
        (d.possible_duplicate_job_id || '').toLowerCase().includes(q) ||
        JSON.stringify(d.detection_reason || {}).toLowerCase().includes(q)
      );
    });
  }, [data.duplicateChecks, statusFilter, searchQuery]);

  const activeRows =
    mode === 'reports'
      ? filteredReports
      : mode === 'risk'
      ? filteredRisks
      : filteredDuplicates;

  const { safePage, pagedItems: pagedRows } = paginateItems(
    activeRows,
    page,
    PAGE_SIZE
  );

  if (isLoading) {
    return <LoadingState fullHeight label={t('admin.loadingModeration', 'Loading moderation queue...')} />;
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
            ? mode === 'risk'
              ? t(
                  'admin.riskAdvisoryActiveNotice',
                  'Automated risk scores are strictly advisory. Review signals carefully before moderating a listing or account; no automated punishment is ever applied.'
                )
              : mode === 'reports'
              ? t(
                  'admin.reportsActiveNotice',
                  'Authorized job and user safety reports moderation active. All decisions require recorded notes when closing or dismissing.'
                )
              : t(
                  'admin.duplicatesActiveNotice',
                  'Duplicate job review active. Confirm or dismiss flagged pairs based on manual comparison.'
                )
            : mode === 'reports'
            ? t(
                'admin.reportsRlsNotice',
                'Client RLS limits job_reports reads to reporter_id = auth.uid(). Platform report review requires SUPABASE_SERVICE_ROLE_KEY on Express.'
              )
            : mode === 'risk'
            ? t(
                'admin.riskRlsNotice',
                'job_risk_assessments has no client SELECT/UPDATE policies. Risk review requires backend service-role authorization.'
              )
            : t(
                'admin.duplicatesRlsNotice',
                'job_duplicate_checks has no client SELECT/UPDATE policies. Duplicate review requires backend service-role authorization.'
              )}
        </p>
      </div>

      {/* Filters */}
      <Card padding="sm">
        <div className={mode === 'risk' || mode === 'reports' ? 'grid gap-3 md:grid-cols-3' : 'grid gap-3 sm:grid-cols-2'}>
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
            placeholder={
              mode === 'reports'
                ? t('admin.searchReportsPlaceholder', 'Search report reason, user, description, or job...')
                : mode === 'risk'
                ? t('admin.searchRiskPlaceholder', 'Search job title, ID, or risk signal...')
                : t('admin.searchDuplicatesPlaceholder', 'Search job ID or detection reason...')
            }
            ariaLabel={`Search ${mode}`}
          />

          {mode === 'reports' ? (
            <Select
              name="reportScopeFilter"
              value={reportScopeFilter}
              options={[
                { value: 'ALL', label: t('admin.allReportScopes', 'All report types (Job & User)') },
                { value: 'JOB_REPORT', label: t('admin.scopeJobReports', 'Job reports') },
                { value: 'USER_REPORT', label: t('admin.scopeUserReports', 'User reports') },
              ]}
              onChange={(e) => {
                setReportScopeFilter(e.target.value);
                setPage(1);
              }}
            />
          ) : null}

          {mode === 'risk' ? (
            <Select
              name="riskLevelFilter"
              value={riskLevelFilter}
              options={[
                { value: 'ALL', label: t('admin.allRiskLevels', 'All risk levels') },
                ...RISK_LEVELS.map((lvl) => ({ value: lvl, label: formatEnumLabel(lvl, t) })),
              ]}
              onChange={(e) => {
                setRiskLevelFilter(e.target.value);
                setPage(1);
              }}
            />
          ) : null}

          <Select
            name="moderationStatusFilter"
            value={statusFilter}
            options={[
              { value: 'ALL', label: t('admin.allReviewStatuses', 'All review statuses') },
              ...(mode === 'reports'
                ? REPORT_STATUSES
                : mode === 'risk'
                ? RISK_REVIEW_STATUSES
                : DUPLICATE_REVIEW_STATUSES
              ).map((s) => ({ value: s, label: formatEnumLabel(s, t) })),
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {/* Queue Rows */}
      {mode === 'reports' ? (
        pagedRows.length === 0 ? (
          <EmptyState
            icon={FileWarning}
            title={t('admin.noReportsFound', 'No matching safety reports')}
            description={t(
              'admin.noReportsFoundDesc',
              'Submitted job and user reports matching your filters will appear here.'
            )}
          />
        ) : (
          <div className="space-y-3">
            {pagedRows.map((report) => {
              const scope = report.report_scope || (report.job_id ? 'JOB_REPORT' : 'USER_REPORT');
              return (
                <Card key={report.id} padding="md">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="warning">{formatEnumLabel(report.report_status, t)}</Badge>
                        <Badge variant={scope === 'JOB_REPORT' ? 'primary' : 'navy'}>
                          {scope === 'JOB_REPORT'
                            ? t('admin.scopeJobReportBadge', 'Job Report')
                            : t('admin.scopeUserReportBadge', 'User Report')}
                        </Badge>
                        <span className="text-xs text-slate-500">
                          {formatDate(report.created_at, language)}
                        </span>
                      </div>
                      <h3 className="mt-2 text-sm font-semibold text-slate-900">
                        {report.jobs?.title ||
                          report.reported_user_name ||
                          `ID: ${report.job_id || report.reported_user_id || 'N/A'}`}
                      </h3>
                      <p className="mt-1 text-xs font-medium text-slate-700">
                        {t('admin.reasonPrefix', 'Reason')}: {formatEnumLabel(report.reason, t)}
                        {report.reporter_name ? ` · ${t('admin.reporterPrefix', 'Reporter')}: ${report.reporter_name}` : ''}
                      </p>
                      {report.description ? (
                        <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                          {report.description}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={Eye}
                        onClick={() => openDetailModal('report', report)}
                      >
                        {t('admin.inspectBtn', 'Inspect')}
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      {mode === 'risk' ? (
        pagedRows.length === 0 ? (
          <EmptyState
            icon={ShieldAlert}
            title={t('adminPanel.noRiskTitle', 'No risk assessments accessible')}
            description={t('adminPanel.noRiskDesc', 'public.job_risk_assessments has RLS enabled with no client SELECT policy; backend admin access is required.')}
          />
        ) : (
          <div className="space-y-3">
            {pagedRows.map((risk) => (
              <Card key={risk.id} padding="md">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant={risk.risk_level === 'HIGH' ? 'danger' : 'warning'}>
                        {risk.risk_level} ({risk.risk_score})
                      </Badge>
                      <Badge variant="neutral">{formatEnumLabel(risk.review_status)}</Badge>
                    </div>
                    <p className="mt-2 text-sm font-semibold text-slate-900">
                      {risk.jobs?.title || risk.job_id}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={Eye}
                    onClick={() => openDetailModal('risk', risk)}
                  >
                    Signals
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )
      ) : null}

      {mode === 'duplicates' ? (
        pagedRows.length === 0 ? (
          <EmptyState
            icon={CopyCheck}
            title={t('adminPanel.noDupTitle', 'No duplicate checks accessible')}
            description={t('adminPanel.noDupDesc', 'public.job_duplicate_checks has RLS enabled with no client SELECT policy; backend admin access is required.')}
          />
        ) : (
          <div className="space-y-3">
            {pagedRows.map((dup) => (
              <Card key={dup.id} padding="md">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <div>
                    <Badge variant="neutral">{formatEnumLabel(dup.review_status)}</Badge>
                    <p className="mt-1.5 font-semibold text-slate-900">
                      Similarity: {dup.similarity_score}%
                    </p>
                    <p className="text-slate-500">
                      Job {dup.job_id} vs {dup.possible_duplicate_job_id}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={Eye}
                    onClick={() => openDetailModal('duplicate', dup)}
                  >
                    Details
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )
      ) : null}

      <AdminPagination
        page={safePage}
        totalItems={activeRows.length}
        pageSize={PAGE_SIZE}
        onPageChange={setPage}
      />

      <Modal
        isOpen={Boolean(selectedDetail)}
        onClose={() => {
          if (!isSavingDecision) setSelectedDetail(null);
        }}
        title={t('adminPanel.moderationDetailTitle', 'Moderation Record Detail')}
        maxWidth="max-w-lg"
      >
        {selectedDetail ? (
          <div className="space-y-4 text-xs text-slate-700">
            <pre className="max-h-60 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px]">
              {JSON.stringify(selectedDetail.item, null, 2)}
            </pre>

            {decisionError ? (
              <p role="alert" className="rounded border border-red-200 bg-red-50 p-2 text-red-800">
                {decisionError}
              </p>
            ) : null}
            {decisionSuccess ? (
              <p role="status" className="flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 p-2 text-emerald-900">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                {decisionSuccess}
              </p>
            ) : null}

            {canModerate ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setDecisionError('');
                  setDecisionSuccess('');
                  if (
                    selectedDetail.type === 'report' &&
                    ['RESOLVED', 'DISMISSED'].includes(decisionStatus) &&
                    !decisionNotes.trim()
                  ) {
                    setDecisionError(
                      t(
                        'admin.reportNotesRequired',
                        'Moderation decision notes are required when resolving or dismissing a report.'
                      )
                    );
                    return;
                  }
                  if (!pendingConfirm) {
                    setPendingConfirm(true);
                    return;
                  }
                  setIsSavingDecision(true);
                  try {
                    if (selectedDetail.type === 'report') {
                      await adminUpdateReportStatus({
                        reportId: selectedDetail.item.id,
                        reportStatus: decisionStatus,
                        notes: decisionNotes,
                      });
                    } else if (selectedDetail.type === 'risk') {
                      await adminUpdateRiskReview({
                        riskId: selectedDetail.item.id,
                        reviewStatus: decisionStatus,
                        notes: decisionNotes,
                      });
                    } else {
                      await adminUpdateDuplicateReview({
                        duplicateId: selectedDetail.item.id,
                        reviewStatus: decisionStatus,
                        notes: decisionNotes,
                      });
                    }
                    await reloadQueue();
                    setPendingConfirm(false);
                    setDecisionSuccess(
                      t('admin.moderationSavedSuccess', 'Decision recorded and written to audit_logs.')
                    );
                  } catch (err) {
                    setDecisionError(err?.message || t('admin.moderationSaveErr', 'Unable to save moderation decision.'));
                  } finally {
                    setIsSavingDecision(false);
                  }
                }}
                className="space-y-3 border-t border-slate-200 pt-3"
              >
                <Select
                  name="moderationDecisionStatus"
                  label={t('admin.updateReviewStatusLabel', 'Update Review Status')}
                  value={decisionStatus}
                  options={(selectedDetail.type === 'report'
                    ? REPORT_STATUSES
                    : selectedDetail.type === 'risk'
                    ? RISK_REVIEW_STATUSES
                    : DUPLICATE_REVIEW_STATUSES
                  ).map((s) => ({ value: s, label: formatEnumLabel(s, t) }))}
                  onChange={(e) => {
                    setPendingConfirm(false);
                    setDecisionStatus(e.target.value);
                  }}
                />
                <textarea
                  rows={2}
                  value={decisionNotes}
                  onChange={(e) => setDecisionNotes(e.target.value)}
                  placeholder={t(
                    'admin.moderationNotesPlaceholder',
                    'Decision notes / reason (required for Resolved or Dismissed reports)...'
                  )}
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0A66C2] focus:outline-none"
                />
                {pendingConfirm ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
                    <p className="font-semibold text-amber-900">
                      {t('admin.confirmModDecisionPrompt', 'Confirm recording this moderation decision?')}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" variant="primary" size="sm" disabled={isSavingDecision}>
                        {isSavingDecision ? t('buttons.saving', 'Saving...') : t('buttons.confirm', 'Confirm')}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isSavingDecision}
                        onClick={() => setPendingConfirm(false)}
                      >
                        {t('buttons.cancel', 'Cancel')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex justify-end">
                    <Button type="submit" variant="primary" size="sm" disabled={isSavingDecision}>
                      {t('admin.saveDecisionBtn', 'Save Decision')}
                    </Button>
                  </div>
                )}
              </form>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" disabled>
                    {selectedDetail.type === 'report'
                      ? 'Mark Resolved / Dismissed (Unavailable)'
                      : selectedDetail.type === 'risk'
                      ? 'Approve / Flag Listing (Unavailable)'
                      : 'Confirm Duplicate / Dismiss (Unavailable)'}
                  </Button>
                </div>
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                  Moderation status updates require <code>SUPABASE_SERVICE_ROLE_KEY</code>{' '}
                  configured on the Express backend.
                </p>
              </>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
