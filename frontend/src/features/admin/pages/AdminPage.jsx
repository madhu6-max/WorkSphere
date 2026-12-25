import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { AdminAnalyticsSection } from '../components/AdminAnalyticsSection';
import { AdminAppealsSection } from '../components/AdminAppealsSection';
import { AdminAuditLogsSection } from '../components/AdminAuditLogsSection';
import { AdminDisputesSection } from '../components/AdminDisputesSection';
import { AdminJobModerationSection } from '../components/AdminJobModerationSection';
import { AdminJobsSection } from '../components/AdminJobsSection';
import { AdminOverviewSection } from '../components/AdminOverviewSection';
import { AdminSupportSection } from '../components/AdminSupportSection';
import { AdminTranslationsSection } from '../components/AdminTranslationsSection';
import { AdminUsersSection } from '../components/AdminUsersSection';
import { AdminVerificationsSection } from '../components/AdminVerificationsSection';
import { Badge } from '../../../shared/components/common/Badge';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { fetchAdminBackendCapabilities } from '../services/adminService';
import { cn } from '../../../shared/utils/cn';

const SUB_TOOLS_BY_TAB = {
  overview: [
    { key: 'overview', label: 'Overview' },
    { key: 'analytics', label: 'Platform Analytics' },
  ],
  reports: [
    { key: 'reports', label: 'Job Reports' },
    { key: 'risk', label: 'Risk Assessments' },
    { key: 'duplicates', label: 'Duplicate Checks' },
  ],
  support: [
    { key: 'support', label: 'Support Requests' },
    { key: 'disputes', label: 'Employment Disputes' },
    { key: 'appeals', label: 'Moderation Appeals' },
    { key: 'translations', label: 'Translations' },
  ],
};

function findGroupTabs(tabKey) {
  for (const list of Object.values(SUB_TOOLS_BY_TAB)) {
    if (list.some((item) => item.key === tabKey)) return list;
  }
  return null;
}

/**
 * Protected Admin Console (/admin).
 * Driven cleanly by the isolated Admin Sidebar (`?tab=...`), with secondary
 * sub-tabs inside Overview, Reports, and Support so all existing admin workflows
 * stay accessible without duplicating vertical sidebars.
 */
export function AdminPage() {
  const { isAdmin, user } = useAuth();
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'overview';

  const setActiveTab = (nextTab) => {
    setSearchParams({ tab: nextTab });
  };

  const [capabilities, setCapabilities] = useState({
    backendReachable: false,
    serviceRoleConfigured: false,
    disputeRpcAvailable: true,
  });

  useEffect(() => {
    if (!isAdmin || !user?.id) return undefined;
    let active = true;
    fetchAdminBackendCapabilities()
      .then((res) => {
        if (active) setCapabilities(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAdmin, user?.id]);

  // Strict authorization guard (ProtectedRoute + DB/Backend RLS)
  if (!isAdmin || !user?.id) {
    return <Navigate to="/dashboard" replace />;
  }

  const relatedSubTabs = findGroupTabs(activeTab);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('admin.pageTitle', 'Admin Console')}
        description="Protected platform administration: user management, recruiter verification review, job moderation, reports, support, and audit logs."
        badge={
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="navy">{t('admin.badgeLabel', 'ADMIN')}</Badge>
            <Badge variant={capabilities.serviceRoleConfigured ? 'success' : 'warning'}>
              {capabilities.serviceRoleConfigured
                ? t('admin.backendActive', 'Backend Admin API Active')
                : capabilities.backendReachable
                  ? t('admin.backendNoServiceKey', 'Backend Connected (Prototype + RLS)')
                  : t('admin.clientRlsOnly', 'Client RLS + Prototype Review')}
            </Badge>
          </div>
        }
      />

      {relatedSubTabs ? (
        <div
          className="flex flex-wrap items-center gap-2 border-b border-[var(--ws-border)] pb-3"
          role="tablist"
          aria-label={t('attrUi.adminSectionViewsAria', 'Admin section views')}
        >
          {relatedSubTabs.map((sub) => {
            const isSelected = activeTab === sub.key;
            return (
              <button
                key={sub.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveTab(sub.key)}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                  isSelected
                    ? 'border-[var(--ws-accent)] bg-[var(--ws-accent-subtle)] text-[var(--ws-accent-text)]'
                    : 'border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]'
                )}
              >
                {sub.label}
              </button>
            );
          })}
        </div>
      ) : null}

      <section aria-label={t('attrUi.adminWorkspacePanelAria', 'Admin workspace panel')}>
        {activeTab === 'overview' ? (
          <AdminOverviewSection onNavigateTab={setActiveTab} />
        ) : null}
        {activeTab === 'analytics' ? <AdminAnalyticsSection /> : null}
        {activeTab === 'users' ? (
          <AdminUsersSection
            canModerate={capabilities.accountStatusControlAvailable}
            currentUserId={user?.id}
          />
        ) : null}
        {activeTab === 'jobs' ? (
          <AdminJobsSection canModerate={capabilities.serviceRoleConfigured} />
        ) : null}
        {activeTab === 'reports' ? (
          <AdminJobModerationSection
            key="reports"
            mode="reports"
            canModerate={capabilities.serviceRoleConfigured}
          />
        ) : null}
        {activeTab === 'risk' ? (
          <AdminJobModerationSection
            key="risk"
            mode="risk"
            canModerate={capabilities.serviceRoleConfigured}
          />
        ) : null}
        {activeTab === 'duplicates' ? (
          <AdminJobModerationSection
            key="duplicates"
            mode="duplicates"
            canModerate={capabilities.serviceRoleConfigured}
          />
        ) : null}
        {activeTab === 'verifications' ? (
          <AdminVerificationsSection
            canModerate={capabilities.serviceRoleConfigured}
            currentUserId={user?.id}
          />
        ) : null}
        {activeTab === 'disputes' ? <AdminDisputesSection /> : null}
        {activeTab === 'appeals' ? (
          <AdminAppealsSection canModerate={capabilities.serviceRoleConfigured} />
        ) : null}
        {activeTab === 'translations' ? (
          <AdminTranslationsSection canModerate={capabilities.translationManagementAvailable} />
        ) : null}
        {activeTab === 'support' ? (
          <AdminSupportSection canModerate={capabilities.serviceRoleConfigured} />
        ) : null}
        {activeTab === 'audit' ? (
          <AdminAuditLogsSection canModerate={capabilities.serviceRoleConfigured} />
        ) : null}
      </section>
    </div>
  );
}
