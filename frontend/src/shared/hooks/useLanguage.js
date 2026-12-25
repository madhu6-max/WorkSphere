import { useContext } from 'react';
import { LanguageContext } from '../context/languageContextInstance';

/**
 * Accesses active interface language, direction (`ltr`/`rtl`), locale, `t()`,
 * and language persistence helper.
 */
export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider.');
  }
  return ctx;
}
