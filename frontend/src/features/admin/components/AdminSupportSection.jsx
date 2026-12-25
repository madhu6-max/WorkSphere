import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, LifeBuoy } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  adminUpdateSupportRequest,
  fetchAdminSupportRequests,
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

const SUPPORT_STATUS_OPTIONS = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];

function getSupportStatusVariant(status) {
  if (status === 'RESOLVED' || status === 'CLOSED') return 'success';
  if (status === 'IN_PROGRESS') return 'primary';
  return 'warning';
}

/**
 * Admin Support Requests queue backed by public.support_requests (Migration 021)
 * and Express `/api/admin/support-requests`.
 */
export function AdminSupportSection({ canModerate = false }) {
  const { t, language } = useLanguage();
  const [tickets, setTickets] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [selectedTicket, setSelectedTicket] = useState(null);
  const [nextStatus, setNextStatus] = useState('IN_PROGRESS');
  const [adminNotes, setAdminNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  useEffect(() => {
    let active = true;
    fetchAdminSupportRequests()
      .then((rows) => {
        if (!active) return;
        setTickets(Array.isArray(rows) ? rows : []);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err?.message ||
            t('admin.supportLoadErr', 'Unable to load support requests.')
        );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((ticket) => {
      if (statusFilter !== 'ALL' && ticket.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (ticket.subject || '').toLowerCase().includes(q) ||
        (ticket.contact_name || '').toLowerCase().includes(q) ||
        (ticket.reply_email || '').toLowerCase().includes(q) ||
        (ticket.topic || '').toLowerCase().includes(q) ||
        (ticket.message || '').toLowerCase().includes(q)
      );
    });
  }, [tickets, statusFilter, searchQuery]);

  const { safePage, pagedItems: pagedTickets } = paginateItems(
    filteredTickets,
    page,
    8
  );

  const handleOpenTicket = (ticket) => {
    setSelectedTicket(ticket);
    setNextStatus(ticket.status || 'IN_PROGRESS');
    setAdminNotes(ticket.admin_notes || '');
    setActionError('');
  };

  const handleUpdateTicket = async (e) => {
    e.preventDefault();
    if (!selectedTicket) return;
    setActionError('');
    setActionSuccess('');
    setIsSaving(true);
    try {
      const res = await adminUpdateSupportRequest({
        supportId: selectedTicket.id,
        status: nextStatus,
        adminNotes: adminNotes.trim() || null,
      });
      const updated = res?.data;
      if (updated) {
        setTickets((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
      }
      setActionSuccess(
        t('admin.supportUpdatedSuccess', 'Support ticket status updated and recorded in audit logs.')
      );
      setSelectedTicket(null);
    } catch (err) {
      setActionError(
        err?.message || t('admin.supportUpdateErr', 'Unable to update support ticket.')
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <LoadingState
        fullHeight
        label={t('admin.loadingSupport', 'Loading support requests...')}
      />
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
      >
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
                'admin.supportBackendActiveNotice',
                'Support ticket administration is active via Express backend and Migration 021 (public.support_requests).'
              )
            : t(
                'admin.supportBackendMissingNotice',
                'Updating cross-user support tickets requires SUPABASE_SERVICE_ROLE_KEY on the Express backend and Migration 021.'
              )}
        </p>
      </div>

      {actionSuccess ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <p>{actionSuccess}</p>
        </div>
      ) : null}

      <Card padding="sm">
        <div className="grid gap-3 md:grid-cols-2">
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
            placeholder={t(
              'admin.searchSupportPlaceholder',
              'Search subject, contact name, email, or topic...'
            )}
            ariaLabel={t('admin.searchSupportAria', 'Search support requests')}
          />
          <Select
            name="supportStatusFilter"
            value={statusFilter}
            options={[
              { value: 'ALL', label: t('admin.allStatuses', 'All statuses') },
              ...SUPPORT_STATUS_OPTIONS.map((s) => ({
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

      {filteredTickets.length === 0 ? (
        <EmptyState
          icon={LifeBuoy}
          title={t('admin.noSupportFound', 'No support requests found')}
          description={t(
            'admin.noSupportFoundDesc',
            'Submitted user support tickets matching your filters will appear here.'
          )}
        />
      ) : (
        <div className="space-y-3">
          {pagedTickets.map((ticket) => (
            <Card key={ticket.id} padding="md">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={getSupportStatusVariant(ticket.status)}>
                      {formatEnumLabel(ticket.status, t)}
                    </Badge>
                    <Badge variant="neutral">{ticket.topic}</Badge>
                    <span className="text-xs text-slate-500">
                      {formatDate(ticket.created_at, language)}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#0F2942]">{ticket.subject}</p>
                  <p className="text-xs text-slate-600">
                    {ticket.contact_name} ({ticket.reply_email})
                  </p>
                  <p className="line-clamp-2 text-xs text-slate-600">{ticket.message}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleOpenTicket(ticket)}
                >
                  {t('admin.reviewTicketBtn', 'Review Ticket')}
                </Button>
              </div>
            </Card>
          ))}
          <AdminPagination
            totalItems={filteredTickets.length}
            currentPage={safePage}
            pageSize={8}
            onPageChange={setPage}
          />
        </div>
      )}

      {selectedTicket ? (
        <Modal
          isOpen
          onClose={() => setSelectedTicket(null)}
          title={t('admin.reviewTicketModalTitle', 'Review Support Request')}
          size="md"
        >
          <form onSubmit={handleUpdateTicket} className="space-y-4 text-xs text-slate-700">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
              <p className="font-semibold text-slate-900">{selectedTicket.subject}</p>
              <p className="text-slate-600">
                {selectedTicket.contact_name} ({selectedTicket.reply_email}) · {selectedTicket.topic}
              </p>
              <p className="mt-2 whitespace-pre-line text-slate-800">{selectedTicket.message}</p>
            </div>

            {actionError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <p>{actionError}</p>
              </div>
            ) : null}

            <Select
              name="adminTicketStatus"
              label={t('admin.ticketStatusLabel', 'Ticket Status')}
              value={nextStatus}
              options={SUPPORT_STATUS_OPTIONS.map((s) => ({
                value: s,
                label: formatEnumLabel(s, t),
              }))}
              onChange={(e) => setNextStatus(e.target.value)}
            />

            <div className="space-y-1.5">
              <label
                htmlFor="admin-ticket-notes"
                className="block text-sm font-medium text-slate-700"
              >
                {t('admin.ticketNotesLabel', 'Internal Admin Notes')}
              </label>
              <textarea
                id="admin-ticket-notes"
                rows={3}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder={t(
                  'admin.ticketNotesPlaceholder',
                  'Internal resolution summary (never exposed to ordinary users)...'
                )}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSelectedTicket(null)}
              >
                {t('common.cancel', 'Cancel')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!canModerate}
                isLoading={isSaving}
              >
                {t('admin.saveTicketBtn', 'Save Decision')}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
