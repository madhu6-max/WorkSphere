import {
  getCatalogueDictionary,
  getEnglishCatalogue,
  getLoadedCatalogues,
} from '../../i18n/catalogueLoader.js';
import {
  INTEREST_KEY_BY_UNIQUE_RECORD,
  JOB_CATEGORY_KEY_BY_UNIQUE_RECORD,
  SKILL_KEY_BY_UNIQUE_RECORD,
  resolveInterestGroupKey,
  resolveInterestKey,
  resolveJobCategoryKey,
  resolveSkillGroupKey,
  resolveSkillKey,
} from '../../i18n/catalogues/catalogueKeys.js';
import { getLocaleForLanguage } from './languageUtils.js';

const displayNamesCache = new Map();

function getCachedDisplayNames(locale, type) {
  if (typeof Intl === 'undefined' || typeof Intl.DisplayNames !== 'function') {
    return null;
  }
  const cacheKey = `${locale}::${type}`;
  if (displayNamesCache.has(cacheKey)) {
    return displayNamesCache.get(cacheKey);
  }
  try {
    const instance = new Intl.DisplayNames([locale], { type });
    displayNamesCache.set(cacheKey, instance);
    return instance;
  } catch {
    displayNamesCache.set(cacheKey, null);
    return null;
  }
}

function getActiveLanguageTag(explicitLang) {
  if (explicitLang && typeof explicitLang === 'string') return explicitLang;
  if (typeof document !== 'undefined' && document.documentElement?.lang) {
    return document.documentElement.lang;
  }
  return 'en';
}

/**
 * Localizes a `public.job_categories` record using its stable canonical key
 * without altering the database UUID (`id`) or original record.
 */
export function localizeJobCategory(categoryRow, language) {
  if (!categoryRow) {
    return { id: null, key: '', name: '', description: '', originalName: '' };
  }
  const rawName = typeof categoryRow === 'string' ? categoryRow : categoryRow.name || '';
  const rawDesc = typeof categoryRow === 'object' ? categoryRow.description || '' : '';
  const key = resolveJobCategoryKey(categoryRow);
  const dict = getCatalogueDictionary(getActiveLanguageTag(language));
  const enDict = getEnglishCatalogue();

  const localizedEntry = key ? dict.jobCategories?.[key] || enDict.jobCategories?.[key] : null;

  return {
    id: typeof categoryRow === 'object' ? categoryRow.id : null,
    key,
    name: localizedEntry?.name || rawName,
    description: localizedEntry?.description || rawDesc,
    originalName: rawName,
    originalDescription: rawDesc,
  };
}

/**
 * Localizes a `public.skills` record (and its skill group label) cleanly.
 */
export function localizeSkill(skillRow, language) {
  if (!skillRow) {
    return {
      id: null,
      key: '',
      groupKey: '',
      name: '',
      categoryLabel: '',
      originalName: '',
      originalCategory: '',
    };
  }
  const rawName = typeof skillRow === 'string' ? skillRow : skillRow.name || '';
  const rawGroup = typeof skillRow === 'object' ? skillRow.category || '' : '';
  const key = resolveSkillKey(skillRow);
  const groupKey = resolveSkillGroupKey(rawGroup);
  const dict = getCatalogueDictionary(getActiveLanguageTag(language));
  const enDict = getEnglishCatalogue();

  const localizedName =
    (key && (dict.skills?.[key] || enDict.skills?.[key])) || rawName;
  const localizedGroup =
    (groupKey && (dict.skillGroups?.[groupKey] || enDict.skillGroups?.[groupKey])) ||
    rawGroup;

  return {
    id: typeof skillRow === 'object' ? skillRow.id : null,
    key,
    groupKey,
    name: localizedName,
    categoryLabel: localizedGroup,
    originalName: rawName,
    originalCategory: rawGroup,
  };
}

/**
 * Localizes a `public.interests` record (and its interest group label) cleanly.
 */
