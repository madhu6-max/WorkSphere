import { Monitor, Moon, Sun } from 'lucide-react';
import { useLanguage } from '../../hooks/useLanguage';
import { useTheme } from '../../hooks/useTheme';
import { cn } from '../../utils/cn';

const THEME_MODES = [
  { id: 'light', key: 'theme.light', fallback: 'Light', icon: Sun },
  { id: 'dark', key: 'theme.dark', fallback: 'Dark', icon: Moon },
  { id: 'system', key: 'theme.system', fallback: 'System', icon: Monitor },
];

/**
 * Accessible Light / Dark / System theme switcher.
 * - `variant="button"` (default): 1-click header toggle switching Light <-> Dark cleanly.
 * - `variant="segmented"`: 3-option control (`Light` | `Dark` | `System`) for menus/settings.
 */
export function ThemeToggle({ variant = 'button', compact = false, className }) {
  const { themePreference, isDark, setThemePreference, toggleTheme } = useTheme();
  const { t } = useLanguage();

  if (variant === 'segmented') {
    const groupLabel = t('theme.modeGroupLabel', 'Color theme');
    return (
      <div
        role="group"
        aria-label={groupLabel}
        className={cn(
          'grid grid-cols-3 gap-1.5 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-1',
          className
        )}
      >
        {THEME_MODES.map((mode) => {
          const Icon = mode.icon;
          const selected = themePreference === mode.id;
          const label = t(mode.key, mode.fallback);
          return (
            <button
              key={mode.id}
              type="button"
              aria-pressed={selected}
              onClick={() => setThemePreference(mode.id, `${groupLabel}: ${label}`)}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)]',
                selected
                  ? 'bg-[var(--ws-surface)] text-[var(--ws-text)] shadow-xs ring-1 ring-[var(--ws-border)]'
                  : 'text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface)]/70 hover:text-[var(--ws-text)]'
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  const nextLabel = isDark
    ? t('theme.switchToLight', 'Switch to Light theme')
    : t('theme.switchToDark', 'Switch to Dark theme');
  const shortText = isDark ? t('theme.dark', 'Dark') : t('theme.light', 'Light');

  return (
    <button
      type="button"
      aria-label={nextLabel}
      aria-pressed={isDark}
      title={nextLabel}
      onClick={() => toggleTheme(nextLabel)}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs font-medium text-[var(--ws-text-secondary)] transition-colors hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)] cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)]',
        compact ? 'h-8 px-2' : 'h-9 px-2.5',
        className
      )}
    >
      {isDark ? (
        <Sun className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
      ) : (
        <Moon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span className="hidden lg:inline">{shortText}</span>
    </button>
  );
}
