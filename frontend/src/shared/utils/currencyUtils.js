/**
 * Global ISO 4217 Currency Utilities for WORKSPHERE.
 *
 * Uses standard JavaScript Intl.NumberFormat with the explicit selected currencyCode.
 * Never converts monetary amounts across currencies and never overrides an explicit
 * currency with INR/country/browser locale assumptions.
 */

export const SUPPORTED_CURRENCIES = [
  { currency_code: 'USD', currency_name: 'US Dollar', symbol: '$', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'INR', currency_name: 'Indian Rupee', symbol: '₹', default_locale: 'en-IN', currency_type: 'CURRENCY' },
  { currency_code: 'EUR', currency_name: 'Euro', symbol: '€', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'GBP', currency_name: 'British Pound', symbol: '£', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'JPY', currency_name: 'Japanese Yen', symbol: '¥', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'AED', currency_name: 'UAE Dirham', symbol: 'AED', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'SGD', currency_name: 'Singapore Dollar', symbol: 'S$', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'CAD', currency_name: 'Canadian Dollar', symbol: 'CA$', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'AUD', currency_name: 'Australian Dollar', symbol: 'A$', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'CHF', currency_name: 'Swiss Franc', symbol: 'CHF', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'CNY', currency_name: 'Chinese Yuan', symbol: 'CN¥', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'HKD', currency_name: 'Hong Kong Dollar', symbol: 'HK$', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'KRW', currency_name: 'South Korean Won', symbol: '₩', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'SAR', currency_name: 'Saudi Riyal', symbol: 'SAR', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'QAR', currency_name: 'Qatari Riyal', symbol: 'QAR', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'KWD', currency_name: 'Kuwaiti Dinar', symbol: 'KWD', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'OMR', currency_name: 'Omani Rial', symbol: 'OMR', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'MYR', currency_name: 'Malaysian Ringgit', symbol: 'MYR', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'THB', currency_name: 'Thai Baht', symbol: '฿', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'IDR', currency_name: 'Indonesian Rupiah', symbol: 'IDR', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'PHP', currency_name: 'Philippine Peso', symbol: '₱', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'VND', currency_name: 'Vietnamese Dong', symbol: '₫', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'BDT', currency_name: 'Bangladeshi Taka', symbol: 'BDT', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'LKR', currency_name: 'Sri Lankan Rupee', symbol: 'LKR', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'NPR', currency_name: 'Nepalese Rupee', symbol: 'NPR', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'PKR', currency_name: 'Pakistani Rupee', symbol: 'PKR', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'ZAR', currency_name: 'South African Rand', symbol: 'ZAR', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'NGN', currency_name: 'Nigerian Naira', symbol: '₦', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'KES', currency_name: 'Kenyan Shilling', symbol: 'KES', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'BRL', currency_name: 'Brazilian Real', symbol: 'R$', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'MXN', currency_name: 'Mexican Peso', symbol: 'MX$', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'NZD', currency_name: 'New Zealand Dollar', symbol: 'NZ$', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'SEK', currency_name: 'Swedish Krona', symbol: 'SEK', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'NOK', currency_name: 'Norwegian Krone', symbol: 'NOK', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'DKK', currency_name: 'Danish Krone', symbol: 'DKK', default_locale: 'en-US', currency_type: 'CURRENCY' },
  { currency_code: 'PLN', currency_name: 'Polish Zloty', symbol: 'PLN', default_locale: 'en-US', currency_type: 'CURRENCY' },
];

const SUPPORTED_CODE_MAP = new Map(
  SUPPORTED_CURRENCIES.map((c) => [c.currency_code, c])
);

/**
 * Safely extracts a scalar string value from either a DOM/SearchableSelect synthetic
 * event (`{ target: { value } }`) or a direct string value. Never returns an object.
 */
export function extractSelectValue(eventOrValue, fallback = '') {
  if (typeof eventOrValue === 'string') return eventOrValue;
  if (typeof eventOrValue === 'number' && Number.isFinite(eventOrValue)) {
    return String(eventOrValue);
  }
  if (eventOrValue && typeof eventOrValue === 'object' && 'target' in eventOrValue) {
    const inner = eventOrValue.target?.value;
    if (typeof inner === 'string') return inner;
    if (typeof inner === 'number' && Number.isFinite(inner)) return String(inner);
  }
  return fallback;
}

/**
 * Returns a clean ISO 4217 uppercase 3-letter currency code or empty string.
 */
export function normalizeIsoCurrencyCode(code) {
  const raw = extractSelectValue(code, '');
  if (!raw) return '';
  const cleaned = raw.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(cleaned) ? cleaned : '';
}

/**
 * Selects a sensible default Intl locale aligned with the currency's own convention
 * unless the caller passes an explicit locale. Prevents forcing Indian locale
 * grouping/symbols onto USD, EUR, GBP, JPY, etc.
 */
export function getDefaultLocaleForCurrency(currencyCode) {
  const code = normalizeIsoCurrencyCode(currencyCode);
  return SUPPORTED_CODE_MAP.get(code)?.default_locale || 'en-US';
}

/**
 * Formats a numeric monetary amount using Intl.NumberFormat with the selected ISO 4217
 * currency code. Never performs conversion or alters minor unit precision beyond
 * standard ISO currency rules (e.g. JPY -> ¥20,000, USD -> $20,000.00).
 *
 * @param {number|string} amount
 * @param {string} [currencyCode='USD']
 * @param {string} [locale]
 * @returns {string}
 */
export function formatCurrency(amount, currencyCode = 'USD', locale = undefined) {
  if (amount === null || amount === undefined || amount === '') return '';
  const num = Number(amount);
  if (!Number.isFinite(num)) return '';

  const isoCode = normalizeIsoCurrencyCode(currencyCode);
  if (!isoCode) {
    return new Intl.NumberFormat(locale || 'en-US').format(num);
  }

  const targetLocale = locale || getDefaultLocaleForCurrency(isoCode);
  try {
    return new Intl.NumberFormat(targetLocale, {
      style: 'currency',
      currency: isoCode,
    }).format(num);
  } catch {
    return `${isoCode} ${new Intl.NumberFormat('en-US').format(num)}`;
  }
}

/**
 * Merges database `public.currencies` records with global ISO 4217 SUPPORTED_CURRENCIES
 * so broad international selection works both online and in prototype mode.
 */
export function mergeCurrencyCatalogues(dbCurrencies = []) {
  const byCode = new Map();
  SUPPORTED_CURRENCIES.forEach((c) => byCode.set(c.currency_code, { ...c }));
  (dbCurrencies || []).forEach((row) => {
    const code = normalizeIsoCurrencyCode(row?.currency_code);
    if (!code) return;
    const prev = byCode.get(code) || {};
    byCode.set(code, {
      ...prev,
      ...row,
      currency_code: code,
    });
  });
  return Array.from(byCode.values()).sort((a, b) =>
    a.currency_code.localeCompare(b.currency_code)
  );
}
