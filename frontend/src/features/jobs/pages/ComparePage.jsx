import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  GitCompare,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  MAX_COMPARISON_JOBS,
  clearJobComparisons,
  fetchJobComparisons,
  removeJobFromComparison,
} from '../services/comparisonService';
import { fetchJobCatalogues } from '../services/jobService';
import { fetchWorkerMatchingContext } from '../services/matchingService';
import { cn } from '../../../shared/utils/cn';
import {
  buildCurrencyMap,
  formatDate,
  formatEnumLabel,
  formatJobLocation,
  formatSalaryRange,
} from '../../../shared/utils/formatters';
import { computeJobMatch } from '../utils/jobMatching';
import { formatJobScheduleSummary } from '../utils/scheduleUtils';
import {
  localizeJobCategory,
  localizeSkill,
} from '../../../shared/utils/referenceLocalization';

function formatBenefits(job) {
  const list = [];
  if (job.accommodation_provided) list.push('Accommodation');
  if (job.relocation_support) list.push('Relocation');
  if (job.work_permit_support) list.push('Work permit');
  return list.length > 0 ? list.join(', ') : 'None listed';
}

function formatSkillsSummary(job, language) {
  const skills = job.job_skills || [];
  if (skills.length === 0) return 'None listed';
  return skills
    .map(
      (js) =>
        `${js.skills ? localizeSkill(js.skills, language).name : 'Skill'}${
          js.is_required ? '' : ' (Pref.)'
        }`
    )
    .join(', ');
}

function formatDatesSummary(job, language) {
  const parts = [];
  if (job.start_date) parts.push(`Start: ${formatDate(job.start_date, language)}`);
  if (job.end_date) parts.push(`End: ${formatDate(job.end_date, language)}`);
  if (job.expires_at) parts.push(`Deadline: ${formatDate(job.expires_at, language)}`);
  return parts.length > 0 ? parts.join(' · ') : 'Not specified';
}

/**
 * Dedicated Side-by-Side Job Comparison (/compare) backed by public.job_comparisons.
 */
