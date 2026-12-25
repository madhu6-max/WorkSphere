import { useAuth } from '../../features/auth/hooks/useAuth';
import { DashboardLayout } from './DashboardLayout';
import { PublicLayout } from './PublicLayout';

/**
 * Adaptive layout wrapper allowing `/help` to render inside DashboardLayout
 * when authenticated/onboarded and inside PublicLayout for visitors.
 */
export function AdaptiveHelpLayout() {
  const { isAuthenticated, isOnboardingComplete } = useAuth();
  return isAuthenticated && isOnboardingComplete ? (
    <DashboardLayout />
  ) : (
    <PublicLayout />
  );
}
