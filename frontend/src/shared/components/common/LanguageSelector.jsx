import { Globe } from 'lucide-react';
import { useState } from 'react';
import { useLanguage } from '../../hooks/useLanguage';
import { cn } from '../../utils/cn';
import { formatLanguageLabel } from '../../utils/formatters';

/**
 * Accessible interface language selector connected to `public.languages`
 * and `profiles.preferred_language`.
 */
export function LanguageSelector({
  compact = false,
  className,
  selectClassName,
  onSaved,
}) {
  const {
    language,
    languages,
    isSavingLanguage,
    setLanguagePreference,
    t,
  } = useLanguage();
  const [error, setError] = useState('');

  const handleChange = async (event) => {
    const nextTag = event.target.value;
    setError('');
    try {
      await setLanguagePreference(nextTag);
      onSaved?.(nextTag);
    } catch (err) {
      setError(
        err?.message ||
          t('common.saveLanguageError', 'Unable to save language preference.')
      );
    }
  };

  return (
    <div className={cn('inline-flex flex-col', className)}>
      <div className="relative inline-flex items-center">
        <Globe
          className={cn(
            'pointer-events-none absolute start-2.5 h-3.5 w-3.5 text-[var(--ws-text-muted)]',
            compact ? '' : 'start-3 h-4 w-4'
          )}
          aria-hidden="true"
        />
        <select
          value={language}
          onChange={handleChange}
          disabled={isSavingLanguage}
          aria-label={t('common.languageSelectorLabel', 'Interface language')}
          className={cn(
            'appearance-none rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] transition-colors cursor-pointer',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)] focus-visible:border-[var(--ws-accent)]',
            'disabled:opacity-60 disabled:cursor-not-allowed',
            compact
              ? 'h-8 ps-8 pe-5 text-xs font-medium hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)]'
              : 'w-full py-2.5 ps-9 pe-8 text-sm',
            selectClassName
          )}
        >
          {languages.map((lang) => (
            <option
              key={lang.language_tag}
              value={lang.language_tag}
              lang={lang.language_tag}
            >
              {compact
                ? `${lang.native_name || lang.language_name} (${lang.language_tag.toUpperCase()})`
                : formatLanguageLabel(lang, languages, language)}
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <span role="alert" className="mt-1 text-[11px] font-medium text-red-600">
          {error}
        </span>
      ) : null}
    </div>
  );
}
