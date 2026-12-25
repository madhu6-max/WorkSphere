import {
  getBaseLanguageTag,
  normalizeLanguageTag,
} from '../shared/utils/languageUtils.js';
import { en } from './locales/en.js';
import { hi } from './locales/hi.js';
import { kn } from './locales/kn.js';
import { ml } from './locales/ml.js';
import { ta } from './locales/ta.js';
import { te } from './locales/te.js';

/**
 * Interface translations for WORKSPHERE supporting all six active platform languages
 * (`en`, `te`, `hi`, `ta`, `kn`, `ml`) with automatic fallback to English (`en`).
 */
export const TRANSLATIONS = {
  en,
  te,
  hi,
  ta,
  kn,
  ml,
};

export const UI_TRANSLATED_LANGUAGE_TAGS = Object.keys(TRANSLATIONS);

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

/**
 * Returns true if `languageTag` defines a string directly for `keyPath`
 * (before falling back to `'en'`).
 */
export function hasTranslation(languageTag, keyPath) {
  const normalized = normalizeLanguageTag(languageTag);
  const base = getBaseLanguageTag(normalized);
  return (
    typeof lookupNestedKey(TRANSLATIONS[normalized], keyPath) === 'string' ||
    typeof lookupNestedKey(TRANSLATIONS[base], keyPath) === 'string'
  );
}

/**
 * Translates `keyPath` for `languageTag`, falling back through base tag -> `'en'` -> `fallback`.
 */
export function translate(languageTag, keyPath, fallback = '', params = null) {
  const normalized = normalizeLanguageTag(languageTag);
  const base = getBaseLanguageTag(normalized);

  const candidate =
    lookupNestedKey(TRANSLATIONS[normalized], keyPath) ??
    lookupNestedKey(TRANSLATIONS[base], keyPath) ??
    lookupNestedKey(TRANSLATIONS.en, keyPath);

  if (typeof candidate === 'string') {
    return interpolateParams(candidate, params);
  }
  return interpolateParams(fallback || keyPath, params);
}
