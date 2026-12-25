import { AlertTriangle, Lock, UserPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Button } from '../shared/components/common/Button';
import { Card } from '../shared/components/common/Card';
import { LoadingState } from '../shared/components/common/LoadingState';
import { useAuth } from '../features/auth/hooks/useAuth';
import { useLanguage } from '../shared/hooks/useLanguage';

/**
 * Guards authenticated, onboarded, and role-scoped routes.
 * Supabase RLS remains authoritative on all data operations.
 */
export function ProtectedRoute({ requireOnboarding = true, requiredRole = null }) {
  const location = useLocation();
  const { t } = useLanguage();
  const {
    isLoading,
    isProfileLoading,
    isAuthenticated,
    isOnboardingComplete,
    hasWorkerRole,
    hasRecruiterRole,
    isAdmin,
    activeWorkspace,
    accountError,
    refreshAccountData,
    signOut,
  } = useAuth();

  if (isLoading || (isAuthenticated && isProfileLoading)) {
    return (
      <LoadingState
        fullHeight
        label={t('guards.verifyingSession', 'Verifying session...')}
      />
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (accountError) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <Card padding="lg" className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900">
            {t('guards.unableLoadAccount', 'Unable to load account details')}
          </h2>
          <p className="mt-2 text-sm text-slate-600">{accountError}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Button variant="primary" size="sm" onClick={refreshAccountData}>
              {t('buttons.retry', 'Retry')}
            </Button>
            <Button variant="outline" size="sm" onClick={signOut}>
              {t('buttons.signOut', 'Sign Out')}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (requireOnboarding && !isOnboardingComplete) {
    return <Navigate to="/onboarding" replace />;
  }

  if (requiredRole === 'JOB_SEEKER' && !hasWorkerRole) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <Card padding="lg" className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-[#1D4ED8]">
            <UserPlus className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900">
            {t('guards.workerRoleMissingTitle', 'Worker Role Not Enabled')}
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            {t(
              'guards.workerRoleMissingDesc',
              'Enable the Worker / Job Seeker role in onboarding to access worker tools.'
            )}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Link to="/onboarding">
              <Button variant="primary" size="sm">
                {t('guards.updateRolesBtn', 'Update Roles in Onboarding')}
              </Button>
            </Link>
            {hasRecruiterRole ? (
              <Link to="/recruiter/dashboard">
                <Button variant="outline" size="sm">
                  {t('guards.goToRecruiterHub', 'Go to Recruiter Hub')}
                </Button>
              </Link>
            ) : null}
          </div>
        </Card>
      </div>
    );
  }

  if (requiredRole === 'RECRUITER' && !hasRecruiterRole) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <Card padding="lg" className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-[#0F2942]">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900">
            {t('guards.recruiterRoleMissingTitle', 'Recruiter Access Required')}
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            {t(
              'guards.recruiterRoleMissingDesc',
              'Your account does not currently have the Recruiter role enabled. You can add the Recruiter role under the same WORKSPHERE account.'
            )}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Link to="/onboarding">
              <Button variant="primary" size="sm">
                {t('guards.enableRecruiterBtn', 'Enable Recruiter Role')}
              </Button>
            </Link>
            <Link to="/dashboard">
              <Button variant="outline" size="sm">
                {t('guards.backToWorkerDashboard', 'Back to Worker Dashboard')}
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  if (requiredRole === 'ADMIN' && !isAdmin) {
    const fallbackTarget =
      activeWorkspace === 'RECRUITER' && hasRecruiterRole
        ? '/recruiter/dashboard'
        : hasWorkerRole
          ? '/dashboard'
          : isOnboardingComplete
            ? '/workspace'
            : '/onboarding';
    return <Navigate to={fallbackTarget} replace />;
  }

  return <Outlet />;
}
