import { getBaseLanguageTag, normalizeLanguageTag } from '../shared/utils/languageUtils.js';
import { catalogueEn } from './catalogues/en.js';

/**
 * On-demand runtime loader for localized job/skill/country reference catalogues.
 * Keeps `catalogueEn` synchronous at startup and lazy-loads Indic catalogues as
 * separate chunks with permanent in-memory caching.
 */
const LOADERS = {
  hi: () => import('./catalogues/hi.js').then((m) => m.catalogueHi || m.default),
  te: () => import('./catalogues/te.js').then((m) => m.catalogueTe || m.default),
  ta: () => import('./catalogues/ta.js').then((m) => m.catalogueTa || m.default),
  kn: () => import('./catalogues/kn.js').then((m) => m.catalogueKn || m.default),
  ml: () => import('./catalogues/ml.js').then((m) => m.catalogueMl || m.default),
};

const CACHE = { en: catalogueEn };
const IN_FLIGHT = new Map();

export const CATALOGUE_LANGUAGE_TAGS = ['en', 'te', 'hi', 'ta', 'kn', 'ml'];

function resolveTag(languageTag) {
  const normalized = normalizeLanguageTag(languageTag || 'en');
  if (CACHE[normalized] || LOADERS[normalized]) return normalized;
  const base = getBaseLanguageTag(normalized);
  if (CACHE[base] || LOADERS[base]) return base;
  return 'en';
}

export function getEnglishCatalogue() {
  return CACHE.en;
}

export function getLoadedCatalogues() {
  return CACHE;
}

export function getCatalogueDictionary(languageTag) {
  const normalized = normalizeLanguageTag(languageTag || 'en');
  if (CACHE[normalized]) return CACHE[normalized];
  const base = getBaseLanguageTag(normalized);
  if (CACHE[base]) return CACHE[base];
  return CACHE.en;
}

export function loadCatalogue(languageTag) {
  const tag = resolveTag(languageTag);
  if (CACHE[tag]) return Promise.resolve(CACHE[tag]);
  const loader = LOADERS[tag];
  if (!loader) return Promise.resolve(CACHE.en);
  if (IN_FLIGHT.has(tag)) return IN_FLIGHT.get(tag);

  const promise = loader()
    .then((dict) => {
      if (dict && typeof dict === 'object') {
        CACHE[tag] = dict;
      }
      IN_FLIGHT.delete(tag);
      return CACHE[tag] || CACHE.en;
    })
    .catch(() => {
      IN_FLIGHT.delete(tag);
      return CACHE.en;
    });

  IN_FLIGHT.set(tag, promise);
  return promise;
}

export function loadAllCatalogues() {
  return Promise.all(Object.keys(LOADERS).map((tag) => loadCatalogue(tag)));
}
