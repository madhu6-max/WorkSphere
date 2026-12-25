import { useMemo, useState } from 'react';
import { Briefcase, ChevronDown, ShieldCheck, UserCheck } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../features/auth/hooks/useAuth';
import { useLanguage } from '../../hooks/useLanguage';
import { useWorkspaceRole } from '../../hooks/useWorkspaceRole';
import { cn } from '../../utils/cn';
import { BrandLogo } from '../BrandLogo';
import { NavItem } from './NavItem';
import {
  ADMIN_NAV_GROUPS,
  JOB_SEEKER_NAV_GROUPS,
  RECRUITER_NAV_GROUPS,
} from './navigationItems';

function isRouteMatch(currentLocation, targetTo) {
  const [targetPath, targetQuery] = String(targetTo || '').split('?');
  if (currentLocation.pathname !== targetPath) return false;
  if (!targetQuery) return true;
  const targetParams = new URLSearchParams(targetQuery);
  const currentParams = new URLSearchParams(currentLocation.search || '');
  for (const [k, v] of targetParams.entries()) {
    if (currentParams.get(k) !== v) return false;
  }
  return true;
}

/**
 * Progressive-disclosure sidebar navigation:
 * - Job Seeker, Recruiter, and Admin menus remain strictly separated.
 * - Initially displays Core links and collapses secondary tools into expandable groups.
 * - Admin navigation and controls render ONLY when verified DB ADMIN role is present.
 */
