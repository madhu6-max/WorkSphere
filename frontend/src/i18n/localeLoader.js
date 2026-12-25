import {
  getBaseLanguageTag,
  normalizeLanguageTag,
} from '../shared/utils/languageUtils.js';
import { en } from './locales/en.js';

/**
 * On-demand runtime loader for WORKSPHERE's six interface languages.
 * English (`en`) is bundled eagerly so startup renders immediately with zero
 * flash; `hi`, `te`, `ta`, `kn`, and `ml` are fetched as separate async chunks
 * only when selected and cached permanently in memory.
 */
const LOADERS = {
  hi: () => import('./locales/hi.js').then((m) => m.hi || m.default),
  te: () => import('./locales/te.js').then((m) => m.te || m.default),
  ta: () => import('./locales/ta.js').then((m) => m.ta || m.default),
  kn: () => import('./locales/kn.js').then((m) => m.kn || m.default),
  ml: () => import('./locales/ml.js').then((m) => m.ml || m.default),
};

const CACHE = { en };
const IN_FLIGHT = new Map();

export const UI_TRANSLATED_LANGUAGE_TAGS = ['en', 'te', 'hi', 'ta', 'kn', 'ml'];

function resolveTag(languageTag) {
  const normalized = normalizeLanguageTag(languageTag);
  if (CACHE[normalized] || LOADERS[normalized]) return normalized;
  const base = getBaseLanguageTag(normalized);
  if (CACHE[base] || LOADERS[base]) return base;
  return 'en';
}

export function isLocaleLoaded(languageTag) {
  const tag = resolveTag(languageTag);
  return Boolean(CACHE[tag]);
}

export function loadLocale(languageTag) {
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

export function loadAllLocales() {
  return Promise.all(Object.keys(LOADERS).map((tag) => loadLocale(tag)));
}

function lookupNestedKey(dict, keyPath) {
  if (!dict || !keyPath || typeof keyPath !== 'string') return undefined;
  const parts = keyPath.split('.');
  let curr = dict;
  for (const part of parts) {
    if (
      curr &&
      typeof curr === 'object' &&
      Object.prototype.hasOwnProperty.call(curr, part)
    ) {
      curr = curr[part];
    } else {
      return undefined;
    }
  }
  return typeof curr === 'string' ? curr : undefined;
}

function interpolateParams(template, params) {
  if (!params || typeof template !== 'string') return template;
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  );
}

export function hasTranslation(languageTag, keyPath) {
  const normalized = normalizeLanguageTag(languageTag);
  const base = getBaseLanguageTag(normalized);
  return (
    typeof lookupNestedKey(CACHE[normalized], keyPath) === 'string' ||
    typeof lookupNestedKey(CACHE[base], keyPath) === 'string'
  );
}

export function translate(languageTag, keyPath, fallback = '', params = null) {
  const normalized = normalizeLanguageTag(languageTag);
  const base = getBaseLanguageTag(normalized);

  const candidate =
    lookupNestedKey(CACHE[normalized], keyPath) ??
    lookupNestedKey(CACHE[base], keyPath) ??
    lookupNestedKey(CACHE.en, keyPath);

  if (typeof candidate === 'string') {
    return interpolateParams(candidate, params);
  }
  return interpolateParams(fallback || keyPath, params);
}
