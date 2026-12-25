/**
 * WORKSPHERE Global Location System Utilities
 * - ISO 3166-1 alpha-2 country helpers
 * - ISO 4217 currency & country-default helpers
 * - IANA time-zone validation, local-in-zone -> UTC ISO conversion & display formatting
 * - Country-aware postal code format validation (explicitly not verification)
 * - Optional coordinate validation & Haversine distance (never fabricated)
 */

const COMMON_FALLBACK_TIMEZONES = [
  'UTC',
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Manila',
  'Asia/Riyadh',
  'Asia/Dhaka',
  'Asia/Colombo',
  'Asia/Kathmandu',
  'Asia/Karachi',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Amsterdam',
  'Europe/Madrid',
  'Europe/Rome',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Pacific/Auckland',
  'Africa/Johannesburg',
  'Africa/Nairobi',
  'Africa/Lagos',
];

/**
 * Known country-specific postal code patterns.
 * Countries marked `optional: true` or unlisted do not require a postal code
 * and tolerate valid international alphanumeric postal formats.
 */
export const POSTAL_CODE_RULES = {
  IN: { regex: /^\d{6}$/, hint: '6 digits (e.g. 500081)', optional: false },
  US: { regex: /^\d{5}(-\d{4})?$/, hint: '5 digits or ZIP+4 (e.g. 10001)', optional: false },
  CA: {
    regex: /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d$/i,
    hint: 'A1A 1A1',
    optional: false,
  },
  GB: {
    regex: /^[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}$/i,
    hint: 'e.g. SW1A 1AA',
    optional: false,
  },
  AU: { regex: /^\d{4}$/, hint: '4 digits (e.g. 2000)', optional: false },
  DE: { regex: /^\d{5}$/, hint: '5 digits (e.g. 10115)', optional: false },
  FR: { regex: /^\d{5}$/, hint: '5 digits (e.g. 75001)', optional: false },
  NL: { regex: /^\d{4}\s?[A-Z]{2}$/i, hint: '4 digits + 2 letters (e.g. 1012 AB)', optional: false },
  JP: { regex: /^\d{3}-?\d{4}$/, hint: '7 digits (e.g. 100-0001)', optional: false },
  SG: { regex: /^\d{6}$/, hint: '6 digits (e.g. 018989)', optional: false },
  BR: { regex: /^\d{5}-?\d{3}$/, hint: '8 digits (e.g. 01001-000)', optional: false },
  ES: { regex: /^\d{5}$/, hint: '5 digits (e.g. 28001)', optional: false },
  IT: { regex: /^\d{5}$/, hint: '5 digits (e.g. 00184)', optional: false },
  CH: { regex: /^\d{4}$/, hint: '4 digits (e.g. 8001)', optional: false },
  NZ: { regex: /^\d{4}$/, hint: '4 digits (e.g. 6011)', optional: false },
  ZA: { regex: /^\d{4}$/, hint: '4 digits (e.g. 2000)', optional: false },
  PK: { regex: /^\d{5}$/, hint: '5 digits (e.g. 44000)', optional: false },
  BD: { regex: /^\d{4}$/, hint: '4 digits (e.g. 1000)', optional: false },
  LK: { regex: /^\d{5}$/, hint: '5 digits (e.g. 00100)', optional: false },
  NP: { regex: /^\d{5}$/, hint: '5 digits (e.g. 44600)', optional: false },
  MY: { regex: /^\d{5}$/, hint: '5 digits (e.g. 50000)', optional: false },
  PH: { regex: /^\d{4}$/, hint: '4 digits (e.g. 1000)', optional: false },
  SA: { regex: /^\d{5}(-\d{4})?$/, hint: '5 digits (e.g. 11564)', optional: false },
  IE: { regex: /^[A-Z\d]{3}\s?[A-Z\d]{4}$/i, hint: 'Eircode (optional, e.g. D02 X285)', optional: true },
  AE: { regex: null, hint: 'Postal codes are not routinely used in UAE', optional: true },
  HK: { regex: null, hint: 'Postal codes are not used in Hong Kong', optional: true },
  QA: { regex: null, hint: 'Postal codes are optional in Qatar', optional: true },
  OM: { regex: /^\d{3}$/, hint: '3 digits (optional, e.g. 100)', optional: true },
};

