import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  FileCheck2,
  FileText,
  FileWarning,
  Gavel,
  History,
  Info,
  Scale,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { fetchAdminDashboardData } from '../services/adminService';
import { formatDate, formatEnumLabel } from '../../../shared/utils/formatters';
import { StatCard } from '../../../shared/components/cards/StatCard';
import { Badge } from '../../../shared/components/common/Badge';
import { Card, CardHeader } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';

/**
 * Admin Dashboard Overview showing real Supabase statistics with explicit
 * PLATFORM_WIDE vs RLS_SCOPED reporting and zero fabricated numbers.
 */
export function AdminOverviewSection({ onNavigateTab }) {
  const { t, language } = useLanguage();
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    fetchAdminDashboardData()
      .then((res) => {
        if (!active) return;
        setData(res);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || t('admin.overviewLoadErr', 'Unable to load admin statistics.'));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [t]);

  if (isLoading) {
    return <LoadingState fullHeight label={t('admin.loadingOverview', 'Loading admin overview...')} />;
  }

  if (error) {
    return (
      <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <p>{error}</p>
      </div>
    );
  }

  const isPlatformWide = data?.scope === 'PLATFORM_WIDE';
  const jobStatusEntries = Object.entries(data?.jobsByStatus || {});
  const scopeBadgeVariant = isPlatformWide ? 'success' : 'warning';
  const scopeBadgeText = isPlatformWide
    ? t('admin.scopePlatformBadge', 'Platform')
    : t('admin.scopeRlsBadge', 'Self-Scoped RLS');

  const userHelper = [
    `${t('nav.worker', 'Workers')}: ${data.workerRoleCountVisible}`,
    `${t('nav.recruiter', 'Recruiters')}: ${data.recruiterRoleCountVisible}`,
    `${t('admin.badgeLabel', 'Admins')}: ${data.adminRoleCountVisible}`,
  ];
  if (data.authStatusSupported && data.activeUsersCount !== null) {
    userHelper.push(
      `${t('admin.statusActive', 'Active')}: ${data.activeUsersCount}`,
      `${t('admin.statusSuspended', 'Suspended')}: ${data.suspendedUsersCount}`
    );
  }

  return (
    <div className="space-y-6">
      <div
        className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs ${
          isPlatformWide
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
            : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          {isPlatformWide
            ? t(
                'admin.overviewPlatformNotice',
                'Platform-wide Admin API is active. Statistics are aggregated securely across registered users, jobs, applications, verification records, reports, appeals, disputes, and audit logs.'
              )
            : t(
                'admin.overviewRlsNotice',
                'Client RLS scope active (SUPABASE_SERVICE_ROLE_KEY not configured on Express). employment_disputes and PUBLISHED jobs reflect platform rows under Admin RLS; other tables show rows readable for your UID.'
              )}
        </p>
      </div>

      {/* Summary Stats Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label={t('admin.statRegisteredUsers', 'Registered Users')}
          value={data.totalProfilesVisible}
          helper={userHelper.join(' · ')}
          badge={<Badge variant={scopeBadgeVariant}>{scopeBadgeText}</Badge>}
          icon={Users}
        />

        <StatCard
          label={t('admin.statJobs', 'Job Listings')}
          value={data.totalJobsVisible}
          helper={
            jobStatusEntries.length > 0
              ? jobStatusEntries
                  .map(([s, c]) => `${formatEnumLabel(s, t)}: ${c}`)
                  .join(' · ')
              : t('admin.noJobsHelper', 'Published & owned listings')
          }
          badge={
            <Badge variant={isPlatformWide ? 'success' : 'primary'}>
              {isPlatformWide ? scopeBadgeText : t('admin.publishedRlsBadge', 'Published RLS')}
            </Badge>
          }
          icon={Briefcase}
        />

        <StatCard
          label={t('admin.statApplications', 'Applications')}
          value={data.totalApplicationsVisible}
          helper={t('admin.statApplicationsHelper', 'Submitted applications across accessible listings')}
          badge={<Badge variant={scopeBadgeVariant}>{scopeBadgeText}</Badge>}
          icon={FileText}
        />

        <StatCard
          label={t('admin.statEmployments', 'Active Employment Records')}
          value={data.activeEmploymentsVisible}
          helper={t('admin.statEmploymentsHelper', '{total} total employment records', {
            total: data.totalEmploymentsVisible,
          })}
          badge={<Badge variant={scopeBadgeVariant}>{scopeBadgeText}</Badge>}
          icon={FileCheck2}
        />

        <StatCard
          label={t('admin.statVerifications', 'Pending Verifications')}
          value={data.pendingVerificationsVisible}
          helper={t('admin.statVerificationsHelper', '{total} total verification records', {
            total: data.totalVerificationsVisible,
          })}
          badge={<Badge variant={scopeBadgeVariant}>{scopeBadgeText}</Badge>}
          icon={ShieldCheck}
        />

        <StatCard
          label={t('admin.statReports', 'Open Safety Reports')}
          value={data.pendingReportsVisible}
          helper={t('admin.statReportsHelper', '{total} total safety reports', {
            total: data.totalReportsVisible,
          })}
          badge={<Badge variant={scopeBadgeVariant}>{scopeBadgeText}</Badge>}
          icon={FileWarning}
        />

        <StatCard
          label={t('admin.statDisputes', 'Open Disputes')}
          value={data.openDisputesCount}
          helper={t('admin.statDisputesHelper', '{total} total platform disputes', {
            total: data.totalDisputesCount,
          })}
          badge={<Badge variant="success">{t('admin.adminRlsBadge', 'Admin RLS')}</Badge>}
          icon={Scale}
        />

        <StatCard
          label={t('admin.statAppeals', 'Pending Moderation Appeals')}
          value={data.pendingAppealsVisible}
          helper={t('admin.statAppealsHelper', '{total} total appeals', {
            total: data.totalAppealsVisible,
          })}
          badge={<Badge variant={scopeBadgeVariant}>{scopeBadgeText}</Badge>}
          icon={Gavel}
        />

        <StatCard
          label={t('admin.statAuditLogs', 'Recent Audit Logs')}
          value={data.recentAuditLogs.length}
          helper={t('admin.statAuditHelper', '{reviews} reviews · {blocks} blocks', {
            reviews: data.reviewsCountVisible,
            blocks: data.blocksCountVisible,
          })}
          badge={<Badge variant="neutral">{t('admin.readOnlyBadge', 'Read-Only')}</Badge>}
          icon={History}
        />
      </div>

      {/* Recent Disputes & Audit Activity */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={t('admin.recentDisputesTitle', 'Recent Employment Disputes')}
            subtitle={t('admin.recentDisputesSub', 'Disputes readable under ADMIN authorization.')}
            action={
              <button
                type="button"
                onClick={() => onNavigateTab?.('disputes')}
                className="text-xs font-semibold text-[#0A66C2] hover:underline cursor-pointer"
              >
                {t('admin.manageDisputesLink', 'Manage disputes')} →
              </button>
            }
          />
          <div className="mt-4">
            {data.recentDisputes.length === 0 ? (
              <EmptyState
                icon={Scale}
                title={t('admin.noDisputesFound', 'No employment disputes found')}
                description={t('admin.noDisputesDesc', 'Submitted disputes across the platform will appear here.')}
              />
            ) : (
              <ul className="divide-y divide-slate-200">
                {data.recentDisputes.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{d.title}</p>
                      <p className="mt-0.5 text-slate-500">
                        {formatEnumLabel(d.category, t)} · {formatDate(d.created_at, language)}
                      </p>
                    </div>
                    <Badge variant={d.status === 'RESOLVED' ? 'success' : 'warning'}>
                      {formatEnumLabel(d.status, t)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title={t('admin.recentAuditTitle', 'Recent Audit Activity')}
            subtitle={t('admin.recentAuditSub', 'Immutable security and moderation actions in public.audit_logs.')}
            action={
              <button
                type="button"
                onClick={() => onNavigateTab?.('audit')}
                className="text-xs font-semibold text-[#0A66C2] hover:underline cursor-pointer"
              >
                {t('admin.viewAuditLogsLink', 'View audit logs')} →
              </button>
            }
          />
          <div className="mt-4">
            {data.recentAuditLogs.length === 0 ? (
              <EmptyState
                icon={History}
                title={t('admin.noAuditAccessibleTitle', 'No audit log entries returned')}
                description={t(
                  'admin.noAuditAccessibleDesc',
                  'audit_logs requires backend service-role authorization; recorded admin decisions appear here.'
                )}
              />
            ) : (
              <ul className="divide-y divide-slate-200">
                {data.recentAuditLogs.map((log) => (
                  <li key={log.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{log.action}</p>
                      <p className="mt-0.5 text-slate-500">
                        {log.entity_type} · {formatDate(log.created_at, language)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
