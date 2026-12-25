import { getBaseLanguageTag, normalizeLanguageTag } from '../../shared/utils/languageUtils.js';
import { catalogueEn } from './en.js';
import { catalogueHi } from './hi.js';
import { catalogueKn } from './kn.js';
import { catalogueMl } from './ml.js';
import { catalogueTa } from './ta.js';
import { catalogueTe } from './te.js';

export const CATALOGUE_TRANSLATIONS = {
  en: catalogueEn,
  te: catalogueTe,
  hi: catalogueHi,
  ta: catalogueTa,
  kn: catalogueKn,
  ml: catalogueMl,
};

export const CATALOGUE_LANGUAGE_TAGS = Object.keys(CATALOGUE_TRANSLATIONS);

export function getCatalogueDictionary(languageTag) {
  const normalized = normalizeLanguageTag(languageTag || 'en');
  if (CATALOGUE_TRANSLATIONS[normalized]) {
    return CATALOGUE_TRANSLATIONS[normalized];
  }
  const base = getBaseLanguageTag(normalized);
  if (CATALOGUE_TRANSLATIONS[base]) {
    return CATALOGUE_TRANSLATIONS[base];
  }
  return CATALOGUE_TRANSLATIONS.en;
}
