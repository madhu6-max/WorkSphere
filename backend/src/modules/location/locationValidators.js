/**
 * Server-side location, ISO country, ISO currency, postal code, IANA timezone,
 * coordinate, and structured-address privacy validators.
 */

const POSTAL_CODE_RULES = {
  IN: /^\d{6}$/,
  US: /^\d{5}(-\d{4})?$/,
  CA: /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d$/i,
  GB: /^[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}$/i,
  AU: /^\d{4}$/,
  DE: /^\d{5}$/,
  FR: /^\d{5}$/,
  NL: /^\d{4}\s?[A-Z]{2}$/i,
  JP: /^\d{3}-?\d{4}$/,
  SG: /^\d{6}$/,
  BR: /^\d{5}-?\d{3}$/,
  ES: /^\d{5}$/,
  IT: /^\d{5}$/,
  CH: /^\d{4}$/,
  NZ: /^\d{4}$/,
  ZA: /^\d{4}$/,
  PK: /^\d{5}$/,
  BD: /^\d{4}$/,
  LK: /^\d{5}$/,
  NP: /^\d{5}$/,
  MY: /^\d{5}$/,
  PH: /^\d{4}$/,
  SA: /^\d{5}(-\d{4})?$/,
  IE: /^[A-Z\d]{3}\s?[A-Z\d]{4}$/i,
  OM: /^\d{3}$/,
};

const OPTIONAL_NO_NUMERIC_POSTAL_COUNTRIES = new Set(['AE', 'HK', 'QA']);
const GENERIC_POSTAL_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s-]{0,14}[A-Za-z0-9]$/;

function normalizeCountryCode(value) {
  if (!value || typeof value !== 'string') return '';
  const upper = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(upper) ? upper : '';
}

function normalizeCurrencyCode(value) {
  if (!value || typeof value !== 'string') return '';
  const upper = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(upper) ? upper : '';
}

function isValidIanaTimeZone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 80) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

function validatePostalCode(postalCode, countryCode) {
  const trimmed = typeof postalCode === 'string' ? postalCode.trim() : '';
  if (!trimmed) {
    return { valid: true, value: null, verified: false };
  }
  const cc = normalizeCountryCode(countryCode);
  const regex = cc ? POSTAL_CODE_RULES[cc] : null;
  if (regex) {
    return {
      valid: regex.test(trimmed),
      value: trimmed,
      verified: false,
      message: regex.test(trimmed)
        ? ''
        : `Postal code format does not match expected pattern for ${cc}.`,
    };
  }

  if (OPTIONAL_NO_NUMERIC_POSTAL_COUNTRIES.has(cc)) {
    const ok = trimmed.length <= 16 && /^[A-Za-z0-9\s-]+$/.test(trimmed);
    return {
      valid: ok,
      value: trimmed,
      verified: false,
      message: ok ? '' : 'Postal or area code must be up to 16 alphanumeric characters.',
    };
  }

  const ok = GENERIC_POSTAL_REGEX.test(trimmed) || /^[A-Za-z0-9]{1,2}$/.test(trimmed);
  return {
    valid: ok,
    value: trimmed,
    verified: false,
    message: ok
      ? ''
      : 'Postal code may contain letters, numbers, spaces, or hyphens (max 16 chars).',
  };
}

function validateCoordinates(latitude, longitude) {
  const hasLat = latitude !== '' && latitude !== null && latitude !== undefined;
  const hasLng = longitude !== '' && longitude !== null && longitude !== undefined;
  if (!hasLat && !hasLng) {
    return { valid: true, hasCoordinates: false, latitude: null, longitude: null };
  }
  if (hasLat !== hasLng) {
    return {
      valid: false,
      hasCoordinates: false,
      message: 'Both latitude and longitude must be provided together.',
    };
  }
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return {
      valid: false,
      hasCoordinates: false,
      message: 'Coordinates out of range (-90..90, -180..180).',
    };
  }
  return {
    valid: true,
    hasCoordinates: true,
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lng.toFixed(6)),
  };
}

/**
 * Strips private residential street address fields (`address_line_1`, `address_line_2`)
 * from public job location payloads and validates area-level columns cleanly.
 */
function sanitizePublicJobLocationPayload(input = {}) {
  const cc = input.country_code ? normalizeCountryCode(input.country_code) : '';
  const cur = input.currency_code ? normalizeCurrencyCode(input.currency_code) : '';
  const postal = validatePostalCode(input.postal_code, cc);
  const coords = validateCoordinates(input.latitude, input.longitude);

  const cleanText = (val, max = 120) => {
    if (typeof val !== 'string') return null;
    const t = val.replace(/[\r\n\t]+/g, ' ').trim();
    return t ? t.slice(0, max) : null;
  };

  return {
    country_code: cc || null,
    currency_code: cur || null,
    state_region: cleanText(input.state_region, 120),
    city: cleanText(input.city, 120),
    locality: cleanText(input.locality, 120),
    postal_code: postal.value,
    latitude: coords.hasCoordinates ? coords.latitude : null,
    longitude: coords.hasCoordinates ? coords.longitude : null,
    postalValid: postal.valid,
    coordsValid: coords.valid,
    privacyStrippedPrivateLines: Boolean(input.address_line_1 || input.address_line_2),
  };
}

module.exports = {
  normalizeCountryCode,
  normalizeCurrencyCode,
  isValidIanaTimeZone,
  validatePostalCode,
  validateCoordinates,
  sanitizePublicJobLocationPayload,
};
