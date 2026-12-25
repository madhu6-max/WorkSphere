/**
 * Geoapify OpenStreetMap-based tile, address autocomplete, and reverse geocoding helpers.
 * Uses only the restricted browser key from VITE_GEOAPIFY_API_KEY — never hardcodes keys.
 */

const GEOAPIFY_BASE = 'https://api.geoapify.com/v1/geocode';
const SUPPORTED_MAP_LANGS = new Set(['en', 'hi', 'te', 'ta', 'kn', 'ml']);

export function getGeoapifyApiKey() {
  try {
    const raw = import.meta.env.VITE_GEOAPIFY_API_KEY;
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed || /^YOUR_/i.test(trimmed)) return '';
    return trimmed;
  } catch {
    return '';
  }
}

export function isGeoapifyConfigured() {
  return Boolean(getGeoapifyApiKey());
}

export function getGeoapifyTileUrl(theme = 'light') {
  const key = getGeoapifyApiKey();
  if (!key) return '';
  const style = theme === 'dark' ? 'dark-matter-purple-roads' : 'osm-bright';
  return `https://maps.geoapify.com/v1/tile/${style}/{z}/{x}/{y}.png?apiKey=${encodeURIComponent(key)}`;
}

export function getGeoapifyAttribution() {
  return 'Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a> | &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';
}

function normalizeMapLang(lang) {
  const base = String(lang || 'en').toLowerCase().split('-')[0];
  return SUPPORTED_MAP_LANGS.has(base) ? base : 'en';
}

function mapGeoapifyFeature(feature) {
  const p = feature?.properties || {};
  const lat = Number(p.lat);
  const lng = Number(p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    id: p.place_id || `${lat},${lng}`,
    formatted:
      p.formatted ||
      [p.address_line1, p.city || p.town || p.village, p.state, p.postcode, p.country]
        .filter(Boolean)
        .join(', '),
    addressLine1: p.address_line1 || '',
    locality: p.suburb || p.neighbourhood || p.district || p.county || '',
    city: p.city || p.town || p.village || p.municipality || '',
    stateRegion: p.state || p.region || '',
    postalCode: p.postcode || '',
    countryCode: typeof p.country_code === 'string' ? p.country_code.toUpperCase() : '',
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lng.toFixed(6)),
  };
}

/**
 * Queries Geoapify Address Autocomplete API with AbortController support.
 */
export async function searchGeoapifyPlaces(query, { language = 'en', signal, limit = 6 } = {}) {
  const key = getGeoapifyApiKey();
  if (!key) {
    throw new Error('Map search API key is not configured (VITE_GEOAPIFY_API_KEY).');
  }
  const q = String(query || '').trim();
  if (q.length < 2) return [];

  const params = new URLSearchParams({
    text: q,
    limit: String(limit),
    lang: normalizeMapLang(language),
    apiKey: key,
  });

  const res = await fetch(`${GEOAPIFY_BASE}/autocomplete?${params.toString()}`, { signal });
  if (res.status === 401 || res.status === 403) {
    throw new Error('Geoapify API key was rejected or restricted.');
  }
  if (res.status === 429) {
    throw new Error('Location search quota temporarily reached. Please try again shortly.');
  }
  if (!res.ok) {
    throw new Error('Unable to search locations right now.');
  }

  const data = await res.json();
  return (data?.features || []).map(mapGeoapifyFeature).filter(Boolean);
}

/**
 * Reverse-geocodes coordinates into a readable area/locality address.
 */
export async function reverseGeocodeGeoapify(latitude, longitude, { language = 'en', signal } = {}) {
  const key = getGeoapifyApiKey();
  if (!key) return null;

  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }

  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lng),
    lang: normalizeMapLang(language),
    apiKey: key,
  });

  const res = await fetch(`${GEOAPIFY_BASE}/reverse?${params.toString()}`, { signal });
  if (!res.ok) return null;
  const data = await res.json();
  const first = data?.features?.[0];
  return first ? mapGeoapifyFeature(first) : null;
}
