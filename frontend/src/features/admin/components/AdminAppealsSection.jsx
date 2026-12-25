import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, Gavel, Info } from 'lucide-react';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { Modal } from '../../../shared/components/common/Modal';
import { SearchBar } from '../../../shared/components/common/SearchBar';
import { Select } from '../../../shared/components/common/Select';
import { AdminPagination } from './AdminPagination';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  APPEAL_STATUSES,
  adminUpdateAppealDecision,
  fetchAdminAppeals,
} from '../services/adminService';
import { formatDate, formatEnumLabel, paginateItems } from '../../../shared/utils/formatters';

const STATUS_BADGE = {
  PENDING: 'warning',
  UNDER_REVIEW: 'primary',
  APPROVED: 'success',
  REJECTED: 'danger',
};

/**
 * Moderation Appeals section backed by public.moderation_appeals.
 */
export function AdminAppealsSection({ canModerate = false }) {
  const { t, language } = useLanguage();
  const [appeals, setAppeals] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [selectedAppeal, setSelectedAppeal] = useState(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [pendingDecision, setPendingDecision] = useState(null); // 'APPROVED' | 'REJECTED' | null
  const [decisionError, setDecisionError] = useState('');
  const [decisionSuccess, setDecisionSuccess] = useState('');
  const [isSavingDecision, setIsSavingDecision] = useState(false);

  const reloadAppeals = useCallback(async () => {
    const rows = await fetchAdminAppeals();
    setAppeals(rows);
  }, []);

  useEffect(() => {
    let active = true;

    fetchAdminAppeals()
      .then((rows) => {
        if (!active) return;
        setAppeals(rows);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Unable to load moderation appeals.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const filteredAppeals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return appeals.filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (a.reason || '').toLowerCase().includes(q) ||
        (a.details || '').toLowerCase().includes(q) ||
        (a.jobs?.title || '').toLowerCase().includes(q)
      );
    });
  }, [appeals, statusFilter, searchQuery]);

  const { safePage, pagedItems: pagedAppeals } = paginateItems(
    filteredAppeals,
    page,
    10
  );

  if (isLoading) {
    return <LoadingState fullHeight label={t('admin.loadingAppeals', 'Loading moderation appeals...')} />;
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
                'admin.appealsBackendActiveNotice',
                'Authorized moderation appeals review active. Approving or rejecting notifies the appellant and writes an immutable audit log entry.'
              )
            : t(
                'admin.appealsRlsNotice',
                'public.moderation_appeals allows client reads/writes only for user_id = auth.uid(). Cross-user appeal decisions require SUPABASE_SERVICE_ROLE_KEY on Express.'
              )}
        </p>
      </div>

      <Card padding="sm">
        <div className="grid gap-3 sm:grid-cols-2">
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
            placeholder={t('admin.searchAppealsPlaceholder', 'Search appeals by reason, details, or job...')}
            ariaLabel={t('admin.searchAppealsAria', 'Search moderation appeals')}
          />
          <Select
            name="appealStatusFilter"
            value={statusFilter}
            options={[
              { value: 'ALL', label: t('admin.allAppealStatuses', 'All appeal statuses') },
              ...APPEAL_STATUSES.map((s) => ({
                value: s,
                label: formatEnumLabel(s, t),
              })),
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {filteredAppeals.length === 0 ? (
        <EmptyState
          icon={Gavel}
          title={t('admin.noAppealsMatched', 'No matching moderation appeals')}
          description={t(
            'admin.noAppealsMatchedDesc',
            'Submitted moderation appeals matching your filters will appear here.'
          )}
        />
      ) : (
        <div className="space-y-3">
          {pagedAppeals.map((appeal) => (
            <Card key={appeal.id} padding="md">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={STATUS_BADGE[appeal.status] || 'neutral'}>
                      {formatEnumLabel(appeal.status, t)}
                    </Badge>
                    <Badge variant={appeal.job_id ? 'primary' : 'navy'}>
                      {appeal.job_id ? 'Job Review' : 'Account Review'}
                    </Badge>
                    <span className="text-xs text-[var(--ws-text-muted)]">
                      {formatDate(appeal.created_at, language)}
                    </span>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-[var(--ws-text)]">
                    {appeal.appellant_business_name || appeal.appellant_name || `User ${String(appeal.user_id || '').slice(0, 8)}`}
                    {' — '}
                    {appeal.reason}
                  </h3>
                  {appeal.jobs?.title ? (
                    <p className="mt-0.5 text-xs text-[var(--ws-text-secondary)]">
                      {t('admin.relatedJobPrefix', 'Related job')}: {appeal.jobs.title}
                    </p>
                  ) : null}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={Eye}
                  onClick={() => {
                    setDecisionError('');
                    setDecisionSuccess('');
                    setPendingDecision(null);
                    setAdminNotes(appeal.admin_notes || '');
                    setSelectedAppeal(appeal);
                  }}
                >
                  {t('admin.inspectBtn', 'Inspect')}
                </Button>
              </div>
            </Card>
          ))}

          <AdminPagination
            page={safePage}
            totalItems={filteredAppeals.length}
            pageSize={10}
            onPageChange={setPage}
          />
        </div>
      )}

      <Modal
        isOpen={Boolean(selectedAppeal)}
        onClose={() => setSelectedAppeal(null)}
        title={t('adminPanel.appealDetailTitle', 'Moderation Appeal Detail')}
        maxWidth="max-w-lg"
      >
        {selectedAppeal ? (
          <div className="space-y-3 text-xs text-slate-700">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={STATUS_BADGE[selectedAppeal.status] || 'neutral'}>
                {formatEnumLabel(selectedAppeal.status, t)}
              </Badge>
              <Badge variant={selectedAppeal.job_id ? 'primary' : 'navy'}>
                {selectedAppeal.job_id ? 'Job Decision Review' : 'Account Decision Review'}
              </Badge>
            </div>
            <p className="font-semibold text-[var(--ws-text)]">
              Applicant: {selectedAppeal.appellant_business_name || selectedAppeal.appellant_name || selectedAppeal.user_id}
            </p>
            {selectedAppeal.jobs?.title ? (
              <p className="text-[var(--ws-text-secondary)]">
                <strong>{t('adminPanel.jobPrefix', 'Job:')}</strong> {selectedAppeal.jobs.title}
              </p>
            ) : null}
            <p className="rounded border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3 text-[var(--ws-text)]">
              {selectedAppeal.details || 'No additional details submitted.'}
            </p>
            {selectedAppeal.admin_notes ? (
              <p>
                <strong>{t('adminPanel.adminNotesPrefix', 'Admin notes:')}</strong> {selectedAppeal.admin_notes}
              </p>
            ) : null}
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
              <div className="space-y-3 border-t border-slate-200 pt-3">
                <textarea
                  rows={2}
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder={t('admin.appealNotesPlaceholder', 'Required admin decision notes...')}
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0A66C2] focus:outline-none"
                />
                {pendingDecision ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
                    <p className="font-semibold text-amber-900">
                      {pendingDecision === 'APPROVED'
                        ? t('admin.confirmApproveAppeal', 'Confirm approving this moderation appeal?')
                        : t('admin.confirmRejectAppeal', 'Confirm rejecting this moderation appeal?')}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant={pendingDecision === 'APPROVED' ? 'primary' : 'danger'}
                        size="sm"
                        disabled={isSavingDecision}
                        onClick={async () => {
                          setDecisionError('');
                          setDecisionSuccess('');
                          setIsSavingDecision(true);
                          try {
                            await adminUpdateAppealDecision({
                              appealId: selectedAppeal.id,
                              status: pendingDecision,
                              adminNotes,
                            });
                            await reloadAppeals();
                            setPendingDecision(null);
                            setDecisionSuccess(
                              pendingDecision === 'APPROVED'
                                ? t('admin.appealApprovedSuccess', 'Appeal approved and logged.')
                                : t('admin.appealRejectedSuccess', 'Appeal rejected and logged.')
                            );
                          } catch (err) {
                            setDecisionError(err?.message || t('admin.appealDecisionErr', 'Unable to record appeal decision.'));
                          } finally {
                            setIsSavingDecision(false);
                          }
                        }}
                      >
                        {isSavingDecision ? t('buttons.saving', 'Saving...') : t('buttons.confirm', 'Confirm')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isSavingDecision}
                        onClick={() => setPendingDecision(null)}
                      >
                        {t('buttons.cancel', 'Cancel')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isSavingDecision}
                      onClick={async () => {
                        setDecisionError('');
                        setDecisionSuccess('');
                        setIsSavingDecision(true);
                        try {
                          await adminUpdateAppealDecision({
                            appealId: selectedAppeal.id,
                            status: 'UNDER_REVIEW',
                            adminNotes,
                          });
                          await reloadAppeals();
                          setDecisionSuccess('Marked Under Review.');
                        } catch (err) {
                          setDecisionError(err?.message || 'Unable to update appeal status.');
                        } finally {
                          setIsSavingDecision(false);
                        }
                      }}
                    >
                      Mark Under Review
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        if (!adminNotes.trim()) {
                          setDecisionError(t('admin.appealNotesRequired', 'Admin decision notes are required when approving or rejecting an appeal.'));
                          return;
                        }
                        setDecisionError('');
                        setPendingDecision('APPROVED');
                      }}
                    >
                      {t('admin.approveAppealBtn', 'Approve Appeal')}
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        if (!adminNotes.trim()) {
                          setDecisionError(t('admin.appealNotesRequired', 'Admin decision notes are required when approving or rejecting an appeal.'));
                          return;
                        }
                        setDecisionError('');
                        setPendingDecision('REJECTED');
                      }}
                    >
                      {t('admin.rejectAppealBtn', 'Reject Appeal')}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" size="sm" disabled>
                    Approve Appeal (Unavailable)
                  </Button>
                  <Button variant="danger" size="sm" disabled>
                    Reject Appeal (Unavailable)
                  </Button>
                </div>
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                  Appeal decision actions require <code>SUPABASE_SERVICE_ROLE_KEY</code>{' '}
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
