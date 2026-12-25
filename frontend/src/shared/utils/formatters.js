import { translate } from '../../i18n/localeLoader.js';
import {
  SUPPORTED_CURRENCIES,
  formatCurrency,
  normalizeIsoCurrencyCode,
} from './currencyUtils.js';
import { getLocaleForLanguage } from './languageUtils.js';
import { formatDateTimeInZone as formatZonedDateTime } from './locationUtils.js';
import {
  localizeCountryName,
  localizeLanguageOptionLabel,
} from './referenceLocalization.js';

export { SUPPORTED_CURRENCIES, formatCurrency };

const PAYMENT_FREQUENCY_LABELS = {
  HOURLY: 'hour',
  DAILY: 'day',
  WEEKLY: 'week',
  MONTHLY: 'month',
  YEARLY: 'year',
  PER_TASK: 'task',
};

const ENUM_LABELS = {
  FULL_TIME: 'Full-Time',
  PART_TIME: 'Part-Time',
  TEMPORARY: 'Temporary',
  SEASONAL: 'Seasonal',
  DAILY_WAGE: 'Daily Wage',
  CONTRACT: 'Contract',
  FREELANCE: 'Freelance',
  INTERNSHIP: 'Internship',
  RECURRING: 'Recurring',
  ONSITE: 'On-site',
  REMOTE: 'Remote',
  HYBRID: 'Hybrid',
  NOT_REQUIRED: 'Resume not required',
  OPTIONAL: 'Resume optional',
  MANDATORY: 'Resume required',
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  PAUSED: 'Paused',
  FILLED: 'Filled',
  CLOSED: 'Closed',
  EXPIRED: 'Expired',
};

function resolveLocale(explicitLocale) {
  if (explicitLocale) return explicitLocale;
  if (typeof document !== 'undefined' && document.documentElement?.lang) {
    return getLocaleForLanguage(document.documentElement.lang);
  }
  return undefined;
}

/**
 * Formats database enum strings into human-readable localized labels using
 * the active UI language (`enums.*` keys) or an explicit `t` function.
 */
export function formatEnumLabel(value, tOrLang) {
  if (!value) return '';
  const fallback = ENUM_LABELS[value] || value.replace(/_/g, ' ');
  if (typeof tOrLang === 'function') {
    return tOrLang(`enums.${value}`, fallback);
  }
  const activeLang =
    typeof tOrLang === 'string' && tOrLang
      ? tOrLang
      : typeof document !== 'undefined' && document.documentElement?.lang
      ? document.documentElement.lang
      : 'en';
  return translate(activeLang, `enums.${value}`, fallback);
}

/**
 * Locale-aware number formatter without cross-currency conversion.
 */
export function formatNumber(value, locale, options = {}) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  try {
    return new Intl.NumberFormat(resolveLocale(locale), options).format(num);
  } catch {
    return num.toLocaleString(undefined, options);
  }
}

function formatAmount(amount, currencyCode, currencySymbol, locale) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '';

  const isoCode = normalizeIsoCurrencyCode(currencyCode);
  if (isoCode) {
    return formatCurrency(num, isoCode, locale);
  }

  const formattedNumber = formatNumber(num, locale, {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });

  if (currencySymbol) {
    return `${currencySymbol}${formattedNumber}`;
  }
  return formattedNumber;
}

/**
 * Formats salary min/max with Intl.NumberFormat ISO currency formatting,
 * currency code designation, and payment frequency.
 * Never converts or forces INR formatting across distinct currencies.
 */
