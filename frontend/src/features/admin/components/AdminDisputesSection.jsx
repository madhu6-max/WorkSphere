import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  Scale,
  ShieldAlert,
} from 'lucide-react';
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
  ADMIN_RESOLVABLE_DISPUTE_STATUSES,
  DISPUTE_STATUSES,
  fetchAdminDisputes,
  resolveEmploymentDispute,
} from '../services/adminService';
import { formatDate, formatEnumLabel, paginateItems } from '../../../shared/utils/formatters';

const DISPUTE_CATEGORIES = [
  'UNPAID_WAGES',
  'FALSE_JOB_DESCRIPTION',
  'WORKPLACE_MISCONDUCT',
  'CONTRACT_VIOLATION',
  'UNFAIR_CANCELLATION',
  'SAFETY_CONCERN',
  'OTHER',
];

const STATUS_BADGE = {
  OPEN: 'warning',
  UNDER_REVIEW: 'primary',
  WAITING_FOR_RESPONSE: 'warning',
  ESCALATED: 'danger',
  RESOLVED: 'success',
  REJECTED: 'danger',
  WITHDRAWN: 'neutral',
};

/**
 * Employment Dispute Management backed by public.employment_disputes
 * and the ADMIN-only `resolve_employment_dispute` RPC (migration 009).
 */
