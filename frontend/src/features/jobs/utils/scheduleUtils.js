/**
 * Canonical day-of-week mapping aligned with public.job_schedules.day_of_week
 * (SMALLINT CHECK day_of_week BETWEEN 0 AND 6) and worker_availability.preferred_days.
 */
export const SCHEDULE_DAYS = [
  { dayOfWeek: 1, code: 'MON', short: 'Mon', label: 'Monday' },
  { dayOfWeek: 2, code: 'TUE', short: 'Tue', label: 'Tuesday' },
  { dayOfWeek: 3, code: 'WED', short: 'Wed', label: 'Wednesday' },
  { dayOfWeek: 4, code: 'THU', short: 'Thu', label: 'Thursday' },
  { dayOfWeek: 5, code: 'FRI', short: 'Fri', label: 'Friday' },
  { dayOfWeek: 6, code: 'SAT', short: 'Sat', label: 'Saturday' },
  { dayOfWeek: 0, code: 'SUN', short: 'Sun', label: 'Sunday' },
];

export const CODE_TO_DAY_OF_WEEK = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

export const DAY_OF_WEEK_TO_CODE = {
  0: 'SUN',
  1: 'MON',
  2: 'TUE',
  3: 'WED',
  4: 'THU',
  5: 'FRI',
  6: 'SAT',
};

export const DAY_OF_WEEK_TO_SHORT = {
  0: 'Sun',
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
};

export const DAY_OF_WEEK_TO_FULL = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

/**
 * Normalizes PostgreSQL TIME (`HH:MM:SS`) to `HH:MM`.
 */
export function formatTimeShort(timeValue) {
  if (!timeValue) return '';
  return String(timeValue).slice(0, 5);
}

/**
 * Maps `worker_availability.preferred_days` (`['MON','TUE',...]`) into numeric
 * `day_of_week` (`0..6`) values.
 */
export function mapPreferredDaysToNumbers(preferredDays = []) {
  if (!Array.isArray(preferredDays)) return [];
  return preferredDays
    .map((code) => CODE_TO_DAY_OF_WEEK[String(code || '').trim().toUpperCase()])
    .filter((num) => typeof num === 'number');
}

/**
 * Sorts `job_schedules` entries cleanly Mon -> Sun.
 */
export function sortSchedulesMonFirst(schedules = []) {
  const order = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 0: 7 };
  return [...schedules].sort(
    (a, b) => (order[a.day_of_week] ?? 99) - (order[b.day_of_week] ?? 99)
  );
}

/**
 * Builds a concise one-line human summary for job cards and tables.
 */
export function formatJobScheduleSummary(schedules = [], fallbackHours = '') {
  const sorted = sortSchedulesMonFirst(schedules);
  const workDays = sorted.filter((s) => !s.is_holiday);

  if (workDays.length === 0) {
    if (sorted.length > 0 && sorted.every((s) => s.is_holiday)) {
      return 'Marked weekly off';
    }
    return fallbackHours?.trim() || '';
  }

  const dayNames = workDays.map((s) => DAY_OF_WEEK_TO_SHORT[s.day_of_week] || '');
  const daysPart = dayNames.join(', ');

  const firstWithTime = workDays.find((s) => s.start_time || s.end_time);
  const timePart = firstWithTime
    ? [
        formatTimeShort(firstWithTime.start_time),
        formatTimeShort(firstWithTime.end_time),
      ]
        .filter(Boolean)
        .join('–')
    : fallbackHours?.trim() || '';

  return timePart ? `${daysPart} · ${timePart}` : daysPart;
}

/**
 * Builds normalized UI state for 7 days from existing `public.job_schedules` rows.
 */
export function buildInitialScheduleItems(existingSchedules = []) {
  const byDay = new Map();
  (existingSchedules || []).forEach((row) => {
    if (typeof row?.day_of_week === 'number') {
      byDay.set(row.day_of_week, row);
    }
  });

  return SCHEDULE_DAYS.map((day) => {
    const existing = byDay.get(day.dayOfWeek);
    return {
      day_of_week: day.dayOfWeek,
      code: day.code,
      short: day.short,
      label: day.label,
      enabled: Boolean(existing),
      is_holiday: Boolean(existing?.is_holiday),
      start_time: formatTimeShort(existing?.start_time) || '09:00',
      end_time: formatTimeShort(existing?.end_time) || '17:00',
      notes: existing?.notes || '',
    };
  });
}

/**
 * Extracts validated `public.job_schedules` payload rows from UI schedule items.
 */
export function extractSchedulePayloadRows(scheduleItems = []) {
  return scheduleItems
    .filter((item) => item.enabled)
    .map((item) => ({
      day_of_week: item.day_of_week,
      start_time: item.is_holiday ? null : item.start_time || null,
      end_time: item.is_holiday ? null : item.end_time || null,
      is_holiday: Boolean(item.is_holiday),
      notes: item.notes?.trim() || null,
    }));
}
