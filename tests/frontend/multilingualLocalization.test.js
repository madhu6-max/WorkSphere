import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { CATALOGUE_TRANSLATIONS } from '../../frontend/src/i18n/catalogues/index.js';
import { TRANSLATIONS, hasTranslation, translate } from '../../frontend/src/i18n/translations.js';
import {
  mapAppealStatusToSimpleLabel,
  mapVerificationRecordToSimpleStatus,
} from '../../frontend/src/features/verification/utils/contextualVerification.js';
import { formatEnumLabel, formatJobLocation, formatSalaryRange } from '../../frontend/src/shared/utils/formatters.js';
import {
  CORE_LANGUAGES_FALLBACK,
  SUPPORTED_INTERFACE_LANGUAGE_TAGS,
  filterSupportedInterfaceLanguages,
  isSupportedInterfaceLanguage,
  normalizeInterfaceLanguageTag,
  normalizeLanguageTag,
} from '../../frontend/src/shared/utils/languageUtils.js';
import { getLocalizedNotificationTypeLabel } from '../../frontend/src/features/notifications/utils/notificationUtils.js';

const EXPECTED_LANGS = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];
const NON_EN_LANGS = ['hi', 'te', 'ta', 'kn', 'ml'];
const ROOT = process.cwd();

function flatten(obj, prefix = '') {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flatten(v, key));
    } else {
      out[key] = v;
    }
  }
  return out;
}

function extractPlaceholders(str) {
  if (typeof str !== 'string') return '';
  return (str.match(/\{\w+\}/g) || []).sort().join(',');
}

test('exactly six supported interface languages are registered and enforced', () => {
  assert.deepEqual([...SUPPORTED_INTERFACE_LANGUAGE_TAGS].sort(), [...EXPECTED_LANGS].sort());
  assert.deepEqual(
    CORE_LANGUAGES_FALLBACK.map((l) => l.language_tag).sort(),
    [...EXPECTED_LANGS].sort()
  );
  assert.deepEqual(Object.keys(TRANSLATIONS).sort(), [...EXPECTED_LANGS].sort());
  assert.deepEqual(Object.keys(CATALOGUE_TRANSLATIONS).sort(), [...EXPECTED_LANGS].sort());

  const mixed = [
    { language_tag: 'fr', language_name: 'French', native_name: 'Français' },
    { language_tag: 'hi', language_name: 'Hindi', native_name: 'हिन्दी' },
    { language_tag: 'es', language_name: 'Spanish', native_name: 'Español' },
    { language_tag: 'en', language_name: 'English', native_name: 'English' },
    { language_tag: 'bn', language_name: 'Bengali', native_name: 'বাংলা' },
  ];
  const filtered = filterSupportedInterfaceLanguages(mixed);
  assert.equal(filtered.length, 6);
  assert.deepEqual(filtered.map((l) => l.language_tag).sort(), [...EXPECTED_LANGS].sort());

  assert.equal(isSupportedInterfaceLanguage('te-IN'), true);
  assert.equal(isSupportedInterfaceLanguage('fr'), false);
  assert.equal(normalizeInterfaceLanguageTag('ml-IN'), 'ml');
  assert.equal(normalizeInterfaceLanguageTag('de'), 'en');
  // Spoken/DB language normalization stays intact
  assert.equal(normalizeLanguageTag('fr-FR'), 'fr-fr');
});

