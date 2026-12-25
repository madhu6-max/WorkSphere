import { createContext } from 'react';

export const ACCESSIBILITY_STORAGE_KEY = 'ws_accessibility_preferences';

export const DEFAULT_ACCESSIBILITY_PREFS = {
  textScale: 'standard', // 'standard' | 'large' | 'xl'
  highContrast: false,
  reducedMotion: 'system', // 'system' | 'reduce' | 'allow'
  enhancedFocus: false,
};

const VALID_TEXT_SCALES = new Set(['standard', 'large', 'xl']);
const VALID_MOTION_MODES = new Set(['system', 'reduce', 'allow']);

export function normalizeAccessibilityPrefs(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ACCESSIBILITY_PREFS };
  }
  return {
    textScale: VALID_TEXT_SCALES.has(raw.textScale)
      ? raw.textScale
      : DEFAULT_ACCESSIBILITY_PREFS.textScale,
    highContrast: Boolean(raw.highContrast),
    reducedMotion: VALID_MOTION_MODES.has(raw.reducedMotion)
      ? raw.reducedMotion
      : DEFAULT_ACCESSIBILITY_PREFS.reducedMotion,
    enhancedFocus: Boolean(raw.enhancedFocus),
  };
}

export function readStoredAccessibilityPrefs() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_ACCESSIBILITY_PREFS };
    }
    const raw = window.localStorage.getItem(ACCESSIBILITY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ACCESSIBILITY_PREFS };
    return normalizeAccessibilityPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_ACCESSIBILITY_PREFS };
  }
}

export function applyAccessibilityAttributes(root, prefs) {
  if (!root || typeof root.setAttribute !== 'function') return;
  const normalized = normalizeAccessibilityPrefs(prefs);
  root.setAttribute('data-ws-text-scale', normalized.textScale);
  root.setAttribute('data-ws-contrast', normalized.highContrast ? 'high' : 'standard');
  root.setAttribute('data-ws-motion', normalized.reducedMotion);
  root.setAttribute('data-ws-focus', normalized.enhancedFocus ? 'enhanced' : 'standard');
}

export const AccessibilityContext = createContext(null);