const GENERIC_POSTAL_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s-]{0,14}[A-Za-z0-9]$/;

export function normalizeCountryCode(value) {
  if (!value || typeof value !== 'string') return '';
  const cleaned = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(cleaned) ? cleaned : '';
}

export function normalizeCurrencyCode(value) {
  if (!value || typeof value !== 'string') return '';
  const cleaned = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(cleaned) ? cleaned : '';
}

export function getCountryDefaultCurrency(countryCode, countriesCatalogue = []) {
  const code = normalizeCountryCode(countryCode);
  if (!code || !Array.isArray(countriesCatalogue)) return '';
  const row = countriesCatalogue.find(
    (c) => normalizeCountryCode(c?.country_code) === code
  );
  return normalizeCurrencyCode(row?.default_currency);
}

/**
 * Validates a country-specific postal code format when provided.
 * Empty values are always accepted (many roles/countries omit postal codes).
 * Explicitly distinguishes format validation from independent address verification.
 */
export function validatePostalCodeForCountry(postalCode, countryCode) {
  const trimmed = typeof postalCode === 'string' ? postalCode.trim() : '';
  const cc = normalizeCountryCode(countryCode);
  const rule = cc ? POSTAL_CODE_RULES[cc] : null;

  if (!trimmed) {
    return {
      valid: true,
      isOptional: true,
      formatHint: rule?.hint || '',
      message: '',
      verified: false,
    };
  }

  if (rule) {
    if (rule.regex === null) {
      // Country generally omits postal codes; accept plausible non-empty user input gently
      const plausible = trimmed.length <= 16 && /^[A-Za-z0-9\s-]+$/.test(trimmed);
      return {
        valid: plausible,
        isOptional: true,
        formatHint: rule.hint,
        message: plausible
          ? ''
          : `Postal/area identifier looks malformed (${rule.hint}).`,
        verified: false,
      };
    }

    const ok = rule.regex.test(trimmed);
    return {
      valid: ok,
      isOptional: Boolean(rule.optional),
      formatHint: rule.hint,
      message: ok
        ? ''
        : `Invalid postal code format for ${cc}. Expected: ${rule.hint}.`,
      verified: false,
    };
  }

  const ok = GENERIC_POSTAL_REGEX.test(trimmed) || /^[A-Za-z0-9]{1,2}$/.test(trimmed);
  return {
    valid: ok,
    isOptional: true,
    formatHint: '',
    message: ok
      ? ''
      : 'Postal code may contain letters, digits, spaces, or hyphens (up to 16 characters).',
    verified: false,
  };
}

/**
 * Checks whether a string is a valid IANA time zone identifier.
 */
export function isValidIanaTimeZone(timeZone) {
  if (!timeZone || typeof timeZone !== 'string') return false;
  const trimmed = timeZone.trim();
  if (!trimmed) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function getBrowserTimeZone() {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidIanaTimeZone(resolved) ? resolved : 'UTC';
  } catch {
    return 'UTC';
  }
}

export function getSupportedTimeZones() {
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.supportedValuesOf === 'function') {
      const list = Intl.supportedValuesOf('timeZone');
      if (Array.isArray(list) && list.length > 0) {
        return list.includes('UTC') ? list : ['UTC', ...list];
      }
    }
  } catch {
    // Fallback list
  }
  return COMMON_FALLBACK_TIMEZONES;
}

/**
 * Converts a wall-clock `YYYY-MM-DDTHH:mm` string interpreted IN `ianaTimeZone`
 * into an accurate UTC ISO string using `Intl.DateTimeFormat` parts (avoiding
 * silent browser-local or UTC misinterpretation).
 */
