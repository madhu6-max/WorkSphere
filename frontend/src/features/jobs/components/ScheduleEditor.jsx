import { Calendar, Plus, Trash2 } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { cn } from '../../../shared/utils/cn';
import { Button } from '../../../shared/components/common/Button';

/**
 * Reusable Recruiter Shift & Workday Schedule editor backed by `public.job_schedules`.
 * Uses neutral minimal surfaces and Light/Dark semantic tokens.
 */
export function ScheduleEditor({ scheduleItems = [], onChange, scheduleError = '' }) {
  const { t } = useLanguage();
  const enabledCount = scheduleItems.filter((item) => item.enabled).length;

  const applyPreset = (dayNumbers) => {
    const set = new Set(dayNumbers);
    onChange(
      scheduleItems.map((item) => ({
        ...item,
        enabled: set.has(item.day_of_week),
        is_holiday: false,
      }))
    );
  };

  const toggleDay = (dayOfWeek) => {
    onChange(
      scheduleItems.map((item) =>
        item.day_of_week === dayOfWeek
          ? { ...item, enabled: !item.enabled }
          : item
      )
    );
  };

  const updateItem = (dayOfWeek, patch) => {
    onChange(
      scheduleItems.map((item) =>
        item.day_of_week === dayOfWeek ? { ...item, ...patch } : item
      )
    );
  };

  return (
    <div className="space-y-3 rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold text-[var(--ws-text)]">
              {t('jobDetail.schedule', 'Working Days & Shift Schedule (Optional)')}
            </p>
            <p className="text-xs text-[var(--ws-text-muted)]">
              {t(
                'jobs.scheduleSavedHint',
                'Saved to job schedules to clarify shift timings and availability matching.'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => applyPreset([1, 2, 3, 4, 5])}
          >
            Mon–Fri
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => applyPreset([1, 2, 3, 4, 5, 6])}
          >
            Mon–Sat
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => applyPreset([6, 0])}
          >
            Weekends
          </Button>
          {enabledCount > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              leftIcon={Trash2}
              onClick={() => applyPreset([])}
            >
              {t('buttons.clear', 'Clear')}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Day pills */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('jobsUi.toggleDaysAria', 'Toggle scheduled days')}>
        {scheduleItems.map((item) => (
          <button
            key={item.day_of_week}
            type="button"
            aria-pressed={item.enabled}
            onClick={() => toggleDay(item.day_of_week)}
            className={cn(
              'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
              item.enabled
                ? 'border-[var(--ws-accent)] bg-[var(--ws-accent)] text-white'
                : 'border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]'
            )}
          >
            {!item.enabled ? <Plus className="h-3 w-3" aria-hidden="true" /> : null}
            <span>{item.short}</span>
          </button>
        ))}
      </div>

      {/* Enabled day detail rows */}
      {enabledCount > 0 ? (
        <div className="space-y-2 pt-1">
          {scheduleItems
            .filter((item) => item.enabled)
            .map((item) => (
              <div
                key={item.day_of_week}
                className="grid gap-2.5 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] p-3 sm:grid-cols-12 sm:items-center"
              >
                <div className="flex items-center justify-between gap-2 sm:col-span-2">
                  <span className="text-xs font-semibold text-[var(--ws-text)]">
                    {item.label}
                  </span>
                </div>

                <div className="flex items-center gap-2 sm:col-span-4">
                  <label className="sr-only" htmlFor={`sched-start-${item.day_of_week}`}>
                    {item.label} start time
                  </label>
                  <input
                    id={`sched-start-${item.day_of_week}`}
                    type="time"
                    disabled={item.is_holiday}
                    value={item.start_time}
                    onChange={(e) =>
                      updateItem(item.day_of_week, { start_time: e.target.value })
                    }
                    className="w-full rounded-md border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 py-1 text-xs text-[var(--ws-text)] disabled:bg-[var(--ws-surface-subtle)] disabled:text-[var(--ws-text-subtle)]"
                  />
                  <span className="text-xs text-[var(--ws-text-subtle)]">to</span>
                  <label className="sr-only" htmlFor={`sched-end-${item.day_of_week}`}>
                    {item.label} end time
                  </label>
                  <input
                    id={`sched-end-${item.day_of_week}`}
                    type="time"
                    disabled={item.is_holiday}
                    value={item.end_time}
                    onChange={(e) =>
                      updateItem(item.day_of_week, { end_time: e.target.value })
                    }
                    className="w-full rounded-md border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 py-1 text-xs text-[var(--ws-text)] disabled:bg-[var(--ws-surface-subtle)] disabled:text-[var(--ws-text-subtle)]"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="sr-only" htmlFor={`sched-notes-${item.day_of_week}`}>
                    {item.label} shift notes
                  </label>
                  <input
                    id={`sched-notes-${item.day_of_week}`}
                    type="text"
                    placeholder={t('jobsUi.shiftNotesPlaceholder', 'Shift name / notes (e.g. Morning shift)')}
                    value={item.notes}
                    onChange={(e) =>
                      updateItem(item.day_of_week, { notes: e.target.value })
                    }
                    className="w-full rounded-md border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2.5 py-1 text-xs text-[var(--ws-text)] placeholder:text-[var(--ws-text-subtle)]"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 sm:col-span-3 sm:justify-end">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--ws-text-secondary)]">
                    <input
                      type="checkbox"
                      checked={item.is_holiday}
                      onChange={(e) =>
                        updateItem(item.day_of_week, { is_holiday: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded border-[var(--ws-border-strong)]"
                    />
                    <span>{t('jobsUi.offHoliday', 'Off / Holiday')}</span>
                  </label>
                  <button
                    type="button"
                    aria-label={`Remove ${item.label}`}
                    onClick={() => toggleDay(item.day_of_week)}
                    className="rounded p-1 text-[var(--ws-text-subtle)] hover:bg-[var(--ws-danger-bg)] hover:text-[var(--ws-danger-text)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
        </div>
      ) : (
        <p className="text-xs text-[var(--ws-text-muted)]">
          No specific weekday rows selected — workers will see your general working hours summary above.
        </p>
      )}

      {scheduleError ? (
        <p role="alert" className="text-xs font-medium text-[var(--ws-danger-text)]">
          {scheduleError}
        </p>
      ) : null}
    </div>
  );
}
