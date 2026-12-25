import { Link } from 'react-router-dom';
import { useLanguage } from '../hooks/useLanguage';
import { BrandLogo } from './BrandLogo';

const CURRENT_YEAR = new Date().getFullYear();

const FOOTER_COLUMNS = [
  {
    headingKey: 'nav.footerWorkers',
    headingFallback: 'For Workers',
    links: [
      { key: 'nav.findJobs', label: 'Find Jobs', to: '/jobs' },
      { key: 'marketplace.footerSalaries', label: 'Salary Discovery', to: '/salaries' },
      { key: 'marketplace.footerNearby', label: 'Nearby Jobs', to: '/jobs?nearby=1' },
      { key: 'nav.dashboard', label: 'Worker Dashboard', to: '/dashboard' },
      { key: 'nav.myApplications', label: 'My Applications', to: '/applications' },
      { key: 'nav.savedJobs', label: 'Saved Jobs', to: '/saved-jobs' },
    ],
  },
  {
    headingKey: 'nav.footerRecruiters',
    headingFallback: 'For Recruiters',
    links: [
      { key: 'nav.recruiterDashboard', label: 'Recruiter Hub', to: '/recruiter/dashboard' },
      { key: 'nav.postJob', label: 'Post a Job', to: '/recruiter/jobs/create' },
      { key: 'nav.manageJobs', label: 'Manage Jobs', to: '/recruiter/jobs' },
      { key: 'nav.applicants', label: 'Applicants', to: '/recruiter/applications' },
    ],
  },
  {
    headingKey: 'nav.footerPlatform',
    headingFallback: 'Platform & Account',
    links: [
      { key: 'buttons.signIn', label: 'Sign In', to: '/login' },
      { key: 'auth.createAccountLink', label: 'Create Account', to: '/register' },
      { key: 'nav.helpCenter', label: 'Help Center', to: '/help' },
      { key: 'nav.settings', label: 'Settings', to: '/settings' },
    ],
  },
];

/**
 * Clean global footer with multi-column navigation and platform copyright.
 */
export function PublicFooter() {
  const { t } = useLanguage();

  return (
    <footer className="border-t border-[var(--ws-border)] bg-[var(--ws-surface)]">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <BrandLogo to="/" showTagline />
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-[var(--ws-text-muted)]">
              {t(
                'brand.footerDesc',
                'Every Skill Matters. Every Person Deserves an Opportunity. Connecting workers, skilled trades, domestic professionals, and global enterprises on one unified employment platform.'
              )}
            </p>
          </div>

          <div className="grid gap-8 sm:grid-cols-3 lg:col-span-8">
            {FOOTER_COLUMNS.map((column) => (
              <div key={column.headingKey}>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ws-text)]">
                  {t(column.headingKey, column.headingFallback)}
                </h3>
                <ul className="mt-3 space-y-2">
                  {column.links.map((link) => (
                    <li key={link.to}>
                      <Link
                        to={link.to}
                        className="text-sm text-[var(--ws-text-muted)] transition-colors hover:text-[var(--ws-accent-text)]"
                      >
                        {t(link.key, link.label)}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-8 border-t border-[var(--ws-border)] pt-5 text-xs text-[var(--ws-text-muted)]">
          <p>
            © {CURRENT_YEAR} {t('brand.name', 'WORKSPHERE')}.{' '}
            {t('nav.footerCopyright', 'Universal Employment Creation & Discovery Platform.')}
          </p>
        </div>
      </div>
    </footer>
  );
}