export function formatSalaryRange({
  salaryMin,
  salaryMax,
  currencyCode,
  currencySymbol,
  paymentFrequency,
  locale,
  t,
}) {
  const activeLang =
    typeof document !== 'undefined' && document.documentElement?.lang
      ? document.documentElement.lang
      : 'en';
  const tr =
    typeof t === 'function'
      ? t
      : (key, fallback, params) => translate(activeLang, key, fallback, params);
  const hasMin = salaryMin !== null && salaryMin !== undefined && salaryMin !== '';
  const hasMax = salaryMax !== null && salaryMax !== undefined && salaryMax !== '';

  if (!hasMin && !hasMax) {
    return tr('common.compensationNotSpecified', 'Compensation not specified');
  }

  const isoCode = normalizeIsoCurrencyCode(currencyCode);
  let rangeText = '';
  if (hasMin && hasMax) {
    const minText = formatAmount(salaryMin, isoCode, currencySymbol, locale);
    const maxText = formatAmount(salaryMax, isoCode, currencySymbol, locale);
    rangeText =
      Number(salaryMin) === Number(salaryMax) ? minText : `${minText} – ${maxText}`;
  } else if (hasMin) {
    rangeText = tr('common.fromAmount', 'From {amount}', {
      amount: formatAmount(salaryMin, isoCode, currencySymbol, locale),
    });
  } else {
    rangeText = tr('common.upToAmount', 'Up to {amount}', {
      amount: formatAmount(salaryMax, isoCode, currencySymbol, locale),
    });
  }

  const codeSuffix = isoCode ? ` (${isoCode})` : '';
  const freqFallback = PAYMENT_FREQUENCY_LABELS[paymentFrequency];
  const freqUnit = paymentFrequency && freqFallback
    ? tr(`enums.${paymentFrequency}`, freqFallback)
    : '';
  const freqSuffix = freqUnit ? ` / ${freqUnit}` : '';

  return `${rangeText}${codeSuffix}${freqSuffix}`;
}

/**
 * Joins available location fields into a clean display string with localized country names.
 */
export function formatJobLocation({ locality, city, stateRegion, countryCode }, language) {
  const activeLang =
    typeof language === 'string' && language
      ? language
      : typeof document !== 'undefined' && document.documentElement?.lang
      ? document.documentElement.lang
      : 'en';
  const localizedCountry = countryCode
    ? localizeCountryName(countryCode, activeLang)
    : '';
  const parts = [locality, city, stateRegion, localizedCountry].filter(
    (part) => typeof part === 'string' && part.trim().length > 0
  );
  return parts.length > 0
    ? parts.join(', ')
    : translate(activeLang, 'common.locationNotSpecified', 'Location not specified');
}

/**
 * Formats an ISO timestamp or date string into a locale-aware readable date.
 */
export function formatDate(value, locale) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const targetLocale = resolveLocale(locale);
  try {
    return new Intl.DateTimeFormat(targetLocale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date);
  } catch {
    return date.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }
}

/**
 * Formats an ISO timestamp into a locale-aware date + time string.
 */
export function formatDateTime(value, locale) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const targetLocale = resolveLocale(locale);
  try {
    return new Intl.DateTimeFormat(targetLocale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

/**
 * Formats an ISO timestamp in an explicit IANA time zone (falling back safely when invalid).
 */
export function formatDateTimeInZone(value, locale, timeZone) {
  return formatZonedDateTime(value, resolveLocale(locale), timeZone);
}

/**
 * Formats a language option label cleanly.
 */
export function formatLanguageLabel(languageOrTag, catalogue = [], activeLanguage) {
  return localizeLanguageOptionLabel(languageOrTag, activeLanguage, catalogue);
}

/**
 * Formats a UUID into a short readable uppercase prefix.
 */
export function formatShortId(uuid, fallback = 'Unknown') {
  if (!uuid || typeof uuid !== 'string') return fallback;
  return uuid.slice(0, 8).toUpperCase();
}

/**
 * Indexes currency rows from `public.currencies` by currency_code.
 */
export function buildCurrencyMap(currencies = []) {
  const map = {};
  (currencies || []).forEach((c) => {
    if (c?.currency_code) {
      map[c.currency_code] = c;
    }
  });
  return map;
}

/**
 * Computes bounded pagination metadata and the current page slice.
 */
export function paginateItems(items = [], page = 1, pageSize = 10) {
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * safeSize;
  return {
    safePage,
    totalPages,
    pagedItems: items.slice(start, start + safeSize),
  };
}
