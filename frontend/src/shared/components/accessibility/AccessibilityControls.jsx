import { useEffect, useId, useRef, useState } from 'react';
import { Accessibility, RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAccessibility } from '../../hooks/useAccessibility';
import { useLanguage } from '../../hooks/useLanguage';
import { cn } from '../../utils/cn';
import { Button } from '../common/Button';
import { ThemeToggle } from '../common/ThemeToggle';

const TEXT_SCALE_OPTIONS = [
  { id: 'standard', key: 'accessibility.textScaleStandard', fallback: 'Standard' },
  { id: 'large', key: 'accessibility.textScaleLarge', fallback: 'Large' },
  { id: 'xl', key: 'accessibility.textScaleXl', fallback: 'Extra large' },
];

const MOTION_OPTIONS = [
  { id: 'system', key: 'accessibility.motionSystem', fallback: 'Follow device' },
  { id: 'reduce', key: 'accessibility.motionReduce', fallback: 'Reduced' },
  { id: 'allow', key: 'accessibility.motionAllow', fallback: 'Full motion' },
];

/**
 * Full user-controlled accessibility preferences panel (text scale, contrast,
 * reduced motion, enhanced focus rings, and reset).
 */
export function AccessibilityControls({ compact = false, showSettingsLink = false }) {
  const {
    preferences,
    hasCustomPreferences,
    setTextScale,
    setHighContrast,
    setReducedMotion,
    setEnhancedFocus,
    resetPreferences,
  } = useAccessibility();
  const { t } = useLanguage();
  const headingId = useId();

  return (
    <div className={cn('space-y-4', compact ? 'text-xs' : 'text-sm')} aria-labelledby={headingId}>
      <span id={headingId} className="sr-only">
        {t('accessibility.panelTitle', 'Accessibility preferences')}
      </span>

      {/* Color Theme (Light / Dark / System) */}
      <div>
        <p className="text-xs font-semibold text-[var(--ws-text)]">
          {t('theme.modeGroupLabel', 'Color theme')}
        </p>
        <ThemeToggle variant="segmented" className="mt-1.5" />
      </div>

      {/* Text size */}
      <div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[var(--ws-text)]">
            {t('accessibility.textSizeLabel', 'Text size')}
          </p>
          {!compact ? (
            <span className="text-xs text-[var(--ws-text-muted)]">
              {preferences.textScale === 'standard'
                ? '100%'
                : preferences.textScale === 'large'
                  ? '112.5%'
                  : '125%'}
            </span>
          ) : null}
        </div>
        <div
          role="group"
          aria-label={t('accessibility.textSizeLabel', 'Text size')}
          className="mt-1.5 grid grid-cols-3 gap-1.5 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-1"
        >
          {TEXT_SCALE_OPTIONS.map((option) => {
            const selected = preferences.textScale === option.id;
            const label = t(option.key, option.fallback);
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  setTextScale(
                    option.id,
                    `${t('accessibility.textSizeLabel', 'Text size')}: ${label}`
                  )
                }
                className={cn(
                  'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)]',
                  selected
                    ? 'bg-[var(--ws-surface)] text-[var(--ws-text)] shadow-xs ring-1 ring-[var(--ws-border)]'
                    : 'text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface)]/70 hover:text-[var(--ws-text)]'
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Motion preference */}
      <div>
        <p className="text-xs font-semibold text-[var(--ws-text)]">
          {t('accessibility.motionLabel', 'Motion & animations')}
        </p>
        <div
          role="group"
          aria-label={t('accessibility.motionLabel', 'Motion & animations')}
          className="mt-1.5 grid grid-cols-3 gap-1.5 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-1"
        >
          {MOTION_OPTIONS.map((option) => {
            const selected = preferences.reducedMotion === option.id;
            const label = t(option.key, option.fallback);
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  setReducedMotion(
                    option.id,
                    `${t('accessibility.motionLabel', 'Motion & animations')}: ${label}`
                  )
                }
                className={cn(
                  'rounded-md px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)]',
                  selected
                    ? 'bg-[var(--ws-surface)] text-[var(--ws-text)] shadow-xs ring-1 ring-[var(--ws-border)]'
                    : 'text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface)]/70 hover:text-[var(--ws-text)]'
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Toggle switches */}
      <div className="space-y-2.5 border-t border-[var(--ws-border-subtle)] pt-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[var(--ws-text)]">
              {t('accessibility.highContrastLabel', 'High contrast mode')}
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ws-text-muted)]">
              {t(
                'accessibility.highContrastDesc',
                'Darker borders, stronger text contrast, and underlined inline links.'
              )}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.highContrast}
            aria-label={t('accessibility.highContrastLabel', 'High contrast mode')}
            onClick={() => {
              const next = !preferences.highContrast;
              setHighContrast(
                next,
                `${t('accessibility.highContrastLabel', 'High contrast mode')}: ${
                  next ? t('accessibility.enabled', 'Enabled') : t('accessibility.disabled', 'Disabled')
                }`
              );
            }}
            className={cn(
              'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)] focus-visible:ring-offset-1',
              preferences.highContrast
                ? 'border-[var(--ws-accent)] bg-[var(--ws-accent)]'
                : 'border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)]'
            )}
          >
            <span
              className={cn(
                'inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform',
                preferences.highContrast ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-1 rtl:-translate-x-1'
              )}
            />
          </button>
        </div>

        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[var(--ws-text)]">
              {t('accessibility.enhancedFocusLabel', 'Stronger keyboard focus')}
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ws-text-muted)]">
              {t(
                'accessibility.enhancedFocusDesc',
                'Adds thicker high-visibility focus outlines when navigating with Tab.'
              )}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.enhancedFocus}
            aria-label={t('accessibility.enhancedFocusLabel', 'Stronger keyboard focus')}
            onClick={() => {
              const next = !preferences.enhancedFocus;
              setEnhancedFocus(
                next,
                `${t('accessibility.enhancedFocusLabel', 'Stronger keyboard focus')}: ${
                  next ? t('accessibility.enabled', 'Enabled') : t('accessibility.disabled', 'Disabled')
                }`
              );
            }}
            className={cn(
              'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)] focus-visible:ring-offset-1',
              preferences.enhancedFocus
                ? 'border-[var(--ws-accent)] bg-[var(--ws-accent)]'
                : 'border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)]'
            )}
          >
            <span
              className={cn(
                'inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform',
                preferences.enhancedFocus ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-1 rtl:-translate-x-1'
              )}
            />
          </button>
        </div>
      </div>

      {/* Footer actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ws-border-subtle)] pt-2.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          leftIcon={RotateCcw}
          disabled={!hasCustomPreferences}
          onClick={() =>
            resetPreferences(
              t('accessibility.resetAnnouncement', 'Accessibility settings reset to defaults.')
            )
          }
        >
          {t('accessibility.resetButton', 'Reset defaults')}
        </Button>

        {showSettingsLink ? (
          <Link
            to="/settings"
            className="text-xs font-medium text-[var(--ws-accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)]"
          >
            {t('accessibility.allSettingsLink', 'All settings')}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Compact header button and accessible popover to toggle Accessibility Mode
 * from either public pages or the authenticated dashboard topbar.
 */
export function AccessibilityQuickMenu({ showSettingsLink = false }) {
  const { hasCustomPreferences } = useAccessibility();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const handleKey = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div className="relative inline-flex" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={t('accessibility.quickToggleLabel', 'Accessibility options')}
        title={t('accessibility.quickToggleLabel', 'Accessibility options')}
        className={cn(
          'relative inline-flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)]',
          hasCustomPreferences
            ? 'border-[var(--ws-accent)] bg-[var(--ws-accent-subtle)] text-[var(--ws-brand-text)]'
            : 'border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]'
        )}
      >
        <Accessibility className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden lg:inline">
          {t('accessibility.shortLabel', 'Accessibility')}
        </span>
      </button>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-modal="false"
          aria-label={t('accessibility.panelTitle', 'Accessibility preferences')}
          className="absolute end-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-elevated)] p-4 text-start text-[var(--ws-text)] shadow-lg"
        >
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--ws-border-subtle)] pb-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--ws-text-secondary)]">
              {t('accessibility.panelTitle', 'Accessibility preferences')}
            </h2>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded px-1.5 py-0.5 text-xs font-medium text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)] cursor-pointer"
            >
              {t('buttons.close', 'Close')}
            </button>
          </div>
          <AccessibilityControls compact showSettingsLink={showSettingsLink} />
        </div>
      ) : null}
    </div>
  );
}
