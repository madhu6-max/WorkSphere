import { createContext } from 'react';

export const THEME_STORAGE_KEY = 'worksphere_theme_v1';
export const DEFAULT_THEME_PREFERENCE = 'system';
export const VALID_THEME_PREFERENCES = ['light', 'dark', 'system'];

const VALID_THEME_SET = new Set(VALID_THEME_PREFERENCES);

export function normalizeThemePreference(value) {
  if (typeof value !== 'string') return DEFAULT_THEME_PREFERENCE;
  const normalized = value.trim().toLowerCase();
  return VALID_THEME_SET.has(normalized) ? normalized : DEFAULT_THEME_PREFERENCE;
}

export function getSystemPrefersDark(win = typeof window !== 'undefined' ? window : undefined) {
  try {
    if (!win || typeof win.matchMedia !== 'function') return false;
    return Boolean(win.matchMedia('(prefers-color-scheme: dark)').matches);
  } catch {
    return false;
  }
}

export function resolveEffectiveTheme(preference, systemPrefersDark = false) {
  const normalized = normalizeThemePreference(preference);
  if (normalized === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return normalized;
}

export function readStoredThemePreference(
  storage = typeof window !== 'undefined' ? window.localStorage : undefined
) {
  try {
    if (!storage || typeof storage.getItem !== 'function') {
      return DEFAULT_THEME_PREFERENCE;
    }
    const raw = storage.getItem(THEME_STORAGE_KEY);
    return normalizeThemePreference(raw);
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
}

export function persistThemePreference(
  preference,
  storage = typeof window !== 'undefined' ? window.localStorage : undefined
) {
  const normalized = normalizeThemePreference(preference);
  try {
    if (storage && typeof storage.setItem === 'function') {
      storage.setItem(THEME_STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage quota or private browsing write errors
  }
  return normalized;
}

export function applyThemeAttributes(rootElement, preference, systemPrefersDark = false, doc = null) {
  const normalized = normalizeThemePreference(preference);
  const effective = resolveEffectiveTheme(normalized, systemPrefersDark);

  if (rootElement && typeof rootElement.setAttribute === 'function') {
    rootElement.setAttribute('data-theme-preference', normalized);
    rootElement.setAttribute('data-theme', effective);
    if (rootElement.classList && typeof rootElement.classList.toggle === 'function') {
      rootElement.classList.toggle('dark', effective === 'dark');
    }
    if (rootElement.style) {
      rootElement.style.colorScheme = effective;
    }
  }

  const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
  if (targetDoc && typeof targetDoc.querySelector === 'function') {
    const meta = targetDoc.querySelector('meta[name="theme-color"]');
    if (meta && typeof meta.setAttribute === 'function') {
      meta.setAttribute('content', effective === 'dark' ? '#0B1120' : '#F8FAFC');
    }
  }

  return effective;
}

export const ThemeContext = createContext(null);