export function ComparePage() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const userId = user?.id;

  const [rows, setRows] = useState([]);
  const [currencies, setCurrencies] = useState([]);
  const [matchContext, setMatchContext] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    let active = true;
    if (!userId) return undefined;

    Promise.all([
      fetchJobComparisons(userId),
      fetchJobCatalogues(),
      fetchWorkerMatchingContext(userId),
    ])
      .then(([compRows, catalogues, mContext]) => {
        if (!active) return;
        setRows(compRows);
        setCurrencies(catalogues.currencies || []);
        setMatchContext(mContext);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Unable to load job comparisons.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const currencyMap = useMemo(() => buildCurrencyMap(currencies), [currencies]);

  const comparedItems = useMemo(() => {
    return rows.map((row) => ({
      rowId: row.id,
      job: row.jobs,
      match: matchContext ? computeJobMatch(row.jobs, matchContext) : null,
    }));
  }, [rows, matchContext]);

  const distinctCurrencies = useMemo(() => {
    const set = new Set();
    comparedItems.forEach(({ job }) => {
      if (job.currency_code) set.add(job.currency_code);
    });
    return Array.from(set);
  }, [comparedItems]);

  const comparisonRows = useMemo(() => {
    if (comparedItems.length === 0) return [];

    const specs = [
      {
        key: 'match',
        label: 'Match Score',
        render: ({ match }) => (match ? `${match.totalScore}% Match` : '—'),
      },
      {
        key: 'employer',
        label: 'Employer / Recruiter',
        render: ({ job }) =>
          job.recruiter_name ||
          job.recruiter_profiles?.business_name ||
          'Not specified',
      },
      {
        key: 'salary',
        label: 'Salary & Frequency',
        render: ({ job }) =>
          formatSalaryRange({
            salaryMin: job.salary_min,
            salaryMax: job.salary_max,
            currencyCode: job.currency_code,
            currencySymbol: job.currency_code
              ? currencyMap[job.currency_code]?.symbol || ''
              : '',
            paymentFrequency: job.payment_frequency,
          }),
      },
      {
        key: 'currency',
        label: 'Currency',
        render: ({ job }) => job.currency_code || 'Not specified',
      },
      {
        key: 'location',
        label: 'Location',
        render: ({ job }) =>
          formatJobLocation(
            {
              locality: job.locality,
              city: job.city,
              stateRegion: job.state_region,
              countryCode: job.country_code,
            },
            language
          ),
      },
      {
        key: 'employment_type',
        label: 'Employment Type',
        render: ({ job }) =>
          formatEnumLabel(job.employment_type, t) || 'Not specified',
      },
      {
        key: 'work_mode',
        label: 'Work Mode',
        render: ({ job }) => formatEnumLabel(job.work_mode, t) || 'Not specified',
      },
      {
        key: 'category',
        label: 'Category',
        render: ({ job }) =>
          (job.job_categories
            ? localizeJobCategory(job.job_categories, language).name
            : '') ||
          job.custom_category ||
          'Not specified',
      },
      {
        key: 'skills',
        label: 'Skills',
        render: ({ job }) => formatSkillsSummary(job, language),
      },
      {
        key: 'experience',
        label: 'Experience Required',
        render: ({ job }) => job.experience_required || 'Not specified',
      },
      {
        key: 'hours',
        label: 'Schedule & Working Hours',
        render: ({ job }) => {
          const scheduleText = formatJobScheduleSummary(job.job_schedules, job.working_hours);
          const parts = [
            scheduleText,
            job.holidays ? `Holidays: ${job.holidays}` : '',
          ].filter(Boolean);
          return parts.length > 0 ? parts.join(' · ') : 'Not specified';
        },
      },
      {
        key: 'benefits',
        label: 'Support & Benefits',
        render: ({ job }) => formatBenefits(job),
      },
      {
        key: 'vacancies',
        label: 'Open Vacancies',
        render: ({ job }) =>
          `${Math.max(0, (job.vacancies || 1) - (job.filled_vacancies || 0))} of ${
            job.vacancies || 1
          }`,
      },
      {
        key: 'resume',
        label: 'Resume Requirement',
        render: ({ job }) => formatEnumLabel(job.resume_requirement || 'OPTIONAL', t),
      },
      {
        key: 'urgent',
        label: 'Urgent Hiring',
        render: ({ job }) => (job.urgent ? 'Yes (Urgent)' : 'No'),
      },
      {
        key: 'dates',
        label: 'Dates & Deadline',
        render: ({ job }) => formatDatesSummary(job, language),
      },
    ];

    return specs.map((spec) => {
      const values = comparedItems.map((item) => spec.render(item));
      const differs =
        comparedItems.length > 1 && new Set(values).size > 1;
      return {
        ...spec,
        values,
        differs,
      };
    });
  }, [comparedItems, currencyMap, language, t]);

  const handleRemove = async (jobId) => {
    setError('');
    setIsBusy(true);
    try {
      await removeJobFromComparison(jobId, userId);
      setRows((prev) => prev.filter((r) => r.job_id !== jobId));
    } catch (err) {
      setError(err?.message || 'Unable to remove job from comparison.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleClearAll = async () => {
    setError('');
    setIsBusy(true);
    try {
      await clearJobComparisons(userId);
      setRows([]);
    } catch (err) {
      setError(err?.message || 'Unable to clear comparison list.');
    } finally {
      setIsBusy(false);
    }
  };

  if (isLoading) {
    return <LoadingState fullHeight label={t('compare.loading', 'Loading job comparisons...')} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('compare.pageTitle', 'Compare Jobs')}
        description={t('compare.pageSubtitle', `Side-by-side comparison of up to ${MAX_COMPARISON_JOBS} saved jobs.`)}
        badge={
          <Badge variant="primary">
            {comparedItems.length} / {MAX_COMPARISON_JOBS}
          </Badge>
        }
        actions={
          <>
            <Link to="/jobs">
              <Button variant="outline" size="sm" leftIcon={Search}>
                {t('buttons.browseJobs', 'Browse Jobs')}
              </Button>
            </Link>
            {comparedItems.length > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={Trash2}
                disabled={isBusy}
                onClick={handleClearAll}
                className="text-red-600 hover:bg-red-50"
              >
                {t('compare.clearAll', 'Clear All')}
              </Button>
            ) : null}
          </>
        }
      />

      {error ? (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {distinctCurrencies.length > 1 ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <p>
            <strong>({distinctCurrencies.join(', ')})</strong>{' '}
            {t(
              'compare.currencyNotice',
              'Selected jobs list salaries in different currencies. Raw amounts are shown in each job’s own currency and are never compared numerically without conversion.'
            )}
          </p>
        </div>
      ) : null}

      {comparedItems.length === 0 ? (
        <EmptyState
          icon={GitCompare}
          title={t('compare.emptyTitle', 'No jobs added to comparison yet')}
          description={t('compare.emptyDesc', 'Click Compare on any job card or job detail page to evaluate up to 4 opportunities side by side.')}
          action={
            <Link to="/jobs">
              <Button variant="primary" size="sm" leftIcon={Search}>
                {t('buttons.browseJobs', 'Find Jobs to Compare')}
              </Button>
            </Link>
          }
        />
      ) : (
        <>
          {/* Desktop / Tablet Side-by-Side Matrix */}
          <div className="hidden overflow-x-auto rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] shadow-xs md:block" tabIndex={0} role="region" aria-label={t('jobsUi.compareMatrixAria', 'Job comparison matrix')}>
            <table className="min-w-full divide-y divide-[var(--ws-border)] text-start text-xs">
              <caption className="sr-only">
                Side-by-side comparison of {comparedItems.length} selected jobs
              </caption>
              <thead className="bg-[var(--ws-surface-subtle)]">
                <tr>
                  <th
                    scope="col"
                    className="sticky start-0 z-10 w-48 border-e border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-4 py-3.5 font-semibold text-[var(--ws-text-secondary)]"
                  >
                    Attribute
                  </th>
                  {comparedItems.map(({ job }) => (
                    <th key={job.id} scope="col" className="min-w-[210px] px-4 py-3.5 align-top">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          to={`/jobs/${job.id}`}
                          className="text-sm font-semibold text-[var(--ws-text)] hover:text-[var(--ws-accent-text)] hover:underline"
                        >
                          {job.title}
                        </Link>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRemove(job.id)}
                          aria-label={`Remove ${job.title} from comparison`}
                          className="rounded p-1 text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface-muted)] hover:text-[var(--ws-text)] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ws-border-subtle)]">
                {comparisonRows.map((row) => (
                  <tr
                    key={row.key}
                    className={cn(row.differs ? 'bg-[var(--ws-accent-soft)]' : 'bg-[var(--ws-surface)]')}
                  >
                    <th
                      scope="row"
                      className="sticky start-0 z-10 border-e border-[var(--ws-border)] bg-inherit px-4 py-3 text-start font-semibold text-[var(--ws-text-secondary)]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span>{row.label}</span>
                        {row.differs ? (
                          <span className="rounded bg-[var(--ws-accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ws-accent-text)]">
                            Differs
                          </span>
                        ) : null}
                      </div>
                    </th>
                    {row.values.map((val, idx) => (
                      <td
                        key={`${row.key}-${comparedItems[idx].job.id}`}
                        className="px-4 py-3 text-[var(--ws-text-secondary)] align-top leading-relaxed"
                      >
                        {val}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card Comparison */}
          <div className="space-y-4 md:hidden">
            {comparedItems.map((item, idx) => (
              <Card key={item.job.id} padding="md" className="space-y-3">
                <div className="flex items-start justify-between gap-2 border-b border-[var(--ws-border-subtle)] pb-2.5">
                  <Link
                    to={`/jobs/${item.job.id}`}
                    className="text-base font-semibold text-[var(--ws-text)] hover:underline"
                  >
                    {item.job.title}
                  </Link>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => handleRemove(item.job.id)}
                    aria-label={t('jobsUi.removeJobAria', 'Remove job')}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>

                <dl className="space-y-2 text-xs">
                  {comparisonRows.map((row) => (
                    <div
                      key={`${item.job.id}-${row.key}`}
                      className={cn(
                        'rounded px-2 py-1',
                        row.differs ? 'bg-[var(--ws-accent-soft)]' : ''
                      )}
                    >
                      <dt className="font-semibold text-[var(--ws-text-muted)]">
                        {row.label}
                        {row.differs ? ' (Differs)' : ''}
                      </dt>
                      <dd className="mt-0.5 text-[var(--ws-text)]">{row.values[idx]}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
