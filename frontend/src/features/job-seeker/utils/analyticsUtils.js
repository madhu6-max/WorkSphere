export const DATE_RANGE_PRESETS = [
  { key: '7d', label: 'Last 7 Days', days: 7 },
  { key: '30d', label: 'Last 30 Days', days: 30 },
  { key: '90d', label: 'Last 90 Days', days: 90 },
  { key: '365d', label: 'Last 12 Months', days: 365 },
  { key: 'all', label: 'All Time', days: null },
  { key: 'custom', label: 'Custom Range', days: null },
];

/**
 * Resolves a preset or custom YYYY-MM-DD date window into inclusive UTC/local bounds.
 */
export function resolveDateRange({ preset = '30d', fromDate = '', toDate = '' } = {}) {
  const now = new Date();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  if (preset === 'all') {
    return {
      preset: 'all',
      label: 'All Time',
      fromDate: '',
      toDate: '',
      startMs: null,
      endMs: null,
    };
  }

  if (preset === 'custom') {
    const startObj = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
    const endObj = toDate ? new Date(`${toDate}T23:59:59.999`) : null;
    const validStart = startObj && !Number.isNaN(startObj.getTime()) ? startObj.getTime() : null;
    const validEnd = endObj && !Number.isNaN(endObj.getTime()) ? endObj.getTime() : null;
    const normalizedStart =
      validStart !== null && validEnd !== null && validStart > validEnd ? validEnd : validStart;
    const normalizedEnd =
      validStart !== null && validEnd !== null && validStart > validEnd ? validStart : validEnd;

    return {
      preset: 'custom',
      label:
        fromDate || toDate
          ? `${fromDate || 'Start'} to ${toDate || 'Today'}`
          : 'Custom Range (Unbounded)',
      fromDate: fromDate || '',
      toDate: toDate || '',
      startMs: normalizedStart,
      endMs: normalizedEnd,
    };
  }

  const matched = DATE_RANGE_PRESETS.find((p) => p.key === preset) || DATE_RANGE_PRESETS[1];
  const days = matched.days || 30;
  const startObj = new Date(now);
  startObj.setDate(startObj.getDate() - (days - 1));
  startObj.setHours(0, 0, 0, 0);

  return {
    preset: matched.key,
    label: matched.label,
    fromDate: startObj.toISOString().slice(0, 10),
    toDate: endOfToday.toISOString().slice(0, 10),
    startMs: startObj.getTime(),
    endMs: endOfToday.getTime(),
  };
}

/**
 * Checks whether an ISO timestamp falls within the resolved date range.
 */
export function isWithinDateRange(isoTimestamp, range) {
  if (!range || (range.startMs === null && range.endMs === null)) return true;
  if (!isoTimestamp) return false;
  const ms = new Date(isoTimestamp).getTime();
  if (Number.isNaN(ms)) return false;
  if (range.startMs !== null && ms < range.startMs) return false;
  if (range.endMs !== null && ms > range.endMs) return false;
  return true;
}

/**
 * Filters an array of records by `dateField` against `range`.
 */
export function filterRowsByDateRange(rows = [], dateField, range) {
  if (!range || (range.startMs === null && range.endMs === null)) {
    return rows;
  }
  return rows.filter((row) => isWithinDateRange(row?.[dateField], range));
}

/**
 * Counts rows by a scalar field, preserving zero defaults when `knownKeys` are provided.
 */
export function countByField(rows = [], field, knownKeys = []) {
  const counts = {};
  knownKeys.forEach((k) => {
    counts[k] = 0;
  });
  rows.forEach((row) => {
    const val = row?.[field] || 'UNKNOWN';
    counts[val] = (counts[val] || 0) + 1;
  });
  return counts;
}

/**
 * Calculates a safe percentage `(numerator / denominator) * 100` rounded to 1 decimal,
 * or null when denominator is 0.
 */
