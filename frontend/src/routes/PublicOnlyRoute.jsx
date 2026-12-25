import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { LoadingState } from '../shared/components/common/LoadingState';
import { useAuth } from '../features/auth/hooks/useAuth';
import { useLanguage } from '../shared/hooks/useLanguage';

/**
 * Redirects authenticated users away from /login, /register, and /forgot-password:
 * - Admin accounts go directly to /admin (bypassing ordinary workspace selection)
 * - First-time users go to /onboarding ("Let's Build Your Profile")
 * - Users who finished onboarding but have not chosen a workspace go to /workspace
 * - Returning users go straight to their previously selected workspace dashboard
 */
export function PublicOnlyRoute() {
  const location = useLocation();
  const { t } = useLanguage();
  const {
    isLoading,
    isProfileLoading,
    isAuthenticated,
    isOnboardingComplete,
    hasSelectedWorkspace,
    hasWorkerRole,
    hasRecruiterRole,
    isAdmin,
    activeWorkspace,
  } = useAuth();

  if (isLoading || (isAuthenticated && isProfileLoading)) {
    return <LoadingState fullHeight label={t('common.restoringSession', 'Restoring session...')} />;
  }

  if (isAuthenticated) {
    if (isAdmin && !hasWorkerRole && !hasRecruiterRole) {
      return <Navigate to="/admin" replace />;
    }

    if (!isOnboardingComplete) {
      return <Navigate to="/onboarding" replace />;
    }

    if (!hasSelectedWorkspace && !isAdmin) {
      return <Navigate to="/workspace" replace />;
    }

    const from = location.state?.from;
    if (from?.pathname && !['/login', '/register', '/forgot-password'].includes(from.pathname)) {
      return <Navigate to={`${from.pathname}${from.search || ''}`} replace />;
    }

    if (isAdmin && (activeWorkspace === 'ADMIN' || !activeWorkspace)) {
      return <Navigate to="/admin" replace />;
    }
    if (activeWorkspace === 'RECRUITER' && hasRecruiterRole) {
      return <Navigate to="/recruiter/dashboard" replace />;
    }
    if (activeWorkspace === 'JOB_SEEKER' && hasWorkerRole) {
      return <Navigate to="/dashboard" replace />;
    }
    if (hasRecruiterRole && !hasWorkerRole) {
      return <Navigate to="/recruiter/dashboard" replace />;
    }
    if (hasWorkerRole && !hasRecruiterRole) {
      return <Navigate to="/dashboard" replace />;
    }
    if (isAdmin) {
      return <Navigate to="/admin" replace />;
    }

    return <Navigate to="/workspace" replace />;
  }

  return <Outlet />;
}
