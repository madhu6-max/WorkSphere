import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  Briefcase,
  Building2,
  Compass,
  GraduationCap,
  MapPin,
  Navigation,
  Search,
  Sparkles,
  Users,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../shared/components/common/Button';
import { useAuth } from '../features/auth/hooks/useAuth';
import { useLanguage } from '../shared/hooks/useLanguage';
import { supabase } from '../config/supabase';
import {
  CITY_DISCOVERY_ITEMS,
  EMPLOYMENT_TYPE_DISCOVERY_ITEMS,
  QUALIFICATION_DISCOVERY_ITEMS,
  ROLE_DISCOVERY_ITEMS,
} from '../features/jobs/utils/marketplaceDiscovery';

/**
 * Original, photography-rich WORKSPHERE public marketplace homepage.
 * Uses strictly genuine live counts when returned by Supabase RLS (never fabricated).
 * Preserves all existing entry pathways, routes, localization, and light/dark themes.
 */
export function LandingPage() {
  const navigate = useNavigate();
  const {
    isAuthenticated,
    isOnboardingComplete,
    hasSelectedWorkspace,
    hasWorkerRole,
    hasRecruiterRole,
    isAdmin,
    activeWorkspace,
  } = useAuth();
  const { t } = useLanguage();

  const [heroQuery, setHeroQuery] = useState('');
  const [heroExp, setHeroExp] = useState('');
  const [heroLoc, setHeroLoc] = useState('');
  const [hireRole, setHireRole] = useState('');
  const [hireCity, setHireCity] = useState('');
  const [liveCityCounts, setLiveCityCounts] = useState({});
  const [liveTotalOpen, setLiveTotalOpen] = useState(null);

  useEffect(() => {
    let active = true;
    // Read-only public listing count summary (never fails or fabricates numbers)
    supabase
      .from('jobs')
      .select('city, vacancies, filled_vacancies, expires_at')
      .eq('status', 'PUBLISHED')
      .limit(200)
      .then(({ data, error }) => {
        if (!active || error || !Array.isArray(data)) return;
        const now = Date.now();
        const cityMap = {};
        let openTotal = 0;
        for (const row of data) {
          if (row.expires_at && new Date(row.expires_at).getTime() <= now) continue;
          const remaining = Math.max(0, (row.vacancies ?? 1) - (row.filled_vacancies ?? 0));
          if (remaining <= 0) continue;
          openTotal += 1;
          const cityKey = (row.city || '').trim().toLowerCase();
          if (cityKey) cityMap[cityKey] = (cityMap[cityKey] || 0) + 1;
        }
        setLiveCityCounts(cityMap);
        setLiveTotalOpen(openTotal);
      })
      .catch(() => {
        // Leave counts hidden gracefully if offline
      });
    return () => {
      active = false;
    };
  }, []);

  const authenticatedTarget = (() => {
    if (isAdmin && !hasWorkerRole && !hasRecruiterRole) return '/admin';
    if (!isOnboardingComplete) return '/onboarding';
    if (!hasSelectedWorkspace) return '/workspace';
    if (activeWorkspace === 'RECRUITER' && hasRecruiterRole) return '/recruiter/dashboard';
    if (hasWorkerRole) return '/dashboard';
    if (hasRecruiterRole) return '/recruiter/dashboard';
    if (isAdmin) return '/admin';
    return '/workspace';
  })();

  const handleHeroSearch = (e) => {
    e.preventDefault();
    const params = new URLSearchParams();
    const combinedQ = [heroQuery.trim(), heroExp.trim()].filter(Boolean).join(' ');
    if (combinedQ) params.set('q', combinedQ);
    if (heroLoc.trim()) params.set('location', heroLoc.trim());
    const qs = params.toString();
    navigate(qs ? `/jobs?${qs}` : '/jobs');
  };

  const handleStartHiring = (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate('/register');
      return;
    }
    if (!isOnboardingComplete) {
      navigate('/onboarding');
      return;
    }
    const params = new URLSearchParams();
    if (hireRole.trim()) params.set('role', hireRole.trim());
    if (hireCity.trim()) params.set('city', hireCity.trim());
    const qs = params.toString();
    navigate(qs ? `/recruiter/jobs/create?${qs}` : '/recruiter/jobs/create');
  };

  return (
    <div className="bg-[var(--ws-canvas)] text-[var(--ws-text)]">
      {/* 1. Hero + Multi-Field Search + Editorial Workforce Photography */}
      <section className="border-b border-[var(--ws-border)] bg-[var(--ws-surface)]">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8 lg:py-16">
          <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-10">
            <div className="min-w-0 lg:col-span-7">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ws-teal-border)] bg-[var(--ws-teal-subtle)] px-3 py-1 text-xs font-semibold text-[var(--ws-teal-text)]">
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t('landing.eyebrow', 'Universal Employment Platform')}</span>
                {liveTotalOpen !== null && liveTotalOpen > 0 ? (
                  <span className="ms-1 rounded-full bg-[var(--ws-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ws-emerald-text)]">
                    {t('marketplace.vacancyCount', '{count} open', { count: liveTotalOpen })}
                  </span>
                ) : null}
              </div>

              <h1 className="ws-heading-display mt-4 text-3xl font-bold text-[var(--ws-brand-text)] sm:text-[2.65rem] lg:text-[3rem]">
                {t(
                  'landing.heroTitle',
                  'Every Skill Matters. Every Person Deserves an Opportunity.'
                )}
              </h1>

              <p className="mt-4 max-w-2xl text-base leading-relaxed text-[var(--ws-text-secondary)]">
                {t(
                  'landing.heroSubtitle',
                  'Find local, regional, or remote work across trades, services, hospitality, healthcare, agriculture, and technology—or publish openings to hire dependable people.'
                )}
              </p>

              {/* Multi-field Job Search Bar */}
              <form
                onSubmit={handleHeroSearch}
                className="mt-6 grid gap-2 rounded-2xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] p-2 shadow-[var(--ws-shadow-md)] sm:grid-cols-12"
              >
                <label className="flex min-w-0 items-center gap-2 rounded-xl bg-[var(--ws-surface-subtle)] px-3 py-2 sm:col-span-4">
                  <Search className="h-4 w-4 shrink-0 text-[var(--ws-text-muted)]" aria-hidden="true" />
                  <input
                    type="text"
                    value={heroQuery}
                    onChange={(e) => setHeroQuery(e.target.value)}
                    placeholder={t('marketplace.searchTitlePlaceholder', 'Job title, skill, or role')}
                    aria-label={t('marketplace.searchTitlePlaceholder', 'Job title, skill, or role')}
                    className="w-full min-w-0 bg-transparent text-sm text-[var(--ws-text)] placeholder:text-[var(--ws-text-muted)] focus:outline-none"
                  />
                </label>

                <label className="flex min-w-0 items-center gap-2 rounded-xl bg-[var(--ws-surface-subtle)] px-3 py-2 sm:col-span-4">
                  <Briefcase className="h-4 w-4 shrink-0 text-[var(--ws-text-muted)]" aria-hidden="true" />
                  <select
                    value={heroExp}
                    onChange={(e) => setHeroExp(e.target.value)}
                    aria-label={t('marketplace.searchExpPlaceholder', 'Experience level')}
                    className="w-full min-w-0 bg-transparent text-sm text-[var(--ws-text)] focus:outline-none"
                  >
                    <option value="">{t('marketplace.anyExperience', 'Any experience')}</option>
                    <option value="fresher">{t('marketplace.fresher', 'Fresher (0 yrs)')}</option>
                    <option value="1-3 years">{t('marketplace.exp1to3', '1–3 years')}</option>
                    <option value="3-5 years">{t('marketplace.exp3to5', '3–5 years')}</option>
                    <option value="5+ years">{t('marketplace.exp5plus', '5+ years')}</option>
                  </select>
                </label>

                <label className="flex min-w-0 items-center gap-2 rounded-xl bg-[var(--ws-surface-subtle)] px-3 py-2 sm:col-span-4">
                  <MapPin className="h-4 w-4 shrink-0 text-[var(--ws-text-muted)]" aria-hidden="true" />
                  <input
                    type="text"
                    value={heroLoc}
                    onChange={(e) => setHeroLoc(e.target.value)}
                    placeholder={t('marketplace.searchLocPlaceholder', 'City, state, or remote')}
                    aria-label={t('marketplace.searchLocPlaceholder', 'City, state, or remote')}
                    className="w-full min-w-0 bg-transparent text-sm text-[var(--ws-text)] placeholder:text-[var(--ws-text-muted)] focus:outline-none"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1 sm:col-span-12">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ws-text-muted)]">
                    <Link
                      to="/jobs?nearby=1"
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-2.5 py-1 font-medium text-[var(--ws-text-secondary)] hover:border-[var(--ws-accent)] hover:text-[var(--ws-accent-text)]"
                    >
                      <Navigation className="h-3 w-3" aria-hidden="true" />
                      {t('marketplace.footerNearby', 'Nearby Jobs')}
                    </Link>
                    <Link
                      to="/salaries"
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-2.5 py-1 font-medium text-[var(--ws-text-secondary)] hover:border-[var(--ws-accent)] hover:text-[var(--ws-accent-text)]"
                    >
                      <Banknote className="h-3 w-3" aria-hidden="true" />
                      {t('marketplace.salaryBannerTitle', 'Salary Discovery')}
                    </Link>
                  </div>

                  <Button type="submit" variant="primary" size="md" rightIcon={ArrowRight}>
                    {t('marketplace.searchCta', 'Search Jobs')}
                  </Button>
                </div>
              </form>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                {isAuthenticated ? (
                  <Link to={authenticatedTarget}>
                    <Button variant="primary" size="md" rightIcon={ArrowRight}>
                      {!isOnboardingComplete
                        ? t('landing.continueSetup', 'Continue Setup')
                        : hasSelectedWorkspace || isAdmin
                          ? t('nav.dashboard', 'Dashboard')
                          : 'Choose Your Workspace'}
                    </Button>
                  </Link>
                ) : (
                  <>
                    <Link to="/register">
                      <Button variant="primary" size="md" rightIcon={ArrowRight}>
                        {t('buttons.getStarted', 'Get Started')}
                      </Button>
                    </Link>
                    <Link to="/login">
                      <Button variant="outline" size="md">
                        {t('buttons.signIn', 'Sign In')}
                      </Button>
                    </Link>
                  </>
                )}
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-2xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] shadow-[var(--ws-shadow-lg)]">
                <img
                  src="/images/hero-workforce.jpg"
                  alt={t('landing.heroTitle', 'Diverse WORKSPHERE workforce professionals')}
                  width={1200}
                  height={750}
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                  className="aspect-[16/10] w-full object-cover"
                />
                <div className="grid grid-cols-2 divide-x divide-[var(--ws-border)] border-t border-[var(--ws-border)] bg-[var(--ws-surface)] text-xs">
                  <Link
                    to="/jobs"
                    className="flex items-center gap-2 px-3.5 py-3 font-medium text-[var(--ws-text)] transition-colors hover:bg-[var(--ws-surface-subtle)]"
                  >
                    <Compass className="h-4 w-4 shrink-0 text-[var(--ws-accent-text)]" aria-hidden="true" />
                    <span className="truncate">{t('marketplace.viewAllJobsBtn', 'View all jobs')}</span>
                  </Link>
                  <Link
                    to="/salaries"
                    className="flex items-center gap-2 px-3.5 py-3 font-medium text-[var(--ws-text)] transition-colors hover:bg-[var(--ws-surface-subtle)]"
                  >
                    <Banknote className="h-4 w-4 shrink-0 text-[var(--ws-teal-text)]" aria-hidden="true" />
                    <span className="truncate">{t('marketplace.salaryBannerTitle', 'Salary Discovery')}</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Primary Role Pathways (Find Work & Hire Talent / Post a Job) */}
      <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex flex-col justify-between rounded-2xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-6 shadow-[var(--ws-shadow-sm)] transition-all hover:border-[var(--ws-accent-border)] hover:shadow-[var(--ws-shadow-md)]">
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--ws-accent-subtle)] text-[var(--ws-accent-text)]">
                <Users className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-lg font-semibold text-[var(--ws-brand-text)]">
                {t('landing.ctaFindWorkTitle', 'Find Work')}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--ws-text-muted)]">
                {t(
                  'landing.ctaFindWorkSubtext',
                  'Discover opportunities and apply directly across local and remote roles.'
                )}
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              {isAuthenticated ? (
                <Link to={isOnboardingComplete ? '/jobs' : '/onboarding'}>
                  <Button variant="primary" size="sm" rightIcon={ArrowRight}>
                    {isOnboardingComplete
                      ? t('nav.findJobs', 'Find Jobs')
                      : t('buttons.completeOnboarding', 'Complete Onboarding')}
                  </Button>
                </Link>
              ) : (
                <>
                  <Link to="/register">
                    <Button variant="primary" size="sm" rightIcon={ArrowRight}>
                      {t('buttons.getStarted', 'Get Started')}
                    </Button>
                  </Link>
                  <Link
                    to="/login"
                    className="text-sm font-medium text-[var(--ws-accent-text)] hover:underline"
                  >
                    {t('buttons.signIn', 'Sign In')}
                  </Link>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-6 shadow-[var(--ws-shadow-sm)] transition-all hover:border-[var(--ws-teal-border)] hover:shadow-[var(--ws-shadow-md)]">
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--ws-teal-subtle)] text-[var(--ws-teal-text)]">
                <Building2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-lg font-semibold text-[var(--ws-brand-text)]">
                {t('landing.ctaHireTalentTitle', 'Hire Talent / Post a Job')}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--ws-text-muted)]">
                {t(
                  'landing.ctaHireTalentSubtext',
                  'Publish job openings and review applicants from one workspace.'
                )}
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              {isAuthenticated ? (
                <Link to={isOnboardingComplete ? '/recruiter/jobs/create' : '/onboarding'}>
                  <Button variant="outline" size="sm" rightIcon={ArrowRight}>
                    {isOnboardingComplete
                      ? t('nav.postJob', 'Post a Job')
                      : t('buttons.completeOnboarding', 'Complete Onboarding')}
                  </Button>
                </Link>
              ) : (
                <>
                  <Link to="/register">
                    <Button variant="outline" size="sm" rightIcon={ArrowRight}>
                      {t('buttons.getStarted', 'Get Started')}
                    </Button>
                  </Link>
                  <Link
                    to="/login"
                    className="text-sm font-medium text-[var(--ws-accent-text)] hover:underline"
                  >
                    {t('buttons.signIn', 'Sign In')}
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Explore Jobs by Role & Industry (18 Core Sectors) */}
      <section className="border-t border-[var(--ws-border)] bg-[var(--ws-surface)]">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ws-teal-text)]">
                {t('marketplace.quickRoleEyebrow', 'Explore Opportunities')}
              </p>
              <h2 className="ws-heading-display mt-1 text-2xl font-bold text-[var(--ws-brand-text)] sm:text-[1.75rem]">
                {t('marketplace.exploreByRoleTitle', 'Explore jobs by role & industry')}
              </h2>
              <p className="mt-1 text-sm text-[var(--ws-text-muted)]">
                {t(
                  'marketplace.exploreByRoleSub',
                  'Browse all 18 core sectors alongside WORKSPHERE’s complete job category catalogue.'
                )}
              </p>
            </div>
            <Link to="/jobs">
              <Button variant="outline" size="sm" rightIcon={ArrowRight}>
                {t('marketplace.viewAllJobsBtn', 'View all jobs')}
              </Button>
            </Link>
          </div>

          {/* Balanced 4-photo featured sectors strip */}
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { key: 'software', img: '/images/hero-workforce.jpg', q: 'Software IT Developer' },
              { key: 'healthcare', img: '/images/sector-healthcare.jpg', q: 'Healthcare Nurse Medical' },
              { key: 'warehouse', img: '/images/sector-logistics.jpg', q: 'Warehouse Logistics Delivery' },
              { key: 'electrician', img: '/images/trades-skilled.jpg', q: 'Electrician Technician Solar' },
            ].map((feat) => (
              <Link
                key={feat.key}
                to={`/jobs?q=${encodeURIComponent(feat.q)}`}
                className="group overflow-hidden rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] shadow-[var(--ws-shadow-xs)] transition-all hover:-translate-y-0.5 hover:border-[var(--ws-accent-border)] hover:shadow-[var(--ws-shadow-md)]"
              >
                <div className="h-32 overflow-hidden bg-[var(--ws-surface-subtle)]">
                  <img
                    src={feat.img}
                    alt={t(`marketplace.roles.${feat.key}`, feat.key)}
                    width={800}
                    height={500}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover transition-transform duration-[220ms] ease-out group-hover:scale-[1.03]"
                  />
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-sm font-semibold text-[var(--ws-text)] group-hover:text-[var(--ws-accent-text)]">
                    {t(`marketplace.roles.${feat.key}`, feat.key)}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--ws-text-subtle)] group-hover:text-[var(--ws-accent-text)]" aria-hidden="true" />
                </div>
              </Link>
            ))}
          </div>

          {/* Uniform 18-sector grid */}
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-6">
            {ROLE_DISCOVERY_ITEMS.map((item) => {
              const Icon = item.icon;
              const to = item.employmentType
                ? `/jobs?employmentType=${encodeURIComponent(item.employmentType)}`
                : `/jobs?q=${encodeURIComponent(item.query)}`;
              return (
                <Link
                  key={item.key}
                  to={to}
                  className="group flex flex-col justify-between gap-2.5 rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-3.5 transition-all hover:-translate-y-0.5 hover:border-[var(--ws-accent-border)] hover:shadow-[var(--ws-shadow-sm)]"
                >
                  <span className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${item.accent}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="text-xs font-semibold leading-snug text-[var(--ws-text)] group-hover:text-[var(--ws-accent-text)]">
                    {t(`marketplace.roles.${item.key}`, item.key)}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. Explore by Employment Type & Qualification */}
      <section className="mx-auto max-w-6xl space-y-10 px-4 py-12 sm:px-6 lg:px-8">
        <div>
          <h2 className="ws-heading-display text-2xl font-bold text-[var(--ws-brand-text)]">
            {t('marketplace.exploreByTypeTitle', 'Explore by employment type')}
          </h2>
          <p className="mt-1 text-sm text-[var(--ws-text-muted)]">
            {t(
              'marketplace.exploreByTypeSub',
              'Full-time, part-time, daily-wage, freelance, internships, remote, and urgent roles.'
            )}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
            {EMPLOYMENT_TYPE_DISCOVERY_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.key}
                  to={item.to}
                  className={`flex items-center gap-2.5 rounded-xl border bg-[var(--ws-surface)] p-3.5 text-xs font-semibold text-[var(--ws-text)] shadow-[var(--ws-shadow-xs)] transition-all hover:-translate-y-0.5 hover:shadow-[var(--ws-shadow-sm)] ${item.tone}`}
                >
                  <Icon className="h-4 w-4 shrink-0 text-[var(--ws-accent-text)]" aria-hidden="true" />
                  <span className="min-w-0 truncate">{t(`marketplace.types.${item.key}`, item.key)}</span>
                </Link>
              );
            })}
          </div>
        </div>

        <div>
          <h2 className="ws-heading-display text-2xl font-bold text-[var(--ws-brand-text)]">
            {t('marketplace.exploreByQualTitle', 'Explore jobs by qualification')}
          </h2>
          <p className="mt-1 text-sm text-[var(--ws-text-muted)]">
            {t(
              'marketplace.exploreByQualSub',
              'Find roles matching your real education background. Missing info never excludes you.'
            )}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {QUALIFICATION_DISCOVERY_ITEMS.map((item) => {
              const to = item.query ? `/jobs?q=${encodeURIComponent(item.query)}` : '/jobs';
              return (
                <Link
                  key={item.key}
                  to={to}
                  className="flex items-center gap-2.5 rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3.5 py-3 text-xs font-semibold text-[var(--ws-text)] transition-all hover:border-[var(--ws-teal-border)] hover:bg-[var(--ws-teal-subtle)] hover:text-[var(--ws-teal-text)]"
                >
                  <GraduationCap className="h-4 w-4 shrink-0 text-[var(--ws-teal-text)]" aria-hidden="true" />
                  <span className="min-w-0 truncate">{t(`marketplace.quals.${item.key}`, item.key)}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. Explore Jobs by City & Region */}
      <section className="border-t border-[var(--ws-border)] bg-[var(--ws-surface)]">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="ws-heading-display text-2xl font-bold text-[var(--ws-brand-text)] sm:text-[1.75rem]">
                {t('marketplace.exploreByCityTitle', 'Explore jobs by city & region')}
              </h2>
              <p className="mt-1 text-sm text-[var(--ws-text-muted)]">
                {t(
                  'marketplace.exploreByCitySub',
                  'Discover openings across major hubs, all supported countries, or within 100 km of you.'
                )}
              </p>
            </div>
            <Link to="/jobs?nearby=1">
              <Button variant="outline" size="sm" leftIcon={Navigation}>
                {t('marketplace.nearbyBannerCta', 'Open Nearby Jobs')}
              </Button>
            </Link>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {CITY_DISCOVERY_ITEMS.map((city) => {
              const count = liveCityCounts[city.name.toLowerCase()];
              return (
                <Link
                  key={city.name}
                  to={`/jobs?city=${encodeURIComponent(city.name)}`}
                  className="group overflow-hidden rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] shadow-[var(--ws-shadow-xs)] transition-all hover:-translate-y-0.5 hover:border-[var(--ws-accent-border)] hover:shadow-[var(--ws-shadow-md)]"
                >
                  {city.image ? (
                    <div className="relative h-32 overflow-hidden bg-[var(--ws-surface-subtle)]">
                      <img
                        src={city.image}
                        alt={city.name}
                        width={800}
                        height={500}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-[220ms] ease-out group-hover:scale-[1.03]"
                      />
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-2 p-3.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--ws-text)] group-hover:text-[var(--ws-accent-text)]">
                        {city.name}
                      </p>
                      <p className="truncate text-xs text-[var(--ws-text-muted)]">{city.state}</p>
                    </div>
                    {typeof count === 'number' && count > 0 ? (
                      <span className="shrink-0 rounded-full bg-[var(--ws-emerald-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ws-emerald-text)]">
                        {t('marketplace.vacancyCount', '{count} open', { count })}
                      </span>
                    ) : (
                      <MapPin className="h-4 w-4 shrink-0 text-[var(--ws-text-subtle)]" aria-hidden="true" />
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* 6. Nearby Jobs (100 km) & Salary Discovery Spotlights */}
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex flex-col justify-between rounded-2xl border border-[var(--ws-teal-border)] bg-[var(--ws-teal-subtle)] p-6">
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--ws-surface)] text-[var(--ws-teal-text)] shadow-xs">
                <Navigation className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-lg font-bold text-[var(--ws-brand-text)]">
                {t('marketplace.nearbyBannerTitle', 'Find jobs within 100 km of you')}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--ws-text-secondary)]">
                {t(
                  'marketplace.nearbyBannerSub',
                  'Choose a radius and explicitly share location or enter a city—no background GPS tracking.'
                )}
              </p>
            </div>
            <div className="mt-5">
              <Link to="/jobs?nearby=1">
                <Button variant="primary" size="sm" rightIcon={ArrowRight}>
                  {t('marketplace.nearbyBannerCta', 'Open Nearby Jobs')}
                </Button>
              </Link>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-[var(--ws-accent-border)] bg-[var(--ws-accent-subtle)] p-6">
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--ws-surface)] text-[var(--ws-accent-text)] shadow-xs">
                <Banknote className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-lg font-bold text-[var(--ws-brand-text)]">
                {t('marketplace.salaryBannerTitle', 'Salary Discovery')}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--ws-text-secondary)]">
                {t(
                  'marketplace.salaryBannerSub',
                  'Explore advertised pay ranges from real WORKSPHERE job listings—grouped strictly by currency and pay period.'
                )}
              </p>
            </div>
            <div className="mt-5">
              <Link to="/salaries">
                <Button variant="outline" size="sm" rightIcon={ArrowRight}>
                  {t('marketplace.salaryBannerCta', 'Explore Salaries')}
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Recruiter Hiring Spotlight */}
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid items-center gap-8 overflow-hidden rounded-2xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-6 shadow-[var(--ws-shadow-sm)] lg:grid-cols-12 lg:p-8">
          <div className="space-y-4 lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ws-emerald-text)]">
              {t('marketplace.recruiterHireEyebrow', 'For Employers & Businesses')}
            </p>
            <h2 className="ws-heading-display text-2xl font-bold text-[var(--ws-brand-text)] sm:text-[1.75rem]">
              {t('marketplace.recruiterHireTitle', 'Start hiring dependable talent')}
            </h2>
            <p className="text-sm leading-relaxed text-[var(--ws-text-secondary)]">
              {t(
                'marketplace.recruiterHireSub',
                'Choose a role and city to jump directly into job posting, applicant review, or your Recruitment Contact Inbox.'
              )}
            </p>

            <form onSubmit={handleStartHiring} className="grid gap-2.5 sm:grid-cols-12">
              <input
                type="text"
                value={hireRole}
                onChange={(e) => setHireRole(e.target.value)}
                placeholder={t('marketplace.searchTitlePlaceholder', 'Job title, skill, or role')}
                aria-label={t('marketplace.searchTitlePlaceholder', 'Job title, skill, or role')}
                className="h-10 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)] px-3 text-sm text-[var(--ws-text)] sm:col-span-5"
              />
              <input
                type="text"
                value={hireCity}
                onChange={(e) => setHireCity(e.target.value)}
                placeholder={t('marketplace.searchLocPlaceholder', 'City, state, or remote')}
                aria-label={t('marketplace.searchLocPlaceholder', 'City, state, or remote')}
                className="h-10 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)] px-3 text-sm text-[var(--ws-text)] sm:col-span-4"
              />
              <Button type="submit" variant="primary" size="md" className="sm:col-span-3">
                {t('marketplace.startHiringBtn', 'Start Hiring')}
              </Button>
            </form>

            <div className="flex flex-wrap gap-3 pt-1 text-xs font-semibold">
              <Link to="/recruiter/applications" className="text-[var(--ws-accent-text)] hover:underline">
                {t('marketplace.openApplicantsBtn', 'Manage Applicants')} →
              </Link>
              <Link to="/recruiter/jobs" className="text-[var(--ws-teal-text)] hover:underline">
                {t('marketplace.openContactInboxBtn', 'Recruitment Contact Inbox')} →
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <img
              src="/images/recruiter-hiring.jpg"
              alt={t('marketplace.recruiterHireTitle', 'Recruiter interviewing candidate')}
              width={800}
              height={500}
              loading="lazy"
              decoding="async"
              className="aspect-[16/10] w-full rounded-xl border border-[var(--ws-border)] object-cover"
            />
          </div>
        </div>
      </section>
    </div>
  );
}
