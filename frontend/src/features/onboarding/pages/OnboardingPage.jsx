import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Edit3,
  Plus,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { Input } from '../../../shared/components/common/Input';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { SearchableSelect } from '../../../shared/components/common/SearchableSelect';
import { Select } from '../../../shared/components/common/Select';
import { useAuth } from '../../auth/hooks/useAuth';
import { useAiPageContext } from '../../ai-agent/context/AiAgentContext';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { CORE_LANGUAGES_FALLBACK, normalizeInterfaceLanguageTag } from '../../../shared/utils/languageUtils';
import { fetchOnboardingOptions, saveOnboardingData } from '../services/onboardingService';
import {
  EDUCATION_QUALIFICATIONS,
  EXPERIENCE_BANDS,
  GENDER_OPTIONS,
  INTEREST_CATEGORY_PRESETS,
  SKILL_SUGGESTION_PRESETS,
  WORK_PREF_AVAILABILITY,
  WORK_PREF_LOCATIONS,
  WORK_PREF_TYPES,
  buildPrototypeFilePreview,
  calculateAgeFromDob,
  getPrototypeOnboardingDraft,
  getPrototypeUserAccount,
  isPrototypeId,
  savePrototypeOnboarding,
  savePrototypeOnboardingDraft,
} from '../../profile-settings/services/prototypeStore';
import { cn } from '../../../shared/utils/cn';
import {
  SUPPORTED_CURRENCIES,
  formatCurrency,
  formatSalaryRange,
} from '../../../shared/utils/formatters';
import {
  extractSelectValue,
  normalizeIsoCurrencyCode,
} from '../../../shared/utils/currencyUtils';
import {
  POSTAL_CODE_RULES,
  validatePostalCodeForCountry,
} from '../../../shared/utils/locationUtils';
import {
  localizeCountryName,
  localizeInterest,
  localizeLanguageOptionLabel,
  localizeSkill,
} from '../../../shared/utils/referenceLocalization';
import { resolveClientAccountRequirements } from '../../verification/utils/contextualVerification';
import { fetchMyVerifications } from '../../verification/services/trustSafetyService';
import { ContextualVerificationPanel } from '../../verification/components/ContextualVerificationPanel';

const TODAY_ISO = new Date().toISOString().slice(0, 10);

const STEP_DEFS = [
  { id: 1, key: 'personal', fallback: 'Personal Info' },
  { id: 2, key: 'location', fallback: 'Location' },
  { id: 3, key: 'background', fallback: 'Background' },
  { id: 4, key: 'skills', fallback: 'Skills & Interests' },
  { id: 5, key: 'preferences', fallback: 'Work Preferences' },
];

const REVIEW_STEP = 6;

const FALLBACK_COUNTRIES = [
  { country_code: 'IN', country_name: 'India' },
  { country_code: 'US', country_name: 'United States' },
  { country_code: 'GB', country_name: 'United Kingdom' },
  { country_code: 'AE', country_name: 'United Arab Emirates' },
  { country_code: 'SG', country_name: 'Singapore' },
  { country_code: 'CA', country_name: 'Canada' },
  { country_code: 'AU', country_name: 'Australia' },
];

const FALLBACK_LANGUAGES = CORE_LANGUAGES_FALLBACK;

const PAY_FREQUENCY_OPTIONS = [
  { value: 'MONTHLY', label: 'Per Month' },
  { value: 'DAILY', label: 'Per Day' },
  { value: 'HOURLY', label: 'Per Hour' },
  { value: 'WEEKLY', label: 'Per Week' },
  { value: 'YEARLY', label: 'Per Year' },
];

/**
 * 5-step First-Time Profile Onboarding ("Let's Build Your Profile") with
 * automatic step progress saving, country-aware location validation, age calculation,
 * inclusive trade/office education & background, final review, and completion handoff
 * to Choose Your Workspace (/workspace).
 */