export function calculateRatePercent(numerator, denominator) {
  if (!denominator || denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

/**
 * Groups employment / offer salaries strictly by `currency_code` so different
 * currencies are never averaged or compared numerically without FX conversion.
 */
export function groupSalariesByCurrency(employmentRows = []) {
  const buckets = new Map();
  employmentRows.forEach((row) => {
    const code = (row?.currency_code || '').trim().toUpperCase();
    const amount = Number(row?.agreed_salary);
    if (!code || !Number.isFinite(amount) || amount <= 0) return;
    if (!buckets.has(code)) {
      buckets.set(code, { currencyCode: code, count: 0, total: 0, min: amount, max: amount });
    }
    const entry = buckets.get(code);
    entry.count += 1;
    entry.total += amount;
    if (amount < entry.min) entry.min = amount;
    if (amount > entry.max) entry.max = amount;
  });

  return Array.from(buckets.values())
    .map((entry) => ({
      currencyCode: entry.currencyCode,
      count: entry.count,
      average: Math.round((entry.total / entry.count) * 100) / 100,
      min: entry.min,
      max: entry.max,
    }))
    .sort((a, b) => b.count - a.count);
}

function getBucketKey(dateObj, granularity) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  if (granularity === 'month') {
    return `${y}-${m}`;
  }
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatBucketLabel(key, granularity) {
  if (granularity === 'month') {
    const [y, m] = key.split('-');
    const dt = new Date(Number(y), Number(m) - 1, 1);
    return dt.toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
  }
  const [y, m, d] = key.split('-');
  const dt = new Date(Number(y), Number(m) - 1, Number(d));
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Aggregates one or more dated series into chronological chart buckets.
 * Uses daily buckets for ranges up to 45 days and monthly buckets for longer spans.
 */
export function buildMultiSeriesTimeline(seriesDefs = [], range = {}) {
  const hasBoundedSpan = range.startMs !== null && range.endMs !== null;
  const spanDays = hasBoundedSpan
    ? Math.max(1, Math.ceil((range.endMs - range.startMs) / (1000 * 60 * 60 * 24)))
    : 365;

  const granularity = spanDays <= 45 ? 'day' : 'month';
  const bucketMap = new Map();

  // Seed empty buckets when range is bounded up to 31 days or monthly up to 12 months
  if (hasBoundedSpan) {
    const startDt = new Date(range.startMs);
    const endDt = new Date(range.endMs);
    if (granularity === 'day' && spanDays <= 35) {
      const cursor = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate());
      const stop = new Date(endDt.getFullYear(), endDt.getMonth(), endDt.getDate());
      while (cursor <= stop) {
        const key = getBucketKey(cursor, 'day');
        bucketMap.set(key, { key, label: formatBucketLabel(key, 'day') });
        cursor.setDate(cursor.getDate() + 1);
      }
    } else if (granularity === 'month') {
      const cursor = new Date(startDt.getFullYear(), startDt.getMonth(), 1);
      const stop = new Date(endDt.getFullYear(), endDt.getMonth(), 1);
      let guard = 0;
      while (cursor <= stop && guard < 24) {
        const key = getBucketKey(cursor, 'month');
        bucketMap.set(key, { key, label: formatBucketLabel(key, 'month') });
        cursor.setMonth(cursor.getMonth() + 1);
        guard += 1;
      }
    }
  }

  seriesDefs.forEach(({ name, rows = [], dateField }) => {
    rows.forEach((row) => {
      const raw = row?.[dateField];
      if (!raw) return;
      const dt = new Date(raw);
      if (Number.isNaN(dt.getTime())) return;
      if (!isWithinDateRange(raw, range)) return;

      const key = getBucketKey(dt, granularity);
      if (!bucketMap.has(key)) {
        bucketMap.set(key, { key, label: formatBucketLabel(key, granularity) });
      }
      const bucket = bucketMap.get(key);
      bucket[name] = (bucket[name] || 0) + 1;
    });
  });

  const sorted = Array.from(bucketMap.values()).sort((a, b) => a.key.localeCompare(b.key));
  return sorted.map((bucket) => {
    const out = { ...bucket };
    seriesDefs.forEach(({ name }) => {
      if (out[name] === undefined) out[name] = 0;
    });
    return out;
  });
}

export const WORKER_ANALYTICS_SECTIONS = [
  { key: 'overview', label: 'Overview' },
  { key: 'applications', label: 'Applications' },
  { key: 'interviews', label: 'Interviews' },
  { key: 'offers', label: 'Offers' },
  { key: 'saved', label: 'Saved Jobs' },
  { key: 'matches', label: 'Job Matches' },
];

export const RECRUITER_ANALYTICS_SECTIONS = [
  { key: 'overview', label: 'Overview' },
  { key: 'performance', label: 'Job Performance' },
  { key: 'applications', label: 'Applications' },
  { key: 'interviews', label: 'Interviews' },
  { key: 'hiring', label: 'Hiring Outcomes' },
];

export const ADMIN_ANALYTICS_SECTIONS = [
  { key: 'overview', label: 'Overview' },
  { key: 'users_jobs', label: 'Users & Jobs' },
  { key: 'hiring', label: 'Applications & Hiring' },
  { key: 'moderation', label: 'Trust & Moderation' },
  { key: 'geography', label: 'Geography & Categories' },
];
