import { Link, Outlet, useLocation } from 'react-router-dom';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { LanguageSelector } from '../components/common/LanguageSelector';
import { ThemeToggle } from '../components/common/ThemeToggle';
import { BrandLogo } from './BrandLogo';
import { useLanguage } from '../hooks/useLanguage';

/**
 * Focused, accessible layout shell for authentication flows with compact language selector.
 * Preserves the existing Sign-In route (/login) visually and functionally unchanged in Phase 1.
 */
export function AuthLayout() {
  const { t } = useLanguage();
  const { pathname } = useLocation();
  const isSignInPage = pathname === '/login';

  if (isSignInPage) {
    return (
      <div
        data-theme="light"
        style={{ '--ws-btn-primary': '#0F2942' }}
        className="flex min-h-screen flex-col bg-slate-50 text-slate-900"
      >
        <a href="#main-content" className="skip-link">
          {t('common.skipToMain', 'Skip to main content')}
        </a>

        <header className="px-4 pt-6 sm:px-8">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <BrandLogo to="/" />
            <div className="flex items-center gap-3">
              <LanguageSelector compact />
              <Link
                to="/"
                className="text-sm font-medium text-slate-600 transition-colors hover:text-slate-900"
              >
                {t('auth.backToHome', 'Back to home')}
              </Link>
            </div>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex flex-1 items-center justify-center px-4 py-10 focus:outline-none sm:px-6"
        >
          <div className="w-full max-w-[440px]">
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>

        <footer className="border-t border-slate-200 bg-white px-4 py-4 text-center text-xs text-slate-500">
          WORKSPHERE — {t('brand.tagline')}
        </footer>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[var(--ws-canvas)] text-[var(--ws-text)]">
      <a href="#main-content" className="skip-link">
        {t('common.skipToMain', 'Skip to main content')}
      </a>

      <header className="px-4 pt-6 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <BrandLogo to="/" />
          <div className="flex items-center gap-2.5">
            <ThemeToggle compact />
            <LanguageSelector compact />
            <Link
              to="/"
              className="text-sm font-medium text-[var(--ws-text-muted)] transition-colors hover:text-[var(--ws-text)]"
            >
              {t('auth.backToHome', 'Back to home')}
            </Link>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 items-center justify-center px-4 py-10 focus:outline-none sm:px-6"
      >
        <div data-theme="light" className="w-full max-w-[440px]">
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </div>
      </main>

      <footer className="border-t border-[var(--ws-border)] bg-[var(--ws-surface)] px-4 py-4 text-center text-xs text-[var(--ws-text-muted)]">
        WORKSPHERE — {t('brand.tagline')}
      </footer>
    </div>
  );
}