export function SidebarContent({ onNavigate }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { hasWorkerRole, hasRecruiterRole, isAdmin } = useAuth();
  const { activeRole, setActiveRole, isRecruiterMode, isAdminMode } = useWorkspaceRole();
  const { t } = useLanguage();

  const navGroups = useMemo(() => {
    if (isAdmin && isAdminMode) return ADMIN_NAV_GROUPS;
    if (isRecruiterMode) return RECRUITER_NAV_GROUPS;
    return JOB_SEEKER_NAV_GROUPS;
  }, [isAdmin, isAdminMode, isRecruiterMode]);

  const roleKey = isAdmin && isAdminMode ? 'admin' : isRecruiterMode ? 'recruiter' : 'worker';

  const [toggledByRole, setToggledByRole] = useState({});

  const toggleGroup = (groupId) => {
    setToggledByRole((prev) => {
      const currentMap = prev[roleKey] || {};
      const currentOpen =
        groupId in currentMap
          ? currentMap[groupId]
          : Boolean(navGroups.find((g) => g.id === groupId)?.defaultOpen);
      return {
        ...prev,
        [roleKey]: {
          ...currentMap,
          [groupId]: !currentOpen,
        },
      };
    });
  };

  const handleRoleSwitch = (nextRole) => {
    setActiveRole(nextRole);
    if (nextRole === 'ADMIN' && isAdmin) {
      navigate('/admin?tab=overview');
    } else if (nextRole === 'RECRUITER') {
      navigate(hasRecruiterRole ? '/recruiter/dashboard' : '/onboarding');
    } else {
      navigate(hasWorkerRole ? '/dashboard' : '/onboarding');
    }
    onNavigate?.();
  };

  const showDualRoleSwitcher = !(isAdmin && isAdminMode) && hasWorkerRole && hasRecruiterRole;

  const sidebarAriaLabel =
    isAdmin && isAdminMode
      ? t('nav.adminConsole', 'Admin Console')
      : isRecruiterMode
        ? t('nav.recruiter', 'Recruiter')
        : t('nav.jobSeekerShort', 'Job Seeker');

  return (
    <div className="flex h-full flex-col bg-[var(--ws-surface)] text-start">
      <div className="flex h-16 shrink-0 items-center border-b border-[var(--ws-border)] px-5">
        <BrandLogo to={isAdmin && isAdminMode ? '/admin?tab=overview' : '/'} size="sm" />
      </div>

      {/* Dual-Role Compact Toggle (omits unnecessary single-role placeholder banners) */}
      {showDualRoleSwitcher ? (
        <div className="border-b border-[var(--ws-border)] p-3">
          <div
            className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--ws-surface-subtle)] p-1"
            role="group"
            aria-label={t('common.switchActiveView', 'Switch active role')}
          >
            <button
              type="button"
              aria-pressed={activeRole === 'WORKER'}
              onClick={() => handleRoleSwitch('WORKER')}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                activeRole === 'WORKER'
                  ? 'bg-[var(--ws-surface)] text-[var(--ws-accent-text)]'
                  : 'text-[var(--ws-text-muted)] hover:text-[var(--ws-text)]'
              )}
            >
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {t('nav.jobSeekerShort', 'Job Seeker')}
            </button>
            <button
              type="button"
              aria-pressed={activeRole === 'RECRUITER'}
              onClick={() => handleRoleSwitch('RECRUITER')}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                activeRole === 'RECRUITER'
                  ? 'bg-[var(--ws-surface)] text-[var(--ws-accent-text)]'
                  : 'text-[var(--ws-text-muted)] hover:text-[var(--ws-text)]'
              )}
            >
              <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
              {t('nav.recruiter', 'Recruiter')}
            </button>
          </div>
        </div>
      ) : null}

      <nav className="flex-1 space-y-3 overflow-y-auto px-3 py-4" aria-label={sidebarAriaLabel}>
        {navGroups.map((group) => {
          const explicitToggle = toggledByRole[roleKey]?.[group.id];
          const hasActiveItem = group.items.some((item) => isRouteMatch(location, item.to));
          const isOpen =
            typeof explicitToggle === 'boolean'
              ? explicitToggle
              : Boolean(group.defaultOpen || hasActiveItem);

          return (
            <div key={`${roleKey}-${group.id}`} className="space-y-1">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => toggleGroup(group.id)}
                className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)] cursor-pointer"
              >
                <span>{group.i18nKey ? t(group.i18nKey, group.label) : group.label}</span>
                <ChevronDown
                  className={cn(
                    'h-3.5 w-3.5 transition-transform duration-150',
                    isOpen && 'rotate-180'
                  )}
                  aria-hidden="true"
                />
              </button>

              {isOpen ? (
                <div className="space-y-0.5 ps-0.5">
                  {group.items.map((item) => (
                    <NavItem
                      key={item.to}
                      {...item}
                      label={t(item.i18nKey, item.label)}
                      onClick={onNavigate}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </nav>

      {/* Admin Workspace Switch — strictly hidden unless DB ADMIN role is verified */}
      {isAdmin ? (
        <div className="border-t border-[var(--ws-border)] p-3">
          {isAdminMode ? (
            hasWorkerRole || hasRecruiterRole ? (
              <Link
                to={hasRecruiterRole ? '/recruiter/dashboard' : '/dashboard'}
                onClick={onNavigate}
                className="flex items-center justify-center rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-3 py-2 text-xs font-medium text-[var(--ws-text-secondary)] hover:text-[var(--ws-text)]"
              >
                {t('common.exitAdminConsole', 'Exit Admin Console')}
              </Link>
            ) : null
          ) : (
            <Link
              to="/admin?tab=overview"
              onClick={onNavigate}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-3 py-2 text-xs font-semibold text-[var(--ws-text)] hover:border-[var(--ws-border-strong)]"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--ws-accent-text)]" aria-hidden="true" />
              {t('nav.adminConsole', 'Admin Console')}
            </Link>
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Fixed desktop sidebar for authenticated workspace layout (RTL-ready logical placement).
 * Slides completely off-screen when collapsed so zero icon strip or blank gap remains.
 */
export function Sidebar({ isCollapsed = false }) {
  return (
    <aside
      id="workspace-sidebar"
      aria-hidden={isCollapsed || undefined}
      inert={Boolean(isCollapsed)}
      className={cn(
        'hidden lg:fixed lg:inset-y-0 lg:start-0 lg:z-30 lg:flex lg:w-64 lg:flex-col lg:border-e lg:border-[var(--ws-border)] lg:bg-[var(--ws-surface)]',
        'transition-[transform,visibility] duration-[250ms] ease-in-out motion-reduce:transition-none',
        isCollapsed
          ? 'lg:-translate-x-full rtl:lg:translate-x-full lg:invisible lg:pointer-events-none'
          : 'lg:translate-x-0 lg:visible lg:pointer-events-auto'
      )}
    >
      <SidebarContent />
    </aside>
  );
}