export function AdminDisputesSection() {
  const { t, language } = useLanguage();
  const [disputes, setDisputes] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [selectedDisputeId, setSelectedDisputeId] = useState(null);
  const [nextStatus, setNextStatus] = useState('UNDER_REVIEW');
  const [adminNotes, setAdminNotes] = useState('');
  const [resolutionText, setResolutionText] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState(false);
  const [modalError, setModalError] = useState('');
  const [isResolving, setIsResolving] = useState(false);

  const loadDisputes = useCallback(async () => {
    const rows = await fetchAdminDisputes();
    setDisputes(rows);
  }, []);

  useEffect(() => {
    let active = true;

    fetchAdminDisputes()
      .then((rows) => {
        if (!active) return;
        setDisputes(rows);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Unable to load employment disputes.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const filteredDisputes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return disputes.filter((d) => {
      if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && d.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        (d.title || '').toLowerCase().includes(q) ||
        (d.description || '').toLowerCase().includes(q) ||
        (d.id || '').toLowerCase().includes(q) ||
        (d.employment_record_id || '').toLowerCase().includes(q)
      );
    });
  }, [disputes, statusFilter, categoryFilter, searchQuery]);

  const { safePage, pagedItems: pagedDisputes } = paginateItems(
    filteredDisputes,
    page,
    10
  );

  const selectedDispute = useMemo(
    () => disputes.find((d) => d.id === selectedDisputeId) || null,
    [disputes, selectedDisputeId]
  );

  const openDisputeModal = (dispute) => {
    setSelectedDisputeId(dispute.id);
    setNextStatus(
      dispute.status === 'OPEN' ? 'UNDER_REVIEW' : dispute.status
    );
    setAdminNotes(dispute.admin_notes || '');
    setResolutionText(dispute.resolution || '');
    setPendingConfirm(false);
    setModalError('');
  };

  const handleDecisionRequest = (event) => {
    event.preventDefault();
    setModalError('');

    if (
      ['RESOLVED', 'REJECTED'].includes(nextStatus) &&
      !resolutionText.trim()
    ) {
      setModalError(
        'A resolution explanation is required before resolving or rejecting a dispute.'
      );
      return;
    }

    if (['RESOLVED', 'REJECTED'].includes(nextStatus) && !pendingConfirm) {
      setPendingConfirm(true);
      return;
    }

    executeResolution();
  };

  const executeResolution = async () => {
    if (!selectedDispute) return;
    setModalError('');
    setIsResolving(true);
    try {
      await resolveEmploymentDispute({
        disputeId: selectedDispute.id,
        newStatus: nextStatus,
        adminNotes,
        resolution: resolutionText,
      });
      await loadDisputes();
      setSuccessMsg(
        `Updated dispute "${selectedDispute.title}" to ${formatEnumLabel(nextStatus)}.`
      );
      setPendingConfirm(false);
      setSelectedDisputeId(null);
    } catch (err) {
      setModalError(err?.message || 'Unable to update dispute.');
    } finally {
      setIsResolving(false);
    }
  };

  if (isLoading) {
    return <LoadingState fullHeight label={t('admin.loadingDisputes', 'Loading employment disputes...')} />;
  }

  if (error) {
    return (
      <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <p>{error}</p>
      </div>
    );
  }

  const isClosed = Boolean(
    selectedDispute &&
      ['RESOLVED', 'REJECTED', 'WITHDRAWN'].includes(selectedDispute.status)
  );

  return (
    <div className="space-y-5">
      {successMsg ? (
        <div role="status" className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <p>{successMsg}</p>
        </div>
      ) : null}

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
            placeholder={t('admin.searchDisputesPlaceholder', 'Search by title, description, or ID...')}
            ariaLabel={t('admin.searchDisputesAria', 'Search disputes')}
          />

          <Select
            name="disputeStatusFilter"
            value={statusFilter}
            options={[
              { value: 'ALL', label: t('admin.allStatusesOption', 'All statuses ({count})', { count: disputes.length }) },
              ...DISPUTE_STATUSES.map((s) => ({
                value: s,
                label: formatEnumLabel(s, t),
              })),
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          />

          <Select
            name="disputeCategoryFilter"
            value={categoryFilter}
            options={[
              { value: 'ALL', label: t('admin.allCategoriesFilter', 'All categories') },
              ...DISPUTE_CATEGORIES.map((c) => ({
                value: c,
                label: formatEnumLabel(c, t),
              })),
            ]}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {filteredDisputes.length === 0 ? (
        <EmptyState
          icon={Scale}
          title={
            disputes.length === 0
              ? t('admin.noDisputesSubmitted', 'No employment disputes submitted')
              : t('admin.noDisputesMatched', 'No disputes match your filters')
          }
          description={t(
            'admin.noDisputesDesc',
            'Employment disputes submitted by workers or recruiters appear here for admin review and resolution.'
          )}
        />
      ) : (
        <div className="space-y-3">
          {pagedDisputes.map((dispute) => (
            <Card key={dispute.id} padding="md">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={STATUS_BADGE[dispute.status] || 'neutral'}>
                      {formatEnumLabel(dispute.status, t)}
                    </Badge>
                    <Badge variant="neutral">{formatEnumLabel(dispute.category, t)}</Badge>
                    <span className="text-xs text-slate-500">
                      {t('admin.filedPrefix', 'Filed')} {formatDate(dispute.created_at, language)}
                    </span>
                  </div>

                  <h3 className="mt-2 text-base font-semibold text-[#0F2942]">
                    {dispute.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
                    {dispute.description}
                  </p>
                  <p className="mt-1.5 font-mono text-[11px] text-slate-400">
                    {t('admin.employmentIdPrefix', 'Employment')}: {dispute.employment_record_id}
                  </p>
                </div>

                <Button
                  variant={
                    ['RESOLVED', 'REJECTED', 'WITHDRAWN'].includes(dispute.status)
                      ? 'outline'
                      : 'primary'
                  }
                  size="sm"
                  leftIcon={Eye}
                  onClick={() => openDisputeModal(dispute)}
                >
                  {['RESOLVED', 'REJECTED', 'WITHDRAWN'].includes(dispute.status)
                    ? t('admin.viewResolutionBtn', 'View Resolution')
                    : t('admin.reviewResolveBtn', 'Review & Resolve')}
                </Button>
              </div>
            </Card>
          ))}

          <AdminPagination
            page={safePage}
            totalItems={filteredDisputes.length}
            pageSize={10}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Dispute Detail & Resolution Modal */}
      <Modal
        isOpen={Boolean(selectedDispute)}
        onClose={() => {
          if (!isResolving) setSelectedDisputeId(null);
        }}
        title={selectedDispute ? selectedDispute.title : 'Dispute Details'}
        description={
          selectedDispute
            ? `${formatEnumLabel(selectedDispute.category)} · Filed ${formatDate(
                selectedDispute.created_at
              )}`
            : undefined
        }
        maxWidth="max-w-2xl"
      >
        {selectedDispute ? (
          <div className="max-h-[75vh] space-y-5 overflow-y-auto pr-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={STATUS_BADGE[selectedDispute.status] || 'neutral'}>
                {formatEnumLabel(selectedDispute.status)}
              </Badge>
              <span className="text-slate-500">
                Dispute ID: <code>{selectedDispute.id}</code>
              </span>
            </div>

            <dl className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">{t('adminPanel.employmentRecordId', 'Employment Record ID')}</dt>
                <dd className="mt-0.5 font-mono text-[11px] text-slate-800">
                  {selectedDispute.employment_record_id}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('adminPanel.evidenceFiles', 'Evidence Files')}</dt>
                <dd className="mt-0.5 text-slate-800">
                  {selectedDispute.evidence_paths?.length || 0} path(s)
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('adminPanel.reporterId', 'Reporter ID')}</dt>
                <dd className="mt-0.5 font-mono text-[11px] text-slate-800">
                  {selectedDispute.reporter_id}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('adminPanel.reportedUserId', 'Reported User ID')}</dt>
                <dd className="mt-0.5 font-mono text-[11px] text-slate-800">
                  {selectedDispute.reported_user_id}
                </dd>
              </div>
            </dl>

            <div>
              <p className="font-semibold uppercase tracking-wider text-slate-500">
                Dispute Description
              </p>
              <p className="mt-1.5 whitespace-pre-line rounded-lg border border-slate-200 bg-white p-3 leading-relaxed text-slate-700">
                {selectedDispute.description}
              </p>
            </div>

            {isClosed ? (
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="font-semibold text-slate-900">{t('adminPanel.resolutionOutcome', 'Resolution Outcome')}</p>
                <p className="text-slate-700">
                  <strong>{t('adminPanel.resolutionPrefix', 'Resolution:')}</strong> {selectedDispute.resolution || '—'}
                </p>
                {selectedDispute.admin_notes ? (
                  <p className="text-slate-600">
                    <strong>{t('adminPanel.adminNotesPrefix', 'Admin Notes:')}</strong> {selectedDispute.admin_notes}
                  </p>
                ) : null}
                {selectedDispute.resolved_at ? (
                  <p className="text-slate-500">
                    Resolved on {formatDate(selectedDispute.resolved_at)}
                    {selectedDispute.resolved_by
                      ? ` by ${selectedDispute.resolved_by}`
                      : ''}
                  </p>
                ) : null}
              </div>
            ) : (
              <form
                onSubmit={handleDecisionRequest}
                className="space-y-4 border-t border-slate-200 pt-4"
              >
                <p className="font-semibold uppercase tracking-wider text-slate-500">
                  Admin Resolution Workflow (<code>resolve_employment_dispute</code>)
                </p>

                {modalError ? (
                  <div role="alert" className="flex items-start gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-red-800">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                    <p>{modalError}</p>
                  </div>
                ) : null}

                <Select
                  name="nextStatus"
                  label={t('adminPanel.updateStatusTo', 'Update status to')}
                  value={nextStatus}
                  options={ADMIN_RESOLVABLE_DISPUTE_STATUSES.map((s) => ({
                    value: s,
                    label: formatEnumLabel(s, t),
                  }))}
                  onChange={(e) => {
                    setPendingConfirm(false);
                    setNextStatus(e.target.value);
                  }}
                />

                <div>
                  <label htmlFor="dispute-admin-notes" className="block text-sm font-medium text-slate-700">
                    Admin notes (optional)
                  </label>
                  <textarea
                    id="dispute-admin-notes"
                    rows={2}
                    value={adminNotes}
                    onChange={(e) => setAdminNotes(e.target.value)}
                    placeholder={t('adminPanel.internalNotesPlaceholder', 'Internal review notes...')}
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0A66C2] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="dispute-resolution" className="block text-sm font-medium text-slate-700">
                    Resolution explanation{' '}
                    {['RESOLVED', 'REJECTED'].includes(nextStatus) ? (
                      <span className="text-red-600">*</span>
                    ) : (
                      <span className="text-xs font-normal text-slate-500">(Optional for intermediate statuses)</span>
                    )}
                  </label>
                  <textarea
                    id="dispute-resolution"
                    rows={3}
                    value={resolutionText}
                    onChange={(e) => {
                      setPendingConfirm(false);
                      setResolutionText(e.target.value);
                    }}
                    placeholder={t('adminPanel.resolutionNotesPlaceholder', 'Explain the final decision or current investigation finding...')}
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0A66C2] focus:outline-none"
                  />
                </div>

                {pendingConfirm ? (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">
                          Confirm final status: {formatEnumLabel(nextStatus)}
                        </p>
                        <p className="mt-0.5">
                          Once a dispute is marked <code>RESOLVED</code> or{' '}
                          <code>REJECTED</code>, it cannot be reopened by{' '}
                          <code>resolve_employment_dispute</code>.
                        </p>
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="flex justify-end gap-2.5">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isResolving}
                    onClick={() => {
                      if (pendingConfirm) {
                        setPendingConfirm(false);
                      } else {
                        setSelectedDisputeId(null);
                      }
                    }}
                  >
                    {pendingConfirm ? 'Edit Decision' : 'Cancel'}
                  </Button>
                  <Button
                    type="submit"
                    variant={pendingConfirm ? 'danger' : 'primary'}
                    size="sm"
                    disabled={isResolving}
                  >
                    {isResolving
                      ? 'Submitting...'
                      : pendingConfirm
                      ? `Confirm ${formatEnumLabel(nextStatus)}`
                      : 'Submit Decision'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
