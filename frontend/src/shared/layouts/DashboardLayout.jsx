import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Outlet } from 'react-router-dom';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { MobileNavDrawer } from './navigation/MobileNavDrawer';
import { Sidebar } from './navigation/Sidebar';
import { Topbar } from './navigation/Topbar';
import { useAuth } from '../../features/auth/hooks/useAuth';
import { useDisclosure } from '../hooks/useDisclosure';
import { useLanguage } from '../hooks/useLanguage';
import { cn } from '../utils/cn';

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'worksphere_sidebar_collapsed_v1';

function readInitialSidebarCollapsed() {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * Authenticated application shell featuring skip-link, semantic landmarks,
 * collapsible desktop sidebar with persisted preference, mobile drawer,
 * topbar, and RTL-ready logical offsets.
 */
export function DashboardLayout() {
  const mobileDrawer = useDisclosure(false);
  const { user } = useAuth();
  const { t } = useLanguage();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(readInitialSidebarCollapsed);

  const toggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors (private mode / quota).
      }
      return next;
    });
  };

  const toggleLabel = isSidebarCollapsed
    ? t('nav.expandSidebar', 'Expand sidebar')
    : t('nav.collapseSidebar', 'Collapse sidebar');

  return (
    <div className="min-h-screen bg-[var(--ws-canvas)] text-[var(--ws-text)]">
      <a href="#main-content" className="skip-link">
        {t('common.skipToMain', 'Skip to main content')}
      </a>

      <Sidebar isCollapsed={isSidebarCollapsed} />

      <button
        type="button"
        data-sidebar-toggle
        onClick={toggleSidebar}
        aria-expanded={!isSidebarCollapsed}
        aria-controls="workspace-sidebar"
        aria-label={toggleLabel}
        title={toggleLabel}
        className={cn(
          'hidden lg:inline-flex fixed top-1/2 z-40 -translate-y-1/2 items-center justify-center cursor-pointer',
          'border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] shadow-sm',
          'hover:border-[var(--ws-accent)] hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-accent-text)]',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ws-focus-ring)]',
          'transition-[inset-inline-start,transform,width,height,border-radius,background-color,border-color,color,box-shadow] duration-[250ms] ease-in-out motion-reduce:transition-none',
          isSidebarCollapsed
            ? 'start-0 translate-x-0 h-11 w-6 rounded-s-none rounded-e-lg border-s-0'
            : 'start-64 -translate-x-1/2 rtl:translate-x-1/2 h-9 w-6 rounded-full'
        )}
      >
        {isSidebarCollapsed ? (
          <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        ) : (
          <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        )}
      </button>

      <MobileNavDrawer isOpen={mobileDrawer.isOpen} onClose={mobileDrawer.close} />

      <div
        className={cn(
          'flex min-h-screen flex-col transition-[padding] duration-[250ms] ease-in-out motion-reduce:transition-none',
          isSidebarCollapsed ? 'lg:ps-0' : 'lg:ps-64'
        )}
      >
        <Topbar onOpenMobileNav={mobileDrawer.open} />

        <main id="main-content" tabIndex={-1} className="flex-1 p-4 focus:outline-none sm:p-6 lg:p-8">
          <div
            className={cn(
              'mx-auto w-full transition-[max-width] duration-[250ms] ease-in-out motion-reduce:transition-none',
              isSidebarCollapsed ? 'max-w-none' : 'max-w-6xl'
            )}
          >
            <ErrorBoundary>
              <Outlet key={user?.id || 'anon'} />
            </ErrorBoundary>
          </div>
        </main>
      </div>
    </div>
  );
}
