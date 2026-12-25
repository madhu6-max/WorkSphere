import { useState } from 'react';
import { Calendar, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../hooks/useLanguage';
import { DATE_RANGE_PRESETS } from '../../../features/job-seeker/utils/analyticsUtils';
import { cn } from '../../utils/cn';
import { Button } from '../common/Button';
import { Card, CardHeader } from '../common/Card';

/**
 * Date range selector supporting quick presets (7d, 30d, 90d, 12m, All Time)
 * and custom YYYY-MM-DD start/end bounds, plus manual refresh.
 */
export function DateRangeFilterBar({
  preset,
  fromDate,
  toDate,
  onChangeRange,
  onRefresh,
  isRefreshing = false,
  scopeBadge = null,
}) {
  const { t } = useLanguage();
  return (
    <Card padding="md" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t('analyticsUi.selectDateRangeAria', 'Select analytics date range')}
        >
          <span className="me-1 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ws-text-muted)]">
            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            {t('analytics.periodLabel', 'Period')}:
          </span>
          {DATE_RANGE_PRESETS.map((item) => {
            const isActive = preset === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={isActive}
                onClick={() =>
                  onChangeRange({
                    preset: item.key,
                    fromDate: item.key === 'custom' ? fromDate : '',
                    toDate: item.key === 'custom' ? toDate : '',
                  })
                }
                className={cn(
                  'rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                  isActive
                    ? 'bg-[var(--ws-accent)] text-white'
                    : 'border border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]'
                )}
              >
                {t(`analyticsExtra.datePresets.${item.key}`, item.label)}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {scopeBadge}
          {onRefresh ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={RefreshCw}
              isLoading={isRefreshing}
              onClick={onRefresh}
            >
              {t('buttons.refresh', 'Refresh')}
            </Button>
          ) : null}
        </div>
      </div>

      {preset === 'custom' ? (
        <div className="flex flex-wrap items-end gap-3 border-t border-[var(--ws-border-subtle)] pt-3">
          <div>
            <label
              htmlFor="analytics-date-from"
              className="mb-1 block text-xs font-medium text-[var(--ws-text-secondary)]"
            >
              {t('analyticsExtra.fromDate', 'From Date')}
            </label>
            <input
              id="analytics-date-from"
              type="date"
              value={fromDate}
              onChange={(e) =>
                onChangeRange({ preset: 'custom', fromDate: e.target.value, toDate })
              }
              className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-1.5 text-xs text-[var(--ws-text)] focus:border-[var(--ws-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--ws-accent)]/20"
            />
          </div>
          <div>
            <label
              htmlFor="analytics-date-to"
              className="mb-1 block text-xs font-medium text-[var(--ws-text-secondary)]"
            >
              {t('analyticsExtra.toDate', 'To Date')}
            </label>
            <input
              id="analytics-date-to"
              type="date"
              value={toDate}
              onChange={(e) =>
                onChangeRange({ preset: 'custom', fromDate, toDate: e.target.value })
              }
              className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-1.5 text-xs text-[var(--ws-text)] focus:border-[var(--ws-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--ws-accent)]/20"
            />
          </div>
        </div>
      ) : null}
    </Card>
  );
}

/**
 * Accessible horizontal bar breakdown list for categorical counts & percentages.
 */
export function HorizontalBarBreakdown({
  title,
  subtitle,
  items = [],
  emptyText = 'No records found in this date range.',
  barColorClass = 'bg-[#0A66C2]',
  maxItems = 10,
}) {
  const visible = items.slice(0, maxItems);
  const total = visible.reduce((sum, item) => sum + (item.count || 0), 0);
  const maxVal = Math.max(1, ...visible.map((item) => item.count || 0));

  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} />
      {visible.length === 0 || total === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-4 py-6 text-center text-xs text-[var(--ws-text-muted)]">
          {emptyText}
        </p>
      ) : (
        <ul className="mt-4 space-y-3" aria-label={title}>
          {visible.map((item) => {
            const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
            const widthPct = Math.round((item.count / maxVal) * 100);
            return (
              <li key={item.label} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-[var(--ws-text-secondary)]">
                    {item.label}
                  </span>
                  <span className="shrink-0 font-semibold text-[var(--ws-text)]">
                    {item.count}{' '}
                    <span className="font-normal text-[var(--ws-text-muted)]">({pct}%)</span>
                  </span>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-[var(--ws-surface-subtle)]"
                  role="progressbar"
                  aria-label={`${item.label}: ${item.count} (${pct}%)`}
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      item.colorClass || barColorClass
                    )}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/**
 * Accessible SVG Donut Chart + semantic legend for categorical status distribution.
 */
export function DonutBreakdownChart({
  title,
  subtitle,
  segments = [],
  centerLabel = 'Total',
  emptyText = 'No records in this period.',
}) {
  const nonZero = segments.filter((s) => s.count > 0);
  const total = nonZero.reduce((sum, s) => sum + s.count, 0);
  const radius = 52;
  const circumference = 2 * Math.PI * radius;

  const { arcs: computedArcs } = nonZero.reduce(
    (acc, seg) => {
      const ratio = total > 0 ? seg.count / total : 0;
      const strokeLength = ratio * circumference;
      const dashArray = `${strokeLength} ${circumference - strokeLength}`;
      const dashOffset = -acc.offset;
      return {
        offset: acc.offset + strokeLength,
        arcs: [
          ...acc.arcs,
          {
            ...seg,
            pct: Math.round(ratio * 100),
            dashArray,
            dashOffset,
          },
        ],
      };
    },
    { offset: 0, arcs: [] }
  );

  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} />

      {total === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-4 py-6 text-center text-xs text-[var(--ws-text-muted)]">
          {emptyText}
        </p>
      ) : (
        <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row">
          <div className="relative h-36 w-36 shrink-0">
            <svg
              viewBox="0 0 140 140"
              className="h-full w-full -rotate-90"
              role="img"
              aria-label={`${title}: ${computedArcs
                .map((a) => `${a.label} ${a.count} (${a.pct}%)`)
                .join(', ')}`}
            >
              <circle
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke="var(--ws-surface-subtle)"
                strokeWidth="18"
              />
              {computedArcs.map((arc) => (
                <circle
                  key={arc.label}
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke={arc.color || '#0A66C2'}
                  strokeWidth="18"
                  strokeDasharray={arc.dashArray}
                  strokeDashoffset={arc.dashOffset}
                />
              ))}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-xl font-bold text-[var(--ws-text)]">{total}</span>
              <span className="text-[11px] font-medium text-[var(--ws-text-muted)]">
                {centerLabel}
              </span>
            </div>
          </div>

          <ul className="w-full flex-1 space-y-2 text-xs">
            {computedArcs.map((arc) => (
              <li
                key={arc.label}
                className="flex items-center justify-between gap-2 rounded-md px-2 py-1 hover:bg-[var(--ws-surface-subtle)]"
              >
                <span className="flex items-center gap-2 truncate text-[var(--ws-text-secondary)]">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: arc.color || '#0A66C2' }}
                    aria-hidden="true"
                  />
                  <span className="truncate font-medium">{arc.label}</span>
                </span>
                <span className="shrink-0 font-semibold text-[var(--ws-text)]">
                  {arc.count}{' '}
                  <span className="font-normal text-[var(--ws-text-muted)]">({arc.pct}%)</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/**
 * Accessible multi-series vertical bar chart over chronological buckets,
 * complete with hover/focus bucket inspection and table fallback summary.
 */
export function TimeSeriesBarChart({
  title,
  subtitle,
  buckets = [],
  series = [],
  emptyText = 'No timestamped activity in this date range.',
}) {
  const [hoveredIndex, setHoveredIndex] = useState(null);

  const hasAnyValue = buckets.some((bucket) =>
    series.some((s) => (bucket[s.key] || 0) > 0)
  );

  const maxVal = Math.max(
    1,
    ...buckets.flatMap((bucket) => series.map((s) => bucket[s.key] || 0))
  );

  // Sample X-axis labels cleanly so they never overlap on dense 30d views
  const stepLabelEvery = Math.max(1, Math.ceil(buckets.length / 7));
  const activeBucket =
    hoveredIndex !== null && buckets[hoveredIndex] ? buckets[hoveredIndex] : null;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <CardHeader title={title} subtitle={subtitle} />

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5 text-[var(--ws-text-secondary)]">
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: s.color }}
                aria-hidden="true"
              />
              <span>{s.label}</span>
            </span>
          ))}
        </div>
      </div>

      {!hasAnyValue || buckets.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-4 py-8 text-center text-xs text-[var(--ws-text-muted)]">
          {emptyText}
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {/* Interactive status readout */}
          <div
            aria-live="polite"
            className="flex min-h-7 flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--ws-surface-subtle)] px-3 py-1.5 text-xs text-[var(--ws-text-secondary)]"
          >
            {activeBucket ? (
              <>
                <span className="font-semibold text-[var(--ws-text)]">{activeBucket.label}</span>
                <div className="flex flex-wrap gap-3">
                  {series.map((s) => (
                    <span key={s.key}>
                      {s.label}: <strong>{activeBucket[s.key] || 0}</strong>
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <span>
                Showing {buckets.length} chronological{' '}
                {buckets.length === 1 ? 'period' : 'periods'} (hover or focus a column to inspect values)
              </span>
            )}
          </div>

          {/* Responsive SVG Chart */}
          <div className="overflow-x-auto pb-1">
            <div className="min-w-[460px]">
              <svg
                viewBox="0 0 640 200"
                className="h-48 w-full"
                role="img"
                aria-label={`${title} bar chart across ${buckets.length} time buckets`}
              >
                {/* Horizontal guidelines */}
                {[0, 0.5, 1].map((frac) => {
                  const y = 165 - frac * 140;
                  const tick = Math.round(maxVal * frac);
                  return (
                    <g key={frac}>
                      <line
                        x1="34"
                        y1={y}
                        x2="630"
                        y2={y}
                        stroke="var(--ws-border-subtle)"
                        strokeDasharray={frac === 0 ? undefined : '3 3'}
                      />
                      <text
                        x="28"
                        y={y + 4}
                        textAnchor="end"
                        className="fill-[var(--ws-text-muted)] text-[10px]"
                      >
                        {tick}
                      </text>
                    </g>
                  );
                })}

                {/* Grouped Bars */}
                {buckets.map((bucket, idx) => {
                  const chartW = 590;
                  const slotW = chartW / buckets.length;
                  const slotX = 38 + idx * slotW;
                  const innerPad = Math.max(2, slotW * 0.14);
                  const groupW = Math.max(4, slotW - innerPad * 2);
                  const singleBarW = Math.max(2, groupW / Math.max(1, series.length));

                  return (
                    <g
                      key={bucket.key}
                      tabIndex={0}
                      onMouseEnter={() => setHoveredIndex(idx)}
                      onMouseLeave={() => setHoveredIndex(null)}
                      onFocus={() => setHoveredIndex(idx)}
                      onBlur={() => setHoveredIndex(null)}
                      className="cursor-pointer focus:outline-none"
                      aria-label={`${bucket.label}: ${series
                        .map((s) => `${s.label} ${bucket[s.key] || 0}`)
                        .join(', ')}`}
                    >
                      <rect
                        x={slotX}
                        y="18"
                        width={slotW}
                        height="150"
                        fill={hoveredIndex === idx ? 'var(--ws-surface-subtle)' : 'transparent'}
                        rx="3"
                      />
                      {series.map((s, sIdx) => {
                        const val = bucket[s.key] || 0;
                        const h = val > 0 ? Math.max(3, (val / maxVal) * 140) : 0;
                        const x = slotX + innerPad + sIdx * singleBarW;
                        const y = 165 - h;
                        return (
                          <rect
                            key={s.key}
                            x={x}
                            y={y}
                            width={Math.max(2, singleBarW - 1)}
                            height={h}
                            rx="2"
                            fill={s.color}
                          />
                        );
                      })}
                      {idx % stepLabelEvery === 0 || idx === buckets.length - 1 ? (
                        <text
                          x={slotX + slotW / 2}
                          y="184"
                          textAnchor="middle"
                          className="fill-[var(--ws-text-muted)] text-[10px]"
                        >
                          {bucket.label}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