export function localizeInterest(interestRow, language) {
  if (!interestRow) {
    return {
      id: null,
      key: '',
      groupKey: '',
      name: '',
      categoryLabel: '',
      originalName: '',
      originalCategory: '',
    };
  }
  const rawName = typeof interestRow === 'string' ? interestRow : interestRow.name || '';
  const rawGroup = typeof interestRow === 'object' ? interestRow.category || '' : '';
  const key = resolveInterestKey(interestRow);
  const groupKey = resolveInterestGroupKey(rawGroup);
  const dict = getCatalogueDictionary(getActiveLanguageTag(language));
  const enDict = getEnglishCatalogue();

  const localizedName =
    (key && (dict.interests?.[key] || enDict.interests?.[key])) || rawName;
  const localizedGroup =
    (groupKey &&
      (dict.interestGroups?.[groupKey] || enDict.interestGroups?.[groupKey])) ||
    rawGroup;

  return {
    id: typeof interestRow === 'object' ? interestRow.id : null,
    key,
    groupKey,
    name: localizedName,
    categoryLabel: localizedGroup,
    originalName: rawName,
    originalCategory: rawGroup,
  };
}

/**
 * Maps `public.job_categories` rows for SearchableMultiSelect / selects
 * while keeping original DB UUIDs (`id`).
 */
export function mapLocalizedJobCategories(categories = [], language) {
  return (categories || []).map((row) => {
    const loc = localizeJobCategory(row, language);
    return {
      ...row,
      localizedName: loc.name,
      localizedDescription: loc.description,
      originalName: row.name,
      canonicalKey: loc.key,
    };
  });
}

/**
 * Maps `public.skills` rows for SearchableMultiSelect while preserving DB `id`
 * and keeping stable `category` group identifiers across language switches.
 */
export function mapLocalizedSkills(skills = [], language) {
  return (skills || []).map((row) => {
    const loc = localizeSkill(row, language);
    return {
      ...row,
      name: loc.name,
      originalName: row.name,
      category: loc.groupKey || row.category || '',
      categoryLabel: loc.categoryLabel,
      originalCategory: row.category || '',
      canonicalKey: loc.key,
    };
  });
}

/**
 * Maps `public.interests` rows for SearchableMultiSelect while preserving DB `id`.
 */
export function mapLocalizedInterests(interests = [], language) {
  return (interests || []).map((row) => {
    const loc = localizeInterest(row, language);
    return {
      ...row,
      name: loc.name,
      originalName: row.name,
      category: loc.groupKey || row.category || '',
      categoryLabel: loc.categoryLabel,
      originalCategory: row.category || '',
      canonicalKey: loc.key,
    };
  });
}

/**
 * Maps `public.job_categories` rows for SearchableMultiSelect (`OnboardingPage` / `ProfilePage`).
 */
export function mapLocalizedCategoryPickerItems(categories = [], language) {
  return (categories || []).map((row) => {
    const loc = localizeJobCategory(row, language);
    return {
      ...row,
      name: loc.name,
      description: loc.description,
      originalName: row.name,
      canonicalKey: loc.key,
    };
  });
}

/**
 * Localizes ISO 3166-1 alpha-2 country names (`public.countries.country_code`)
 * via built-in `Intl.DisplayNames`, falling back cleanly to DB `country_name`.
 */
export function localizeCountryName(countryCodeOrRow, language, explicitFallback) {
  const code =
    typeof countryCodeOrRow === 'object'
      ? countryCodeOrRow?.country_code
      : countryCodeOrRow;
  const fallback =
    explicitFallback ??
    (typeof countryCodeOrRow === 'object' ? countryCodeOrRow?.country_name : '') ??
    code ??
    '';
  if (!code || typeof code !== 'string') return fallback;

  const upperCode = code.trim().toUpperCase();
  const locale = getLocaleForLanguage(getActiveLanguageTag(language));
  const regionNames = getCachedDisplayNames(locale, 'region');
  if (!regionNames) return fallback;

  try {
    const resolved = regionNames.of(upperCode);
    if (resolved && resolved !== upperCode) return resolved;
  } catch {
    // Non-ISO/custom code fallback
  }
  return fallback;
}

/**
 * Localizes ISO 4217 currency names (`public.currencies.currency_code`)
 * via built-in `Intl.DisplayNames`, falling back cleanly to DB `currency_name`.
 */
export function localizeCurrencyName(currencyCodeOrRow, language, explicitFallback) {
  const code =
    typeof currencyCodeOrRow === 'object'
      ? currencyCodeOrRow?.currency_code
      : currencyCodeOrRow;
  const fallback =
    explicitFallback ??
    (typeof currencyCodeOrRow === 'object' ? currencyCodeOrRow?.currency_name : '') ??
    code ??
    '';
  if (!code || typeof code !== 'string') return fallback;

  const upperCode = code.trim().toUpperCase();
  const locale = getLocaleForLanguage(getActiveLanguageTag(language));
  const currencyNames = getCachedDisplayNames(locale, 'currency');
  if (!currencyNames) return fallback;

  try {
    const resolved = currencyNames.of(upperCode);
    if (resolved && resolved !== upperCode) return resolved;
  } catch {
    // Cryptocurrency or non-ISO currency code fallback
  }
  return fallback;
}

