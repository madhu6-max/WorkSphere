import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  SUPPORTED_CURRENCIES,
  extractSelectValue,
  formatCurrency,
  mergeCurrencyCatalogues,
  normalizeIsoCurrencyCode,
} from '../../frontend/src/shared/utils/currencyUtils.js';
import { formatSalaryRange } from '../../frontend/src/shared/utils/formatters.js';
import {
  getPrototypeOnboardingDraft,
  getPrototypeUserAccount,
  savePrototypeOnboarding,
  savePrototypeOnboardingDraft,
  savePrototypeWorkerProfile,
} from '../../frontend/src/features/profile-settings/services/prototypeStore.js';

const ROOT = process.cwd();

function installMockLocalStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

test('formatCurrency formats USD, INR, EUR, GBP, and JPY accurately via Intl.NumberFormat', () => {
  assert.equal(formatCurrency(20000, 'USD'), '$20,000.00');
  assert.equal(formatCurrency(20000, 'INR'), '₹20,000.00');
  assert.equal(formatCurrency(20000, 'EUR'), '€20,000.00');
  assert.equal(formatCurrency(20000, 'GBP'), '£20,000.00');
  assert.equal(formatCurrency(20000, 'JPY'), '¥20,000');

  // Lowercase or whitespace codes normalize cleanly
  assert.equal(formatCurrency(20000, ' usd '), '$20,000.00');
  assert.equal(normalizeIsoCurrencyCode(' jpy '), 'JPY');
});

test('UI document language or country never forces INR formatting onto non-INR currencies', () => {
  const prevDocument = globalThis.document;
  globalThis.document = { documentElement: { lang: 'te' } };

  try {
    assert.equal(formatCurrency(20000, 'USD'), '$20,000.00');
    assert.equal(formatCurrency(20000, 'JPY'), '¥20,000');
    assert.equal(formatCurrency(20000, 'EUR'), '€20,000.00');
    assert.equal(formatCurrency(20000, 'GBP'), '£20,000.00');

    const usdRange = formatSalaryRange({
      salaryMin: 20000,
      salaryMax: 35000,
      currencyCode: 'USD',
      paymentFrequency: 'MONTHLY',
    });
    assert.equal(usdRange, '$20,000.00 – $35,000.00 (USD) / నెలవారీ');

    const jpyRange = formatSalaryRange({
      salaryMin: 20000,
      salaryMax: 30000,
      currencyCode: 'JPY',
      paymentFrequency: 'MONTHLY',
    });
    assert.equal(jpyRange, '¥20,000 – ¥30,000 (JPY) / నెలవారీ');
  } finally {
    globalThis.document = prevDocument;
  }
});

test('Broad ISO 4217 currency catalog includes international currencies and merges DB records cleanly', () => {
  assert.ok(SUPPORTED_CURRENCIES.length >= 25);
  const codes = new Set(SUPPORTED_CURRENCIES.map((c) => c.currency_code));
  for (const required of ['USD', 'INR', 'EUR', 'GBP', 'JPY', 'AED', 'SGD', 'CAD', 'AUD']) {
    assert.ok(codes.has(required), `Missing ISO currency ${required}`);
  }

  const merged = mergeCurrencyCatalogues([
    { currency_code: 'USD', currency_name: 'United States Dollar', symbol: '$' },
  ]);
  assert.ok(merged.length >= 25);
  assert.equal(
    merged.find((c) => c.currency_code === 'USD')?.currency_name,
    'United States Dollar'
  );
});

