import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import {
  THEME_STORAGE_KEY,
  DEFAULT_THEME_PREFERENCE,
  VALID_THEME_PREFERENCES,
  normalizeThemePreference,
  getSystemPrefersDark,
  resolveEffectiveTheme,
  readStoredThemePreference,
  persistThemePreference,
  applyThemeAttributes,
} from '../../frontend/src/shared/utils/themePreferences.js';
import { applyAccessibilityAttributes } from '../../frontend/src/shared/utils/accessibilityPreferences.js';

import { en } from '../../frontend/src/i18n/locales/en.js';
import { te } from '../../frontend/src/i18n/locales/te.js';
import { hi } from '../../frontend/src/i18n/locales/hi.js';
import { ta } from '../../frontend/src/i18n/locales/ta.js';
import { kn } from '../../frontend/src/i18n/locales/kn.js';
import { ml } from '../../frontend/src/i18n/locales/ml.js';

const ROOT = path.resolve(import.meta.dirname, '../..');

function createMockRootAndDoc() {
  const attrs = new Map();
  const classes = new Set();
  let metaContent = '#F8FAFC';

  const root = {
    style: {},
    setAttribute(name, value) {
      attrs.set(name, String(value));
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    classList: {
      add(token) {
        classes.add(token);
      },
      remove(token) {
        classes.delete(token);
      },
      toggle(token, force) {
        if (typeof force === 'boolean') {
          if (force) classes.add(token);
          else classes.delete(token);
          return force;
        }
        if (classes.has(token)) {
          classes.delete(token);
          return false;
        }
        classes.add(token);
        return true;
      },
      contains(token) {
        return classes.has(token);
      },
    },
  };

  const meta = {
    setAttribute(name, value) {
      if (name === 'content') metaContent = String(value);
    },
    getAttribute(name) {
      return name === 'content' ? metaContent : null;
    },
  };

  const doc = {
    documentElement: root,
    querySelector(selector) {
      if (selector === 'meta[name="theme-color"]') return meta;
      return null;
    },
  };

  return { root, doc, attrs, classes, getMetaContent: () => metaContent };
}

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

test('themePreferences normalizes, resolves, persists, and restores preferences cleanly', () => {
  assert.equal(THEME_STORAGE_KEY, 'worksphere_theme_v1');
  assert.equal(DEFAULT_THEME_PREFERENCE, 'system');
  assert.deepEqual(VALID_THEME_PREFERENCES, ['light', 'dark', 'system']);

  assert.equal(normalizeThemePreference('DARK'), 'dark');
  assert.equal(normalizeThemePreference(' light '), 'light');
  assert.equal(normalizeThemePreference('invalid-value'), 'system');
  assert.equal(normalizeThemePreference(null), 'system');

  assert.equal(resolveEffectiveTheme('light', true), 'light');
  assert.equal(resolveEffectiveTheme('dark', false), 'dark');
  assert.equal(resolveEffectiveTheme('system', true), 'dark');
  assert.equal(resolveEffectiveTheme('system', false), 'light');

  assert.equal(
    getSystemPrefersDark({ matchMedia: (q) => ({ matches: q === '(prefers-color-scheme: dark)' }) }),
    true
  );
  assert.equal(getSystemPrefersDark({ matchMedia: () => ({ matches: false }) }), false);
  assert.equal(getSystemPrefersDark(null), false);

  const storage = createMemoryStorage();
  assert.equal(readStoredThemePreference(storage), 'system');

  persistThemePreference('dark', storage);
  assert.equal(storage.getItem(THEME_STORAGE_KEY), 'dark');
  assert.equal(readStoredThemePreference(storage), 'dark');

  persistThemePreference('garbage', storage);
  assert.equal(readStoredThemePreference(storage), 'system');
});

test('applyThemeAttributes updates DOM theme state and co-exists with accessibility attributes', () => {
  const { root, doc, classes, getMetaContent } = createMockRootAndDoc();

  applyAccessibilityAttributes(root, {
    textScale: 'large',
    highContrast: true,
    reducedMotion: 'reduce',
    enhancedFocus: true,
  });

  const effectiveDark = applyThemeAttributes(root, 'dark', false, doc);
  assert.equal(effectiveDark, 'dark');
  assert.equal(root.getAttribute('data-theme-preference'), 'dark');
  assert.equal(root.getAttribute('data-theme'), 'dark');
  assert.equal(classes.has('dark'), true);
  assert.equal(root.style.colorScheme, 'dark');
  assert.equal(getMetaContent(), '#0B1120');

  // Accessibility attributes must remain untouched
  assert.equal(root.getAttribute('data-ws-text-scale'), 'large');
  assert.equal(root.getAttribute('data-ws-contrast'), 'high');
  assert.equal(root.getAttribute('data-ws-motion'), 'reduce');
  assert.equal(root.getAttribute('data-ws-focus'), 'enhanced');

  const effectiveLight = applyThemeAttributes(root, 'system', false, doc);
  assert.equal(effectiveLight, 'light');
  assert.equal(root.getAttribute('data-theme-preference'), 'system');
  assert.equal(root.getAttribute('data-theme'), 'light');
  assert.equal(classes.has('dark'), false);
  assert.equal(root.style.colorScheme, 'light');
  assert.equal(getMetaContent(), '#F8FAFC');
});

test('index.html pre-render script restores saved theme before React mount without flashing', () => {
  const html = fs.readFileSync(path.join(ROOT, 'frontend/index.html'), 'utf8');
  assert.match(html, /<meta\s+name="color-scheme"\s+content="light dark"/i);
  assert.match(html, /<meta\s+name="theme-color"/i);

  const scriptMatch = html.match(/<script>\s*([\s\S]*?)<\/script>/i);
  assert.ok(scriptMatch, 'Expected inline theme boot script in index.html');
  const bootScript = scriptMatch[1];

  // Reload simulation with stored dark preference on light OS
  {
    const { root, doc, classes, getMetaContent } = createMockRootAndDoc();
    const localStorage = createMemoryStorage({ [THEME_STORAGE_KEY]: 'dark' });
    const sandbox = {
      document: doc,
      localStorage,
      window: {
        localStorage,
        matchMedia: () => ({ matches: false }),
      },
    };
    vm.runInNewContext(bootScript, sandbox);
    assert.equal(root.getAttribute('data-theme-preference'), 'dark');
    assert.equal(root.getAttribute('data-theme'), 'dark');
    assert.equal(classes.has('dark'), true);
    assert.equal(root.style.colorScheme, 'dark');
    assert.equal(getMetaContent(), '#0B1120');
  }

  // Reload simulation with no stored preference ("system") on dark OS
  {
    const { root, doc, classes, getMetaContent } = createMockRootAndDoc();
    const localStorage = createMemoryStorage();
    const sandbox = {
      document: doc,
      localStorage,
      window: {
        localStorage,
        matchMedia: (q) => ({ matches: q === '(prefers-color-scheme: dark)' }),
      },
    };
    vm.runInNewContext(bootScript, sandbox);
    assert.equal(root.getAttribute('data-theme-preference'), 'system');
    assert.equal(root.getAttribute('data-theme'), 'dark');
    assert.equal(classes.has('dark'), true);
    assert.equal(root.style.colorScheme, 'dark');
    assert.equal(getMetaContent(), '#0B1120');
  }
});

test('tokens.css and index.css define Light, Dark, and High-Contrast semantic rules', () => {
  const tokensCss = fs.readFileSync(path.join(ROOT, 'frontend/src/app/styles/tokens.css'), 'utf8');
  const indexCss = fs.readFileSync(path.join(ROOT, 'frontend/src/app/index.css'), 'utf8');

  assert.match(tokensCss, /html\[data-theme="light"\]/);
  assert.match(tokensCss, /html\[data-theme="dark"\]/);
  assert.match(tokensCss, /--ws-canvas:/);
  assert.match(tokensCss, /--ws-surface:/);
  assert.match(tokensCss, /--ws-text:/);

  assert.match(indexCss, /@custom-variant dark/);
  assert.match(indexCss, /html\[data-ws-contrast="high"\]:not\(\[data-theme="dark"\]\)/);
  assert.match(indexCss, /html\[data-ws-contrast="high"\]\[data-theme="dark"\]/);
  assert.match(indexCss, /data-ws-motion="reduce"/);
  assert.match(indexCss, /data-ws-focus="enhanced"/);
});

test('App.jsx mounts ThemeProvider alongside AccessibilityProvider and LanguageProvider', () => {
  const appSource = fs.readFileSync(path.join(ROOT, 'frontend/src/app/App.jsx'), 'utf8');
  assert.match(appSource, /ThemeProvider/);
  assert.match(appSource, /AccessibilityProvider/);
  assert.match(appSource, /LanguageProvider/);
});

test('all 6 locales provide non-empty theme.* translation keys', () => {
  const locales = { en, te, hi, ta, kn, ml };
  const requiredKeys = ['light', 'dark', 'system', 'modeGroupLabel', 'switchToLight', 'switchToDark'];

  for (const [code, locale] of Object.entries(locales)) {
    assert.ok(locale.theme, `Missing theme namespace in locale ${code}`);
    for (const key of requiredKeys) {
      assert.equal(
        typeof locale.theme[key],
        'string',
        `Expected string for ${code}.theme.${key}`
      );
      assert.ok(
        locale.theme[key].trim().length > 0,
        `Expected non-empty translation for ${code}.theme.${key}`
      );
    }
  }
});

test('AuthLayout keeps Sign-In (/login) visually and functionally unchanged across theme modes', () => {
  const authLayoutSource = fs.readFileSync(path.join(ROOT, 'frontend/src/shared/layouts/AuthLayout.jsx'), 'utf8');
  const loginPageSource = fs.readFileSync(path.join(ROOT, 'frontend/src/features/auth/pages/LoginPage.jsx'), 'utf8');
  const tokensCss = fs.readFileSync(path.join(ROOT, 'frontend/src/app/styles/tokens.css'), 'utf8');

  assert.match(authLayoutSource, /isSignInPage\s*=\s*pathname\s*===\s*'\/login'/);
  assert.match(authLayoutSource, /data-theme="light"/);
  assert.match(authLayoutSource, /bg-slate-50 text-slate-900/);
  assert.match(tokensCss, /\[data-theme="light"\]\s*\{/);

  const signInBranch = authLayoutSource.split('if (isSignInPage)')[1]?.split('return (')[1]?.split('footer>')[0] || '';
  assert.doesNotMatch(signInBranch, /ThemeToggle/);
  assert.doesNotMatch(loginPageSource, /ThemeToggle/);
  assert.doesNotMatch(loginPageSource, /useTheme/);
});
