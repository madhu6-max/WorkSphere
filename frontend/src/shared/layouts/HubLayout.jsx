import { LogOut, Settings, ShieldCheck } from 'lucide-react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { AccessibilityQuickMenu } from '../components/accessibility/AccessibilityControls';
import { Button } from '../components/common/Button';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { LanguageSelector } from '../components/common/LanguageSelector';
import { ThemeToggle } from '../components/common/ThemeToggle';
import { BrandLogo } from './BrandLogo';
import { useAuth } from '../../features/auth/hooks/useAuth';
import { useLanguage } from '../hooks/useLanguage';

/**
 * Clean, distraction-free layout for the post-sign-in Role Selection Hub (/hub).
 */
export function HubLayout() {
  const navigate = useNavigate();
  const { isAdmin, signOut } = useAuth();
  const { t } = useLanguage();

  const handleSignOut = async () => {
    try {
      await signOut();
      navigate('/login', { replace: true });
    } catch {
      // Auth listener resets state cleanly if sign-out settles
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--ws-canvas)] text-[var(--ws-text)]">
      <a href="#main-content" className="skip-link">
        {t('common.skipToMain', 'Skip to main content')}
      </a>

      <header className="border-b border-[var(--ws-border)] bg-[var(--ws-surface)]">
        <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:h-16 sm:flex-nowrap sm:gap-3 sm:px-6 sm:py-0 lg:px-8">
          <BrandLogo to="/" size="sm" />

          <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap sm:gap-2">
            <ThemeToggle compact />
            <AccessibilityQuickMenu showSettingsLink />
            <LanguageSelector compact selectClassName="max-w-[136px] sm:max-w-none" />
            {isAdmin ? (
              <Link to="/admin" className="hidden sm:inline-flex">
                <Button variant="ghost" size="sm" leftIcon={ShieldCheck}>
                  {t('nav.adminConsole', 'Admin Console')}
                </Button>
              </Link>
            ) : null}
            <Link
              to="/settings"
              aria-label={t('nav.settings', 'Settings')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-muted)] transition-colors hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)]"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Button variant="outline" size="sm" leftIcon={LogOut} aria-label={t('buttons.signOut', 'Sign Out')} onClick={handleSignOut}>
              <span className="hidden sm:inline">{t('buttons.signOut', 'Sign Out')}</span>
            </Button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 items-center px-4 py-10 focus:outline-none sm:px-6 sm:py-14 lg:px-8"
      >
        <div className="mx-auto w-full max-w-6xl">
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </div>
      </main>
    </div>
  );
}
