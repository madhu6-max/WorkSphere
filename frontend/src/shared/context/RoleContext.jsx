import { useCallback, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../features/auth/hooks/useAuth';
import { RoleContext } from './roleContextInstance';

const WORKER_SCOPED_PREFIXES = [
  '/dashboard',
  '/jobs',
  '/profile',
  '/applications',
  '/saved-jobs',
  '/compare',
];

/**
 * Tracks active UI workspace perspective (WORKER, RECRUITER, or ADMIN).
 * Keeps Job Seeker, Recruiter, and Admin navigation completely isolated.
 */
export function RoleProvider({ children }) {
  const location = useLocation();
  const { hasWorkerRole, hasRecruiterRole, isAdmin, activeWorkspace, setActiveWorkspace } = useAuth();

  const setActiveRole = useCallback(
    (nextRole) => {
      const mapped = nextRole === 'RECRUITER' ? 'RECRUITER' : nextRole === 'ADMIN' ? 'ADMIN' : 'JOB_SEEKER';
      setActiveWorkspace(mapped);
    },
    [setActiveWorkspace]
  );

  const activeRole = useMemo(() => {
    if (location.pathname.startsWith('/admin')) {
      return isAdmin ? 'ADMIN' : 'WORKER';
    }
    if (location.pathname.startsWith('/recruiter')) {
      return 'RECRUITER';
    }
    if (
      hasWorkerRole &&
      WORKER_SCOPED_PREFIXES.some((prefix) => location.pathname.startsWith(prefix))
    ) {
      return 'WORKER';
    }
    if (isAdmin && !hasWorkerRole && !hasRecruiterRole) {
      return 'ADMIN';
    }

    if (activeWorkspace === 'RECRUITER' && hasRecruiterRole) return 'RECRUITER';
    if (activeWorkspace === 'JOB_SEEKER' && hasWorkerRole) return 'WORKER';
    if (activeWorkspace === 'ADMIN' && isAdmin) return 'ADMIN';

    if (!hasWorkerRole && hasRecruiterRole) return 'RECRUITER';
    if (isAdmin) return 'ADMIN';
    return 'WORKER';
  }, [
    location.pathname,
    hasWorkerRole,
    hasRecruiterRole,
    isAdmin,
    activeWorkspace,
  ]);

  const value = useMemo(
    () => ({
      activeRole,
      setActiveRole,
      isRecruiterMode: activeRole === 'RECRUITER',
      isAdminMode: activeRole === 'ADMIN',
    }),
    [activeRole, setActiveRole]
  );

  return <RoleContext.Provider value={value}>{children}</RoleContext.Provider>;
}