test('all six UI locale files maintain strict key, array, non-empty, and placeholder parity', () => {
  const enFlat = flatten(TRANSLATIONS.en);
  const enKeys = Object.keys(enFlat);
  assert.ok(enKeys.length >= 2000, `Expected >= 2000 UI keys, got ${enKeys.length}`);

  for (const lang of NON_EN_LANGS) {
    const langFlat = flatten(TRANSLATIONS[lang]);
    const missing = enKeys.filter((k) => !(k in langFlat));
    const extra = Object.keys(langFlat).filter((k) => !(k in enFlat));
    assert.deepEqual(missing, [], `${lang} missing keys: ${missing.slice(0, 10).join(', ')}`);
    assert.deepEqual(extra, [], `${lang} extra keys: ${extra.slice(0, 10).join(', ')}`);

    for (const key of enKeys) {
      const enVal = enFlat[key];
      const tVal = langFlat[key];
      if (Array.isArray(enVal)) {
        assert.ok(Array.isArray(tVal), `${lang}:${key} must be an array`);
        assert.equal(tVal.length, enVal.length, `${lang}:${key} array length mismatch`);
        tVal.forEach((item, idx) => {
          if (typeof item === 'string') {
            assert.ok(item.trim().length > 0, `${lang}:${key}[${idx}] is empty`);
          } else if (item && typeof item === 'object') {
            for (const [fk, fv] of Object.entries(item)) {
              assert.ok(
                typeof fv === 'string' && fv.trim().length > 0,
                `${lang}:${key}[${idx}].${fk} is empty`
              );
            }
          }
        });
      } else {
        assert.equal(typeof tVal, 'string', `${lang}:${key} must be a string`);
        assert.ok(tVal.trim().length > 0, `${lang}:${key} must not be empty`);
        assert.equal(
          extractPlaceholders(tVal),
          extractPlaceholders(enVal),
          `${lang}:${key} placeholder mismatch`
        );
      }
    }
  }
});

test('all six catalogue translation files maintain strict key parity', () => {
  const enFlat = flatten(CATALOGUE_TRANSLATIONS.en);
  const enKeys = Object.keys(enFlat);
  for (const lang of NON_EN_LANGS) {
    const langFlat = flatten(CATALOGUE_TRANSLATIONS[lang]);
    assert.deepEqual(
      enKeys.filter((k) => !(k in langFlat)),
      [],
      `${lang} catalogue missing keys`
    );
    assert.deepEqual(
      Object.keys(langFlat).filter((k) => !(k in enFlat)),
      [],
      `${lang} catalogue extra keys`
    );
    for (const key of enKeys) {
      assert.ok(
        typeof langFlat[key] === 'string' && langFlat[key].trim().length > 0,
        `${lang} catalogue empty key: ${key}`
      );
    }
  }
});

test('status codes, notification types, salary/location formatters, and verification labels localize cleanly', () => {
  for (const lang of NON_EN_LANGS) {
    const tr = (key, fallback, params) => translate(lang, key, fallback, params);

    assert.notEqual(formatEnumLabel('FULL_TIME', tr), 'Full-Time', `${lang} FULL_TIME`);
    assert.notEqual(formatEnumLabel('PUBLISHED', tr), 'Published', `${lang} PUBLISHED`);
    assert.notEqual(
      formatEnumLabel('CHANGES_REQUESTED', tr),
      'Changes requested',
      `${lang} CHANGES_REQUESTED`
    );

    assert.notEqual(
      getLocalizedNotificationTypeLabel('MATCHING_JOB', tr),
      'Matching Job',
      `${lang} MATCHING_JOB`
    );
    assert.notEqual(
      getLocalizedNotificationTypeLabel('INTERVIEW_SCHEDULED', tr),
      'Interview Scheduled',
      `${lang} INTERVIEW_SCHEDULED`
    );

    const verifStatus = mapVerificationRecordToSimpleStatus(
      { verification_status: 'CHANGES_REQUESTED' },
      Date.now(),
      tr
    );
    assert.notEqual(verifStatus.label, 'Changes needed', `${lang} CHANGES_NEEDED`);

    const appealStatus = mapAppealStatusToSimpleLabel('APPROVED', tr);
    assert.notEqual(appealStatus.label, 'Approved', `${lang} appeal APPROVED`);

    assert.notEqual(
      formatSalaryRange({ t: tr }),
      'Compensation not specified',
      `${lang} empty salary`
    );
    assert.notEqual(
      formatJobLocation({}, lang),
      'Location not specified',
      `${lang} empty location`
    );

    assert.equal(hasTranslation(lang, 'onboardingFlow.step3Title'), true);
    assert.equal(hasTranslation(lang, 'aiAgent.title'), true);
    assert.equal(hasTranslation(lang, 'contactAgent.title'), true);
    assert.equal(hasTranslation(lang, 'nearby.title'), true);
    assert.equal(hasTranslation(lang, 'aiFallback.careerHeader'), true);
    assert.equal(hasTranslation(lang, 'aiFallback.recruiterGeneralHelp'), true);
    assert.equal(hasTranslation(lang, 'aiFallback.noOpenListings'), true);
    assert.equal(hasTranslation(lang, 'adminPanel.appealDetailTitle'), true);
    assert.equal(hasTranslation(lang, 'analyticsUi.jobsByStatus'), true);
    assert.equal(hasTranslation(lang, 'appsUi.noResumeAttached'), true);
    assert.equal(hasTranslation(lang, 'messagesUi.startConvTitle'), true);
    assert.equal(hasTranslation(lang, 'settingsUi.disputesTitle'), true);
    assert.equal(hasTranslation(lang, 'profileUi.personalSubtitle'), true);
    assert.equal(hasTranslation(lang, 'jobsUi.createJobDesc'), true);

    assert.notEqual(
      translate(lang, 'aiFallback.emptyPrompt', 'fallback'),
      translate('en', 'aiFallback.emptyPrompt', 'fallback'),
      `${lang} aiFallback.emptyPrompt must be translated`
    );
  }
});

