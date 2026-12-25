import { Suspense, lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import { LoadingState } from '../shared/components/common/LoadingState';
import { useLanguage } from '../shared/hooks/useLanguage';
import { AuthLayout } from '../shared/layouts/AuthLayout';
import { DashboardLayout } from '../shared/layouts/DashboardLayout';
import { HubLayout } from '../shared/layouts/HubLayout';
import { OnboardingLayout } from '../shared/layouts/OnboardingLayout';
import { PublicLayout } from '../shared/layouts/PublicLayout';
import { AdaptiveHelpLayout } from '../shared/layouts/AdaptiveHelpLayout';
import { ProtectedRoute } from './ProtectedRoute';
import { PublicOnlyRoute } from './PublicOnlyRoute';

const lazyNamed = (loader, exportName) =>
  lazy(() => loader().then((module) => ({ default: module[exportName] })));

const LandingPage = lazyNamed(() => import('../app/LandingPage'), 'LandingPage');
const NotFoundPage = lazyNamed(() => import('../app/NotFoundPage'), 'NotFoundPage');
const RoleHubPage = lazyNamed(() => import('../features/profile-settings/pages/RoleHubPage'), 'RoleHubPage');
const RecruiterVerificationPage = lazyNamed(
  () => import('../features/verification/pages/RecruiterVerificationPage'),
  'RecruiterVerificationPage'
);
const LoginPage = lazyNamed(() => import('../features/auth/pages/LoginPage'), 'LoginPage');
const RegisterPage = lazyNamed(() => import('../features/auth/pages/RegisterPage'), 'RegisterPage');
const ForgotPasswordPage = lazyNamed(
  () => import('../features/auth/pages/ForgotPasswordPage'),
  'ForgotPasswordPage'
);
const ResetPasswordPage = lazyNamed(
  () => import('../features/auth/pages/ResetPasswordPage'),
  'ResetPasswordPage'
);
const OnboardingPage = lazyNamed(
  () => import('../features/onboarding/pages/OnboardingPage'),
  'OnboardingPage'
);
const DashboardPage = lazyNamed(
  () => import('../features/job-seeker/pages/DashboardPage'),
  'DashboardPage'
);
const RecruiterDashboardPage = lazyNamed(
  () => import('../features/recruiter/pages/RecruiterDashboardPage'),
  'RecruiterDashboardPage'
);
const JobsPage = lazyNamed(() => import('../features/jobs/pages/JobsPage'), 'JobsPage');
const NearbyJobsPage = lazyNamed(
  () => import('../features/nearby-jobs/pages/NearbyJobsPage'),
  'NearbyJobsPage'
);
const SalaryDiscoveryPage = lazyNamed(() => import('../features/jobs/pages/SalaryDiscoveryPage'), 'SalaryDiscoveryPage');
const JobDetailPage = lazyNamed(() => import('../features/jobs/pages/JobDetailPage'), 'JobDetailPage');
const ComparePage = lazyNamed(() => import('../features/jobs/pages/ComparePage'), 'ComparePage');
const CreateJobPage = lazyNamed(() => import('../features/jobs/pages/CreateJobPage'), 'CreateJobPage');
const RecruiterJobsPage = lazyNamed(
  () => import('../features/jobs/pages/RecruiterJobsPage'),
  'RecruiterJobsPage'
);
const ApplicationsPage = lazyNamed(
  () => import('../features/applications/pages/ApplicationsPage'),
  'ApplicationsPage'
);
const RecruiterApplicationsPage = lazyNamed(
  () => import('../features/applications/pages/RecruiterApplicationsPage'),
  'RecruiterApplicationsPage'
);
const SavedJobsPage = lazyNamed(
  () => import('../features/job-seeker/pages/SavedJobsPage'),
  'SavedJobsPage'
);
const ProfilePage = lazyNamed(() => import('../features/profile-settings/pages/ProfilePage'), 'ProfilePage');
const RecruiterProfilePage = lazyNamed(
  () => import('../features/recruiter/pages/RecruiterProfilePage'),
  'RecruiterProfilePage'
);
const MessagesPage = lazyNamed(() => import('../features/messaging/pages/MessagesPage'), 'MessagesPage');
const NotificationsPage = lazyNamed(
  () => import('../features/notifications/pages/NotificationsPage'),
  'NotificationsPage'
);
const SettingsPage = lazyNamed(() => import('../features/profile-settings/pages/SettingsPage'), 'SettingsPage');
const HelpCenterPage = lazyNamed(() => import('../features/help-support/pages/HelpCenterPage'), 'HelpCenterPage');
const AnalyticsPage = lazyNamed(() => import('../features/job-seeker/pages/AnalyticsPage'), 'AnalyticsPage');
const AdminPage = lazyNamed(() => import('../features/admin/pages/AdminPage'), 'AdminPage');

/**
 * Centralized code-split application route definitions with Supabase Auth,
 * onboarding, and role-based route protection.
 */
export function AppRoutes() {
  const { t } = useLanguage();
  return (
    <Suspense fallback={<LoadingState fullHeight label={t('common.loadingApp', 'Loading WORKSPHERE...')} />}>
      <Routes>
        {/* Public Landing */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<LandingPage />} />
        </Route>

        {/* Adaptive Help Center & Interactive Tutorials */}
        <Route element={<AdaptiveHelpLayout />}>
          <Route path="/help" element={<HelpCenterPage />} />
          <Route path="/salaries" element={<SalaryDiscoveryPage />} />
        </Route>

        {/* Public-Only Auth Routes (redirect away when signed in) */}
        <Route element={<PublicOnlyRoute />}>
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          </Route>
        </Route>

        {/* Password Recovery Route (requires active Supabase recovery session) */}
        <Route element={<AuthLayout />}>
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Route>

        {/* Onboarding Route (authenticated, before onboarding completion required) */}
        <Route element={<ProtectedRoute requireOnboarding={false} />}>
          <Route element={<OnboardingLayout />}>
            <Route path="/onboarding" element={<OnboardingPage />} />
          </Route>
          <Route element={<DashboardLayout />}>
            <Route path="/analytics" element={<AnalyticsPage />} />
          </Route>
        </Route>

        {/* Authenticated + Onboarded General Application Routes */}
        <Route element={<ProtectedRoute requireOnboarding />}>
          <Route element={<HubLayout />}>
            <Route path="/workspace" element={<RoleHubPage />} />
            <Route path="/hub" element={<RoleHubPage />} />
          </Route>
          <Route element={<DashboardLayout />}>
            <Route path="/jobs" element={<JobsPage />} />
            <Route path="/jobs/nearby" element={<NearbyJobsPage />} />
            <Route path="/jobs/:id" element={<JobDetailPage />} />
            <Route path="/messages" element={<MessagesPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>

        {/* Worker-Scoped Routes */}
        <Route element={<ProtectedRoute requireOnboarding requiredRole="JOB_SEEKER" />}>
          <Route element={<DashboardLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/applications" element={<ApplicationsPage />} />
            <Route path="/saved-jobs" element={<SavedJobsPage />} />
            <Route path="/compare" element={<ComparePage />} />
          </Route>
        </Route>

        {/* Recruiter-Scoped Routes */}
        <Route element={<ProtectedRoute requireOnboarding requiredRole="RECRUITER" />}>
          <Route element={<DashboardLayout />}>
            <Route path="/recruiter/dashboard" element={<RecruiterDashboardPage />} />
            <Route path="/recruiter/verification" element={<RecruiterVerificationPage />} />
            <Route path="/recruiter/jobs" element={<RecruiterJobsPage />} />
            <Route path="/recruiter/jobs/create" element={<CreateJobPage />} />
            <Route path="/recruiter/applications" element={<RecruiterApplicationsPage />} />
            <Route path="/recruiter/profile" element={<RecruiterProfilePage />} />
          </Route>
        </Route>

        {/* Admin-Scoped Route */}
        <Route element={<ProtectedRoute requireOnboarding={false} requiredRole="ADMIN" />}>
          <Route element={<DashboardLayout />}>
            <Route path="/admin" element={<AdminPage />} />
          </Route>
        </Route>

        {/* Fallback */}
        <Route element={<PublicLayout />}>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
