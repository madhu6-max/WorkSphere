import {
  AlertTriangle,
  BarChart3,
  Bell,
  Bookmark,
  Briefcase,
  Building2,
  FileText,
  FileWarning,
  Gavel,
  GitCompare,
  HelpCircle,
  History,
  Languages,
  LayoutDashboard,
  LifeBuoy,
  MapPin,
  MessageSquare,
  PlusCircle,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';

/**
 * Progressive-disclosure grouped navigation for Job Seeker mode.
 * Essential core items remain visible initially; secondary sections expand on demand.
 */
export const JOB_SEEKER_NAV_GROUPS = [
  {
    id: 'core',
    label: 'Work',
    i18nKey: 'navGroups.work',
    defaultOpen: true,
    items: [
      { label: 'Dashboard', i18nKey: 'nav.dashboard', to: '/dashboard', icon: LayoutDashboard, end: true },
      { label: 'Find Jobs', i18nKey: 'nav.findJobs', to: '/jobs', icon: Search, end: true },
      { label: 'Nearby Jobs', i18nKey: 'nav.nearbyJobs', to: '/jobs/nearby', icon: MapPin, end: true },
      { label: 'My Applications', i18nKey: 'nav.myApplications', to: '/applications', icon: FileText },
      { label: 'Saved Jobs', i18nKey: 'nav.savedJobs', to: '/saved-jobs', icon: Bookmark },
    ],
  },
  {
    id: 'inbox',
    label: 'Inbox',
    i18nKey: 'navGroups.inbox',
    defaultOpen: false,
    items: [
      { label: 'Messages', i18nKey: 'nav.messages', to: '/messages', icon: MessageSquare },
      { label: 'Notifications', i18nKey: 'nav.notifications', to: '/notifications', icon: Bell },
    ],
  },
  {
    id: 'more',
    label: 'Profile & Tools',
    i18nKey: 'navGroups.profileTools',
    defaultOpen: false,
    items: [
      { label: 'My Profile', i18nKey: 'nav.myProfile', to: '/profile', icon: User },
      { label: 'Compare Jobs', i18nKey: 'nav.compare', to: '/compare', icon: GitCompare },
      { label: 'Analytics', i18nKey: 'nav.analytics', to: '/analytics', icon: BarChart3 },
      { label: 'Settings', i18nKey: 'nav.settings', to: '/settings', icon: Settings },
      { label: 'Help', i18nKey: 'nav.help', to: '/help', icon: HelpCircle },
    ],
  },
];

/**
 * Progressive-disclosure grouped navigation for Recruiter mode.
 */
export const RECRUITER_NAV_GROUPS = [
  {
    id: 'core',
    label: 'Hiring',
    i18nKey: 'navGroups.hiring',
    defaultOpen: true,
    items: [
      {
        label: 'Dashboard',
        i18nKey: 'nav.dashboard',
        to: '/recruiter/dashboard',
        icon: LayoutDashboard,
        end: true,
      },
      { label: 'Post a Job', i18nKey: 'nav.postJob', to: '/recruiter/jobs/create', icon: PlusCircle },
      { label: 'Manage Jobs', i18nKey: 'nav.manageJobs', to: '/recruiter/jobs', icon: Briefcase, end: true },
      { label: 'Applicants', i18nKey: 'nav.applicants', to: '/recruiter/applications', icon: Users },
    ],
  },
  {
    id: 'inbox',
    label: 'Inbox',
    i18nKey: 'navGroups.inbox',
    defaultOpen: false,
    items: [
      { label: 'Messages', i18nKey: 'nav.messages', to: '/messages', icon: MessageSquare },
      { label: 'Notifications', i18nKey: 'nav.notifications', to: '/notifications', icon: Bell },
    ],
  },
  {
    id: 'more',
    label: 'Company & Tools',
    i18nKey: 'navGroups.companyTools',
    defaultOpen: false,
    items: [
      {
        label: 'Company / Recruiter Profile',
        i18nKey: 'nav.companyRecruiterProfile',
        to: '/recruiter/profile',
        icon: Building2,
      },
      {
        label: 'Verification',
        i18nKey: 'nav.verification',
        to: '/recruiter/verification',
        icon: ShieldCheck,
      },
      { label: 'Analytics', i18nKey: 'nav.analytics', to: '/analytics', icon: BarChart3 },
      { label: 'Settings', i18nKey: 'nav.settings', to: '/settings', icon: Settings },
      { label: 'Help', i18nKey: 'nav.help', to: '/help', icon: HelpCircle },
    ],
  },
];

/**
 * Progressive-disclosure grouped navigation for verified Admin accounts ONLY.
 */
export const ADMIN_NAV_GROUPS = [
  {
    id: 'core',
    label: 'Administration',
    i18nKey: 'navGroups.administration',
    defaultOpen: true,
    items: [
      { label: 'Admin Dashboard', i18nKey: 'nav.adminDashboard', to: '/admin?tab=overview', icon: LayoutDashboard },
      { label: 'User Management', i18nKey: 'admin.usersTab', to: '/admin?tab=users', icon: Users },
      { label: 'Recruiter Verification', i18nKey: 'nav.recruiterVerification', to: '/admin?tab=verifications', icon: ShieldCheck },
      { label: 'Job Management', i18nKey: 'admin.jobsTab', to: '/admin?tab=jobs', icon: Briefcase },
    ],
  },
  {
    id: 'moderation',
    label: 'Safety & Moderation',
    i18nKey: 'navGroups.safetyModeration',
    defaultOpen: false,
    items: [
      { label: 'Reports', i18nKey: 'nav.reports', to: '/admin?tab=reports', icon: FileWarning },
      { label: 'Risk & Duplicates', i18nKey: 'admin.riskTab', to: '/admin?tab=risk', icon: AlertTriangle },
      { label: 'Disputes', i18nKey: 'admin.disputesTab', to: '/admin?tab=disputes', icon: Scale },
      { label: 'Appeals', i18nKey: 'admin.appealsTab', to: '/admin?tab=appeals', icon: Gavel },
    ],
  },
  {
    id: 'operations',
    label: 'Operations',
    i18nKey: 'navGroups.operations',
    defaultOpen: false,
    items: [
      { label: 'Platform Analytics', i18nKey: 'admin.analyticsTab', to: '/admin?tab=analytics', icon: BarChart3 },
      { label: 'Support Requests', i18nKey: 'admin.supportTab', to: '/admin?tab=support', icon: LifeBuoy },
      { label: 'Translations', i18nKey: 'admin.translationsTab', to: '/admin?tab=translations', icon: Languages },
      { label: 'Audit Logs', i18nKey: 'admin.auditTab', to: '/admin?tab=audit', icon: History },
      { label: 'Settings', i18nKey: 'nav.settings', to: '/settings', icon: Settings },
    ],
  },
];

export const JOB_SEEKER_NAV_ITEMS = JOB_SEEKER_NAV_GROUPS.flatMap((g) => g.items);
export const RECRUITER_NAV_ITEMS = RECRUITER_NAV_GROUPS.flatMap((g) => g.items);
export const ADMIN_NAV_ITEMS = ADMIN_NAV_GROUPS.flatMap((g) => g.items);
export const WORKER_NAV_ITEMS = JOB_SEEKER_NAV_ITEMS;
