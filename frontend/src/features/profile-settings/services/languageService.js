import { supabase } from '../../../config/supabase';
import {
  CORE_LANGUAGES_FALLBACK,
  DEFAULT_LANGUAGE_TAG,
  STORAGE_LANGUAGE_KEY,
  SUPPORTED_INTERFACE_LANGUAGE_TAGS,
  filterSupportedInterfaceLanguages,
  getBaseLanguageTag,
  getLanguageDirection,
  getLocaleForLanguage,
  getStoredLanguage,
  isSupportedInterfaceLanguage,
  normalizeInterfaceLanguageTag,
  normalizeLanguageTag,
  storeLanguage,
} from '../../../shared/utils/languageUtils.js';

export {
  CORE_LANGUAGES_FALLBACK,
  DEFAULT_LANGUAGE_TAG,
  STORAGE_LANGUAGE_KEY,
  SUPPORTED_INTERFACE_LANGUAGE_TAGS,
  filterSupportedInterfaceLanguages,
  getBaseLanguageTag,
  getLanguageDirection,
  getLocaleForLanguage,
  getStoredLanguage,
  isSupportedInterfaceLanguage,
  normalizeInterfaceLanguageTag,
  normalizeLanguageTag,
  storeLanguage,
};

/**
 * Fetches active reference languages from `public.languages` and restricts the
 * interface language selector strictly to the six supported UI languages
 * (`en`, `hi`, `te`, `ta`, `kn`, `ml`). Existing DB rows for spoken languages remain untouched.
 */
export async function fetchActiveLanguages() {
  const { data, error } = await supabase
    .from('languages')
    .select('language_tag, language_name, native_name, is_active')
    .eq('is_active', true)
    .in('language_tag', SUPPORTED_INTERFACE_LANGUAGE_TAGS)
    .order('language_name', { ascending: true });

  if (error || !data || data.length === 0) {
    return CORE_LANGUAGES_FALLBACK;
  }

  return filterSupportedInterfaceLanguages(data);
}

/**
 * Persists preferred interface language to `public.profiles.preferred_language`
 * for the authenticated user and updates local storage.
 */
export async function savePreferredLanguage(userId, languageTag) {
  const normalized = normalizeInterfaceLanguageTag(languageTag);
  storeLanguage(normalized);

  if (!userId) return normalized;

  const { error } = await supabase
    .from('profiles')
    .update({ preferred_language: normalized })
    .eq('id', userId);

  if (error) throw error;
  return normalized;
}
