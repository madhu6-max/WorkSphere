import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Briefcase,
  Building2,
  ChevronDown,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Sparkles,
  User,
  UserCheck,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../features/auth/hooks/useAuth';
import { useDisclosure } from '../../hooks/useDisclosure';
import { useLanguage } from '../../hooks/useLanguage';
import { useWorkspaceRole } from '../../hooks/useWorkspaceRole';
import {
  fetchUnreadNotificationCount,
  subscribeToNotificationsChanged,
  subscribeUserNotifications,
} from '../../../features/notifications/services/notificationService';
import { cn } from '../../utils/cn';
import { Badge } from '../../components/common/Badge';
import { AccessibilityQuickMenu } from '../../components/accessibility/AccessibilityControls';
import { LanguageSelector } from '../../components/common/LanguageSelector';
import { SearchBar } from '../../components/common/SearchBar';
import { ThemeToggle } from '../../components/common/ThemeToggle';

/**
 * Top navigation bar inside the authenticated dashboard layout,
 * featuring inline Worker/Recruiter switching and interface language selector.
 */
export function Topbar({ onOpenMobileNav }) {
  const location = useLocation();
  const navigate = useNavigate();
  const hideGlobalSearch =
    location.pathname === '/dashboard' || location.pathname === '/dashboard/';
  const { user, profile, roles, hasWorkerRole, hasRecruiterRole, isAdmin, signOut } = useAuth();
  const { activeRole, setActiveRole, isAdminMode } = useWorkspaceRole();
  const { t } = useLanguage();
  const [searchValue, setSearchValue] = useState('');
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [notifRealtimeStatus, setNotifRealtimeStatus] = useState('INITIAL');
  const profileMenu = useDisclosure(false);
  const menuRef = useRef(null);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;

    const refreshUnread = () => {
      fetchUnreadNotificationCount(userId)
        .then((count) => {
          if (active) setUnreadNotifications(count);
        })
        .catch(() => {
          // Ignore transient unread count failure
        });
    };

    refreshUnread();

    const unsubRealtime = subscribeUserNotifications(userId, {
      channelName: `topbar-notifications-${userId}`,
      onEvent: refreshUnread,
      onStatus: (status) => {
        if (active) setNotifRealtimeStatus(status);
      },
    });
    const unsubSync = subscribeToNotificationsChanged(refreshUnread);

    return () => {
      active = false;
      unsubRealtime();
      unsubSync();
    };
  }, [userId]);

  useEffect(() => {
    if (!userId || notifRealtimeStatus === 'SUBSCRIBED') return undefined;

    const intervalId = setInterval(() => {
      fetchUnreadNotificationCount(userId)
        .then((count) => setUnreadNotifications(count))
        .catch(() => {
          // Ignore transient polling failure
        });
    }, 20000);

    return () => clearInterval(intervalId);
  }, [userId, notifRealtimeStatus]);

  useEffect(() => {
    if (!profileMenu.isOpen) return undefined;

    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        profileMenu.close();
      }
    };

    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        profileMenu.close();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [profileMenu]);

  const handleSearchSubmit = (value) => {
    const trimmed = value.trim();
    navigate(trimmed ? `/jobs?q=${encodeURIComponent(trimmed)}` : '/jobs');
  };

  const handleRoleSwitch = (nextRole) => {
    setActiveRole(nextRole);
    navigate(nextRole === 'RECRUITER' ? '/recruiter/dashboard' : '/dashboard');
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOut();
      profileMenu.close();
      navigate('/login', { replace: true });
    } finally {
      setIsSigningOut(false);
    }
  };

  const displayName = profile?.full_name || user?.email || t('common.account', 'Account');

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[var(--ws-border)] bg-[var(--ws-surface)] px-4 sm:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label={t('nav.openMenu', 'Open navigation menu')}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--ws-border)] text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)] lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        {!hideGlobalSearch ? (
          <div className="hidden w-full max-w-md sm:block">
            <SearchBar
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              onClear={() => setSearchValue('')}
              onSubmit={handleSearchSubmit}
              enableVoiceSearch
              floatingVoiceFeedback
              placeholder={t('dashboard.searchPlaceholder', 'Search jobs, skills, or categories...')}
              ariaLabel={t('buttons.search', 'Search jobs')}
              inputClassName="py-2"
            />
          </div>
        ) : null}
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        <ThemeToggle compact />
        <AccessibilityQuickMenu showSettingsLink />
        <LanguageSelector compact selectClassName="max-w-[104px] sm:max-w-none" />

        {/* Inline role switcher for dual-role accounts (hidden inside Admin Console) */}
        {!isAdminMode && hasWorkerRole && hasRecruiterRole ? (
          <div
            className="hidden items-center rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-0.5 md:inline-flex"
            role="group"
            aria-label={t('common.switchActiveView', 'Switch active view')}
          >
            <button
              type="button"
              aria-pressed={activeRole === 'WORKER'}
              onClick={() => handleRoleSwitch('WORKER')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                activeRole === 'WORKER'
                  ? 'bg-[var(--ws-surface)] text-[var(--ws-brand-text)] shadow-xs'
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
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                activeRole === 'RECRUITER'
                  ? 'bg-[var(--ws-surface)] text-[var(--ws-brand-text)] shadow-xs'
                  : 'text-[var(--ws-text-muted)] hover:text-[var(--ws-text)]'
              )}
            >
              <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
              {t('nav.recruiter', 'Recruiter')}
            </button>
          </div>
        ) : (
          <span className="hidden sm:inline-flex">
            <Badge variant={isAdminMode || activeRole === 'RECRUITER' ? 'navy' : 'primary'}>
              {isAdminMode
                ? t('nav.adminConsole', 'Admin')
                : activeRole === 'RECRUITER'
                  ? t('nav.recruiter', 'Recruiter')
                  : t('nav.jobSeekerShort', 'Job Seeker')}
            </Badge>
          </span>
        )}

        <Link
          to="/notifications"
          aria-label={
            unreadNotifications > 0
              ? `${t('nav.notifications', 'Notifications')} (${unreadNotifications})`
              : t('nav.notifications', 'Notifications')
          }
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-muted)] transition-colors hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)]"
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadNotifications > 0 ? (
            <span className="absolute -end-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--ws-accent)] px-1 text-[10px] font-bold text-white">
              {unreadNotifications > 99 ? '99+' : unreadNotifications}
            </span>
          ) : null}
        </Link>

        {/* User profile dropdown */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={profileMenu.toggle}
            aria-expanded={profileMenu.isOpen}
            aria-haspopup="menu"
            className="inline-flex h-9 max-w-[200px] items-center gap-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-2.5 text-sm font-medium text-[var(--ws-text-secondary)] transition-colors hover:bg-[var(--ws-surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)] cursor-pointer"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--ws-brand)] text-white">
              <User className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="hidden truncate md:inline">{displayName}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--ws-text-muted)]" aria-hidden="true" />
          </button>

          {profileMenu.isOpen ? (
            <div
              role="menu"
              className="absolute end-0 z-40 mt-2 w-64 rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-elevated)] py-1.5 text-start shadow-lg"
            >
              <div className="border-b border-[var(--ws-border-subtle)] px-3.5 py-2.5">
                <p className="truncate text-xs font-semibold text-[var(--ws-text)]">
                  {profile?.full_name || 'WORKSPHERE User'}
                </p>
                <p className="mt-0.5 truncate text-xs text-[var(--ws-text-muted)]">
                  {user?.email}
                </p>
                {roles.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {roles.map((role) => (
                      <Badge key={role} variant="neutral" className="text-[10px]">
                        {role}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="py-1">
                {hasWorkerRole && hasRecruiterRole && !isAdminMode ? (
                  <div className="border-b border-[var(--ws-border-subtle)] px-3.5 py-2">
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ws-text-muted)]">
                      Switch Workspace
                    </p>
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--ws-surface-subtle)] p-1">
                      <button
                        type="button"
                        onClick={() => {
                          handleRoleSwitch('WORKER');
                          profileMenu.close();
                        }}
                        className={cn(
                          'rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
                          activeRole === 'WORKER'
                            ? 'bg-[var(--ws-surface)] text-[var(--ws-accent-text)] shadow-xs'
                            : 'text-[var(--ws-text-muted)] hover:text-[var(--ws-text)]'
                        )}
                      >
                        Job Seeker
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleRoleSwitch('RECRUITER');
                          profileMenu.close();
                        }}
                        className={cn(
                          'rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
                          activeRole === 'RECRUITER'
                            ? 'bg-[var(--ws-surface)] text-[var(--ws-accent-text)] shadow-xs'
                            : 'text-[var(--ws-text-muted)] hover:text-[var(--ws-text)]'
                        )}
                      >
                        Recruiter
                      </button>
                    </div>
                  </div>
                ) : null}
                {isAdmin ? (
                  <Link
                    to="/admin?tab=overview"
                    role="menuitem"
                    onClick={profileMenu.close}
                    className="flex items-center gap-2.5 px-3.5 py-2 text-sm text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]"
                  >
                    <ShieldCheck className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
                    {t('nav.adminConsole', 'Admin Console')}
                  </Link>
                ) : null}
                {hasWorkerRole ? (
                  <Link
                    to="/profile"
                    role="menuitem"
                    onClick={profileMenu.close}
                    className="flex items-center gap-2.5 px-3.5 py-2 text-sm text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]"
                  >
                    <User className="h-4 w-4 text-[var(--ws-text-muted)]" aria-hidden="true" />
                    {t('nav.workerProfile', 'Worker Profile')}
                  </Link>
                ) : null}
                {hasRecruiterRole ? (
                  <Link
                    to="/recruiter/profile"
                    role="menuitem"
                    onClick={profileMenu.close}
                    className="flex items-center gap-2.5 px-3.5 py-2 text-sm text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]"
                  >
                    <Building2 className="h-4 w-4 text-[var(--ws-text-muted)]" aria-hidden="true" />
                    {t('nav.recruiterProfile', 'Recruiter Profile')}
                  </Link>
                ) : null}
                <Link
                  to="/onboarding"
                  role="menuitem"
                  onClick={profileMenu.close}
                  className="flex items-center gap-2.5 px-3.5 py-2 text-sm text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]"
                >
                  <Sparkles className="h-4 w-4 text-[var(--ws-text-muted)]" aria-hidden="true" />
                  {t('nav.onboarding', 'Roles & Preferences')}
                </Link>
                <Link
                  to="/settings"
                  role="menuitem"
                  onClick={profileMenu.close}
                  className="flex items-center gap-2.5 px-3.5 py-2 text-sm text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]"
                >
                  <Settings className="h-4 w-4 text-[var(--ws-text-muted)]" aria-hidden="true" />
                  {t('nav.settings', 'Settings')}
                </Link>
              </div>

              <div className="border-t border-[var(--ws-border-subtle)] pt-1">
                <button
                  type="button"
                  role="menuitem"
                  disabled={isSigningOut}
                  onClick={handleSignOut}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-start text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/40 disabled:opacity-50 cursor-pointer"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  {isSigningOut
                    ? t('buttons.signingOut', 'Signing out...')
                    : t('buttons.signOut', 'Sign Out')}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
