export const DEFAULT_LANGUAGE_TAG = 'en';
export const STORAGE_LANGUAGE_KEY = 'ws_preferred_language';

export const SUPPORTED_INTERFACE_LANGUAGE_TAGS = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];
const SUPPORTED_INTERFACE_LANGUAGE_SET = new Set(SUPPORTED_INTERFACE_LANGUAGE_TAGS);

/**
 * Core interface language metadata aligned with public.languages seeded in migration 015.
 * Restricted strictly to the six supported WORKSPHERE interface languages.
 * Used both as guest fallback and as the canonical interface selector allow-list.
 */
export const CORE_LANGUAGES_FALLBACK = [
  { language_tag: 'en', language_name: 'English', native_name: 'English', is_active: true },
  { language_tag: 'hi', language_name: 'Hindi', native_name: 'हिन्दी', is_active: true },
  { language_tag: 'te', language_name: 'Telugu', native_name: 'తెలుగు', is_active: true },
  { language_tag: 'ta', language_name: 'Tamil', native_name: 'தமிழ்', is_active: true },
  { language_tag: 'kn', language_name: 'Kannada', native_name: 'ಕನ್ನಡ', is_active: true },
  { language_tag: 'ml', language_name: 'Malayalam', native_name: 'മലയാളം', is_active: true },
];

const RTL_LANGUAGE_BASE_TAGS = new Set(['ar', 'ur', 'fa', 'he', 'ps', 'sd']);

const LOCALE_MAP = {
  en: 'en-US',
  te: 'te-IN',
  hi: 'hi-IN',
  ta: 'ta-IN',
  kn: 'kn-IN',
  ml: 'ml-IN',
  bn: 'bn-IN',
  mr: 'mr-IN',
  gu: 'gu-IN',
  ur: 'ur-PK',
  pa: 'pa-IN',
  or: 'or-IN',
  as: 'as-IN',
  ne: 'ne-NP',
  si: 'si-LK',
  es: 'es-ES',
  fr: 'fr-FR',
  ar: 'ar-AE',
  zh: 'zh-CN',
  pt: 'pt-BR',
  de: 'de-DE',
  ja: 'ja-JP',
  ko: 'ko-KR',
  ru: 'ru-RU',
  id: 'id-ID',
  ms: 'ms-MY',
  tl: 'tl-PH',
  vi: 'vi-VN',
  th: 'th-TH',
  tr: 'tr-TR',
  fa: 'fa-IR',
  sw: 'sw-KE',
  it: 'it-IT',
  nl: 'nl-NL',
  pl: 'pl-PL',
};

export function normalizeLanguageTag(tag) {
  if (!tag || typeof tag !== 'string') return DEFAULT_LANGUAGE_TAG;
  const trimmed = tag.trim().replace(/_/g, '-').toLowerCase();
  return trimmed || DEFAULT_LANGUAGE_TAG;
}

export function getBaseLanguageTag(tag) {
  const normalized = normalizeLanguageTag(tag);
  return normalized.split('-')[0] || DEFAULT_LANGUAGE_TAG;
}

export function isSupportedInterfaceLanguage(tag) {
  if (!tag || typeof tag !== 'string') return false;
  return SUPPORTED_INTERFACE_LANGUAGE_SET.has(getBaseLanguageTag(tag));
}

export function normalizeInterfaceLanguageTag(tag) {
  if (!tag || typeof tag !== 'string') return DEFAULT_LANGUAGE_TAG;
  const base = getBaseLanguageTag(tag);
  return SUPPORTED_INTERFACE_LANGUAGE_SET.has(base) ? base : DEFAULT_LANGUAGE_TAG;
}

export function filterSupportedInterfaceLanguages(rows = []) {
  const byTag = new Map();
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const base = getBaseLanguageTag(row?.language_tag);
      if (!SUPPORTED_INTERFACE_LANGUAGE_SET.has(base)) continue;
      if (!byTag.has(base)) {
        const fallback = CORE_LANGUAGES_FALLBACK.find((item) => item.language_tag === base);
        byTag.set(base, {
          ...(fallback || {}),
          ...row,
          language_tag: base,
          is_active: true,
        });
      }
    }
  }
  return SUPPORTED_INTERFACE_LANGUAGE_TAGS.map(
    (tag) => byTag.get(tag) || CORE_LANGUAGES_FALLBACK.find((item) => item.language_tag === tag)
  ).filter(Boolean);
}

export function getLanguageDirection(tag) {
  return RTL_LANGUAGE_BASE_TAGS.has(getBaseLanguageTag(tag)) ? 'rtl' : 'ltr';
}

export function getLocaleForLanguage(tag) {
  const normalized = normalizeLanguageTag(tag);
  const base = getBaseLanguageTag(normalized);
  if (LOCALE_MAP[normalized]) return LOCALE_MAP[normalized];
  if (normalized.includes('-')) {
    const [langPart, regionPart, ...rest] = normalized.split('-');
    if (regionPart && regionPart.length === 2 && rest.length === 0) {
      return `${langPart}-${regionPart.toUpperCase()}`;
    }
  }
  return LOCALE_MAP[base] || base || 'en-US';
}

export function getStoredLanguage() {
  if (typeof localStorage === 'undefined') return '';
  try {
    const raw = localStorage.getItem(STORAGE_LANGUAGE_KEY);
    return raw ? normalizeLanguageTag(raw) : '';
  } catch {
    return '';
  }
}

export function storeLanguage(tag) {
  if (typeof localStorage === 'undefined') return;
  try {
    if (tag) {
      localStorage.setItem(STORAGE_LANGUAGE_KEY, normalizeLanguageTag(tag));
    }
  } catch {
    // Ignore storage quota errors
  }
}
