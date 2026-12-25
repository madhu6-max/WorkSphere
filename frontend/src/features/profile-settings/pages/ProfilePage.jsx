import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Circle,
  Eye,
  FileText,
  Info,
  MapPin,
  Phone,
  Save,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { AccordionSection } from '../../../shared/components/common/AccordionSection';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { Input } from '../../../shared/components/common/Input';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { SearchableMultiSelect } from '../../../shared/components/common/SearchableMultiSelect';
import { SearchableSelect } from '../../../shared/components/common/SearchableSelect';
import { Select } from '../../../shared/components/common/Select';
import { ContextualHelp } from '../../help-support/components/ContextualHelp';
import { TrustAndReviewsSection } from '../../verification/components/TrustAndReviewsSection';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  EMPLOYMENT_TYPE_OPTIONS,
  EXPERIENCE_LEVEL_OPTIONS,
  SKILL_LEVEL_OPTIONS,
} from '../../onboarding/services/onboardingService';
import {
  DAYS_OF_WEEK,
  WORKER_AVAILABILITY_STATUSES,
  computeWorkerCompletionFromDb,
  fetchWorkerProfileEditorData,
  removeWorkerAvailability,
  saveWorkerProfileDetails,
  saveWorkerSkillsAndInterests,
} from '../services/profileService';
import {
  SUPPORTED_CURRENCIES,
  formatDate,
  formatEnumLabel,
  formatSalaryRange,
} from '../../../shared/utils/formatters';
import {
  extractSelectValue,
  normalizeIsoCurrencyCode,
} from '../../../shared/utils/currencyUtils';
import { getPrototypeUserAccount } from '../services/prototypeStore';
import {
  createSignedResumeUrl,
  deleteMyResume,
  uploadMyResume,
} from '../../applications/services/resumeService';
import { removeMyAvatar, uploadMyAvatar } from '../services/avatarService';
import { cn } from '../../../shared/utils/cn';
import { filterSupportedInterfaceLanguages, normalizeInterfaceLanguageTag } from '../../../shared/utils/languageUtils';
import {
  localizeCountryName,
  localizeLanguageOptionLabel,
  localizeSkill,
  mapLocalizedCategoryPickerItems,
  mapLocalizedInterests,
  mapLocalizedSkills,
} from '../../../shared/utils/referenceLocalization';

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Complete Worker Profile Editor (/profile) backed by profiles, worker_profiles,
 * worker_availability, user_skills, user_interests, saved_searches, and private resumes.
 */