test('key pages and agents use the shared useLanguage localization system without regressions', () => {
  const localizedFiles = [
    'frontend/src/features/onboarding/pages/OnboardingPage.jsx',
    'frontend/src/features/profile-settings/pages/RoleHubPage.jsx',
    'frontend/src/features/ai-agent/components/FloatingAiAgent.jsx',
    'frontend/src/features/nearby-jobs/components/NearbyJobsPanel.jsx',
    'frontend/src/features/recruitment-contact/components/RecruiterContactInbox.jsx',
    'frontend/src/features/recruitment-contact/components/RecruitmentContactAssistant.jsx',
    'frontend/src/features/verification/components/ContextualVerificationPanel.jsx',
    'frontend/src/features/verification/components/RequestReviewPanel.jsx',
    'frontend/src/features/verification/pages/RecruiterVerificationPage.jsx',
    'frontend/src/features/admin/components/AdminPagination.jsx',
    'frontend/src/features/admin/components/AdminAnalyticsSection.jsx',
  ];

  for (const rel of localizedFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(src, /useLanguage/, `${rel} must use useLanguage`);
    assert.match(src, /\bt\(/, `${rel} must call t()`);
  }

  // Onboarding must use setLanguagePreference (never undefined setLanguage)
  const onboardingSrc = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/onboarding/pages/OnboardingPage.jsx'),
    'utf8'
  );
  assert.match(onboardingSrc, /setLanguagePreference/);
  assert.doesNotMatch(onboardingSrc, /\bsetLanguage\(/);
  assert.match(onboardingSrc, /onboardingFlow\.step3Title/);

  // Recruitment Contact Agent must forward language to backend AI route
  const contactSrc = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/recruitment-contact/components/RecruitmentContactAssistant.jsx'),
    'utf8'
  );
  assert.match(contactSrc, /\/api\/ai\/contact-turn[\s\S]*language/);

  // Indic font stack & line-height guards
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'frontend/index.html'), 'utf8');
  assert.match(htmlSrc, /Noto\+Sans\+Devanagari/);
  assert.match(htmlSrc, /Noto\+Sans\+Telugu/);
  assert.match(htmlSrc, /Noto\+Sans\+Tamil/);
  assert.match(htmlSrc, /Noto\+Sans\+Kannada/);
  assert.match(htmlSrc, /Noto\+Sans\+Malayalam/);

  const cssSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/app/index.css'), 'utf8');
  assert.match(cssSrc, /html:lang\(hi\)/);
  assert.match(cssSrc, /html:lang\(te\)/);
  assert.match(cssSrc, /html:lang\(ta\)/);
  assert.match(cssSrc, /html:lang\(kn\)/);
  assert.match(cssSrc, /html:lang\(ml\)/);

  // Mobile selector width must not clip Indic labels to 84px
  for (const rel of [
    'frontend/src/shared/layouts/PublicNavbar.jsx',
    'frontend/src/shared/layouts/navigation/Topbar.jsx',
    'frontend/src/shared/layouts/HubLayout.jsx',
    'frontend/src/shared/layouts/OnboardingLayout.jsx',
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.doesNotMatch(src, /max-w-\[84px\]/, `${rel} clips Indic language selector on mobile`);
  }
});