export function OnboardingPage() {
  const navigate = useNavigate();
  const {
    user,
    profile,
    roles,
    workerProfile,
    recruiterProfile,
    isOnboardingComplete,
    refreshAccountData,
  } = useAuth();
  const { language, languages: interfaceLanguages, setLanguagePreference, t } = useLanguage();

  const userId = user?.id;
  const isDemo = isPrototypeId(userId);
  const existingProto = userId ? getPrototypeUserAccount(userId) : null;
  const savedDraft = userId ? getPrototypeOnboardingDraft(userId) : null;
  const initializeSelections = useRef({ skills: !savedDraft && !existingProto?.skills?.length, interests: !savedDraft && !existingProto?.interests?.length });

  const [step, setStep] = useState(() => {
    const s = savedDraft?.step;
    return typeof s === 'number' && s >= 1 && s <= REVIEW_STEP ? s : 1;
  });
  const [stepError, setStepError] = useState('');
  const [isLoadingOptions, setIsLoadingOptions] = useState(() => Boolean(userId));
  const [isSaving, setIsSaving] = useState(false);
  const [isCompletedView, setIsCompletedView] = useState(false);
  const [onboardingVerifs, setOnboardingVerifs] = useState({
    records: [],
    documentStorageConfigured: false,
  });

  const [catalogues, setCatalogues] = useState({
    skills: [],
    interests: [],
    countries: FALLBACK_COUNTRIES,
    languages: FALLBACK_LANGUAGES,
  });

  const [existingDbMeta, setExistingDbMeta] = useState({
    skillIds: [],
    interestIds: [],
    availabilityId: null,
    categorySearchId: null,
  });

  // Step 1: Personal Information
  const [fullName, setFullName] = useState(
    () =>
      savedDraft?.fullName ??
      existingProto?.basicInfo?.fullName ??
      profile?.full_name ??
      user?.user_metadata?.full_name ??
      ''
  );
  const [dateOfBirth, setDateOfBirth] = useState(
    () => savedDraft?.dateOfBirth ?? existingProto?.basicInfo?.dateOfBirth ?? ''
  );
  const [phone, setPhone] = useState(
    () => savedDraft?.phone ?? existingProto?.basicInfo?.phone ?? profile?.phone ?? ''
  );
  const [photoDataUrl, setPhotoDataUrl] = useState(
    () => savedDraft?.photoDataUrl ?? existingProto?.basicInfo?.photoDataUrl ?? ''
  );
  const [gender, setGender] = useState(
    () => savedDraft?.gender ?? existingProto?.basicInfo?.gender ?? ''
  );

  // Step 2: Location
  const [countryCode, setCountryCode] = useState(
    () =>
      extractSelectValue(
        savedDraft?.countryCode ??
          existingProto?.basicInfo?.countryCode ??
          profile?.country_code,
        'IN'
      ) || 'IN'
  );
  const [stateRegion, setStateRegion] = useState(
    () => savedDraft?.stateRegion ?? existingProto?.basicInfo?.stateRegion ?? ''
  );
  const [city, setCity] = useState(
    () =>
      savedDraft?.city ??
      existingProto?.basicInfo?.city ??
      workerProfile?.preferred_city ??
      ''
  );
  const [postalCode, setPostalCode] = useState(
    () => savedDraft?.postalCode ?? existingProto?.basicInfo?.postalCode ?? ''
  );
  const [preferredLanguage, setPreferredLanguage] = useState(
    () =>
      savedDraft?.preferredLanguage ??
      existingProto?.basicInfo?.preferredLanguage ??
      profile?.preferred_language ??
      language ??
      'en'
  );

  // Step 3: Education & Background
  const [educationLevel, setEducationLevel] = useState(
    () =>
      savedDraft?.educationLevel ??
      existingProto?.educationBackground?.educationLevel ??
      'SECONDARY'
  );
  const [institutionName, setInstitutionName] = useState(
    () =>
      savedDraft?.institutionName ??
      existingProto?.educationBackground?.institutionName ??
      ''
  );
  const [fieldOfStudy, setFieldOfStudy] = useState(
    () =>
      savedDraft?.fieldOfStudy ?? existingProto?.educationBackground?.fieldOfStudy ?? ''
  );
  const [experienceBand, setExperienceBand] = useState(
    () =>
      savedDraft?.experienceBand ??
      existingProto?.educationBackground?.experienceBand ??
      'FRESHER'
  );
  const [bio, setBio] = useState(
    () =>
      savedDraft?.bio ??
      existingProto?.educationBackground?.bio ??
      workerProfile?.bio ??
      ''
  );

  // Step 4: Skills & Interests
  const [skillQuery, setSkillQuery] = useState('');
  const [customSkillInput, setCustomSkillInput] = useState('');
  const [selectedSkills, setSelectedSkills] = useState(
    () => savedDraft?.skills ?? existingProto?.skills ?? []
  );
  const [customInterestInput, setCustomInterestInput] = useState('');
  const [selectedInterests, setSelectedInterests] = useState(
    () => savedDraft?.interests ?? existingProto?.interests ?? []
  );

  // Step 5: Work Preferences
  const [workTypes, setWorkTypes] = useState(() => {
    if (savedDraft?.workTypes?.length) return savedDraft.workTypes;
    if (existingProto?.workPreferences?.workTypes?.length) {
      return existingProto.workPreferences.workTypes;
    }
    return ['FULL_TIME'];
  });
  const [availability, setAvailability] = useState(
    () =>
      savedDraft?.availability ??
      existingProto?.workPreferences?.availability ??
      workerProfile?.availability_status ??
      'AVAILABLE'
  );
  const [workMode, setWorkMode] = useState(
    () => savedDraft?.workMode ?? existingProto?.workPreferences?.workMode ?? 'ONSITE'
  );
  const [willingToRelocate, setWillingToRelocate] = useState(() =>
    Boolean(
      savedDraft?.willingToRelocate ??
        existingProto?.workPreferences?.willingToRelocate ??
        workerProfile?.willing_to_relocate
    )
  );
  const [expectedPayMin, setExpectedPayMin] = useState(
    () => savedDraft?.expectedPayMin ?? existingProto?.workPreferences?.expectedPayMin ?? ''
  );
  const [expectedPayMax, setExpectedPayMax] = useState(
    () => savedDraft?.expectedPayMax ?? existingProto?.workPreferences?.expectedPayMax ?? ''
  );
  const [expectedPayCurrency, setExpectedPayCurrency] = useState(
    () =>
      normalizeIsoCurrencyCode(
        savedDraft?.expectedPayCurrency ?? existingProto?.workPreferences?.expectedPayCurrency
      ) || 'USD'
  );
  const [expectedPayFrequency, setExpectedPayFrequency] = useState(
    () =>
      savedDraft?.expectedPayFrequency ??
      existingProto?.workPreferences?.expectedPayFrequency ??
      'MONTHLY'
  );

  const accountEmail = user?.email || existingProto?.basicInfo?.email || '';
  const isEmailVerified = Boolean(user?.email_confirmed_at);
  const calculatedAge = calculateAgeFromDob(dateOfBirth);

  useEffect(() => {
    let active = true;
    if (!userId) return undefined;

    Promise.all([
      fetchOnboardingOptions(userId),
      fetchMyVerifications(userId).catch(() => ({ records: [], documentStorageConfigured: false })),
    ])
      .then(([data, verifRes]) => {
        if (!active) return;
        const dbSkills = data?.skills ?? [];
        const dbInterests = data?.interests ?? [];
        setCatalogues({
          skills: dbSkills,
          interests: dbInterests,
          countries: data?.countries?.length ? data.countries : FALLBACK_COUNTRIES,
          languages: data?.languages?.length ? data.languages : FALLBACK_LANGUAGES,
        });
        setExistingDbMeta({
          skillIds: (data?.existingUserSkills || []).map((s) => s.skill_id),
          interestIds: (data?.existingUserInterests || []).map((i) => i.interest_id),
          availabilityId: data?.existingAvailability?.id || null,
          categorySearchId: data?.existingCategorySearchId || null,
          categoryIds: data?.existingCategoryIds || [],
        });
        if (initializeSelections.current.skills)
          setSelectedSkills(dbSkills.filter((item) => data.existingUserSkills?.some((row) => row.skill_id === item.id)));
        if (initializeSelections.current.interests)
          setSelectedInterests(dbInterests.filter((item) => data.existingUserInterests?.some((row) => row.interest_id === item.id)));
        setOnboardingVerifs(verifRes);
      })
      .catch(() => {
        if (active && !isDemo) {
          setStepError(
            t(
              'onboardingFlow.errors.catalogueLoadFailed',
              'Unable to load the skills and interests catalogue. Refresh and try again.'
            )
          );
        }
      })
      .finally(() => {
        if (active) setIsLoadingOptions(false);
      });

    return () => {
      active = false;
    };
  }, [userId, isDemo, t]);

  const buildDraftSnapshot = () => ({
    fullName,
    dateOfBirth,
    phone,
    photoDataUrl,
    gender,
    countryCode,
    stateRegion,
    city,
    postalCode,
    preferredLanguage,
    educationLevel,
    institutionName,
    fieldOfStudy,
    experienceBand,
    bio,
    skills: selectedSkills,
    interests: selectedInterests,
    workTypes,
    availability,
    workMode,
    willingToRelocate,
    expectedPayMin,
    expectedPayMax,
    expectedPayCurrency,
    expectedPayFrequency,
  });

  const persistDraftAtStep = (targetStep) => {
    if (!userId) return;
    savePrototypeOnboardingDraft(userId, targetStep, buildDraftSnapshot());
  };

  // Register live onboarding step schema & safe apply handler with the shared AI Agent
  const onboardingAiFields = useMemo(() => {
    if (step === 1) {
      return [
        { key: 'fullName', label: t('onboardingFlow.fields.fullName', 'Full name'), type: 'text', required: true },
        { key: 'dateOfBirth', label: t('onboardingFlow.fields.dob', 'Date of birth'), type: 'date', required: true },
        { key: 'phone', label: t('onboardingFlow.fields.phone', 'Phone number'), type: 'tel', required: true },
        { key: 'gender', label: t('onboardingFlow.fields.gender', 'Gender (optional)'), type: 'select', required: false, options: GENDER_OPTIONS.map((o) => o.value) },
      ];
    }
    if (step === 2) {
      return [
        { key: 'countryCode', label: t('jobs.countryLabel', 'Country'), type: 'select', required: true },
        { key: 'stateRegion', label: t('onboardingFlow.fields.state', 'State / Province'), type: 'text', required: true },
        { key: 'city', label: t('onboardingFlow.fields.city', 'City / Town'), type: 'text', required: true },
        { key: 'postalCode', label: t('location.postalCodeLabel', 'Postal code'), type: 'text', required: false },
        { key: 'preferredLanguage', label: t('settings.languageLabel', 'Preferred language'), type: 'select', required: false, options: ['en', 'hi', 'te', 'ta', 'kn', 'ml'] },
      ];
    }
    if (step === 3) {
      return [
        { key: 'educationLevel', label: t('onboardingFlow.fields.educationLevel', 'Highest education'), type: 'select', required: false, options: EDUCATION_QUALIFICATIONS.map((o) => o.value) },
        { key: 'institutionName', label: t('onboardingFlow.fields.institution', 'School / College / Center'), type: 'text', required: false },
        { key: 'fieldOfStudy', label: t('onboardingFlow.fields.fieldOfStudy', 'Field / Trade'), type: 'text', required: false },
        { key: 'experienceBand', label: t('onboardingFlow.fields.experienceBand', 'Experience level'), type: 'select', required: false, options: EXPERIENCE_BANDS.map((o) => o.value) },
        { key: 'bio', label: t('onboardingFlow.fields.bio', 'Short professional introduction'), type: 'textarea', required: false },
      ];
    }
    if (step === 4) {
      return [
        { key: 'skills', label: t('onboardingFlow.steps.skills', 'Skills'), type: 'list', required: true },
        { key: 'interests', label: t('profile.interestsSection', 'Work interests'), type: 'list', required: true },
      ];
    }
    if (step === 5) {
      return [
        { key: 'workTypes', label: t('onboardingFlow.fields.workTypes', 'Preferred work types'), type: 'multiselect', required: true, options: WORK_PREF_TYPES.map((o) => o.value) },
        { key: 'availability', label: t('profileUi.availStatus', 'Availability'), type: 'select', required: false, options: WORK_PREF_AVAILABILITY.map((o) => o.value) },
        { key: 'workMode', label: t('jobs.workModeLabel', 'Work mode'), type: 'select', required: false, options: WORK_PREF_LOCATIONS.map((o) => o.value) },
        { key: 'willingToRelocate', label: t('profileUi.willingRelocate', 'Willing to relocate'), type: 'boolean', required: false },
        { key: 'expectedPayMin', label: t('profileUi.expectedMin', 'Expected min pay'), type: 'text', required: false },
        { key: 'expectedPayMax', label: t('profileUi.expectedMax', 'Expected max pay'), type: 'text', required: false },
        { key: 'expectedPayCurrency', label: t('profileUi.currencyLabel', 'Currency'), type: 'select', required: false },
        { key: 'expectedPayFrequency', label: t('profileUi.periodLabel', 'Pay period'), type: 'select', required: false, options: PAY_FREQUENCY_OPTIONS.map((o) => o.value) },
      ];
    }
    return [];
  }, [step, t]);

  const onboardingCurrentValues = useMemo(() => {
    if (step === 1) return { fullName, dateOfBirth, phone, gender };
    if (step === 2) return { countryCode, stateRegion, city, postalCode, preferredLanguage };
    if (step === 3) return { educationLevel, institutionName, fieldOfStudy, experienceBand, bio };
    if (step === 4) {
      return {
        skills: selectedSkills.map((s) => s.name),
        interests: selectedInterests.map((i) => i.name),
      };
    }
    if (step === 5) {
      return {
        workTypes,
        availability,
        workMode,
        willingToRelocate,
        expectedPayMin,
        expectedPayMax,
        expectedPayCurrency,
        expectedPayFrequency,
      };
    }
    return {};
  }, [
    step, fullName, dateOfBirth, phone, gender,
    countryCode, stateRegion, city, postalCode, preferredLanguage,
    educationLevel, institutionName, fieldOfStudy, experienceBand, bio,
    selectedSkills, selectedInterests,
    workTypes, availability, workMode, willingToRelocate,
    expectedPayMin, expectedPayMax, expectedPayCurrency, expectedPayFrequency,
  ]);

  const handleApplyAiSuggestions = (suggestions = []) => {
    const applied = [];
    const skipped = [];
    const validEdu = new Set(EDUCATION_QUALIFICATIONS.map((o) => o.value));
    const validExp = new Set(EXPERIENCE_BANDS.map((o) => o.value));
    const validGender = new Set(GENDER_OPTIONS.map((o) => o.value));
    const validWorkTypes = new Set(WORK_PREF_TYPES.map((o) => o.value));
    const validAvail = new Set(WORK_PREF_AVAILABILITY.map((o) => o.value));
    const validModes = new Set(WORK_PREF_LOCATIONS.map((o) => o.value));
    const validFreq = new Set(PAY_FREQUENCY_OPTIONS.map((o) => o.value));

    for (const item of suggestions) {
      const field = item?.field;
      const val = item?.value;
      if (!field || val === undefined || val === null || val === '') {
        skipped.push(field || 'unknown');
        continue;
      }
      if (field === 'fullName' && typeof val === 'string') { setFullName(val.trim()); applied.push(field); }
      else if (field === 'dateOfBirth' && typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) { setDateOfBirth(val.trim()); applied.push(field); }
      else if (field === 'phone' && typeof val === 'string') { setPhone(val.trim()); applied.push(field); }
      else if (field === 'gender' && validGender.has(String(val).toUpperCase())) { setGender(String(val).toUpperCase()); applied.push(field); }
      else if (field === 'countryCode' && /^[A-Za-z]{2}$/.test(String(val).trim())) { setCountryCode(String(val).trim().toUpperCase()); applied.push(field); }
      else if (field === 'stateRegion' && typeof val === 'string') { setStateRegion(val.trim()); applied.push(field); }
      else if (field === 'city' && typeof val === 'string') { setCity(val.trim()); applied.push(field); }
      else if (field === 'postalCode' && typeof val === 'string') { setPostalCode(val.trim()); applied.push(field); }
      else if (field === 'preferredLanguage' && ['en', 'hi', 'te', 'ta', 'kn', 'ml'].includes(String(val).toLowerCase())) {
        const nextLang = normalizeInterfaceLanguageTag(String(val));
        setPreferredLanguage(nextLang);
        applied.push(field);
      }
      else if (field === 'educationLevel' && validEdu.has(String(val).toUpperCase())) { setEducationLevel(String(val).toUpperCase()); applied.push(field); }
      else if (field === 'institutionName' && typeof val === 'string') { setInstitutionName(val.trim()); applied.push(field); }
      else if (field === 'fieldOfStudy' && typeof val === 'string') { setFieldOfStudy(val.trim()); applied.push(field); }
      else if (field === 'experienceBand' && validExp.has(String(val).toUpperCase())) { setExperienceBand(String(val).toUpperCase()); applied.push(field); }
      else if (field === 'bio' && typeof val === 'string') { setBio(val.trim().slice(0, 600)); applied.push(field); }
      else if (field === 'availability' && validAvail.has(String(val).toUpperCase())) { setAvailability(String(val).toUpperCase()); applied.push(field); }
      else if (field === 'workMode' && validModes.has(String(val).toUpperCase())) { setWorkMode(String(val).toUpperCase()); applied.push(field); }
      else if (field === 'willingToRelocate' && (typeof val === 'boolean' || val === 'true' || val === 'false')) {
        setWillingToRelocate(val === true || val === 'true');
        applied.push(field);
      }
      else if (field === 'workTypes') {
        const rawList = Array.isArray(val) ? val : String(val).split(',').map((s) => s.trim());
        const filtered = rawList.map((s) => s.toUpperCase()).filter((s) => validWorkTypes.has(s));
        if (filtered.length) { setWorkTypes(Array.from(new Set(filtered))); applied.push(field); }
        else skipped.push(field);
      }
      else if (field === 'expectedPayMin' && Number.isFinite(Number(val))) { setExpectedPayMin(String(Math.max(0, Number(val)))); applied.push(field); }
      else if (field === 'expectedPayMax' && Number.isFinite(Number(val))) { setExpectedPayMax(String(Math.max(0, Number(val)))); applied.push(field); }
      else if (field === 'expectedPayCurrency' && /^[A-Za-z]{3}$/.test(String(val).trim())) {
        setExpectedPayCurrency(normalizeIsoCurrencyCode(String(val).trim()));
        applied.push(field);
      }
      else if (field === 'expectedPayFrequency' && validFreq.has(String(val).toUpperCase())) {
        setExpectedPayFrequency(String(val).toUpperCase());
        applied.push(field);
      }
      else if (field === 'skills') {
        const rawList = Array.isArray(val) ? val : String(val).split(',').map((s) => s.trim()).filter(Boolean);
        const matched = [];
        for (const name of rawList) {
          const hit = catalogues.skills.find((s) => s.name.toLowerCase() === name.toLowerCase());
          if (hit) matched.push(hit);
          else if (isDemo) matched.push({ id: `ai-skill-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, category: 'Custom', custom: true });
        }
        if (matched.length) {
          setSelectedSkills((prev) => {
            const seen = new Set(prev.map((p) => p.name.toLowerCase()));
            return [...prev, ...matched.filter((m) => !seen.has(m.name.toLowerCase()))];
          });
          applied.push(field);
        } else skipped.push(field);
      }
      else if (field === 'interests') {
        const rawList = Array.isArray(val) ? val : String(val).split(',').map((s) => s.trim()).filter(Boolean);
        const matched = [];
        for (const name of rawList) {
          const hit = catalogues.interests.find((s) => s.name.toLowerCase() === name.toLowerCase());
          if (hit) matched.push(hit);
          else if (isDemo) matched.push({ id: `ai-interest-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, category: 'General', custom: true });
        }
        if (matched.length) {
          setSelectedInterests((prev) => {
            const seen = new Set(prev.map((p) => p.name.toLowerCase()));
            return [...prev, ...matched.filter((m) => !seen.has(m.name.toLowerCase()))];
          });
          applied.push(field);
        } else skipped.push(field);
      }
      else {
        skipped.push(field);
      }
    }

    if (applied.length > 0) {
      setStepError('');
    }
    return { applied, skipped };
  };

  const currentStepDef = STEP_DEFS.find((d) => d.id === step);
  useAiPageContext({
    id: `onboarding-step-${step}`,
    route: '/onboarding',
    pageTitle: t('onboardingFlow.pageTitle', "Let's Build Your Profile"),
    step,
    stepLabel: currentStepDef
      ? t(`onboardingFlow.steps.${currentStepDef.key}`, currentStepDef.fallback)
      : t('onboardingFlow.steps.review', 'Review'),
    fields: onboardingAiFields,
    currentValues: onboardingCurrentValues,
    onApplySuggestions: handleApplyAiSuggestions,
  });

  const availableSkillsList = useMemo(() => {
    const map = new Map();
    catalogues.skills.forEach((s) => {
      map.set(s.name.toLowerCase(), {
        id: s.id,
        name: s.name,
        category: s.category || 'General',
        custom: false,
      });
    });
    if (isDemo) SKILL_SUGGESTION_PRESETS.forEach((name) => {
      const key = name.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          id: `preset-skill-${key.replace(/[^a-z0-9]+/g, '-')}`,
          name,
          category: 'Popular',
          custom: false,
        });
      }
    });
    const list = Array.from(map.values());
    const q = skillQuery.trim().toLowerCase();
    if (!q) return list.slice(0, 24);
    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.category || '').toLowerCase().includes(q)
    );
  }, [catalogues.skills, skillQuery, isDemo]);

  const availableInterestsList = useMemo(() => {
    const map = new Map();
    if (isDemo) INTEREST_CATEGORY_PRESETS.forEach((preset) => {
      map.set(preset.name.toLowerCase(), { ...preset, custom: false });
    });
    catalogues.interests.forEach((item) => {
      const key = item.name.toLowerCase();
      if (map.has(key)) {
        map.set(key, { ...map.get(key), id: item.id });
      } else {
        map.set(key, { ...item, category: item.category || 'General', custom: false });
      }
    });
    return Array.from(map.values());
  }, [catalogues.interests, isDemo]);

  const countryOptions = useMemo(
    () =>
      catalogues.countries.map((c) => ({
        value: c.country_code,
        label: `${localizeCountryName(c, language)} (${c.country_code})`,
        keywords: `${c.country_name} ${c.country_code}`,
      })),
    [catalogues.countries, language]
  );

  const handlePhotoUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setStepError('');
    try {
      if (!(file.type || '').startsWith('image/')) {
        throw new Error(
          t(
            'onboardingFlow.errors.invalidPhotoType',
            'Profile photograph must be a JPG, PNG, or WEBP image.'
          )
        );
      }
      const preview = await buildPrototypeFilePreview(file);
      setPhotoDataUrl(preview.dataUrl || preview.previewUrl || '');
    } catch (err) {
      setStepError(
        err?.message ||
          t('onboardingFlow.errors.photoLoadFailed', 'Unable to load profile photograph.')
      );
    }
  };

  const toggleSkill = (skillObj) => {
    setSelectedSkills((prev) => {
      const exists = prev.some((s) => s.name.toLowerCase() === skillObj.name.toLowerCase());
      return exists
        ? prev.filter((s) => s.name.toLowerCase() !== skillObj.name.toLowerCase())
        : [...prev, skillObj];
    });
  };

  const handleAddCustomSkill = () => {
    const trimmed = customSkillInput.trim();
    if (!trimmed) return;
    if (!isDemo) {
      const match = catalogues.skills.find((item) => item.name.toLowerCase() === trimmed.toLowerCase());
      if (!match) {
        setStepError(
          t(
            'onboardingFlow.errors.skillNotInCatalogue',
            'This skill is not in the shared catalogue yet. Please select an available skill.'
          )
        );
        return;
      }
      setSelectedSkills((prev) => prev.some((item) => item.id === match.id) ? prev : [...prev, match]);
      setCustomSkillInput('');
      setStepError('');
      return;
    }
    if (!selectedSkills.some((s) => s.name.toLowerCase() === trimmed.toLowerCase())) {
      setSelectedSkills((prev) => [
        ...prev,
        { id: `custom-skill-${Date.now()}`, name: trimmed, category: 'Custom', custom: true },
      ]);
    }
    setCustomSkillInput('');
  };

  const toggleInterest = (interestObj) => {
    setSelectedInterests((prev) => {
      const exists = prev.some((i) => i.name.toLowerCase() === interestObj.name.toLowerCase());
      return exists
        ? prev.filter((i) => i.name.toLowerCase() !== interestObj.name.toLowerCase())
        : [...prev, interestObj];
    });
  };

  const handleAddCustomInterest = () => {
    const trimmed = customInterestInput.trim();
    if (!trimmed) return;
    if (!isDemo) {
      const match = catalogues.interests.find((item) => item.name.toLowerCase() === trimmed.toLowerCase());
      if (!match) {
        setStepError(
          t(
            'onboardingFlow.errors.interestNotInCatalogue',
            'This interest is not in the shared catalogue yet. Please select an available interest.'
          )
        );
        return;
      }
      setSelectedInterests((prev) => prev.some((item) => item.id === match.id) ? prev : [...prev, match]);
      setCustomInterestInput('');
      setStepError('');
      return;
    }
    if (!selectedInterests.some((i) => i.name.toLowerCase() === trimmed.toLowerCase())) {
      setSelectedInterests((prev) => [
        ...prev,
        { id: `custom-interest-${Date.now()}`, name: trimmed, category: 'Custom', custom: true },
      ]);
    }
    setCustomInterestInput('');
  };

  const toggleWorkType = (value) => {
    setWorkTypes((prev) =>
      prev.includes(value)
        ? prev.length > 1
          ? prev.filter((v) => v !== value)
          : prev
        : [...prev, value]
    );
  };

  const validateStep = (target = step) => {
    if (target === 1) {
      if (!fullName.trim() || fullName.trim().length < 2) {
        return t(
          'onboardingFlow.errors.fullNameRequired',
          'Full name is required (at least 2 characters).'
        );
      }
      if (!dateOfBirth) {
        return t('onboardingFlow.errors.dobRequired', 'Date of birth is required.');
      }
      if (calculatedAge === null || calculatedAge < 14) {
        return t(
          'onboardingFlow.errors.dobMinAge',
          'Please enter a valid date of birth (minimum age 14).'
        );
      }
      if (!phone.trim() || phone.trim().length < 6) {
        return t(
          'onboardingFlow.errors.phoneRequired',
          'Please enter a valid phone number.'
        );
      }
    }
    if (target === 2) {
      if (!countryCode) {
        return t('onboardingFlow.errors.countryRequired', 'Country is required.');
      }
      if (!stateRegion.trim()) {
        return t(
          'onboardingFlow.errors.stateRequired',
          'State or province is required.'
        );
      }
      if (!city.trim()) {
        return t('onboardingFlow.errors.cityRequired', 'City is required.');
      }
      if (postalCode.trim()) {
        const postalResult = validatePostalCodeForCountry(postalCode, countryCode);
        if (!postalResult.valid) return postalResult.message;
      }
    }
    if (target === 4) {
      if (!isDemo && (selectedSkills.some((item) => !catalogues.skills.some((row) => row.id === item.id)) ||
        selectedInterests.some((item) => !catalogues.interests.some((row) => row.id === item.id)))) {
        return t(
          'onboardingFlow.errors.unavailableSelections',
          'Remove unavailable selections and choose entries from the shared catalogue.'
        );
      }
      if (selectedSkills.length === 0) {
        return t(
          'onboardingFlow.errors.skillRequired',
          'Select or add at least one skill.'
        );
      }
      if (selectedInterests.length === 0) {
        return t(
          'onboardingFlow.errors.interestRequired',
          'Select or add at least one work interest.'
        );
      }
    }
    if (target === 5) {
      if (workTypes.length === 0) {
        return t(
          'onboardingFlow.errors.workTypeRequired',
          'Select at least one preferred work type.'
        );
      }
      if (
        expectedPayMin !== '' &&
        expectedPayMax !== '' &&
        Number(expectedPayMin) > Number(expectedPayMax)
      ) {
        return t(
          'onboardingFlow.errors.payRangeInvalid',
          'Expected minimum pay cannot exceed maximum pay.'
        );
      }
    }
    return '';
  };

  const goToStep = (nextStep) => {
    setStepError('');
    persistDraftAtStep(nextStep);
    setStep(nextStep);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNext = (event) => {
    event?.preventDefault();
    const err = validateStep(step);
    if (err) {
      setStepError(err);
      return;
    }
    goToStep(Math.min(REVIEW_STEP, step + 1));
  };

  const handleBack = () => {
    goToStep(Math.max(1, step - 1));
  };

  const handleCompleteProfile = async (event) => {
    event.preventDefault();
    if (step !== REVIEW_STEP || isSaving) return;
    const err =
      validateStep(1) || validateStep(2) || validateStep(4) || validateStep(5);
    if (err) {
      setStepError(err);
      return;
    }

    setStepError('');
    setIsSaving(true);

    try {
      const expBandObj = EXPERIENCE_BANDS.find((b) => b.value === experienceBand);
      if (!isDemo) {
        await saveOnboardingData({
          userId,
          fullName: fullName.trim(),
          phone: phone.trim(),
          existingRoles: roles,
          selectedSkills: selectedSkills.map((item) => ({ skill_id: item.id, skill_level: 'INTERMEDIATE' })),
          selectedInterestIds: selectedInterests.map((item) => item.id),
          existingSkillIds: existingDbMeta.skillIds,
          existingInterestIds: existingDbMeta.interestIds,
          enableWorker: roles.includes('JOB_SEEKER') || !roles.includes('RECRUITER'),
          enableRecruiter: roles.includes('RECRUITER'),
          experienceYears: expBandObj?.years ?? 0,
          preferredLanguage,
          preferredCountry: countryCode,
          preferredCity: city.trim(),
          preferredJobTypes: workTypes,
          willingToRelocate,
          workerBio: bio.trim(),
          selectedCategoryIds: existingDbMeta.categoryIds || [],
          existingCategorySearchId: existingDbMeta.categorySearchId,
          availabilityStatus: availability,
          availableFrom: '',
          preferredHours: '',
          existingAvailabilityId: existingDbMeta.availabilityId,
          recruiterType: recruiterProfile?.recruiter_type || 'INDIVIDUAL',
          businessName: recruiterProfile?.business_name || '',
          recruiterDescription: recruiterProfile?.description || '',
          recruiterCountry: recruiterProfile?.country_code || countryCode,
          recruiterCity: recruiterProfile?.city || city.trim(),
          recruiterWebsite: recruiterProfile?.website || '',
        });
        const account = await refreshAccountData();
        if (!account?.profile?.onboarding_completed_at) {
          throw new Error(
            t(
              'onboardingFlow.errors.verifyFailed',
              'Profile completion could not be verified. Please retry.'
            )
          );
        }
      }
      // Keep existing supplementary local fields only after a confirmed live save.
      savePrototypeOnboarding(userId, {
        ...buildDraftSnapshot(),
        email: accountEmail,
        experienceYears: expBandObj?.years ?? 0,
        enableWorker: roles.includes('JOB_SEEKER'),
        enableRecruiter: roles.includes('RECRUITER'),
        workspaceSelected: Boolean(existingProto?.workspaceSelected),
      });
      if (isDemo) await refreshAccountData();
      setIsCompletedView(true);
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      setStepError(
        error?.message ||
          t('onboardingFlow.errors.saveFailed', 'Unable to save profile onboarding.')
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoadingOptions) {
    return (
      <LoadingState
        fullHeight
        label={t('onboardingFlow.loadingSetup', 'Loading profile setup...')}
      />
    );
  }

  if (isCompletedView) {
    return (
      <Card padding="lg" className="mx-auto max-w-xl text-center space-y-5">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--ws-success-bg)] text-[var(--ws-success-text)]">
          <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
        </div>
        <div>
          <h1 className="ws-heading-display text-2xl font-bold text-[var(--ws-text)] sm:text-3xl">
            {t('onboardingFlow.completedTitle', 'Profile Completed')}
          </h1>
          <p className="mt-2 text-sm text-[var(--ws-text-muted)]">
            {t(
              'onboardingFlow.completedDesc',
              'Core profile details, skills and work preferences are saved. Next, choose how you want to use WORKSPHERE right now.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Button
            variant="primary"
            size="lg"
            rightIcon={ArrowRight}
            onClick={() => navigate('/workspace', { replace: true })}
          >
            {t('onboardingFlow.chooseYourWorkspace', 'Choose Your Workspace')}
          </Button>
        </div>
      </Card>
    );
  }

  const postalRule = POSTAL_CODE_RULES[countryCode] || null;
  const postalHint = postalRule?.hint || '';
  const postalOptional = postalRule ? Boolean(postalRule.optional) : true;
  const progressStepIndex = Math.min(step, 5);
  const localizedSteps = STEP_DEFS.map((item) => ({
    ...item,
    label: t(`onboardingFlow.stepLabels.${item.key}`, item.fallback),
  }));
  const localizedGenderOptions = GENDER_OPTIONS.map((opt) => ({
    value: opt.value,
    label: t(
      `onboardingFlow.genderOptions.${opt.value || 'UNSPECIFIED'}`,
      opt.label
    ),
  }));
  const localizedEducationOptions = EDUCATION_QUALIFICATIONS.map((opt) => ({
    value: opt.value,
    label: t(`onboardingFlow.educationOptions.${opt.value}`, opt.label),
  }));
  const localizedExperienceOptions = EXPERIENCE_BANDS.map((opt) => ({
    value: opt.value,
    label: t(`onboardingFlow.experienceOptions.${opt.value}`, opt.label),
  }));
  const localizedPayFreqOptions = PAY_FREQUENCY_OPTIONS.map((opt) => ({
    value: opt.value,
    label: t(`onboardingFlow.payFreqOptions.${opt.value}`, opt.label),
  }));
  const selectorLanguages =
    Array.isArray(interfaceLanguages) && interfaceLanguages.length > 0
      ? interfaceLanguages
      : FALLBACK_LANGUAGES;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="ws-heading-display text-2xl font-bold text-[var(--ws-text)] sm:text-3xl">
            {t('onboardingFlow.pageTitle', "Let's Build Your Profile")}
          </h1>
          <p className="mt-1 text-sm text-[var(--ws-text-muted)]">
            {t(
              'onboardingFlow.pageSubtitle',
              'Complete these quick steps once so WORKSPHERE can tailor opportunities and workspace tools for you.'
            )}
          </p>
        </div>
        {isOnboardingComplete ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            rightIcon={ArrowRight}
            onClick={() => navigate('/workspace')}
          >
            {t('onboardingFlow.chooseWorkspaceBtn', 'Choose Workspace')}
          </Button>
        ) : null}
      </div>

      {/* 5-Step Progress Indicator */}
      <nav
        aria-label={t('onboardingFlow.progressAria', 'Profile onboarding progress')}
        className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-4"
      >
        <div className="mb-3 flex items-center justify-between text-xs font-medium text-[var(--ws-text-muted)]">
          <span>
            {step === REVIEW_STEP
              ? t('onboardingFlow.finalReview', 'Final Review')
              : t('onboardingFlow.stepOf', 'Step {current} of {total}', {
                  current: progressStepIndex,
                  total: localizedSteps.length,
                })}
          </span>
          <span>
            {step === REVIEW_STEP
              ? '100%'
              : `${Math.round((progressStepIndex / localizedSteps.length) * 100)}%`}
          </span>
        </div>
        <div className="grid grid-cols-5 gap-2">
          {localizedSteps.map((item) => {
            const isDone = step > item.id;
            const isCurrent = step === item.id;
            return (
              <div key={item.id} className="space-y-1.5">
                <div
                  className={cn(
                    'h-1.5 w-full rounded-full transition-colors',
                    isDone || isCurrent ? 'bg-[var(--ws-accent)]' : 'bg-[var(--ws-border)]'
                  )}
                />
                <div className="flex items-center gap-1.5">
                  <span
                    className={cn(
                      'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
                      isDone
                        ? 'bg-[var(--ws-success-bg)] text-[var(--ws-success-text)]'
                        : isCurrent
                          ? 'bg-[var(--ws-accent)] text-white'
                          : 'bg-[var(--ws-surface-subtle)] text-[var(--ws-text-muted)]'
                    )}
                  >
                    {isDone ? <Check className="h-3 w-3" /> : item.id}
                  </span>
                  <span
                    className={cn(
                      'hidden truncate text-xs font-medium sm:inline',
                      isCurrent ? 'text-[var(--ws-text)]' : 'text-[var(--ws-text-muted)]'
                    )}
                  >
                    {item.label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </nav>

      {stepError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-3.5 text-sm text-[var(--ws-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{stepError}</p>
        </div>
      ) : null}

      <form onSubmit={handleCompleteProfile}>
        {/* STEP 1: PERSONAL INFORMATION */}
        {step === 1 ? (
          <Card padding="lg" className="space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-[var(--ws-text)]">
                {t('onboardingFlow.step1Title', '1. Personal Information')}
              </h2>
              <p className="mt-1 text-sm text-[var(--ws-text-muted)]">
                {t('onboardingFlow.requiredHint', 'Fields marked with * are required.')}
              </p>
            </div>

            {/* Optional Profile Photograph */}
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)]">
                {photoDataUrl ? (
                  <img
                    src={photoDataUrl}
                    alt={t('onboardingFlow.profilePreviewAlt', 'Profile preview')}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <User className="h-7 w-7 text-[var(--ws-text-muted)]" />
                )}
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ws-text)] hover:bg-[var(--ws-surface-subtle)]">
                    <Camera className="h-3.5 w-3.5" />
                    {photoDataUrl
                      ? t('onboardingFlow.changePhoto', 'Change Photo')
                      : t('onboardingFlow.uploadPhoto', 'Upload Photo (Optional)')}
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp"
                      onChange={handlePhotoUpload}
                      className="sr-only"
                    />
                  </label>
                  {photoDataUrl ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      leftIcon={Trash2}
                      onClick={() => setPhotoDataUrl('')}
                    >
                      {t('common.remove', 'Remove')}
                    </Button>
                  ) : null}
                </div>
                <p className="text-xs text-[var(--ws-text-muted)]">
                  {t('onboardingFlow.photoHint', 'JPG, PNG, or WEBP up to 5 MB.')}
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Input
                  label={t('onboardingFlow.fullNameLabel', 'Full name *')}
                  name="fullName"
                  placeholder={t('onboardingFlow.fullNamePlaceholder', 'Enter your full name')}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>

              <div>
                <Input
                  label={t('onboardingFlow.dobLabel', 'Date of birth *')}
                  name="dateOfBirth"
                  type="date"
                  max={TODAY_ISO}
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  required
                />
                {calculatedAge !== null ? (
                  <p className="mt-1 text-xs font-medium text-[var(--ws-accent-text)]">
                    {t('onboardingFlow.ageYears', 'Age: {age} years', {
                      age: calculatedAge,
                    })}
                  </p>
                ) : null}
              </div>

              <Select
                label={t('onboardingFlow.genderLabel', 'Gender (optional)')}
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                options={localizedGenderOptions}
              />

              <div>
                <Input
                  label={t('onboardingFlow.emailLabel', 'Email address')}
                  type="email"
                  value={accountEmail}
                  disabled={isEmailVerified}
                  readOnly
                  hint={
                    isEmailVerified
                      ? t(
                          'onboardingFlow.emailVerifiedHint',
                          'Populated from your verified sign-in account.'
                        )
                      : t(
                          'onboardingFlow.emailPendingHint',
                          'Email verification is pending.'
                        )
                  }
                />
              </div>

              <Input
                label={t('onboardingFlow.phoneLabel', 'Phone number *')}
                type="tel"
                name="phone"
                placeholder={t('onboardingFlow.phonePlaceholder', 'e.g., +91 98765 43210')}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </div>
          </Card>
        ) : null}

        {/* STEP 2: LOCATION */}
        {step === 2 ? (
          <Card padding="lg" className="space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-[var(--ws-text)]">
                {t('onboardingFlow.step2Title', '2. Location')}
              </h2>
              <p className="mt-1 text-sm text-[var(--ws-text-muted)]">
                {t(
                  'onboardingFlow.step2Subtitle',
                  'Used to show local, regional, or remote opportunities in your area.'
                )}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <SearchableSelect
                name="countryCode"
                label={t('onboardingFlow.countryLabel', 'Country *')}
                value={countryCode}
                onChange={(eventOrValue) => {
                  const nextCode = extractSelectValue(eventOrValue, '');
                  setCountryCode(nextCode);
                }}
                options={countryOptions}
                placeholder={t(
                  'onboardingFlow.selectCountryPlaceholder',
                  'Select country...'
                )}
              />

              <Select
                label={t('onboardingFlow.preferredLanguageLabel', 'Preferred language *')}
                value={normalizeInterfaceLanguageTag(preferredLanguage)}
                onChange={(e) => {
                  const nextLang = normalizeInterfaceLanguageTag(e.target.value);
                  setPreferredLanguage(nextLang);
                  setLanguagePreference(nextLang).catch(() => {});
                }}
                options={selectorLanguages.map((l) => ({
                  value: l.language_tag,
                  label: localizeLanguageOptionLabel(l, language, selectorLanguages),
                }))}
              />

              <Input
                label={t('onboardingFlow.stateLabel', 'State / Province *')}
                placeholder={t('onboardingFlow.statePlaceholder', 'e.g., Telangana, California')}
                value={stateRegion}
                onChange={(e) => setStateRegion(e.target.value)}
                required
              />

              <Input
                label={t('onboardingFlow.cityLabel', 'City *')}
                placeholder={t('onboardingFlow.cityPlaceholder', 'e.g., Hyderabad, Austin')}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                required
              />

              <div className="sm:col-span-2">
                <Input
                  label={
                    postalOptional
                      ? t('onboardingFlow.postalOptionalLabel', 'Postal code (optional)')
                      : t('onboardingFlow.postalLabel', 'Postal code')
                  }
                  placeholder={t('onboardingFlow.postalPlaceholder', 'Enter postal / ZIP code')}
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  hint={postalHint || undefined}
                />
              </div>
            </div>
          </Card>
        ) : null}

        {/* STEP 3: EDUCATION & BACKGROUND */}
        {step === 3 ? (
          <Card padding="lg" className="space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-[var(--ws-text)]">
                {t('onboardingFlow.step3Title', '3. Education & Background')}
              </h2>
              <p className="mt-1 text-sm text-[var(--ws-text-muted)]">
                {t(
                  'onboardingFlow.step3Subtitle',
                  'Share whatever applies to your work background. School details are always optional for skilled trades or daily-wage roles.'
                )}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label={t(
                  'onboardingFlow.highestEduLabel',
                  'Highest education qualification'
                )}
                value={educationLevel}
                onChange={(e) => setEducationLevel(e.target.value)}
                options={localizedEducationOptions}
              />

              <Select
                label={t('onboardingFlow.workExpLabel', 'Work experience')}
                value={experienceBand}
                onChange={(e) => setExperienceBand(e.target.value)}
                options={localizedExperienceOptions}
              />

              <Input
                label={t(
                  'onboardingFlow.institutionLabel',
                  'Institution name (optional)'
                )}
                placeholder={t(
                  'onboardingFlow.institutionPlaceholder',
                  'School, ITI, college, or training center'
                )}
                value={institutionName}
                onChange={(e) => setInstitutionName(e.target.value)}
              />

              <Input
                label={t(
                  'onboardingFlow.fieldOfStudyLabel',
                  'Field of study / Trade (optional)'
                )}
                placeholder={t(
                  'onboardingFlow.fieldOfStudyPlaceholder',
                  'e.g., Electrical, Commerce, Computer Science'
                )}
                value={fieldOfStudy}
                onChange={(e) => setFieldOfStudy(e.target.value)}
              />

              <div className="sm:col-span-2">
                <label
                  htmlFor="onboarding-bio"
                  className="mb-1.5 block text-sm font-medium text-[var(--ws-text)]"
                >
                  {t(
                    'onboardingFlow.bioLabel',
                    'Short professional introduction (optional)'
                  )}
                </label>
                <textarea
                  id="onboarding-bio"
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder={t(
                    'onboardingFlow.bioPlaceholder',
                    'Briefly describe your strengths, work reliability, or hiring focus...'
                  )}
                  className="block w-full rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3.5 py-2.5 text-sm text-[var(--ws-text)] placeholder:text-[var(--ws-text-subtle)] focus:border-[var(--ws-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--ws-focus-ring)]/20"
                />
              </div>
            </div>
          </Card>
        ) : null}

        {/* STEP 4: SKILLS & INTERESTS */}
        {step === 4 ? (
          <Card padding="lg" className="space-y-6">
            <div>
              <h2 className="text-lg font-semibold text-[var(--ws-text)]">
                {t('onboardingFlow.step4Title', '4. Skills & Interests')}
              </h2>
              <p className="mt-1 text-sm text-[var(--ws-text-muted)]">
                {t(
                  'onboardingFlow.step4Subtitle',
                  'Select multiple skills and work categories, or add your own custom tags.'
                )}
              </p>
            </div>

            {/* Skills */}
            <div className="space-y-3 border-b border-[var(--ws-border)] pb-6">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[var(--ws-text)]">
                  {t(
                    'onboardingFlow.skillsSelected',
                    'Skills * ({count} selected)',
                    { count: selectedSkills.length }
                  )}
                </h3>
              </div>

              {selectedSkills.length > 0 ? (
                <div
                  className="flex flex-wrap gap-2"
                  aria-label={t('onboardingFlow.selectedSkillsAria', 'Selected skills')}
                >
                  {selectedSkills.map((skill) => {
                    const displayName = localizeSkill(skill, language).name || skill.name;
                    return (
                      <span
                        key={skill.name}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ws-accent-border)] bg-[var(--ws-accent-subtle)] px-3 py-1 text-xs font-medium text-[var(--ws-accent-text)]"
                      >
                        {displayName}
                        <button
                          type="button"
                          aria-label={t(
                            'onboardingFlow.removeSkillAria',
                            'Remove skill {name}',
                            { name: displayName }
                          )}
                          onClick={() => toggleSkill(skill)}
                          className="rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label={t('onboardingFlow.searchSkillsLabel', 'Search skills')}
                  leftIcon={Search}
                  placeholder={t(
                    'onboardingFlow.searchSkillsPlaceholder',
                    'Search React, Driving, Plumbing...'
                  )}
                  value={skillQuery}
                  onChange={(e) => setSkillQuery(e.target.value)}
                />
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <Input
                      label={t('onboardingFlow.customSkillLabel', 'Custom skill')}
                      placeholder={t(
                        'onboardingFlow.customSkillPlaceholder',
                        'Type a custom skill'
                      )}
                      value={customSkillInput}
                      onChange={(e) => setCustomSkillInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomSkill();
                        }
                      }}
                    />
                  </div>
                  <Button type="button" variant="outline" leftIcon={Plus} onClick={handleAddCustomSkill}>
                    {t('common.add', 'Add')}
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {availableSkillsList.map((skill) => {
                  const selected = selectedSkills.some(
                    (s) => s.name.toLowerCase() === skill.name.toLowerCase()
                  );
                  const displayName = localizeSkill(skill, language).name || skill.name;
                  return (
                    <button
                      key={skill.id}
                      type="button"
                      onClick={() => toggleSkill(skill)}
                      className={cn(
                        'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                        selected
                          ? 'border-[var(--ws-accent)] bg-[var(--ws-accent-subtle)] text-[var(--ws-accent-text)]'
                          : 'border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] text-[var(--ws-text-secondary)] hover:border-[var(--ws-border-strong)]'
                      )}
                    >
                      {selected ? '✓ ' : '+ '}
                      {displayName}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Interests */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-[var(--ws-text)]">
                {t(
                  'onboardingFlow.interestsSelected',
                  'Work Categories & Interests * ({count} selected)',
                  { count: selectedInterests.length }
                )}
              </h3>

              {selectedInterests.length > 0 ? (
                <div
                  className="flex flex-wrap gap-2"
                  aria-label={t('onboardingFlow.selectedInterestsAria', 'Selected interests')}
                >
                  {selectedInterests.map((interest) => {
                    const displayName =
                      localizeInterest(interest, language).name || interest.name;
                    return (
                      <span
                        key={interest.name}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ws-border-strong)] bg-[var(--ws-surface-subtle)] px-3 py-1 text-xs font-medium text-[var(--ws-text)]"
                      >
                        {displayName}
                        <button
                          type="button"
                          aria-label={t(
                            'onboardingFlow.removeInterestAria',
                            'Remove interest {name}',
                            { name: displayName }
                          )}
                          onClick={() => toggleInterest(interest)}
                          className="rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                {availableInterestsList.map((item) => {
                  const selected = selectedInterests.some(
                    (i) => i.name.toLowerCase() === item.name.toLowerCase()
                  );
                  const displayName = localizeInterest(item, language).name || item.name;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleInterest(item)}
                      className={cn(
                        'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                        selected
                          ? 'border-[var(--ws-accent)] bg-[var(--ws-accent-subtle)] text-[var(--ws-accent-text)]'
                          : 'border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]'
                      )}
                    >
                      {selected ? '✓ ' : ''}
                      {displayName}
                    </button>
                  );
                })}
              </div>

              <div className="flex max-w-md items-end gap-2 pt-1">
                <div className="flex-1">
                  <Input
                    label={t('onboardingFlow.customInterestLabel', 'Custom interest')}
                    placeholder={t(
                      'onboardingFlow.customInterestPlaceholder',
                      'Type another work category'
                    )}
                    value={customInterestInput}
                    onChange={(e) => setCustomInterestInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomInterest();
                      }
                    }}
                  />
                </div>
                <Button type="button" variant="outline" leftIcon={Plus} onClick={handleAddCustomInterest}>
                  {t('common.add', 'Add')}
                </Button>
              </div>
            </div>
          </Card>
        ) : null}

        {/* STEP 5: WORK PREFERENCES */}
        {step === 5 ? (
          <Card padding="lg" className="space-y-6">
            <div>
              <h2 className="text-lg font-semibold text-[var(--ws-text)]">
                {t('onboardingFlow.step5Title', '5. Work Preferences')}
              </h2>
              <p className="mt-1 text-sm text-[var(--ws-text-muted)]">
                {t(
                  'onboardingFlow.step5Subtitle',
                  'Select your preferred employment types, availability, work setting, and optional salary range.'
                )}
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium text-[var(--ws-text)]">
                {t('onboardingFlow.employmentTypeLabel', 'Employment type *')}
              </label>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {WORK_PREF_TYPES.map((opt) => {
                  const active = workTypes.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleWorkType(opt.value)}
                      className={cn(
                        'flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer',
                        active
                          ? 'border-[var(--ws-accent)] bg-[var(--ws-accent-subtle)] text-[var(--ws-accent-text)]'
                          : 'border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]'
                      )}
                    >
                      <span>{t(`enums.${opt.value}`, opt.label)}</span>
                      {active ? <Check className="h-4 w-4" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium text-[var(--ws-text)]">
                {t('onboardingFlow.availabilityLabel', 'Availability')}
              </label>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {WORK_PREF_AVAILABILITY.map((opt) => {
                  const active = availability === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setAvailability(opt.value)}
                      className={cn(
                        'rounded-lg border px-3.5 py-2.5 text-start text-sm font-medium transition-colors cursor-pointer',
                        active
                          ? 'border-[var(--ws-accent)] bg-[var(--ws-accent-subtle)] text-[var(--ws-accent-text)]'
                          : 'border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]'
                      )}
                    >
                      {t(
                        `onboardingFlow.availabilityOptions.${opt.value}`,
                        opt.label === 'Available now' ? 'Available immediately' : opt.label
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <label className="block text-sm font-medium text-[var(--ws-text)]">
                {t('onboardingFlow.workLocationPrefLabel', 'Work location preference')}
              </label>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {WORK_PREF_LOCATIONS.map((opt) => {
                  const active = workMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setWorkMode(opt.value)}
                      className={cn(
                        'rounded-lg border px-3.5 py-2.5 text-start text-sm font-medium transition-colors cursor-pointer',
                        active
                          ? 'border-[var(--ws-accent)] bg-[var(--ws-accent-subtle)] text-[var(--ws-accent-text)]'
                          : 'border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]'
                      )}
                    >
                      {t(`enums.${opt.value}`, opt.label)}
                    </button>
                  );
                })}
              </div>

              <label className="flex items-center gap-2.5 pt-1 text-sm text-[var(--ws-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={willingToRelocate}
                  onChange={(e) => setWillingToRelocate(e.target.checked)}
                />
                <span>
                  {t(
                    'onboardingFlow.willingToRelocate',
                    'Willing to relocate for suitable work'
                  )}
                </span>
              </label>
            </div>

            <div className="space-y-3 border-t border-[var(--ws-border)] pt-4">
              <label className="block text-sm font-medium text-[var(--ws-text)]">
                {t(
                  'onboardingFlow.expectedPayLabel',
                  'Expected salary or wage range (optional)'
                )}
              </label>
              <div className="grid gap-3 sm:grid-cols-4">
                <SearchableSelect
                  name="expectedPayCurrency"
                  label={t('onboardingFlow.currencyLabel', 'Currency (ISO 4217)')}
                  value={expectedPayCurrency}
                  onChange={(eventOrValue) => {
                    const nextCode = normalizeIsoCurrencyCode(
                      extractSelectValue(eventOrValue, '')
                    );
                    setExpectedPayCurrency(nextCode || 'USD');
                  }}
                  options={SUPPORTED_CURRENCIES.map((c) => ({
                    value: c.currency_code,
                    label: `${c.currency_code} — ${c.currency_name}`,
                    keywords: `${c.currency_code} ${c.currency_name} ${c.symbol || ''}`,
                  }))}
                  placeholder={t(
                    'onboardingFlow.selectCurrencyPlaceholder',
                    'Select ISO currency...'
                  )}
                />
                <Input
                  label={t('onboardingFlow.minimumLabel', 'Minimum')}
                  type="number"
                  min="0"
                  step="any"
                  placeholder={t('attrUi.expectedMinPlaceholder', 'e.g., 20000')}
                  value={expectedPayMin}
                  onChange={(e) => setExpectedPayMin(e.target.value)}
                />
                <Input
                  label={t('onboardingFlow.maximumLabel', 'Maximum')}
                  type="number"
                  min="0"
                  step="any"
                  placeholder={t('attrUi.expectedMaxPlaceholder', 'e.g., 35000')}
                  value={expectedPayMax}
                  onChange={(e) => setExpectedPayMax(e.target.value)}
                />
                <Select
                  label={t('onboardingFlow.payFrequencyLabel', 'Pay frequency')}
                  value={expectedPayFrequency}
                  onChange={(e) => setExpectedPayFrequency(e.target.value)}
                  options={localizedPayFreqOptions}
                />
              </div>
              {(expectedPayMin !== '' || expectedPayMax !== '') ? (
                <p className="text-xs font-medium text-[var(--ws-accent-text)]">
                  {t('onboardingFlow.formattedPreview', 'Formatted preview:')}{' '}
                  {formatSalaryRange({
                    salaryMin: expectedPayMin,
                    salaryMax: expectedPayMax,
                    currencyCode: expectedPayCurrency,
                    paymentFrequency: expectedPayFrequency,
                  })}
                  {expectedPayMin !== '' && expectedPayMax === ''
                    ? ` (${formatCurrency(expectedPayMin, expectedPayCurrency)})`
                    : ''}
                </p>
              ) : null}
            </div>
          </Card>
        ) : null}

        {/* STEP 6: FINAL REVIEW BEFORE COMPLETION */}
        {step === REVIEW_STEP ? (
          <Card padding="lg" className="space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-[var(--ws-text)]">
                {t('onboardingFlow.reviewTitle', 'Review Your Profile')}
              </h2>
              <p className="mt-1 text-sm text-[var(--ws-text-muted)]">
                {t(
                  'onboardingFlow.reviewSubtitle',
                  'Confirm your details below before choosing your WORKSPHERE workspace.'
                )}
              </p>
            </div>

            <div className="divide-y divide-[var(--ws-border)] rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-4 text-sm">
              <div className="flex items-start justify-between gap-3 py-3.5">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ws-text-muted)]">
                    {t('onboardingFlow.reviewPersonal', 'Personal Information')}
                  </p>
                  <p className="mt-1 font-medium text-[var(--ws-text)]">
                    {fullName}{' '}
                    {calculatedAge !== null
                      ? `• ${t('onboardingFlow.ageShort', '{age} yrs', { age: calculatedAge })}`
                      : ''}
                  </p>
                  <p className="text-xs text-[var(--ws-text-muted)]">
                    {accountEmail} • {phone}
                  </p>
                </div>
                <Button type="button" variant="ghost" size="sm" leftIcon={Edit3} onClick={() => goToStep(1)}>
                  {t('buttons.edit', 'Edit')}
                </Button>
              </div>

              <div className="flex items-start justify-between gap-3 py-3.5">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ws-text-muted)]">
                    {t('onboardingFlow.reviewLocation', 'Location & Language')}
                  </p>
                  <p className="mt-1 font-medium text-[var(--ws-text)]">
                    {[city, stateRegion, localizeCountryName(countryCode, language), postalCode]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                  <p className="text-xs text-[var(--ws-text-muted)]">
                    {t('onboardingFlow.reviewPreferredLang', 'Preferred Language: {lang}', {
                      lang: preferredLanguage.toUpperCase(),
                    })}
                  </p>
                </div>
                <Button type="button" variant="ghost" size="sm" leftIcon={Edit3} onClick={() => goToStep(2)}>
                  {t('buttons.edit', 'Edit')}
                </Button>
              </div>

              <div className="flex items-start justify-between gap-3 py-3.5">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ws-text-muted)]">
                    {t('onboardingFlow.reviewBackground', 'Background')}
                  </p>
                  <p className="mt-1 font-medium text-[var(--ws-text)]">
                    {localizedEducationOptions.find((e) => e.value === educationLevel)?.label} •{' '}
                    {localizedExperienceOptions.find((e) => e.value === experienceBand)?.label}
                  </p>
                  {bio ? <p className="mt-0.5 text-xs text-[var(--ws-text-muted)]">{bio}</p> : null}
                </div>
                <Button type="button" variant="ghost" size="sm" leftIcon={Edit3} onClick={() => goToStep(3)}>
                  {t('buttons.edit', 'Edit')}
                </Button>
              </div>

              <div className="flex items-start justify-between gap-3 py-3.5">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ws-text-muted)]">
                    {t('onboardingFlow.reviewSkills', 'Skills & Interests')}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedSkills.map((s) => (
                      <Badge key={s.name} variant="primary">
                        {localizeSkill(s, language).name || s.name}
                      </Badge>
                    ))}
                    {selectedInterests.map((i) => (
                      <Badge key={i.name} variant="neutral">
                        {localizeInterest(i, language).name || i.name}
                      </Badge>
                    ))}
                  </div>
                </div>
                <Button type="button" variant="ghost" size="sm" leftIcon={Edit3} onClick={() => goToStep(4)}>
                  {t('buttons.edit', 'Edit')}
                </Button>
              </div>

              <div className="flex items-start justify-between gap-3 py-3.5">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ws-text-muted)]">
                    {t('onboardingFlow.reviewPrefs', 'Work Preferences')}
                  </p>
                  <p className="mt-1 font-medium text-[var(--ws-text)]">
                    {workTypes.map((w) => t(`enums.${w}`, w)).join(', ')} •{' '}
                    {t(`enums.${workMode}`, workMode)}
                    {willingToRelocate
                      ? ` • ${t('onboardingFlow.openToRelocation', 'Open to relocation')}`
                      : ''}
                  </p>
                  {(expectedPayMin || expectedPayMax) ? (
                    <p className="text-xs text-[var(--ws-text-muted)]">
                      {t('onboardingFlow.expectedPaySummary', 'Expected Pay: {range}', {
                        range: formatSalaryRange({
                          salaryMin: expectedPayMin,
                          salaryMax: expectedPayMax,
                          currencyCode: expectedPayCurrency,
                          paymentFrequency: expectedPayFrequency,
                        }),
                      })}
                    </p>
                  ) : null}
                </div>
                <Button type="button" variant="ghost" size="sm" leftIcon={Edit3} onClick={() => goToStep(5)}>
                  {t('buttons.edit', 'Edit')}
                </Button>
              </div>
            </div>

            {/* Optional First-Time Account Verification */}
            {(() => {
              const acctReqs = resolveClientAccountRequirements({
                hasWorkerRole: true,
                hasRecruiterRole: roles.includes('RECRUITER'),
                countryCode,
                jurisdiction: city || stateRegion,
              });
              return (
                <div className="space-y-3 border-t border-[var(--ws-border)] pt-4">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--ws-text)]">
                      {t(
                        'onboardingFlow.optionalVerifTitle',
                        'Account Verification (Optional Now)'
                      )}
                    </h3>
                    <p className="mt-0.5 text-xs text-[var(--ws-text-muted)]">
                      {t(
                        'onboardingFlow.optionalVerifDesc',
                        'You can finish onboarding now and verify anytime later. Requirements adapt automatically to {country}.',
                        { country: localizeCountryName(countryCode, language) || acctReqs.countryName }
                      )}
                    </p>
                  </div>
                  <ContextualVerificationPanel
                    requirements={acctReqs.requirements}
                    records={onboardingVerifs.records}
                    documentStorageConfigured={onboardingVerifs.documentStorageConfigured}
                    countryCode={countryCode}
                    jurisdiction={city || stateRegion}
                    compact
                    onSubmitted={async () => {
                      const refreshed = await fetchMyVerifications(userId).catch(() => null);
                      if (refreshed) setOnboardingVerifs(refreshed);
                    }}
                  />
                </div>
              );
            })()}
          </Card>
        ) : null}

        {/* Footer Actions */}
        <div className="mt-5 flex items-center justify-between gap-3">
          {step > 1 ? (
            <Button type="button" variant="outline" leftIcon={ArrowLeft} onClick={handleBack}>
              {t('buttons.back', 'Back')}
            </Button>
          ) : (
            <span />
          )}

          {step < REVIEW_STEP ? (
            <Button key="next-step" type="button" variant="primary" rightIcon={ArrowRight} onClick={handleNext}>
              {step === 5
                ? t('onboardingFlow.reviewProfileBtn', 'Review Profile')
                : t('buttons.continue', 'Continue')}
            </Button>
          ) : (
            <Button key="complete-profile" type="submit" variant="primary" isLoading={isSaving} leftIcon={CheckCircle2}>
              {t('onboardingFlow.completeProfileBtn', 'Complete Profile')}
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
