import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityContext } from '../utils/accessibilityPreferences';
import {
  THEME_STORAGE_KEY,
  ThemeContext,
  applyThemeAttributes,
  getSystemPrefersDark,
  normalizeThemePreference,
  persistThemePreference,
  readStoredThemePreference,
  resolveEffectiveTheme,
} from '../utils/themePreferences';

/**
 * Global Light / Dark / System theme provider.
 * Applies attributes to `document.documentElement`, persists selection in
 * localStorage, syncs across tabs, and follows OS preference when set to `system`.
 */
export function ThemeProvider({ children }) {
  const accessibility = useContext(AccessibilityContext);
  const announce = accessibility?.announce;

  const [themePreference, setThemePreferenceState] = useState(() =>
    readStoredThemePreference()
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState(() =>
    getSystemPrefersDark()
  );

  const resolvedTheme = resolveEffectiveTheme(themePreference, systemPrefersDark);
  const isDark = resolvedTheme === 'dark';

  useEffect(() => {
    if (typeof document !== 'undefined') {
      applyThemeAttributes(
        document.documentElement,
        themePreference,
        systemPrefersDark,
        document
      );
    }
    persistThemePreference(themePreference);
  }, [themePreference, systemPrefersDark]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMediaChange = (event) => {
      setSystemPrefersDark(Boolean(event.matches));
    };

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleMediaChange);
      return () => mediaQuery.removeEventListener('change', handleMediaChange);
    }
    mediaQuery.addListener?.(handleMediaChange);
    return () => mediaQuery.removeListener?.(handleMediaChange);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return undefined;
    }
    const handleStorage = (event) => {
      if (event.key === THEME_STORAGE_KEY && event.newValue !== null) {
        setThemePreferenceState(normalizeThemePreference(event.newValue));
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const setThemePreference = useCallback(
    (nextPref, announcement) => {
      const normalized = normalizeThemePreference(nextPref);
      setThemePreferenceState(normalized);
      if (announcement) {
        announce?.(announcement);
      }
    },
    [announce]
  );

  const toggleTheme = useCallback(
    (announcement) => {
      const next = isDark ? 'light' : 'dark';
      setThemePreferenceState(next);
      if (announcement) {
        announce?.(announcement);
      }
    },
    [isDark, announce]
  );

  const value = useMemo(
    () => ({
      themePreference,
      resolvedTheme,
      isDark,
      systemPrefersDark,
      setThemePreference,
      toggleTheme,
    }),
    [themePreference, resolvedTheme, isDark, systemPrefersDark, setThemePreference, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