export function ProfilePage() {
  const { user, profile, workerProfile, refreshAccountData } = useAuth();
  const { t, language } = useLanguage();
  const userId = user?.id;

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [catalogues, setCatalogues] = useState({
    skills: [],
    interests: [],
    countries: [],
    languages: [],
    jobCategories: [],
  });

  // Saved DB snapshots for completion calculation
  const [savedCounts, setSavedCounts] = useState({
    skillCount: 0,
    interestCount: 0,
    availability: null,
  });

  // Track existing IDs in DB for safe diffing
  const [existingSkillIds, setExistingSkillIds] = useState([]);
  const [existingInterestIds, setExistingInterestIds] = useState([]);
  const [existingAvailabilityId, setExistingAvailabilityId] = useState(null);
  const [existingCategorySearchId, setExistingCategorySearchId] = useState(null);

  // Personal info state
  const [fullName, setFullName] = useState(() => profile?.full_name || '');
  const [phone, setPhone] = useState(() => profile?.phone || '');
  const [countryCode, setCountryCode] = useState(() => profile?.country_code || '');
  const [preferredLanguage, setPreferredLanguage] = useState(
    () => profile?.preferred_language || 'en'
  );

  // Professional & availability state
  const [bio, setBio] = useState(() => workerProfile?.bio || '');
  const [experienceYears, setExperienceYears] = useState(() =>
    String(workerProfile?.experience_years ?? '0')
  );
  const [preferredCountry, setPreferredCountry] = useState(
    () => workerProfile?.preferred_country || ''
  );
  const [preferredCity, setPreferredCity] = useState(
    () => workerProfile?.preferred_city || ''
  );
  const [preferredJobTypes, setPreferredJobTypes] = useState(() =>
    Array.isArray(workerProfile?.preferred_job_types)
      ? workerProfile.preferred_job_types
      : []
  );
  const [willingToRelocate, setWillingToRelocate] = useState(() =>
    Boolean(workerProfile?.willing_to_relocate)
  );
  const [profileVisibility, setProfileVisibility] = useState(() =>
    workerProfile?.profile_visibility !== false
  );
  const [selectedCategoryIds, setSelectedCategoryIds] = useState([]);

  const protoAccount = userId ? getPrototypeUserAccount(userId) : null;
  const [expectedPayCurrency, setExpectedPayCurrency] = useState(
    () => normalizeIsoCurrencyCode(protoAccount?.workPreferences?.expectedPayCurrency) || 'USD'
  );
  const [expectedPayMin, setExpectedPayMin] = useState(
    () => protoAccount?.workPreferences?.expectedPayMin ?? ''
  );
  const [expectedPayMax, setExpectedPayMax] = useState(
    () => protoAccount?.workPreferences?.expectedPayMax ?? ''
  );
  const [expectedPayFrequency, setExpectedPayFrequency] = useState(
    () => protoAccount?.workPreferences?.expectedPayFrequency || 'MONTHLY'
  );

  const [availabilityStatus, setAvailabilityStatus] = useState(
    () => workerProfile?.availability_status || 'AVAILABLE'
  );
  const [availableFrom, setAvailableFrom] = useState('');
  const [availableUntil, setAvailableUntil] = useState('');
  const [preferredDays, setPreferredDays] = useState([]);
  const [preferredHours, setPreferredHours] = useState('');

  // Skills & interests state
  const [selectedSkills, setSelectedSkills] = useState([]);
  const [selectedInterestIds, setSelectedInterestIds] = useState([]);

  // Resumes state
  const [resumes, setResumes] = useState([]);
  const [isUploadingResume, setIsUploadingResume] = useState(false);
  const [busyResumeId, setBusyResumeId] = useState(null);
  const [isUpdatingAvatar, setIsUpdatingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const [avatarSuccess, setAvatarSuccess] = useState('');
  const [resumeError, setResumeError] = useState('');
  const [resumeSuccess, setResumeSuccess] = useState('');

  // Section save states
  const [isSavingDetails, setIsSavingDetails] = useState(false);
  const [isRemovingAvailability, setIsRemovingAvailability] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [detailsSuccess, setDetailsSuccess] = useState('');

  const [isSavingSkills, setIsSavingSkills] = useState(false);
  const [skillsError, setSkillsError] = useState('');
  const [skillsSuccess, setSkillsSuccess] = useState('');

  const applyFetchedData = useCallback((data) => {
    setCatalogues({
      skills: data.skills,
      interests: data.interests,
      countries: data.countries,
      languages: data.languages,
      jobCategories: data.jobCategories,
    });

    const initialSkillIds = data.existingUserSkills.map((s) => s.skill_id);
    const initialInterestIds = data.existingUserInterests.map((i) => i.interest_id);
    setExistingSkillIds(initialSkillIds);
    setExistingInterestIds(initialInterestIds);
    setSelectedSkills(
      data.existingUserSkills.map((s) => ({
        skill_id: s.skill_id,
        skill_level: s.skill_level || 'INTERMEDIATE',
        years_experience: s.years_experience ?? 0,
      }))
    );
    setSelectedInterestIds(initialInterestIds);
    setSelectedCategoryIds(data.existingCategoryIds || []);
    setExistingCategorySearchId(data.existingCategorySearchId);

    if (data.availability) {
      setExistingAvailabilityId(data.availability.id);
      setAvailabilityStatus(data.availability.availability_status || 'AVAILABLE');
      setAvailableFrom(data.availability.available_from || '');
      setAvailableUntil(data.availability.available_until || '');
      setPreferredDays(
        Array.isArray(data.availability.preferred_days)
          ? data.availability.preferred_days
          : []
      );
      setPreferredHours(data.availability.preferred_hours || '');
    } else {
      setExistingAvailabilityId(null);
      setAvailabilityStatus(data.workerProfile?.availability_status || '');
      setAvailableFrom('');
      setAvailableUntil('');
      setPreferredDays([]);
      setPreferredHours('');
    }

    setSavedCounts({
      skillCount: initialSkillIds.length,
      interestCount: initialInterestIds.length,
      availability: data.availability,
    });
    setResumes(data.resumes || []);
  }, []);

  useEffect(() => {
    let active = true;
    if (!userId) return undefined;

    fetchWorkerProfileEditorData(userId)
      .then((data) => {
        if (!active) return;
        applyFetchedData(data);
        setLoadError('');
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err?.message || 'Unable to load worker profile data.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId, applyFetchedData]);

  // Calculated strictly from saved DB records (not unsaved form inputs)
  const completion = useMemo(
    () =>
      computeWorkerCompletionFromDb({
        profile,
        workerProfile,
        availability: savedCounts.availability,
        skillCount: savedCounts.skillCount,
        interestCount: savedCounts.interestCount,
      }),
    [profile, workerProfile, savedCounts]
  );

  const localizedSkills = useMemo(
    () => mapLocalizedSkills(catalogues.skills, language),
    [catalogues.skills, language]
  );

  const localizedInterests = useMemo(
    () => mapLocalizedInterests(catalogues.interests, language),
    [catalogues.interests, language]
  );

  const localizedCategories = useMemo(
    () => mapLocalizedCategoryPickerItems(catalogues.jobCategories, language),
    [catalogues.jobCategories, language]
  );

  const countryOptions = useMemo(
    () =>
      catalogues.countries.map((c) => ({
        value: c.country_code,
        label: `${localizeCountryName(c, language)} (${c.country_code})`,
        keywords: `${c.country_name || ''} ${c.country_code}`,
      })),
    [catalogues.countries, language]
  );

  const languageOptions = useMemo(() => {
    const allowed = filterSupportedInterfaceLanguages(catalogues.languages);
    return allowed.map((l) => ({
      value: l.language_tag,
      label: localizeLanguageOptionLabel(l, language, allowed),
    }));
  }, [catalogues.languages, language]);

  const selectedSkillIds = useMemo(
    () => selectedSkills.map((s) => s.skill_id),
    [selectedSkills]
  );

  const toggleJobType = (value) => {
    setDetailsSuccess('');
    setPreferredJobTypes((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
    );
  };

  const toggleDay = (day) => {
    setDetailsSuccess('');
    setPreferredDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const toggleCategory = (catId) => {
    setDetailsSuccess('');
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const toggleSkill = (skillId) => {
    setSkillsSuccess('');
    setSelectedSkills((prev) =>
      prev.some((s) => s.skill_id === skillId)
        ? prev.filter((s) => s.skill_id !== skillId)
        : [...prev, { skill_id: skillId, skill_level: 'INTERMEDIATE', years_experience: 0 }]
    );
  };

  const updateSkillField = (skillId, field, value) => {
    setSkillsSuccess('');
    setSelectedSkills((prev) =>
      prev.map((s) => (s.skill_id === skillId ? { ...s, [field]: value } : s))
    );
  };

  const toggleInterest = (interestId) => {
    setSkillsSuccess('');
    setSelectedInterestIds((prev) =>
      prev.includes(interestId)
        ? prev.filter((id) => id !== interestId)
        : [...prev, interestId]
    );
  };

  const handleSaveDetails = async (event) => {
    event.preventDefault();
    setDetailsError('');
    setDetailsSuccess('');

    if (!fullName.trim() || fullName.trim().length < 2) {
      setDetailsError('Full name is required (at least 2 characters).');
      return;
    }
    if (availableFrom && availableUntil && availableUntil < availableFrom) {
      setDetailsError('Availability end date cannot be earlier than start date.');
      return;
    }

    setIsSavingDetails(true);
    try {
      const saved = await saveWorkerProfileDetails({
        personal: {
          fullName,
          phone,
          countryCode,
          preferredLanguage,
        },
        professional: {
          bio,
          experienceYears,
          preferredJobTypes,
          preferredCountry,
          preferredCity,
          willingToRelocate,
          profileVisibility,
          expectedPayCurrency,
          expectedPayMin,
          expectedPayMax,
          expectedPayFrequency,
        },
        availability: {
          availabilityStatus,
          availableFrom,
          availableUntil,
          preferredDays,
          preferredHours,
        },
        selectedCategoryIds,
        existingCategorySearchId,
        existingAvailabilityId,
      });

      if (!availabilityStatus && existingAvailabilityId) {
        await removeWorkerAvailability(existingAvailabilityId);
        setExistingAvailabilityId(null);
      } else {
        setExistingAvailabilityId(saved.savedAvailabilityId);
      }
      setExistingCategorySearchId(saved.savedCategorySearchId);

      const [, freshEditorData] = await Promise.all([
        refreshAccountData(),
        fetchWorkerProfileEditorData(userId),
      ]);
      applyFetchedData(freshEditorData);
      setDetailsSuccess('Personal and professional details saved.');
    } catch (err) {
      setDetailsError(err?.message || 'Unable to save profile details.');
    } finally {
      setIsSavingDetails(false);
    }
  };

  const handleRemoveAvailability = async () => {
    setDetailsError('');
    setDetailsSuccess('');
    setIsRemovingAvailability(true);
    try {
      await removeWorkerAvailability(existingAvailabilityId);
      const [, freshEditorData] = await Promise.all([
        refreshAccountData(),
        fetchWorkerProfileEditorData(userId),
      ]);
      applyFetchedData(freshEditorData);
      setDetailsSuccess(
        'Availability schedule removed. Job matching treats unset availability neutrally without penalty.'
      );
    } catch (err) {
      setDetailsError(err?.message || 'Unable to remove availability record.');
    } finally {
      setIsRemovingAvailability(false);
    }
  };

  const handleSaveSkillsAndInterests = async (event) => {
    event.preventDefault();
    setSkillsError('');
    setSkillsSuccess('');

    if (selectedSkills.length < 1) {
      setSkillsError('At least 1 skill is mandatory and cannot be removed.');
      return;
    }
    if (selectedInterestIds.length < 1) {
      setSkillsError('At least 1 interest is mandatory and cannot be removed.');
      return;
    }

    setIsSavingSkills(true);
    try {
      await saveWorkerSkillsAndInterests({
        selectedSkills,
        selectedInterestIds,
        existingSkillIds,
        existingInterestIds,
      });

      const [, freshEditorData] = await Promise.all([
        refreshAccountData(),
        fetchWorkerProfileEditorData(userId),
      ]);
      applyFetchedData(freshEditorData);
      setSkillsSuccess('Skills and interests updated.');
    } catch (err) {
      setSkillsError(err?.message || 'Unable to save skills and interests.');
    } finally {
      setIsSavingSkills(false);
    }
  };

  const handleResumeUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setResumeError('');
    setResumeSuccess('');
    setIsUploadingResume(true);
    try {
      const created = await uploadMyResume(file);
      setResumes((prev) => [created, ...prev]);
      setResumeSuccess(`Uploaded "${created.file_name}" privately.`);
    } catch (err) {
      setResumeError(err?.message || 'Unable to upload resume.');
    } finally {
      setIsUploadingResume(false);
    }
  };

  const handleViewResume = async (resume) => {
    setResumeError('');
    try {
      const signedUrl = await createSignedResumeUrl(resume.storage_path, 60);
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setResumeError(err?.message || 'Unable to generate resume access link.');
    }
  };

  const handleDeleteResume = async (resume) => {
    setResumeError('');
    setResumeSuccess('');
    setBusyResumeId(resume.id);
    try {
      await deleteMyResume(resume);
      setResumes((prev) => prev.filter((r) => r.id !== resume.id));
      setResumeSuccess(`Deleted "${resume.file_name}".`);
    } catch (err) {
      setResumeError(err?.message || 'Unable to delete resume.');
    } finally {
      setBusyResumeId(null);
    }
  };

  const handleAvatarUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setAvatarError('');
    setAvatarSuccess('');
    setIsUpdatingAvatar(true);
    try {
      await uploadMyAvatar(file, profile?.avatar_url || null);
      await refreshAccountData();
      setAvatarSuccess(t('profile.avatarUpdated', 'Profile photo updated.'));
    } catch (err) {
      setAvatarError(err?.message || t('profile.avatarUploadErr', 'Unable to upload profile photo.'));
    } finally {
      setIsUpdatingAvatar(false);
    }
  };

  const handleAvatarRemove = async () => {
    if (!profile?.avatar_url) return;
    setAvatarError('');
    setAvatarSuccess('');
    setIsUpdatingAvatar(true);
    try {
      await removeMyAvatar(profile.avatar_url);
      await refreshAccountData();
      setAvatarSuccess(t('profile.avatarRemoved', 'Profile photo removed.'));
    } catch (err) {
      setAvatarError(err?.message || t('profile.avatarRemoveErr', 'Unable to remove profile photo.'));
    } finally {
      setIsUpdatingAvatar(false);
    }
  };

  if (isLoading) {
    return <LoadingState fullHeight label={t('profile.loadingWorker', 'Loading your worker profile...')} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('profile.workerTitle', 'Worker Profile')}
        description={t(
          'profile.workerSubtitle',
          'Keep your personal details, skills, availability, and optional resumes up to date.'
        )}
        badge={
          <Badge variant={completion.percentage === 100 ? 'success' : 'primary'}>
            {completion.percentage}% Complete
          </Badge>
        }
      />

      {loadError ? (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{loadError}</p>
        </div>
      ) : null}

      {/* Collapsible Profile Completion Checklist */}
      <AccordionSection
        id="profile-completion"
        title={t('profile.workerCompletion', 'Profile Completion')}
        subtitle={`${completion.completedCount} of ${completion.totalChecks} completed`}
        badge={
          <Badge variant={completion.percentage === 100 ? 'success' : 'primary'}>
            {completion.percentage}%
          </Badge>
        }
        headerAction={
          <ContextualHelp
            title={t('contextual.profileCompletionTitle', 'How worker profile completion works')}
            summary={t(
              'contextual.profileCompletionSummary',
              'Completion reflects your saved profile, location, skills, interests, and availability. Resumes stay optional.'
            )}
            helpCategory="worker-profile"
            label={t('contextual.workerProfileHelpLabel', 'Worker profile guide')}
          />
        }
        defaultOpen={false}
      >
        <div className="space-y-4">
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--ws-surface-subtle)]">
            <div
              className="h-full bg-[var(--ws-accent)] transition-all"
              style={{ width: `${completion.percentage}%` }}
            />
          </div>

          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {completion.checks.map((item) => (
              <li key={item.label} className="flex items-center gap-2 text-xs text-[var(--ws-text-secondary)]">
                {item.done ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--ws-success-text)]" aria-hidden="true" />
                ) : (
                  <Circle className="h-4 w-4 shrink-0 text-[var(--ws-text-subtle)]" aria-hidden="true" />
                )}
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </AccordionSection>

      {/* Personal + Professional + Availability Form */}
      <form onSubmit={handleSaveDetails} className="space-y-4">
        <AccordionSection
          id="profile-personal"
          title="1. Personal Information"
          subtitle={t('profileUi.personalSubtitle', 'Name, phone number, language, and photo.')}
          defaultOpen
        >

          <div className="mt-4 space-y-5">
            {/* Profile Photo Upload & Display */}
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  {profile?.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      alt={t('attrUi.profileAvatarAlt', 'Profile avatar')}
                      className="h-12 w-12 rounded-full border border-slate-200 object-cover"
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#0F2942] text-white">
                      <User className="h-5 w-5" aria-hidden="true" />
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-semibold text-slate-800">
                      {t('profile.avatarTitle', 'Profile Photo')}
                    </p>
                    <p className="text-xs text-slate-500">
                      {t(
                        'profile.avatarSubtitle',
                        'JPG, PNG, or WEBP up to 2 MB stored under your account path in the avatars bucket.'
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {isUpdatingAvatar
                        ? t('buttons.saving', 'Saving...')
                        : profile?.avatar_url
                          ? t('profile.changeAvatarBtn', 'Change Photo')
                          : t('profile.uploadAvatarBtn', 'Upload Photo')}
                    </span>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                      disabled={isUpdatingAvatar}
                      onChange={handleAvatarUpload}
                      className="sr-only"
                    />
                  </label>
                  {profile?.avatar_url ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isUpdatingAvatar}
                      onClick={handleAvatarRemove}
                    >
                      {t('profile.removeAvatarBtn', 'Remove')}
                    </Button>
                  ) : null}
                </div>
              </div>
              {avatarError ? (
                <p role="alert" className="text-xs text-red-700">
                  {avatarError}
                </p>
              ) : null}
              {avatarSuccess ? (
                <p role="status" className="text-xs text-emerald-700">
                  {avatarSuccess}
                </p>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                name="fullName"
                label={t('auth.fullNameLabel', 'Full name')}
                leftIcon={User}
                value={fullName}
                onChange={(e) => {
                  setDetailsSuccess('');
                  setFullName(e.target.value);
                }}
                required
              />

              <Input
                name="phone"
                type="tel"
                label={t('profileUi.phoneLabel', 'Phone number')}
                placeholder={t('residualUi.phonePlaceholder', 'e.g. +91 98765 43210')}
                leftIcon={Phone}
                value={phone}
                onChange={(e) => {
                  setDetailsSuccess('');
                  setPhone(e.target.value);
                }}
              />

              <SearchableSelect
                name="countryCode"
                label={t('jobs.countryLabel', 'Country')}
                value={countryCode}
                options={countryOptions}
                placeholder={t('location.selectCountryPlaceholder', 'Select ISO country...')}
                searchPlaceholder={t('location.searchCountryPlaceholder', 'Search country name or ISO code...')}
                onChange={(e) => {
                  setDetailsSuccess('');
                  setCountryCode(e.target.value);
                }}
              />

              <Select
                name="preferredLanguage"
                label={t('settings.languageLabel', 'Primary language')}
                value={normalizeInterfaceLanguageTag(preferredLanguage)}
                options={languageOptions}
                onChange={(e) => {
                  setDetailsSuccess('');
                  setPreferredLanguage(normalizeInterfaceLanguageTag(e.target.value));
                }}
              />
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <p>
                The current <code>profiles</code> and <code>worker_profiles</code> schemas
                store country and city (no separate state or locality columns exist on
                worker profiles).
              </p>
            </div>
          </div>
        </AccordionSection>

        <AccordionSection
          id="profile-professional"
          title={t('profile.professionalSection', '2. Professional Information & Availability')}
          subtitle={t('profileUi.workPrefsSubtitle', 'Experience, preferred location, expected compensation, and work schedule.')}
          defaultOpen={false}
        >

          <div className="mt-4 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                name="experienceYears"
                label={t('profileUi.expLevel', 'Experience level')}
                value={experienceYears}
                options={EXPERIENCE_LEVEL_OPTIONS}
                onChange={(e) => {
                  setDetailsSuccess('');
                  setExperienceYears(e.target.value);
                }}
              />

              <Input
                name="exactExperienceYears"
                type="number"
                min={0}
                max={70}
                step="0.5"
                label={t('profileUi.totalYearsExp', 'Total years of experience')}
                value={experienceYears}
                onChange={(e) => {
                  setDetailsSuccess('');
                  setExperienceYears(e.target.value);
                }}
              />

              <SearchableSelect
                name="preferredCountry"
                label={t('location.preferredWorkCountryLabel', 'Preferred work country')}
                value={preferredCountry}
                options={countryOptions}
                placeholder={t('location.selectCountryPlaceholder', 'Select ISO country...')}
                searchPlaceholder={t('location.searchCountryPlaceholder', 'Search country name or ISO code...')}
                onChange={(e) => {
                  setDetailsSuccess('');
                  setPreferredCountry(e.target.value);
                }}
              />

              <Input
                name="preferredCity"
                label={t('profileUi.preferredCity', 'Preferred work city')}
                placeholder={t('residualUi.preferredCityPlaceholder', 'e.g. Hyderabad, Toronto, Remote')}
                leftIcon={MapPin}
                value={preferredCity}
                onChange={(e) => {
                  setDetailsSuccess('');
                  setPreferredCity(e.target.value);
                }}
              />
            </div>

            {/* Preferred Currency & Expected Salary Range (independent of country) */}
            <div className="space-y-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-4">
              <p className="text-sm font-medium text-[var(--ws-text)]">
                Preferred currency &amp; expected compensation (optional)
              </p>
              <div className="grid gap-3 sm:grid-cols-4">
                <SearchableSelect
                  name="expectedPayCurrency"
                  label={t('residualUi.currencyIsoLabel', 'Currency (ISO 4217)')}
                  value={expectedPayCurrency}
                  options={SUPPORTED_CURRENCIES.map((c) => ({
                    value: c.currency_code,
                    label: `${c.currency_code} — ${c.currency_name}`,
                    keywords: `${c.currency_code} ${c.currency_name} ${c.symbol || ''}`,
                  }))}
                  onChange={(eventOrValue) => {
                    setDetailsSuccess('');
                    const nextCode = normalizeIsoCurrencyCode(
                      extractSelectValue(eventOrValue, '')
                    );
                    setExpectedPayCurrency(nextCode || 'USD');
                  }}
                />
                <Input
                  name="expectedPayMin"
                  type="number"
                  min={0}
                  step="any"
                  label={t('profileUi.expectedMin', 'Expected min')}
                  placeholder={t('residualUi.expectedMinPlaceholder', 'e.g. 20000')}
                  value={expectedPayMin}
                  onChange={(e) => {
                    setDetailsSuccess('');
                    setExpectedPayMin(e.target.value);
                  }}
                />
                <Input
                  name="expectedPayMax"
                  type="number"
                  min={0}
                  step="any"
                  label={t('profileUi.expectedMax', 'Expected max')}
                  placeholder={t('residualUi.expectedMaxPlaceholder', 'e.g. 35000')}
                  value={expectedPayMax}
                  onChange={(e) => {
                    setDetailsSuccess('');
                    setExpectedPayMax(e.target.value);
                  }}
                />
                <Select
                  name="expectedPayFrequency"
                  label={t('profileUi.periodLabel', 'Period')}
                  value={expectedPayFrequency}
                  options={[
                    { value: 'MONTHLY', label: 'Monthly' },
                    { value: 'DAILY', label: 'Daily' },
                    { value: 'HOURLY', label: 'Hourly' },
                    { value: 'WEEKLY', label: 'Weekly' },
                    { value: 'YEARLY', label: 'Yearly' },
                  ]}
                  onChange={(e) => {
                    setDetailsSuccess('');
                    setExpectedPayFrequency(e.target.value);
                  }}
                />
              </div>
              {(expectedPayMin !== '' || expectedPayMax !== '') ? (
                <p className="text-xs font-medium text-[var(--ws-accent-text)]">
                  Preview:{' '}
                  {formatSalaryRange({
                    salaryMin: expectedPayMin,
                    salaryMax: expectedPayMax,
                    currencyCode: expectedPayCurrency,
                    paymentFrequency: expectedPayFrequency,
                  })}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="worker-profile-bio" className="block text-sm font-medium text-slate-700">
                Short professional biography
              </label>
              <textarea
                id="worker-profile-bio"
                rows={3}
                value={bio}
                onChange={(e) => {
                  setDetailsSuccess('');
                  setBio(e.target.value);
                }}
                placeholder={t('residualUi.bioPlaceholder', 'Summarize your practical experience, tools you work with, certifications, and strengths.')}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
              />
            </div>

            {/* Employment types */}
            <div>
              <p className="mb-2 text-sm font-medium text-slate-700">
                Preferred employment types
              </p>
              <div className="flex flex-wrap gap-2">
                {EMPLOYMENT_TYPE_OPTIONS.map((opt) => {
                  const selected = preferredJobTypes.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleJobType(opt.value)}
                      className={cn(
                        'rounded-md border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                        selected
                          ? 'border-[#0A66C2] bg-[#EEF5FC] text-[#0F2942]'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      )}
                    >
                      {formatEnumLabel(opt.value, t)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Preferred Job Categories */}
            <div>
              <p className="mb-1 text-sm font-medium text-slate-700">
                Preferred job categories
              </p>
              <p className="mb-2.5 text-xs text-slate-500">
                Saved to your category preferences in <code>public.saved_searches</code>.
              </p>
              <SearchableMultiSelect
                items={localizedCategories}
                selectedIds={selectedCategoryIds}
                onToggle={toggleCategory}
                showCategoryFilter={false}
                searchPlaceholder={t('profile.searchCategoriesPlaceholder', 'Search job categories...')}
                ariaLabel={t('profile.searchCategoriesAria', 'Search preferred job categories')}
                maxHeightClass="max-h-48"
              />
            </div>

            {/* Availability */}
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {t('profile.availabilityTitle', 'Work Availability & Schedule')}
                  </p>
                  <p className="text-xs text-slate-500">
                    Optional — missing availability never penalizes your match score.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {availabilityStatus !== 'TEMPORARILY_UNAVAILABLE' ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setDetailsSuccess('');
                        setAvailabilityStatus('TEMPORARILY_UNAVAILABLE');
                      }}
                    >
                      {t('profile.pauseAvailability', 'Pause Availability')}
                    </Button>
                  ) : null}
                  {existingAvailabilityId || availabilityStatus ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      leftIcon={Trash2}
                      disabled={isRemovingAvailability || isSavingDetails}
                      onClick={handleRemoveAvailability}
                      className="text-red-600 hover:bg-red-50 hover:text-red-700"
                    >
                      {isRemovingAvailability
                        ? 'Removing...'
                        : t('profile.removeAvailability', 'Remove Availability')}
                    </Button>
                  ) : null}
                </div>
              </div>

              {savedCounts.availability ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#0F2942]">{t('residualUi.savedStatusPrefix', 'Saved Status:')}</span>
                    <Badge
                      variant={
                        savedCounts.availability.availability_status === 'TEMPORARILY_UNAVAILABLE' ||
                        savedCounts.availability.availability_status === 'EMPLOYED'
                          ? 'warning'
                          : 'success'
                      }
                    >
                      {formatEnumLabel(savedCounts.availability.availability_status, t)}
                    </Badge>
                    {savedCounts.availability.preferred_hours ? (
                      <span>· Hours: {savedCounts.availability.preferred_hours}</span>
                    ) : null}
                  </div>
                  {(savedCounts.availability.preferred_days?.length > 0 ||
                    savedCounts.availability.available_from ||
                    savedCounts.availability.available_until) ? (
                    <p className="text-slate-600">
                      {savedCounts.availability.preferred_days?.length > 0
                        ? `Recurring days: ${savedCounts.availability.preferred_days.join(', ')}`
                        : 'No specific days restricted'}
                      {savedCounts.availability.available_from
                        ? ` · From: ${savedCounts.availability.available_from}`
                        : ''}
                      {savedCounts.availability.available_until
                        ? ` · Until: ${savedCounts.availability.available_until}`
                        : ''}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  No saved availability record in <code>public.worker_availability</code> — job matching
                  scores availability neutrally until you save your schedule.
                </p>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <Select
                  name="availabilityStatus"
                  label={t('profileUi.availStatus', 'Availability status')}
                  value={availabilityStatus}
                  options={[
                    { value: '', label: 'Not set (neutral in matching)' },
                    ...WORKER_AVAILABILITY_STATUSES.map((opt) => ({
                      value: opt.value,
                      label: formatEnumLabel(opt.value, t),
                    })),
                  ]}
                  onChange={(e) => {
                    setDetailsSuccess('');
                    setAvailabilityStatus(e.target.value);
                  }}
                />

                <Input
                  name="preferredHours"
                  label={t('profileUi.preferredHours', 'Preferred hours (optional)')}
                  placeholder={t('residualUi.preferredHoursPlaceholder', 'e.g. 9 AM – 5 PM, Morning shifts')}
                  value={preferredHours}
                  onChange={(e) => {
                    setDetailsSuccess('');
                    setPreferredHours(e.target.value);
                  }}
                />

                <Input
                  name="availableFrom"
                  type="date"
                  label={t('profileUi.availableFrom', 'Available from (optional)')}
                  value={availableFrom}
                  onChange={(e) => {
                    setDetailsSuccess('');
                    setAvailableFrom(e.target.value);
                  }}
                />

                <Input
                  name="availableUntil"
                  type="date"
                  label={t('profileUi.availableUntil', 'Available until (optional)')}
                  value={availableUntil}
                  onChange={(e) => {
                    setDetailsSuccess('');
                    setAvailableUntil(e.target.value);
                  }}
                />
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-slate-700">
                  Preferred working days
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS_OF_WEEK.map((day) => {
                    const selected = preferredDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDay(day)}
                        className={cn(
                          'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                          selected
                            ? 'border-[#0F2942] bg-[#0F2942] text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        )}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-slate-100 pt-4 sm:flex-row sm:gap-6">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={willingToRelocate}
                  onChange={(e) => {
                    setDetailsSuccess('');
                    setWillingToRelocate(e.target.checked);
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-[#0A66C2]"
                />
                <span>{t('profileUi.willingRelocate', 'Willing to relocate for work')}</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={profileVisibility}
                  onChange={(e) => {
                    setDetailsSuccess('');
                    setProfileVisibility(e.target.checked);
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-[#0A66C2]"
                />
                <span>{t('profileUi.profileVisible', 'Profile visible to eligible discovery features')}</span>
              </label>
            </div>

            {detailsError ? (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <p>{detailsError}</p>
              </div>
            ) : null}

            {detailsSuccess ? (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <p>{detailsSuccess}</p>
              </div>
            ) : null}

              <div className="flex justify-end">
                <Button
                  type="submit"
                  variant="primary"
                  leftIcon={Save}
                  disabled={isSavingDetails}
                >
                  {isSavingDetails
                    ? t('buttons.saving', 'Saving...')
                    : t('profile.savePersonalBtn', 'Save Personal & Professional Info')}
                </Button>
              </div>
          </div>
        </AccordionSection>
      </form>

      {/* Skills & Interests Management */}
      <form onSubmit={handleSaveSkillsAndInterests}>
        <AccordionSection
          id="profile-skills"
          title={t('profile.skillsSection', '3. Skills & Interests')}
          subtitle={t('profileUi.skillsSectionSub', 'Manage skills, experience, and areas of interest.')}
          badge={
            <Badge variant={selectedSkills.length > 0 && selectedInterestIds.length > 0 ? 'success' : 'warning'}>
              {selectedSkills.length} skills · {selectedInterestIds.length} interests
            </Badge>
          }
          defaultOpen={false}
        >

          <div className="mt-5 space-y-6">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-700">
                  Skills <span className="text-red-600">*</span>
                </p>
                <Badge variant={selectedSkills.length > 0 ? 'success' : 'warning'}>
                  {selectedSkills.length} selected
                </Badge>
              </div>

              <SearchableMultiSelect
                items={localizedSkills}
                selectedIds={selectedSkillIds}
                onToggle={toggleSkill}
                searchPlaceholder={t('profile.searchSkillsPlaceholder', 'Search skills...')}
                ariaLabel={t('profile.searchSkillsAria', 'Search skills')}
              />

              {selectedSkills.length > 0 ? (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-semibold text-slate-700">
                    Skill Proficiency &amp; Years
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {selectedSkills.map((item) => {
                      const skillObj = catalogues.skills.find(
                        (s) => s.id === item.skill_id
                      );
                      const localizedSkillName = skillObj
                        ? localizeSkill(skillObj, language).name
                        : 'Skill';
                      return (
                        <div
                          key={item.skill_id}
                          className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-3 py-1.5"
                        >
                          <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-800">
                            {localizedSkillName}
                          </span>
                          <select
                            aria-label={`Level for ${localizedSkillName}`}
                            value={item.skill_level}
                            onChange={(e) =>
                              updateSkillField(item.skill_id, 'skill_level', e.target.value)
                            }
                            className="rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[11px] text-slate-700"
                          >
                            {SKILL_LEVEL_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={0}
                            max={60}
                            step="0.5"
                            aria-label={`Years for ${localizedSkillName}`}
                            value={item.years_experience}
                            onChange={(e) =>
                              updateSkillField(
                                item.skill_id,
                                'years_experience',
                                e.target.value
                              )
                            }
                            className="w-14 rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[11px] text-slate-700"
                            title={t('residualUi.yearsExperienceTitle', 'Years of experience')}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="space-y-3 border-t border-slate-100 pt-5">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-700">
                  Interests <span className="text-red-600">*</span>
                </p>
                <Badge variant={selectedInterestIds.length > 0 ? 'success' : 'warning'}>
                  {selectedInterestIds.length} selected
                </Badge>
              </div>

              <SearchableMultiSelect
                items={localizedInterests}
                selectedIds={selectedInterestIds}
                onToggle={toggleInterest}
                searchPlaceholder={t('profile.searchInterestsPlaceholder', 'Search interests...')}
                ariaLabel={t('profile.searchInterestsAria', 'Search interests')}
              />
            </div>

            {skillsError ? (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <p>{skillsError}</p>
              </div>
            ) : null}

            {skillsSuccess ? (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <p>{skillsSuccess}</p>
              </div>
            ) : null}

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                leftIcon={Save}
                disabled={isSavingSkills}
              >
                {isSavingSkills
                  ? t('buttons.saving', 'Saving...')
                  : t('profile.saveSkillsBtn', 'Save Skills & Interests')}
              </Button>
            </div>
          </div>
        </AccordionSection>
      </form>

      {/* Private Resume Management */}
      <AccordionSection
        id="profile-resumes"
        title={t('profile.resumeSection', '4. Resumes (Optional)')}
        subtitle={t('profileUi.resumesSubtitle', 'PDF, DOC, or DOCX up to 5 MB. Stored privately.')}
        badge={<Badge variant="neutral">{resumes.length}</Badge>}
        defaultOpen={false}
      >
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ContextualHelp
            title={t('residualUi.resumeSecurityTitle', 'How Private Resume Security Works')}
            summary="Resumes are stored privately and accessed via short-lived signed links when you apply to a job."
            helpCategory="resume-management"
            label={t('residualUi.resumePrivacyHelpLabel', 'Resume privacy help')}
          />
          <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--ws-accent)] px-3.5 text-xs font-medium text-white hover:bg-[var(--ws-accent-hover)]">
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isUploadingResume
                ? t('buttons.saving', 'Uploading...')
                : t('profile.uploadResumeBtn', 'Upload Resume')}
            </span>
            <input
              type="file"
              accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              disabled={isUploadingResume}
              onChange={handleResumeUpload}
              className="sr-only"
            />
          </label>
        </div>

        {resumeError ? (
          <div role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <p>{resumeError}</p>
          </div>
        ) : null}

        {resumeSuccess ? (
          <div role="status" className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <p>{resumeSuccess}</p>
          </div>
        ) : null}

        <div className="mt-4">
          {resumes.length === 0 ? (
            <EmptyState
              icon={FileText}
              title={t('profileUi.noResumesTitle', 'No resumes uploaded')}
              description={t('profileUi.noResumesDesc', 'Upload a PDF, DOC, or DOCX resume (max 5 MB) only if you want to attach one when applying.')}
            />
          ) : (
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
              {resumes.map((resume) => (
                <li key={resume.id} className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">
                      {resume.file_name}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {[formatBytes(resume.file_size), formatDate(resume.created_at, language)]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={Eye}
                      onClick={() => handleViewResume(resume)}
                    >
                      Preview
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busyResumeId === resume.id}
                      onClick={() => handleDeleteResume(resume)}
                      aria-label={`Delete ${resume.file_name}`}
                      className="text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </AccordionSection>

      <AccordionSection
        id="profile-reviews"
        title={t('profileUi.trustReviewsTitle', 'Trust & Employment Reviews')}
        subtitle={t('profileUi.trustReviewsSub', 'Verified reviews and trust status.')}
        defaultOpen={false}
      >
        <TrustAndReviewsSection userId={userId} roleLabel="My Profile" />
      </AccordionSection>
    </div>
  );
}
