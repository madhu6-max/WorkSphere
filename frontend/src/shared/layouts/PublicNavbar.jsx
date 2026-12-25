import { LogOut, Menu, X } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../features/auth/hooks/useAuth';
import { useDisclosure } from '../hooks/useDisclosure';
import { useLanguage } from '../hooks/useLanguage';
import { AccessibilityQuickMenu } from '../components/accessibility/AccessibilityControls';
import { Button } from '../components/common/Button';
import { LanguageSelector } from '../components/common/LanguageSelector';
import { ThemeToggle } from '../components/common/ThemeToggle';
import { BrandLogo } from './BrandLogo';

/**
 * Clean, responsive public navigation bar with compact theme, accessibility,
 * language, and authentication actions.
 */
export function PublicNavbar() {
  const navigate = useNavigate();
  const {
    isAuthenticated,
    isOnboardingComplete,
    hasSelectedWorkspace,
    hasWorkerRole,
    hasRecruiterRole,
    isAdmin,
    activeWorkspace,
    signOut,
  } = useAuth();
  const { isOpen, toggle, close } = useDisclosure(false);
  const { t } = useLanguage();

  const workspacePath = (() => {
    if (isAdmin && !hasWorkerRole && !hasRecruiterRole) return '/admin';
    if (!isOnboardingComplete) return '/onboarding';
    if (!hasSelectedWorkspace) return '/workspace';
    if (activeWorkspace === 'RECRUITER' && hasRecruiterRole) return '/recruiter/dashboard';
    if (hasWorkerRole) return '/dashboard';
    if (hasRecruiterRole) return '/recruiter/dashboard';
    if (isAdmin) return '/admin';
    return '/workspace';
  })();

  const workspaceLabel = !isOnboardingComplete
    ? t('buttons.completeOnboarding', 'Complete Onboarding')
    : hasSelectedWorkspace || isAdmin
      ? t('nav.dashboard', 'Dashboard')
      : 'Choose Workspace';

  const handleSignOut = async () => {
    try {
      await signOut();
      close();
      navigate('/login');
    } catch {
      // Auth state listener handles session state if signOut completes
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--ws-border)] bg-[var(--ws-surface-glass)] backdrop-blur-xs">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4 sm:h-16 sm:gap-4 sm:px-6 lg:px-8">
        <BrandLogo to="/" size="sm" />

        <div className="flex items-center gap-1.5 sm:gap-2">
          <ThemeToggle compact />
          <AccessibilityQuickMenu />
          <LanguageSelector compact selectClassName="max-w-[96px] sm:max-w-none" />

          <div className="hidden items-center gap-2 border-s border-[var(--ws-border)] ps-2.5 md:flex">
            {isAuthenticated ? (
              <>
                <Link to={workspacePath}>
                  <Button variant="primary" size="sm">
                    {workspaceLabel}
                  </Button>
                </Link>
                <Button variant="outline" size="sm" leftIcon={LogOut} onClick={handleSignOut}>
                  {t('buttons.signOut', 'Sign Out')}
                </Button>
              </>
            ) : (
              <>
                <Link to="/login">
                  <Button variant="ghost" size="sm">
                    {t('buttons.signIn', 'Sign In')}
                  </Button>
                </Link>
                <Link to="/register">
                  <Button variant="primary" size="sm">
                    {t('buttons.getStarted', 'Get Started')}
                  </Button>
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={toggle}
            aria-expanded={isOpen}
            aria-label={
              isOpen
                ? t('nav.closeMenu', 'Close navigation menu')
                : t('nav.openMenu', 'Open navigation menu')
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)] cursor-pointer md:hidden"
          >
            {isOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {isOpen ? (
        <div className="border-t border-[var(--ws-border)] bg-[var(--ws-surface)] px-4 py-3 md:hidden">
          <div className="flex flex-col gap-2">
            {isAuthenticated ? (
              <>
                <Link to={workspacePath} onClick={close}>
                  <Button variant="primary" size="sm" className="w-full">
                    {workspaceLabel}
                  </Button>
                </Link>
                <Button variant="outline" size="sm" className="w-full" leftIcon={LogOut} onClick={handleSignOut}>
                  {t('buttons.signOut', 'Sign Out')}
                </Button>
              </>
            ) : (
              <>
                <Link to="/login" onClick={close}>
                  <Button variant="outline" size="sm" className="w-full">
                    {t('buttons.signIn', 'Sign In')}
                  </Button>
                </Link>
                <Link to="/register" onClick={close}>
                  <Button variant="primary" size="sm" className="w-full">
                    {t('buttons.getStarted', 'Get Started')}
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>
      ) : null}
    </header>
  );
}
