import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../features/auth/hooks/useAuth';
import { loadLocale, translate } from '../../i18n/localeLoader';
import { loadCatalogue } from '../../i18n/catalogueLoader';
import {
  CORE_LANGUAGES_FALLBACK,
  DEFAULT_LANGUAGE_TAG,
  fetchActiveLanguages,
  filterSupportedInterfaceLanguages,
  getLanguageDirection,
  getLocaleForLanguage,
  getStoredLanguage,
  isSupportedInterfaceLanguage,
  normalizeInterfaceLanguageTag,
  savePreferredLanguage,
  storeLanguage,
} from '../../features/profile-settings/services/languageService';
import { LanguageContext } from './languageContextInstance';

/**
 * Provides active interface language, database language list from `public.languages`,
 * RTL/LTR text direction metadata, and `profiles.preferred_language` persistence.
 * Syncs `document.documentElement.lang` & `dir` cleanly across route changes, reloads,
 * and guest -> authenticated login transitions.
 */
export function LanguageProvider({ children }) {
  const { user, profile, refreshAccountData } = useAuth();
  const userId = user?.id ?? null;

  const [overrideState, setOverrideState] = useState({
    userId: null,
    tag: '',
    explicitGuestChoice: false,
  });
  const [languages, setLanguages] = useState(CORE_LANGUAGES_FALLBACK);
  const [loadedUserId, setLoadedUserId] = useState(null);
  const [isSavingLanguage, setIsSavingLanguage] = useState(false);
  const [localeTick, setLocaleTick] = useState(0);
  const syncedPreAuthUserRef = useRef(null);
  const latestRequestedLangRef = useRef('');

  const rawProfileLang = profile?.preferred_language || '';
  const profileLang =
    rawProfileLang && isSupportedInterfaceLanguage(rawProfileLang)
      ? normalizeInterfaceLanguageTag(rawProfileLang)
      : '';
  const storedRawLang = getStoredLanguage();
  const storedLang =
    storedRawLang && isSupportedInterfaceLanguage(storedRawLang)
      ? normalizeInterfaceLanguageTag(storedRawLang)
      : '';

  // Keep visitor's explicit pre-login choice if they picked a language before signing in
  const activeOverride =
    overrideState.tag &&
    (overrideState.userId === userId ||
      (overrideState.explicitGuestChoice && overrideState.userId === null))
      ? normalizeInterfaceLanguageTag(overrideState.tag)
      : '';

  const language = normalizeInterfaceLanguageTag(
    activeOverride || profileLang || storedLang || DEFAULT_LANGUAGE_TAG
  );

  const direction = useMemo(() => getLanguageDirection(language), [language]);
  const locale = useMemo(() => getLocaleForLanguage(language), [language]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
      document.documentElement.dir = direction;
    }
    storeLanguage(language);
  }, [language, direction]);

  // Lazy-load non-English UI dictionary & reference catalogue on demand and cache permanently
  useEffect(() => {
    if (!language || language === 'en') return undefined;
    let active = true;
    const targetLang = language;
    latestRequestedLangRef.current = targetLang;
    Promise.all([loadLocale(targetLang), loadCatalogue(targetLang)]).then(() => {
      if (active && latestRequestedLangRef.current === targetLang) {
        setLocaleTick((v) => v + 1);
      }
    });
    return () => {
      active = false;
    };
  }, [language]);

  // If visitor picked a language before signing in, persist it to their DB profile on login
  useEffect(() => {
    if (!userId || !overrideState.explicitGuestChoice || !overrideState.tag) {
      return undefined;
    }
    if (syncedPreAuthUserRef.current === userId) return undefined;
    syncedPreAuthUserRef.current = userId;

    const chosenTag = overrideState.tag;
    savePreferredLanguage(userId, chosenTag)
      .then(() => refreshAccountData())
      .catch(() => {
        // Non-blocking: local selection stays active
      });
    return undefined;
  }, [userId, overrideState.explicitGuestChoice, overrideState.tag, refreshAccountData]);

  // Load `public.languages` when authenticated (RLS requires `authenticated`)
  useEffect(() => {
    if (!userId) return undefined;
    let active = true;

    fetchActiveLanguages()
      .then((rows) => {
        if (!active) return;
        setLanguages(rows);
        setLoadedUserId(userId);
      })
      .catch(() => {
        if (!active) return;
        setLanguages(CORE_LANGUAGES_FALLBACK);
        setLoadedUserId(userId);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const setLanguagePreference = useCallback(
    async (nextTag) => {
      const normalized = normalizeInterfaceLanguageTag(nextTag);
      setOverrideState({
        userId,
        tag: normalized,
        explicitGuestChoice: !userId,
      });
      storeLanguage(normalized);
      if (typeof document !== 'undefined') {
        document.documentElement.lang = normalized;
        document.documentElement.dir = getLanguageDirection(normalized);
      }

      setIsSavingLanguage(true);
      try {
        if (normalized !== 'en') {
          await Promise.all([loadLocale(normalized), loadCatalogue(normalized)]);
          setLocaleTick((v) => v + 1);
        }
        await savePreferredLanguage(userId, normalized);
        if (userId) {
          await refreshAccountData();
        }
        return normalized;
      } finally {
        setIsSavingLanguage(false);
      }
    },
    [userId, refreshAccountData]
  );

  const t = useCallback(
    (keyPath, fallback = '', params = null) =>
      translate(language, keyPath, fallback, params),
    [language, localeTick]
  );

  const activeLanguages = useMemo(
    () =>
      userId
        ? filterSupportedInterfaceLanguages(languages)
        : CORE_LANGUAGES_FALLBACK,
    [userId, languages]
  );

  const value = useMemo(
    () => ({
      language,
      direction,
      locale,
      languages: activeLanguages,
      isLoadingLanguages: Boolean(userId && loadedUserId !== userId),
      isSavingLanguage,
      setLanguagePreference,
      t,
    }),
    [
      language,
      direction,
      locale,
      activeLanguages,
      userId,
      loadedUserId,
      isSavingLanguage,
      setLanguagePreference,
      t,
    ]
  );

  return (
    <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
  );
}
