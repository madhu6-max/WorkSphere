import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ACCESSIBILITY_STORAGE_KEY,
  AccessibilityContext,
  DEFAULT_ACCESSIBILITY_PREFS,
  applyAccessibilityAttributes,
  normalizeAccessibilityPrefs,
  readStoredAccessibilityPrefs,
} from '../utils/accessibilityPreferences';

/**
 * Provides user-controlled local accessibility preferences (text scale, high contrast,
 * reduced motion, enhanced keyboard focus) plus polite screen-reader announcements.
 */
export function AccessibilityProvider({ children }) {
  const [preferences, setPreferencesState] = useState(() => readStoredAccessibilityPrefs());
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    if (typeof document !== 'undefined') {
      applyAccessibilityAttributes(document.documentElement, preferences);
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(preferences));
      }
    } catch {
      // Ignore storage quota / privacy mode write errors
    }
  }, [preferences]);

  const announce = useCallback((message) => {
    if (!message) return;
    setAnnouncement('');
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => setAnnouncement(String(message)));
    } else {
      setAnnouncement(String(message));
    }
  }, []);

  const updatePreferences = useCallback((partialOrUpdater, liveMessage) => {
    setPreferencesState((prev) => {
      const patch = typeof partialOrUpdater === 'function' ? partialOrUpdater(prev) : partialOrUpdater;
      return normalizeAccessibilityPrefs({ ...prev, ...(patch || {}) });
    });
    if (liveMessage) {
      announce(liveMessage);
    }
  }, [announce]);

  const setTextScale = useCallback((textScale, liveMessage) => {
    updatePreferences({ textScale }, liveMessage);
  }, [updatePreferences]);

  const setHighContrast = useCallback((highContrast, liveMessage) => {
    updatePreferences({ highContrast: Boolean(highContrast) }, liveMessage);
  }, [updatePreferences]);

  const setReducedMotion = useCallback((reducedMotion, liveMessage) => {
    updatePreferences({ reducedMotion }, liveMessage);
  }, [updatePreferences]);

  const setEnhancedFocus = useCallback((enhancedFocus, liveMessage) => {
    updatePreferences({ enhancedFocus: Boolean(enhancedFocus) }, liveMessage);
  }, [updatePreferences]);

  const resetPreferences = useCallback((liveMessage) => {
    setPreferencesState({ ...DEFAULT_ACCESSIBILITY_PREFS });
    if (liveMessage) {
      announce(liveMessage);
    }
  }, [announce]);

  const hasCustomPreferences = useMemo(() => {
    return (
      preferences.textScale !== DEFAULT_ACCESSIBILITY_PREFS.textScale ||
      preferences.highContrast !== DEFAULT_ACCESSIBILITY_PREFS.highContrast ||
      preferences.reducedMotion !== DEFAULT_ACCESSIBILITY_PREFS.reducedMotion ||
      preferences.enhancedFocus !== DEFAULT_ACCESSIBILITY_PREFS.enhancedFocus
    );
  }, [preferences]);

  const value = useMemo(
    () => ({
      preferences,
      hasCustomPreferences,
      setTextScale,
      setHighContrast,
      setReducedMotion,
      setEnhancedFocus,
      updatePreferences,
      resetPreferences,
      announce,
    }),
    [
      preferences,
      hasCustomPreferences,
      setTextScale,
      setHighContrast,
      setReducedMotion,
      setEnhancedFocus,
      updatePreferences,
      resetPreferences,
      announce,
    ]
  );

  return (
    <AccessibilityContext.Provider value={value}>
      {children}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
    </AccessibilityContext.Provider>
  );
}
