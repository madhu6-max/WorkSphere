import {
  ArrowRight,
  Briefcase,
  Clock,
  GraduationCap,
  Hammer,
  HeartHandshake,
  Home,
  Laptop,
  MapPin,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../../shared/hooks/useLanguage';

export const EXPLORE_JOB_CARDS = [
  {
    id: 'freshers',
    to: '/jobs?exp=fresher',
    image: '/images/explore-freshers.jpg',
    icon: GraduationCap,
    titleKey: 'exploreJobs.cards.freshers',
    fallbackTitle: 'Jobs for Freshers',
    subtitleKey: 'exploreJobs.subtitles.freshers',
    fallbackSubtitle: 'Entry-level roles',
    eager: true,
  },
  {
    id: 'wfh',
    to: '/jobs?workMode=REMOTE',
    image: '/images/explore-wfh.jpg',
    icon: Home,
    titleKey: 'exploreJobs.cards.wfh',
    fallbackTitle: 'Work from Home Jobs',
    subtitleKey: 'exploreJobs.subtitles.wfh',
    fallbackSubtitle: 'Remote openings',
    eager: true,
  },
  {
    id: 'part_time',
    to: '/jobs?employmentType=PART_TIME',
    image: '/images/explore-parttime.jpg',
    icon: Clock,
    titleKey: 'exploreJobs.cards.partTime',
    fallbackTitle: 'Part-Time Jobs',
    subtitleKey: 'exploreJobs.subtitles.partTime',
    fallbackSubtitle: 'Flexible hours',
    eager: true,
  },
  {
    id: 'women_flexible',
    to: '/jobs?discovery=flexible_inclusive',
    image: '/images/explore-women-flexible.jpg',
    icon: HeartHandshake,
    titleKey: 'exploreJobs.cards.women',
    fallbackTitle: 'Jobs for Women',
    subtitleKey: 'exploreJobs.subtitles.women',
    fallbackSubtitle: 'Flexible & return-to-work',
    eager: true,
  },
  {
    id: 'full_time',
    to: '/jobs?employmentType=FULL_TIME',
    image: '/images/explore-fulltime.jpg',
    icon: Briefcase,
    titleKey: 'exploreJobs.cards.fullTime',
    fallbackTitle: 'Full-Time Jobs',
    subtitleKey: 'exploreJobs.subtitles.fullTime',
    fallbackSubtitle: 'Permanent roles',
    eager: false,
  },
  {
    id: 'internships',
    to: '/jobs?employmentType=INTERNSHIP',
    image: '/images/explore-internships.jpg',
    icon: Sparkles,
    titleKey: 'exploreJobs.cards.internships',
    fallbackTitle: 'Internships',
    subtitleKey: 'exploreJobs.subtitles.internships',
    fallbackSubtitle: 'Learn on the job',
    eager: false,
  },
  {
    id: 'nearby',
    to: '/jobs?nearby=1',
    image: '/images/explore-nearby.jpg',
    icon: MapPin,
    titleKey: 'exploreJobs.cards.nearby',
    fallbackTitle: 'Nearby Jobs',
    subtitleKey: 'exploreJobs.subtitles.nearby',
    fallbackSubtitle: 'Up to 100 km radius',
    eager: false,
  },
  {
    id: 'urgent',
    to: '/jobs?urgent=true',
    image: '/images/explore-urgent.jpg',
    icon: Zap,
    titleKey: 'exploreJobs.cards.urgent',
    fallbackTitle: 'Urgent Jobs',
    subtitleKey: 'exploreJobs.subtitles.urgent',
    fallbackSubtitle: 'Immediate openings',
    eager: false,
  },
  {
    id: 'daily_wage',
    to: '/jobs?employmentType=DAILY_WAGE',
    image: '/images/explore-daily-wage.jpg',
    icon: Hammer,
    titleKey: 'exploreJobs.cards.dailyWage',
    fallbackTitle: 'Daily-Wage Jobs',
    subtitleKey: 'exploreJobs.subtitles.dailyWage',
    fallbackSubtitle: 'Daily payout work',
    eager: false,
  },
  {
    id: 'freelance',
    to: '/jobs?employmentType=FREELANCE',
    image: '/images/explore-freelance.jpg',
    icon: Laptop,
    titleKey: 'exploreJobs.cards.freelance',
    fallbackTitle: 'Freelance Jobs',
    subtitleKey: 'exploreJobs.subtitles.freelance',
    fallbackSubtitle: 'Project-based work',
    eager: false,
  },
  {
    id: 'contract',
    to: '/jobs?employmentType=CONTRACT',
    image: '/images/explore-contract.jpg',
    icon: Users,
    titleKey: 'exploreJobs.cards.contract',
    fallbackTitle: 'Contract Jobs',
    subtitleKey: 'exploreJobs.subtitles.contract',
    fallbackSubtitle: 'Fixed-term roles',
    eager: false,
  },
];

/**
 * Original WORKSPHERE visual job discovery section shown near the top of the
 * Job Seeker Dashboard. Every card links directly to filtered Find Jobs results
 * without intermediate modals, fake vacancy counts, or inferred rankings.
 */
export function ExploreJobsSection() {
  const { t } = useLanguage();

  return (
    <section
      aria-labelledby="explore-jobs-heading"
      className="space-y-3"
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2
            id="explore-jobs-heading"
            className="ws-heading-display text-xl font-bold text-[var(--ws-text)] sm:text-2xl"
          >
            {t('exploreJobs.heading', 'Explore Jobs')}
          </h2>
          <p className="text-xs text-[var(--ws-text-muted)] sm:text-sm">
            {t(
              'exploreJobs.subtitle',
              'Jump straight into live opportunities tailored by work style, schedule, or location.'
            )}
          </p>
        </div>
        <Link
          to="/jobs"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ws-accent-text)] transition-colors hover:underline sm:text-sm"
        >
          {t('exploreJobs.viewAll', 'View all jobs')}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {EXPLORE_JOB_CARDS.map((card) => {
          const Icon = card.icon;
          const title = t(card.titleKey, card.fallbackTitle);
          const subtitle = t(card.subtitleKey, card.fallbackSubtitle);

          return (
            <Link
              key={card.id}
              to={card.to}
              data-explore-card={card.id}
              className="group relative block aspect-[16/10] w-full overflow-hidden rounded-2xl border border-[var(--ws-border)] bg-slate-900 shadow-sm transition-[transform,border-color,box-shadow] duration-[200ms] ease-out hover:-translate-y-0.5 hover:border-[var(--ws-accent)] hover:shadow-[var(--ws-shadow-sm)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ws-accent)]"
            >
              <img
                src={card.image}
                alt={title}
                width={640}
                height={400}
                loading={card.eager ? 'eager' : 'lazy'}
                decoding={card.eager ? 'sync' : 'async'}
                className="h-full w-full object-cover object-center transition-transform duration-[220ms] ease-out group-hover:scale-[1.03]"
              />
              <div
                className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-slate-950/10 transition-opacity duration-200 group-hover:from-slate-950/95"
                aria-hidden="true"
              />

              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3 sm:p-3.5">
                <div className="min-w-0">
                  <div className="mb-1 inline-flex h-6 w-6 items-center justify-center rounded-lg bg-white/15 text-white backdrop-blur-sm">
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <h3 className="line-clamp-2 text-sm font-bold leading-snug text-white sm:text-[15px]">
                    {title}
                  </h3>
                  <p className="mt-0.5 truncate text-[11px] font-medium text-slate-200/95">
                    {subtitle}
                  </p>
                </div>
                <span
                  className="mb-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-all duration-200 group-hover:translate-x-0.5 group-hover:bg-teal-500"
                  aria-hidden="true"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </Link>
          );
        })}

        <Link
          to="/jobs"
          data-explore-card="browse_all"
          className="group relative flex aspect-[16/10] w-full flex-col justify-between overflow-hidden rounded-2xl border border-[#0F2942] bg-gradient-to-br from-[#0F2942] via-[#12395B] to-[#0D6E6E] p-3.5 text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-500 sm:p-4"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/15 backdrop-blur-sm">
            <Briefcase className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="flex items-end justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-bold leading-snug sm:text-[15px]">
                {t('exploreJobs.browseAllCard', 'Browse All Jobs')}
              </h3>
              <p className="mt-0.5 text-[11px] text-teal-100/95">
                {t('exploreJobs.browseAllSub', 'Full search & filters')}
              </p>
            </div>
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/20 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:bg-teal-500"
              aria-hidden="true"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </Link>
      </div>
    </section>
  );
}