test('Switching currencies preserves numeric amounts without conversion, decouples country, and persists across refreshes', () => {
  installMockLocalStorage();
  const userId = 'currency-user-1';

  // User in India choosing USD keeps numeric 20000 / 35000 intact without conversion
  savePrototypeOnboardingDraft(userId, 5, {
    countryCode: 'IN',
    expectedPayCurrency: 'USD',
    expectedPayMin: '20000',
    expectedPayMax: '35000',
    expectedPayFrequency: 'MONTHLY',
  });
  const draft = getPrototypeOnboardingDraft(userId);
  assert.equal(draft.expectedPayCurrency, 'USD');
  assert.equal(draft.expectedPayMin, '20000');

  savePrototypeOnboarding(userId, {
    fullName: 'Global Seeker',
    countryCode: 'IN',
    city: 'Hyderabad',
    preferredLanguage: 'en',
    skills: [{ name: 'React' }],
    interests: [{ name: 'Information Technology' }],
    workTypes: ['FULL_TIME'],
    availability: 'AVAILABLE',
    workMode: 'REMOTE',
    expectedPayCurrency: 'USD',
    expectedPayMin: 20000,
    expectedPayMax: 35000,
    expectedPayFrequency: 'MONTHLY',
  });

  let account = getPrototypeUserAccount(userId);
  assert.equal(account.workPreferences.expectedPayCurrency, 'USD');
  assert.equal(account.workPreferences.expectedPayMin, 20000);
  assert.equal(account.workPreferences.expectedPayMax, 35000);

  // Changing currency to JPY updates formatting designation without converting 20000
  savePrototypeWorkerProfile(userId, {
    expectedPayCurrency: 'JPY',
    expectedPayMin: 20000,
    expectedPayMax: 35000,
  });
  account = getPrototypeUserAccount(userId);
  assert.equal(account.workPreferences.expectedPayCurrency, 'JPY');
  assert.equal(account.workPreferences.expectedPayMin, 20000);
  assert.equal(
    formatCurrency(account.workPreferences.expectedPayMin, account.workPreferences.expectedPayCurrency),
    '¥20,000'
  );

  // Verify OnboardingPage & DashboardPage no longer tie country->currency or hardcode INR symbols
  const onboardingSrc = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/onboarding/pages/OnboardingPage.jsx'),
    'utf8'
  );
  const dashboardSrc = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/job-seeker/pages/DashboardPage.jsx'),
    'utf8'
  );
  assert.equal(onboardingSrc.includes('getCountryDefaultCurrency'), false);
  assert.match(onboardingSrc, /SUPPORTED_CURRENCIES/);
  assert.match(onboardingSrc, /formatSalaryRange/);
  assert.equal(dashboardSrc.includes("currency_code === 'INR' ? '₹'"), false);
});

test('SearchableSelect event extraction prevents { target } object state crashes and recovers corrupted drafts', () => {
  installMockLocalStorage();
  const userId = 'currency-crash-fix-user';

  const expectedFormatted = {
    USD: '$20,000.00',
    INR: '₹20,000.00',
    EUR: '€20,000.00',
    GBP: '£20,000.00',
    JPY: '¥20,000',
  };

  for (const code of ['USD', 'INR', 'EUR', 'GBP', 'JPY']) {
    const syntheticEvent = { target: { name: 'expectedPayCurrency', value: code } };
    const extracted = normalizeIsoCurrencyCode(extractSelectValue(syntheticEvent));
    assert.equal(typeof extracted, 'string');
    assert.equal(extracted, code);
    assert.equal(formatCurrency(20000, extracted), expectedFormatted[code]);
  }

  // Unwraps corrupted event-shaped values pre-existing in localStorage drafts
  globalThis.localStorage.setItem(
    'ws_prototype_state_v1',
    JSON.stringify({
      version: 1,
      users: {
        [userId]: {
          onboardingDraft: {
            step: 5,
            countryCode: { target: { name: 'countryCode', value: 'US' } },
            expectedPayCurrency: { target: { name: 'expectedPayCurrency', value: 'EUR' } },
            expectedPayMin: '20000',
            expectedPayMax: '45000',
          },
        },
      },
    })
  );

  const recoveredDraft = getPrototypeOnboardingDraft(userId);
  assert.equal(recoveredDraft.countryCode, 'US');
  assert.equal(recoveredDraft.expectedPayCurrency, 'EUR');

  savePrototypeOnboardingDraft(userId, 5, {
    countryCode: { target: { name: 'countryCode', value: 'GB' } },
    expectedPayCurrency: { target: { name: 'expectedPayCurrency', value: 'GBP' } },
  });
  const resavedDraft = getPrototypeOnboardingDraft(userId);
  assert.equal(resavedDraft.countryCode, 'GB');
  assert.equal(resavedDraft.expectedPayCurrency, 'GBP');

  const searchableSelectSrc = fs.readFileSync(
    path.join(ROOT, 'frontend/src/shared/components/common/SearchableSelect.jsx'),
    'utf8'
  );
  const onboardingSrc = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/onboarding/pages/OnboardingPage.jsx'),
    'utf8'
  );
  const profileSrc = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/profile-settings/pages/ProfilePage.jsx'),
    'utf8'
  );

  assert.match(searchableSelectSrc, /safeValue/);
  assert.match(onboardingSrc, /extractSelectValue/);
  assert.match(profileSrc, /extractSelectValue/);
  assert.equal(onboardingSrc.includes('onChange={(nextCurrency) => setExpectedPayCurrency(nextCurrency)}'), false);
  assert.equal(profileSrc.includes('onChange={(nextCurrency) => updateField(\'expectedPayCurrency\', nextCurrency)}'), false);
});
