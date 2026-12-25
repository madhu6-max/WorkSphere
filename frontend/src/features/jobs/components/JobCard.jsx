import { Bookmark, Calendar, Clock, GitCompare, MapPin, Users, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';
import { isPrototypeId } from '../../profile-settings/services/prototypeStore';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { cn } from '../../../shared/utils/cn';
import { formatJobScheduleSummary } from '../utils/scheduleUtils';
import {
  formatDate,
  formatEnumLabel,
  formatJobLocation,
  formatSalaryRange,
} from '../../../shared/utils/formatters';
import {
  localizeJobCategory,
  localizeSkill,
} from '../../../shared/utils/referenceLocalization';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';

/**
 * Reusable job listing card for /jobs and /saved-jobs, supporting optional
 * match score badge/reasons and Compare toggle.
 */
export function JobCard({
  job,
  currencyMap = {},
  match = null,
  isSaved = false,
  isSavingToggle = false,
  onToggleSave,
  isCompared = false,
  isComparisonToggle = false,
  onToggleCompare,
}) {
  const { t, language } = useLanguage();
  const categoryLabel =
    (job.job_categories ? localizeJobCategory(job.job_categories, language).name : '') ||
    job.custom_category ||
    '';
  const currencySymbol = job.currency_code
    ? currencyMap[job.currency_code]?.symbol || ''
    : '';
  const salaryText = formatSalaryRange({
    salaryMin: job.salary_min,
    salaryMax: job.salary_max,
    currencyCode: job.currency_code,
    currencySymbol,
    paymentFrequency: job.payment_frequency,
  });
  const locationText = formatJobLocation(
    {
      locality: job.locality,
      city: job.city,
      stateRegion: job.state_region,
      countryCode: job.country_code,
    },
    language
  );

  const skills = (job.job_skills || [])
    .map((js) => js.skills)
    .filter(Boolean);
  const visibleSkills = skills.slice(0, 4);
  const remainingSkillCount = Math.max(0, skills.length - visibleSkills.length);
  const openVacancies = Math.max(0, (job.vacancies || 1) - (job.filled_vacancies || 0));
  const scheduleSummary = formatJobScheduleSummary(job.job_schedules, job.working_hours);
  const availFactor = match?.factors?.A;

  return (
    <Card padding="md" className="hover:border-[var(--ws-border-strong)] hover:shadow-[var(--ws-shadow-sm)]">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {match ? (
              <Badge
                variant={
                  match.totalScore >= 75
                    ? 'success'
                    : match.totalScore >= 50
                    ? 'primary'
                    : 'neutral'
                }
              >
                {match.totalScore}% {t('dashboard.matchSuffix', 'Match')}
              </Badge>
            ) : null}
            {job.is_prototype || isPrototypeId(job.id) ? (
              <Badge variant="neutral">{t('jobs.demoBadge', 'Demo')}</Badge>
            ) : null}
            {job.urgent ? (
              <Badge variant="warning">
                <Zap className="h-3 w-3" aria-hidden="true" />
                {t('jobs.urgentHiringBadge', 'Urgent Hiring')}
              </Badge>
            ) : null}
            {categoryLabel ? <Badge variant="neutral">{categoryLabel}</Badge> : null}
            {job.employment_type ? (
              <Badge variant="primary">{formatEnumLabel(job.employment_type, t)}</Badge>
            ) : null}
            {job.work_mode ? (
              <Badge variant="navy">{formatEnumLabel(job.work_mode, t)}</Badge>
            ) : null}
          </div>

          <h2 className="mt-2.5 text-base font-semibold text-[var(--ws-text)] sm:text-lg">
            <Link to={`/jobs/${job.id}`} className="transition-colors duration-[180ms] hover:text-[var(--ws-accent-text)] hover:underline">
              {job.title}
            </Link>
          </h2>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              {locationText}
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-slate-800">
              {salaryText}
            </span>
            <span className="inline-flex items-center gap-1">
              <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              {openVacancies}{' '}
              {openVacancies === 1
                ? t('jobs.openVacancySingular', 'open vacancy')
                : t('jobs.openVacancyPlural', 'open vacancies')}
            </span>
            {job.start_date ? (
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                {t('jobs.startsPrefix', 'Starts')} {formatDate(job.start_date, language)}
              </span>
            ) : null}
            {scheduleSummary ? (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                {scheduleSummary}
              </span>
            ) : null}
          </div>

          {job.description ? (
            <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-slate-600">
              {job.description}
            </p>
          ) : null}

          {match?.reasons?.length > 0 || availFactor ? (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              {match?.reasons?.length > 0 ? (
                <p>
                  <strong className="text-slate-800">
                    {t('jobs.matchSummaryLabel', 'Match summary:')}
                  </strong>{' '}
                  {match.reasons.slice(0, 2).join(' ')}
                </p>
              ) : null}
              {availFactor ? (
                <Badge variant={availFactor.isNeutral ? 'neutral' : availFactor.score >= 70 ? 'success' : 'warning'}>
                  {availFactor.isNeutral
                    ? t('jobs.availNeutralNotSet', 'Availability: Neutral (not set)')
                    : `${t('dashboard.availabilityLabel', 'Availability')}: ${availFactor.score}%`}
                </Badge>
              ) : null}
            </div>
          ) : null}

          {visibleSkills.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {visibleSkills.map((skill) => (
                <span
                  key={skill.id}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                >
                  {localizeSkill(skill, language).name}
                </span>
              ))}
              {remainingSkillCount > 0 ? (
                <span className="text-[11px] font-medium text-slate-500">
                  +{remainingSkillCount} more
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-row flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end">
          <div className="flex items-center gap-2">
            {onToggleCompare ? (
              <button
                type="button"
                disabled={isComparisonToggle}
                onClick={() => onToggleCompare(job.id, isCompared)}
                aria-label={isCompared ? 'Remove from comparison' : 'Add to comparison'}
                aria-pressed={isCompared}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50',
                  isCompared
                    ? 'border-[#0F2942] bg-[#0F2942] text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                )}
              >
                <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
                {isCompared ? t('buttons.comparing', 'Comparing') : t('buttons.compare', 'Compare')}
              </button>
            ) : null}

            {onToggleSave ? (
              <button
                type="button"
                disabled={isSavingToggle}
                onClick={() => onToggleSave(job.id, isSaved)}
                aria-label={isSaved ? 'Remove from saved jobs' : 'Save job'}
                aria-pressed={isSaved}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50',
                  isSaved
                    ? 'border-[#0A66C2] bg-[#EEF5FC] text-[#0A66C2]'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                )}
              >
                <Bookmark
                  className={cn('h-3.5 w-3.5', isSaved ? 'fill-[#0A66C2]' : '')}
                  aria-hidden="true"
                />
                {isSaved ? t('buttons.saved', 'Saved') : t('buttons.save', 'Save')}
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-3">
            {job.published_at || job.created_at ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {formatDate(job.published_at || job.created_at)}
              </span>
            ) : null}
            <Link to={`/jobs/${job.id}`}>
              <Button variant="primary" size="sm">
                {t('buttons.viewDetails', 'View Details')}
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </Card>
  );
}
