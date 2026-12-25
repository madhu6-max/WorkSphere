import { Outlet } from 'react-router-dom';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { PublicFooter } from './PublicFooter';
import { PublicNavbar } from './PublicNavbar';
import { useLanguage } from '../hooks/useLanguage';

/**
 * Layout shell for public pages with skip-to-content landmark support.
 */
export function PublicLayout() {
  const { t } = useLanguage();

  return (
    <div className="flex min-h-screen flex-col bg-[var(--ws-canvas)] text-[var(--ws-text)]">
      <a href="#main-content" className="skip-link">
        {t('common.skipToMain', 'Skip to main content')}
      </a>
      <PublicNavbar />
      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>
      <PublicFooter />
    </div>
  );
}
