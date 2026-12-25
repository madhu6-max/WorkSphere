import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Banknote, Info, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  JOB_PAYMENT_FREQUENCIES,
  fetchJobCatalogues,
  searchPublishedJobs,
} from '../services/jobService';
import { formatEnumLabel, formatJobLocation, formatSalaryRange } from '../../../shared/utils/formatters';
import { localizeJobCategory } from '../../../shared/utils/referenceLocalization';

function computeMedian(sortedNums) {
  if (!sortedNums.length) return null;
  const mid = Math.floor(sortedNums.length / 2);
  return sortedNums.length % 2 === 0
    ? (sortedNums[mid - 1] + sortedNums[mid]) / 2
    : sortedNums[mid];
}

/**
 * Original Salary Discovery page (/salaries).
 * Computes advertised salary ranges strictly from real, currently published
 * WORKSPHERE listings. Never mixes incompatible currencies or pay periods,
 * and never fabricates averages or external market estimates.
 */
export function SalaryDiscoveryPage() {
  const { t, language } = useLanguage();
  const [roleQuery, setRoleQuery] = useState('');
  const [cityQuery, setCityQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [currencyFilter, setCurrencyFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');

  const [catalogues, setCatalogues] = useState({ categories: [], currencies: [] });
  const [jobs, setJobs] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetchJobCatalogues()
      .then((res) => {
        if (active) setCatalogues({ categories: res?.categories || [], currencies: res?.currencies || [] });
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setError('');
    searchPublishedJobs({
      q: roleQuery.trim(),
      city: cityQuery.trim(),
      categoryId,
      paymentFrequency: periodFilter,
      skipPagination: true,
    })
      .then((res) => {
        if (!active) return;
        setJobs(res?.jobs || []);
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Unable to load published salary listings.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => { active = false; };
  }, [roleQuery, cityQuery, categoryId, periodFilter]);

  const disclosedJobs = useMemo(() => {
    return jobs.filter((job) => {
      const hasPay =
        (job.salary_min !== null && job.salary_min !== undefined && Number(job.salary_min) > 0) ||
        (job.salary_max !== null && job.salary_max !== undefined && Number(job.salary_max) > 0);
      if (!hasPay) return false;
      if (currencyFilter && (job.currency_code || '').toUpperCase() !== currencyFilter.toUpperCase()) {
        return false;
      }
      return true;
    });
  }, [jobs, currencyFilter]);

  // Group strictly by (currency_code, payment_frequency) — never mix currencies or periods!
  const groupedRanges = useMemo(() => {
    const groups = new Map();
    for (const job of disclosedJobs) {
      const currency = (job.currency_code || 'UNKNOWN').toUpperCase();
      const period = (job.payment_frequency || 'UNSPECIFIED').toUpperCase();
      const key = `${currency}__${period}`;
      if (!groups.has(key)) {
        groups.set(key, { key, currency, period, mins: [], maxs: [], mids: [], jobs: [] });
      }
      const g = groups.get(key);
      const sMin = Number(job.salary_min) > 0 ? Number(job.salary_min) : Number(job.salary_max);
      const sMax = Number(job.salary_max) > 0 ? Number(job.salary_max) : sMin;
      g.mins.push(sMin);
      g.maxs.push(sMax);
      g.mids.push((sMin + sMax) / 2);
      g.jobs.push(job);
    }

    return Array.from(groups.values()).map((g) => {
      const sortedMids = [...g.mids].sort((a, b) => a - b);
      return {
        ...g,
        minAdvertised: Math.min(...g.mins),
        maxAdvertised: Math.max(...g.maxs),
        medianAdvertised: computeMedian(sortedMids),
        count: g.jobs.length,
      };
    });
  }, [disclosedJobs]);

  const availableCurrencies = useMemo(() => {
    const codes = new Set();
    jobs.forEach((j) => { if (j.currency_code) codes.add(j.currency_code.toUpperCase()); });
    catalogues.currencies.slice(0, 12).forEach((c) => { if (c.currency_code) codes.add(c.currency_code.toUpperCase()); });
    return Array.from(codes).sort();
  }, [jobs, catalogues.currencies]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        title={t('marketplace.salaryPageTitle', 'Salary Discovery')}
        subtitle={t(
          'marketplace.salaryPageSub',
          'Transparent advertised salary ranges computed strictly from currently published WORKSPHERE listings. Never mixed across currencies or pay periods.'
        )}
        actions={
          <Link to="/jobs">
            <Button variant="outline" size="sm" rightIcon={ArrowRight}>
              {t('marketplace.viewAllJobsBtn', 'View all jobs')}
            </Button>
          </Link>
        }
      />

      <div className="flex items-start gap-2.5 rounded-xl border border-[var(--ws-info-border)] bg-[var(--ws-info-bg)] px-4 py-3 text-xs text-[var(--ws-info-text)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="font-medium">
          {t('marketplace.salaryHonestBadge', 'Advertised salaries only — not external market estimates')}
        </p>
      </div>

      {/* Filters */}
      <Card padding="md">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="space-y-1 text-xs font-medium text-[var(--ws-text-secondary)]">
            <span>{t('marketplace.salarySearchRole', 'Role or keyword')}</span>
            <div className="flex items-center gap-2 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)] px-2.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ws-text-muted)]" aria-hidden="true" />
              <input
                type="text"
                value={roleQuery}
                onChange={(e) => setRoleQuery(e.target.value)}
                placeholder={t('marketplace.searchTitlePlaceholder', 'Job title, skill, or role')}
                className="h-9 w-full min-w-0 bg-transparent text-sm text-[var(--ws-text)] focus:outline-none"
              />
            </div>
          </label>

          <label className="space-y-1 text-xs font-medium text-[var(--ws-text-secondary)]">
            <span>{t('marketplace.salarySearchCity', 'City or location')}</span>
            <input
              type="text"
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
              placeholder={t('marketplace.cityExamplePlaceholder', 'e.g., Hyderabad')}
              className="h-9 w-full rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)] px-2.5 text-sm text-[var(--ws-text)]"
            />
          </label>

          <label className="space-y-1 text-xs font-medium text-[var(--ws-text-secondary)]">
            <span>{t('marketplace.salaryIndustryLabel', 'Industry / Category')}</span>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)] px-2.5 text-sm text-[var(--ws-text)]"
            >
              <option value="">{t('marketplace.salaryAllCategories', 'All categories')}</option>
              {catalogues.categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {localizeJobCategory(cat, language).name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-[var(--ws-text-secondary)]">
            <span>{t('marketplace.salaryCurrencyLabel', 'Currency')}</span>
            <select
              value={currencyFilter}
              onChange={(e) => setCurrencyFilter(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)] px-2.5 text-sm text-[var(--ws-text)]"
            >
              <option value="">{t('marketplace.salaryAllCurrencies', 'All currencies')}</option>
              {availableCurrencies.map((code) => (
                <option key={code} value={code}>{code}</option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-[var(--ws-text-secondary)]">
            <span>{t('marketplace.salaryPeriodLabel', 'Pay period')}</span>
            <select
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="h-9 w-full rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)] px-2.5 text-sm text-[var(--ws-text)]"
            >
              <option value="">{t('marketplace.salaryAllPeriods', 'All periods')}</option>
              {JOB_PAYMENT_FREQUENCIES.map((freq) => (
                <option key={freq} value={freq}>
                  {formatEnumLabel(freq, t)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Card>

      {isLoading ? (
        <LoadingState label={t('jobs.searchingJobs', 'Loading published salary ranges...')} />
      ) : error ? (
        <div role="alert" className="rounded-xl border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-4 text-sm text-[var(--ws-danger-text)]">
          {error}
        </div>
      ) : groupedRanges.length === 0 ? (
        <EmptyState
          icon={Banknote}
          title={t('marketplace.salaryInsufficientTitle', 'Insufficient salary data')}
          description={t(
            'marketplace.salaryInsufficientDesc',
            'No published WORKSPHERE listings with disclosed salary match these filters yet. Try broadening your role, city, or currency filter.'
          )}
        />
      ) : (
        <div className="space-y-6">
          {/* Grouped Salary Range Cards (strictly per currency + pay period) */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {groupedRanges.map((group) => (
              <Card key={group.key} className="space-y-3 border-[var(--ws-border-strong)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="navy">{group.currency}</Badge>
                    <Badge variant="neutral">
                      {group.period === 'UNSPECIFIED' ? t('common.optional', 'Unspecified') : formatEnumLabel(group.period, t)}
                    </Badge>
                  </div>
                  <span className="text-xs font-medium text-[var(--ws-text-muted)]">
                    {t('marketplace.salarySampleSize', '{count} published listing(s)', { count: group.count })}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg bg-[var(--ws-surface-subtle)] p-3 text-center text-xs">
                  <div>
                    <p className="text-[10px] text-[var(--ws-text-muted)]">
                      {t('marketplace.salaryMinRange', 'Lowest advertised')}
                    </p>
                    <p className="mt-1 font-semibold text-[var(--ws-text)]">
                      {formatSalaryRange({
                        salaryMin: group.minAdvertised,
                        salaryMax: group.minAdvertised,
                        currencyCode: group.currency === 'UNKNOWN' ? 'USD' : group.currency,
                        language,
                      })}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--ws-teal-text)]">
                      {t('marketplace.salaryMedianRange', 'Median advertised')}
                    </p>
                    <p className="mt-1 font-bold text-[var(--ws-brand-text)]">
                      {formatSalaryRange({
                        salaryMin: Math.round(group.medianAdvertised),
                        salaryMax: Math.round(group.medianAdvertised),
                        currencyCode: group.currency === 'UNKNOWN' ? 'USD' : group.currency,
                        language,
                      })}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--ws-text-muted)]">
                      {t('marketplace.salaryMaxRange', 'Highest advertised')}
                    </p>
                    <p className="mt-1 font-semibold text-[var(--ws-text)]">
                      {formatSalaryRange({
                        salaryMin: group.maxAdvertised,
                        salaryMax: group.maxAdvertised,
                        currencyCode: group.currency === 'UNKNOWN' ? 'USD' : group.currency,
                        language,
                      })}
                    </p>
                  </div>
                </div>
              </Card>
            ))}
          </div>

          {/* Related Job Openings */}
          <Card>
            <h2 className="text-base font-semibold text-[var(--ws-text)]">
              {t('marketplace.salaryRelatedJobs', 'Related job openings with disclosed pay')}
            </h2>
            <ul className="mt-3 divide-y divide-[var(--ws-border-subtle)] text-sm">
              {disclosedJobs.slice(0, 15).map((job) => (
                <li key={job.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <Link
                      to={`/jobs/${job.id}`}
                      className="font-semibold text-[var(--ws-text)] hover:text-[var(--ws-accent-text)] hover:underline"
                    >
                      {job.title}
                    </Link>
                    <p className="text-xs text-[var(--ws-text-muted)]">
                      {formatJobLocation(job)} · {job.employment_type ? formatEnumLabel(job.employment_type, t) : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-semibold text-[var(--ws-emerald-text)]">
                      {formatSalaryRange({
                        salaryMin: job.salary_min,
                        salaryMax: job.salary_max,
                        currencyCode: job.currency_code || 'USD',
                        paymentFrequency: job.payment_frequency,
                        language,
                      })}
                    </span>
                    <Link to={`/jobs/${job.id}`}>
                      <Button variant="outline" size="sm">
                        {t('marketplace.salaryViewListing', 'View job')}
                      </Button>
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </div>
  );
}