/**
 * Localizes a `public.languages` option label in the active UI language
 * while keeping the native script label recognizable.
 */
export function localizeLanguageOptionLabel(languageOrTag, activeLanguage, catalogue = []) {
  if (!languageOrTag) return '';
  const tag =
    typeof languageOrTag === 'object'
      ? languageOrTag.language_tag
      : String(languageOrTag).trim();
  const matchedObj =
    typeof languageOrTag === 'object'
      ? languageOrTag
      : catalogue.find((item) => item.language_tag?.toLowerCase() === tag.toLowerCase());

  const nativeName = matchedObj?.native_name || '';
  const dbEnglishName = matchedObj?.language_name || '';

  const locale = getLocaleForLanguage(getActiveLanguageTag(activeLanguage));
  const langNames = getCachedDisplayNames(locale, 'language');
  let localizedName = dbEnglishName;
  if (langNames && tag) {
    try {
      const resolved = langNames.of(tag);
      if (resolved && resolved.toLowerCase() !== tag.toLowerCase()) {
        localizedName = resolved;
      }
    } catch {
      // fallback to DB language_name
    }
  }

  if (nativeName && localizedName && nativeName !== localizedName) {
    return `${localizedName} (${nativeName})`;
  }
  return nativeName || localizedName || tag.toUpperCase();
}

function buildReverseCanonicalNameMap(uniqueRecordToSlugMap) {
  const map = new Map();
  for (const [canonicalName, slug] of Object.entries(uniqueRecordToSlugMap)) {
    map.set(slug, canonicalName);
  }
  return map;
}

const SKILL_NAME_BY_SLUG = buildReverseCanonicalNameMap(SKILL_KEY_BY_UNIQUE_RECORD);
const CATEGORY_NAME_BY_SLUG = buildReverseCanonicalNameMap(JOB_CATEGORY_KEY_BY_UNIQUE_RECORD);
const INTEREST_NAME_BY_SLUG = buildReverseCanonicalNameMap(INTEREST_KEY_BY_UNIQUE_RECORD);

/**
 * Searches all six localized catalogue dictionaries (`en`, `te`, `hi`, `ta`, `kn`, `ml`)
 * for matching skill labels and returns canonical English `public.skills.name` values
 * without creating duplicate skill rows.
 */
export function findCanonicalSkillNamesForQuery(query) {
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (!q) return [];

  const canonicalNames = new Set();
  for (const dict of Object.values(getLoadedCatalogues())) {
    const skillsMap = dict?.skills || {};
    for (const [slug, label] of Object.entries(skillsMap)) {
      if (typeof label === 'string' && label.toLowerCase().includes(q)) {
        const canonical = SKILL_NAME_BY_SLUG.get(slug);
        if (canonical) canonicalNames.add(canonical);
      }
    }
  }
  return Array.from(canonicalNames);
}

/**
 * Searches all six localized job-category dictionaries and returns canonical
 * English `public.job_categories.name` values.
 */
export function findCanonicalCategoryNamesForQuery(query) {
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (!q) return [];

  const canonicalNames = new Set();
  for (const dict of Object.values(getLoadedCatalogues())) {
    const catMap = dict?.jobCategories || {};
    for (const [slug, entry] of Object.entries(catMap)) {
      const nameStr = typeof entry === 'string' ? entry : entry?.name || '';
      if (nameStr.toLowerCase().includes(q)) {
        const canonical = CATEGORY_NAME_BY_SLUG.get(slug);
        if (canonical) canonicalNames.add(canonical);
      }
    }
  }
  return Array.from(canonicalNames);
}

/**
 * Searches all six localized interest dictionaries and returns canonical
 * English `public.interests.name` values.
 */
export function findCanonicalInterestNamesForQuery(query) {
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (!q) return [];

  const canonicalNames = new Set();
  for (const dict of Object.values(getLoadedCatalogues())) {
    const intMap = dict?.interests || {};
    for (const [slug, label] of Object.entries(intMap)) {
      if (typeof label === 'string' && label.toLowerCase().includes(q)) {
        const canonical = INTEREST_NAME_BY_SLUG.get(slug);
        if (canonical) canonicalNames.add(canonical);
      }
    }
  }
  return Array.from(canonicalNames);
}
