import { isPrototypeId } from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';

export const EMPLOYMENT_TYPE_OPTIONS = [
  { value: 'FULL_TIME', label: 'Full-Time' },
  { value: 'PART_TIME', label: 'Part-Time' },
  { value: 'DAILY_WAGE', label: 'Daily Wage' },
  { value: 'TEMPORARY', label: 'Temporary' },
  { value: 'SEASONAL', label: 'Seasonal' },
  { value: 'CONTRACT', label: 'Contract' },
  { value: 'FREELANCE', label: 'Freelance' },
  { value: 'INTERNSHIP', label: 'Internship' },
  { value: 'RECURRING', label: 'Recurring' },
];

export const EXPERIENCE_LEVEL_OPTIONS = [
  { value: '0', label: 'Entry / No prior experience (0 yrs)' },
  { value: '1.5', label: 'Junior (1–2 years)' },
  { value: '4', label: 'Mid-level (3–5 years)' },
  { value: '8', label: 'Experienced (6–10 years)' },
  { value: '12', label: 'Senior / Master (10+ years)' },
];

export const SKILL_LEVEL_OPTIONS = [
  { value: 'BEGINNER', label: 'Beginner' },
  { value: 'INTERMEDIATE', label: 'Intermediate' },
  { value: 'ADVANCED', label: 'Advanced' },
  { value: 'EXPERT', label: 'Expert' },
];

export const AVAILABILITY_STATUS_OPTIONS = [
  { value: 'AVAILABLE', label: 'Available immediately' },
  { value: 'AVAILABLE_FROM_DATE', label: 'Available from a specific date' },
  { value: 'WEEKENDS_ONLY', label: 'Weekends only' },
  { value: 'PART_TIME_ONLY', label: 'Part-time hours only' },
  { value: 'TEMPORARILY_UNAVAILABLE', label: 'Not actively looking right now' },
];

export const RECRUITER_TYPE_OPTIONS = [
  { value: 'INDIVIDUAL', label: 'Individual (Household or personal hiring)' },
  { value: 'BUSINESS', label: 'Business / Company' },
  { value: 'ORGANIZATION', label: 'Organization / NGO / Institution' },
];

const CATEGORY_PREF_SEARCH_NAME = 'Onboarding Category Preferences';

/**
 * Loads all reference catalogues (skills, interests, countries, languages, job_categories)
 * and the current user's saved selections from existing Supabase tables.
 *
 * @param {string} userId
 */
export async function fetchOnboardingOptions(userId) {
  const skipUserDb = !userId || isPrototypeId(userId);
  const emptyListRes = Promise.resolve({ data: [], error: null });
  const emptySingleRes = Promise.resolve({ data: null, error: null });

  const [
    skillsRes,
    interestsRes,
    countriesRes,
    languagesRes,
    categoriesRes,
    userSkillsRes,
    userInterestsRes,
    availabilityRes,
    savedPrefRes,
  ] = await Promise.all([
    supabase
      .from('skills')
      .select('id, name, category')
      .order('category', { ascending: true })
      .order('name', { ascending: true }),
    supabase
      .from('interests')
      .select('id, name, category')
      .order('category', { ascending: true })
      .order('name', { ascending: true }),
    supabase
      .from('countries')
      .select('country_code, country_name')
      .eq('is_active', true)
      .order('country_name', { ascending: true }),
    supabase
      .from('languages')
      .select('language_tag, language_name, native_name')
      .eq('is_active', true)
      .order('language_name', { ascending: true }),
    supabase
      .from('job_categories')
      .select('id, name, description')
      .eq('is_active', true)
      .order('name', { ascending: true }),
    skipUserDb
      ? emptyListRes
      : supabase
          .from('user_skills')
          .select('skill_id, skill_level, years_experience')
          .eq('user_id', userId),
    skipUserDb
      ? emptyListRes
      : supabase
          .from('user_interests')
          .select('interest_id')
          .eq('user_id', userId),
    skipUserDb
      ? emptySingleRes
      : supabase
          .from('worker_availability')
          .select('id, availability_status, available_from, preferred_hours')
          .eq('worker_id', userId)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
    skipUserDb
      ? emptySingleRes
      : supabase
          .from('saved_searches')
          .select('id, query_filters')
          .eq('user_id', userId)
          .eq('search_name', CATEGORY_PREF_SEARCH_NAME)
          .limit(1)
          .maybeSingle(),
  ]);

  if (skillsRes.error) throw skillsRes.error;
  if (interestsRes.error) throw interestsRes.error;
  if (countriesRes.error) throw countriesRes.error;
  if (languagesRes.error) throw languagesRes.error;
  if (categoriesRes.error) throw categoriesRes.error;
  if (userSkillsRes.error) throw userSkillsRes.error;
  if (userInterestsRes.error) throw userInterestsRes.error;
  if (availabilityRes.error) throw availabilityRes.error;
  if (savedPrefRes.error) throw savedPrefRes.error;

  const savedCategoryIds = Array.isArray(savedPrefRes.data?.query_filters?.category_ids)
    ? savedPrefRes.data.query_filters.category_ids
    : [];

  return {
    skills: skillsRes.data ?? [],
    interests: interestsRes.data ?? [],
    countries: countriesRes.data ?? [],
    languages: languagesRes.data ?? [],
    jobCategories: categoriesRes.data ?? [],
    existingUserSkills: userSkillsRes.data ?? [],
    existingUserInterests: userInterestsRes.data ?? [],
    existingAvailability: availabilityRes.data ?? null,
    existingCategorySearchId: savedPrefRes.data?.id ?? null,
    existingCategoryIds: savedCategoryIds,
  };
}

/**
 * Persist core onboarding data in one self-scoped database transaction.
 * No caller-supplied user ID or stale row IDs are sent to the database.
 */
export async function saveOnboardingData({
  userId, fullName, phone, selectedSkills, selectedInterestIds, enableWorker,
  enableRecruiter, experienceYears, preferredLanguage, preferredCountry,
  preferredCity, preferredJobTypes, willingToRelocate, workerBio,
  selectedCategoryIds, availabilityStatus, availableFrom, preferredHours,
  recruiterType, businessName, recruiterDescription, recruiterCountry,
  recruiterCity, recruiterWebsite,
}) {
  if (!selectedSkills?.length) throw new Error('Please select at least one skill.');
  if (!selectedInterestIds?.length) throw new Error('Please select at least one interest.');
  if (!enableWorker && !enableRecruiter) throw new Error('Please select at least one role.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || user?.id !== userId) throw new Error('Authentication required.');
  const { data, error } = await supabase.rpc('save_my_onboarding', {
    p_data: {
      fullName, phone, selectedSkills, selectedInterestIds, enableWorker,
      enableRecruiter, experienceYears, preferredLanguage, preferredCountry,
      preferredCity, preferredJobTypes, willingToRelocate, workerBio,
      selectedCategoryIds, availabilityStatus, availableFrom, preferredHours,
      recruiterType, businessName, recruiterDescription, recruiterCountry,
      recruiterCity, recruiterWebsite,
    },
  });
  if (error?.code === 'PGRST202' || error?.code === '42883') {
    throw new Error('The onboarding database upgrade is required. Please contact support.');
  }
  if (error) throw error;
  if (!data) throw new Error('Profile completion was not confirmed.');
}