export function localDateTimeInZoneToIso(localDateTimeStr, ianaTimeZone) {
  if (!localDateTimeStr || typeof localDateTimeStr !== 'string') return '';
  const trimmed = localDateTimeStr.trim();
  const match = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/
  );

  // If already an explicit ISO timestamp with Z or offset, normalize directly
  if (!match) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
  }

  const tz = isValidIanaTimeZone(ianaTimeZone) ? ianaTimeZone.trim() : getBrowserTimeZone();

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] || '0');

  const targetUtcAsIfNaive = Date.UTC(year, month - 1, day, hour, minute, second);

  const getOffsetMs = (utcMs) => {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = {};
    for (const p of dtf.formatToParts(new Date(utcMs))) {
      if (p.type !== 'literal') {
        parts[p.type] = Number(p.value);
      }
    }
    const hVal = parts.hour === 24 ? 0 : parts.hour;
    const zonedWallAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      hVal,
      parts.minute,
      parts.second
    );
    return zonedWallAsUtc - utcMs;
  };

  const firstGuess = targetUtcAsIfNaive - getOffsetMs(targetUtcAsIfNaive);
  const refined = targetUtcAsIfNaive - getOffsetMs(firstGuess);
  return new Date(refined).toISOString();
}

/**
 * Formats an ISO timestamp in a specific IANA time zone (with short zone label),
 * safely falling back when the zone string is missing or unrecognized.
 */
export function formatDateTimeInZone(isoValue, locale = 'en-US', timeZone = '') {
  if (!isoValue) return '';
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) return '';

  const safeTz = isValidIanaTimeZone(timeZone) ? timeZone.trim() : undefined;
  try {
    return new Intl.DateTimeFormat(locale || 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      ...(safeTz ? { timeZone: safeTz, timeZoneName: 'short' } : {}),
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

/**
 * Validates optional latitude / longitude pairs cleanly.
 */
export function validateCoordinates(latitude, longitude) {
  const hasLat = latitude !== '' && latitude !== null && latitude !== undefined;
  const hasLng = longitude !== '' && longitude !== null && longitude !== undefined;

  if (!hasLat && !hasLng) {
    return { valid: true, hasCoordinates: false, latitude: null, longitude: null, message: '' };
  }
  if (hasLat !== hasLng) {
    return {
      valid: false,
      hasCoordinates: false,
      latitude: null,
      longitude: null,
      message: 'Provide both latitude and longitude together, or leave both blank.',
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
      latitude: null,
      longitude: null,
      message: 'Latitude must be between -90 and 90, and longitude between -180 and 180.',
    };
  }

  return {
    valid: true,
    hasCoordinates: true,
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lng.toFixed(6)),
    message: '',
  };
}

/**
 * Computes exact Haversine distance in kilometers strictly when both coordinate
 * pairs are valid. Returns null if any coordinate is missing or invalid.
 */
export function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const c1 = validateCoordinates(lat1, lng1);
  const c2 = validateCoordinates(lat2, lng2);
  if (!c1.hasCoordinates || !c2.hasCoordinates) return null;

  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(c2.latitude - c1.latitude);
  const dLng = toRad(c2.longitude - c1.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(c1.latitude)) *
      Math.cos(toRad(c2.latitude)) *
      Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * Maps a structured address object safely onto `public.jobs` public columns
 * while stripping private residential street lines (`address_line_1`, `address_line_2`)
 * so home addresses are never published on job listings.
 */
export function mapStructuredAddressToJobColumns({
  country_code,
  state_region,
  district,
  city,
  locality,
  postal_code,
  latitude,
  longitude,
}) {
  const coordCheck = validateCoordinates(latitude, longitude);
  const cleanStateRegion = [district?.trim(), state_region?.trim()]
    .filter(Boolean)
    .filter((v, idx, arr) => arr.indexOf(v) === idx)
    .join(', ');

  return {
    country_code: normalizeCountryCode(country_code) || null,
    state_region: cleanStateRegion || null,
    city: city?.trim() || null,
    locality: locality?.trim() || null,
    postal_code: postal_code?.trim() || null,
    latitude: coordCheck.hasCoordinates ? coordCheck.latitude : null,
    longitude: coordCheck.hasCoordinates ? coordCheck.longitude : null,
  };
}
