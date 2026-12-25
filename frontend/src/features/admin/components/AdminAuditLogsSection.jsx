import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, History, Info, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  adminReconcileFailedJobNotifications,
  fetchAdminAuditLogs,
} from '../services/adminService';
import {
  getPrototypeAuditLogs,
  subscribeToPrototypeChanges,
} from '../../profile-settings/services/prototypeStore';
import { formatDate, paginateItems } from '../../../shared/utils/formatters';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { Modal } from '../../../shared/components/common/Modal';
import { SearchBar } from '../../../shared/components/common/SearchBar';
import { Select } from '../../../shared/components/common/Select';
import { AdminPagination } from './AdminPagination';

/**
 * Read-only Audit Logs viewer backed by `public.audit_logs`.
 * Logs cannot be edited or deleted via the UI; sensitive metadata fields are
 * redacted server-side before returning.
 */
export function AdminAuditLogsSection({ canModerate = false }) {
  const { t, language } = useLanguage();
  const [logs, setLogs] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState(null);
  const [reconciling, setReconciling] = useState(false);
  const [reconcileResult, setReconcileResult] = useState(null);
  const [reconcileError, setReconcileError] = useState('');

  const handleReconcileNotifications = async () => {
    setReconciling(true);
    setReconcileError('');
    setReconcileResult(null);
    try {
      const res = await adminReconcileFailedJobNotifications(25);
      setReconcileResult(res?.data || { processed_jobs: 0, total_notified: 0, failed_retries: 0 });
    } catch (err) {
      setReconcileError(
        err?.message ||
          t('admin.reconcileFailedErr', 'Unable to reconcile failed job notifications.')
      );
    } finally {
      setReconciling(false);
    }
  };

  useEffect(() => {
    let active = true;

    const loadAudit = () => {
      const protoLogs = getPrototypeAuditLogs().map((log) => ({
        ...log,
        entity_type: 'PROTOTYPE_VERIFICATION',
        entity_id: log.target_user_id,
      }));

      fetchAdminAuditLogs()
        .then((rows) => {
          if (!active) return;
          setLogs([...protoLogs, ...rows]);
          setError('');
        })
        .catch((err) => {
          if (!active) return;
          if (protoLogs.length > 0) {
            setLogs(protoLogs);
            setError('');
          } else {
            setError(err?.message || t('admin.auditLoadErr', 'Unable to load audit logs.'));
          }
        })
        .finally(() => {
          if (active) setIsLoading(false);
        });
    };

    loadAudit();
    const unsub = subscribeToPrototypeChanges(loadAudit);

    return () => {
      active = false;
      unsub();
    };
  }, [t]);

  const entityTypes = useMemo(() => {
    const set = new Set();
    logs.forEach((l) => {
      if (l.entity_type) set.add(l.entity_type);
    });
    return Array.from(set);
  }, [logs]);

  const actionTypes = useMemo(() => {
    const set = new Set();
    logs.forEach((l) => {
      if (l.action) set.add(l.action);
    });
    return Array.from(set);
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((l) => {
      if (entityFilter !== 'ALL' && l.entity_type !== entityFilter) return false;
      if (actionFilter !== 'ALL' && l.action !== actionFilter) return false;
      if (!q) return true;
      return (
        (l.action || '').toLowerCase().includes(q) ||
        (l.entity_type || '').toLowerCase().includes(q) ||
        (l.entity_id || '').toLowerCase().includes(q) ||
        (l.actor_user_id || '').toLowerCase().includes(q) ||
        JSON.stringify(l.metadata || {}).toLowerCase().includes(q)
      );
    });
  }, [logs, entityFilter, actionFilter, searchQuery]);

  const { safePage, pagedItems: pagedLogs } = paginateItems(
    filteredLogs,
    page,
    10
  );

  if (isLoading) {
    return <LoadingState fullHeight label={t('admin.loadingAudit', 'Loading audit logs...')} />;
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
                'admin.auditBackendActiveNotice',
                'Immutable audit trail connected. Logs are strictly read-only and never expose secrets or access tokens.'
              )
            : t(
                'admin.auditRlsNotice',
                'public.audit_logs is append-only with no client SELECT or mutation policies. Connecting SUPABASE_SERVICE_ROLE_KEY on the Express backend enables read-only Admin inspection.'
              )}
        </p>
      </div>

      <Card padding="sm" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-[#0F2942]">
            {t('admin.reconcileTitle', 'Job Notification Dispatch Reconciliation')}
          </p>
          <p className="text-xs text-slate-500">
            {t(
              'admin.reconcileDesc',
              'Retry JOB_NOTIFICATION_DISPATCH_FAILED audit entries idempotently without creating duplicate alerts.'
            )}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={RefreshCw}
          disabled={!canModerate}
          isLoading={reconciling}
          onClick={handleReconcileNotifications}
        >
          {t('admin.reconcileBtn', 'Reconcile Failed Notifications')}
        </Button>
      </Card>

      {reconcileResult ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <p>
            {t('admin.reconcileDonePrefix', 'Reconciliation complete:')} {reconcileResult.processed_jobs ?? 0}{' '}
            {t('admin.reconcileJobsRetried', 'dispatch log(s) retried')},{' '}
            {reconcileResult.total_notified ?? 0}{' '}
            {t('admin.reconcileAlertsCreated', 'notification(s) dispatched')}.
          </p>
        </div>
      ) : null}

      {reconcileError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{reconcileError}</p>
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
            placeholder={t('admin.searchAuditPlaceholder', 'Search action, entity, actor ID, or metadata...')}
            ariaLabel={t('admin.searchAuditAria', 'Search audit logs')}
          />
          <Select
            name="auditEntityFilter"
            value={entityFilter}
            options={[
              { value: 'ALL', label: t('admin.allEntityTypes', 'All entity types') },
              ...entityTypes.map((et) => ({ value: et, label: et })),
            ]}
            onChange={(e) => {
              setEntityFilter(e.target.value);
              setPage(1);
            }}
          />
          <Select
            name="auditActionFilter"
            value={actionFilter}
            options={[
              { value: 'ALL', label: t('admin.allActionTypes', 'All actions') },
              ...actionTypes.map((act) => ({ value: act, label: act })),
            ]}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {filteredLogs.length === 0 ? (
        <EmptyState
          icon={History}
          title={t('admin.noAuditFound', 'No audit log entries available')}
          description={t(
            'admin.noAuditFoundDesc',
            'Administrative actions appear here when audit logs match your current filters.'
          )}
        />
      ) : (
        <div className="space-y-3">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-start text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-3">{t('admin.colAction', 'Action')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colEntity', 'Entity')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colActor', 'Actor User')}</th>
                  <th scope="col" className="px-4 py-3">{t('admin.colTimestamp', 'Timestamp')}</th>
                  <th scope="col" className="px-4 py-3 text-end">{t('admin.colDetails', 'Details')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-3">
                      <Badge variant="navy">{log.action}</Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <span className="font-medium">{log.entity_type}</span>
                      {log.entity_id ? (
                        <span className="block font-mono text-[11px] text-slate-400">
                          {log.entity_id}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                      {log.actor_user_id || t('admin.systemActor', 'System')}
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {formatDate(log.created_at, language)}{' '}
                      {new Date(log.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-4 py-3 text-end">
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={Eye}
                        onClick={() => setSelectedLog(log)}
                      >
                        {t('admin.inspectBtn', 'Inspect')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <AdminPagination
            page={safePage}
            totalItems={filteredLogs.length}
            pageSize={10}
            onPageChange={setPage}
          />
        </div>
      )}

      <Modal
        isOpen={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title={selectedLog?.action || t('admin.auditDetailTitle', 'Audit Entry Detail')}
        description={selectedLog ? `${selectedLog.entity_type} · ${formatDate(selectedLog.created_at, language)}` : undefined}
        maxWidth="max-w-lg"
      >
        {selectedLog ? (
          <div className="space-y-3 text-xs text-slate-700">
            <dl className="grid gap-2 sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">{t('admin.colActor', 'Actor User')}</dt>
                <dd className="font-mono text-[11px] text-slate-900">
                  {selectedLog.actor_user_id || t('admin.systemActor', 'System')}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{t('admin.colEntity', 'Target Record')}</dt>
                <dd className="font-mono text-[11px] text-slate-900">
                  {selectedLog.entity_type}: {selectedLog.entity_id || '—'}
                </dd>
              </div>
            </dl>
            <div>
              <p className="mb-1 font-semibold text-slate-700">
                {t('admin.auditMetadataLabel', 'Sanitized Action Metadata')}
              </p>
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-800">
                {JSON.stringify(selectedLog.metadata || {}, null, 2)}
              </pre>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
