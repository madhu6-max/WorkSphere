import { ArrowLeft, LogOut } from 'lucide-react';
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
 * Accessible layout for the 3-step onboarding journey with interface language selector.
 */
export function OnboardingLayout() {
  const navigate = useNavigate();
  const { isOnboardingComplete, signOut } = useAuth();
  const { t } = useLanguage();

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--ws-canvas)] text-[var(--ws-text)]">
      <a href="#main-content" className="skip-link">
        {t('common.skipToMain', 'Skip to main content')}
      </a>

      <header className="border-b border-[var(--ws-border)] bg-[var(--ws-surface)]">
        <div className="mx-auto flex min-h-16 max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:h-16 sm:flex-nowrap sm:px-6 sm:py-0">
          <BrandLogo to="/" size="sm" />

          <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap sm:gap-2">
            <ThemeToggle compact />
            <AccessibilityQuickMenu />
            <LanguageSelector compact selectClassName="max-w-[136px] sm:max-w-none" />
            {isOnboardingComplete ? (
              <Link to="/dashboard">
                <Button variant="ghost" size="sm" leftIcon={ArrowLeft}>
                  {t('buttons.backToDashboard', 'Back to Dashboard')}
                </Button>
              </Link>
            ) : null}
            <Button variant="outline" size="sm" leftIcon={LogOut} onClick={handleSignOut}>
              {t('buttons.signOut', 'Sign Out')}
            </Button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-8 focus:outline-none sm:px-6 sm:py-10">
        <div className="mx-auto max-w-3xl">
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </div>
      </main>
    </div>
  );
}
