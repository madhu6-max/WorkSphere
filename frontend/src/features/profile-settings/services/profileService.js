import {
  fetchOnboardingOptions,
} from '../../onboarding/services/onboardingService';
import {
  getActiveDemoPersona,
  getPrototypeResumes,
  getPrototypeUserAccount,
  isPrototypeId,
  savePrototypeRecruiterProfile,
  savePrototypeWorkerProfile,
} from './prototypeStore';
import { fetchMyResumes } from '../../applications/services/resumeService';
import { supabase } from '../../../config/supabase';

export const WORKER_AVAILABILITY_STATUSES = [
  { value: 'AVAILABLE', label: 'Available immediately' },
  { value: 'AVAILABLE_FROM_DATE', label: 'Available from a specific date' },
  { value: 'WEEKENDS_ONLY', label: 'Weekends only' },
  { value: 'PART_TIME_ONLY', label: 'Part-time hours only' },
  { value: 'TEMPORARILY_UNAVAILABLE', label: 'Temporarily unavailable' },
  { value: 'EMPLOYED', label: 'Currently employed' },
];

export const DAYS_OF_WEEK = [
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
  'SUN',
];

const CATEGORY_PREF_SEARCH_NAME = 'Onboarding Category Preferences';

/**
 * Computes worker profile completion strictly from saved database records.
 * Resumes are intentionally NOT required universally.
 */
export function computeWorkerCompletionFromDb({
  profile,
  workerProfile,
  availability,
  skillCount = 0,
  interestCount = 0,
}) {
  const checks = [
    {
      label: 'Personal info (full name & phone or country)',
      done: Boolean(
        profile?.full_name?.trim() &&
          (profile?.phone?.trim() || profile?.country_code)
      ),
    },
    {
      label: 'Preferred work location (country or city)',
      done: Boolean(
        workerProfile?.preferred_country || workerProfile?.preferred_city?.trim()
      ),
    },
    {
      label: 'Professional summary (bio)',
      done: Boolean(workerProfile?.bio?.trim()),
    },
    {
      label: 'At least 1 skill added',
      done: skillCount > 0,
    },
    {
      label: 'At least 1 interest added',
      done: interestCount > 0,
    },
    {
      label: 'Availability & employment types',
      done: Boolean(
        (availability?.availability_status || workerProfile?.availability_status) &&
          Array.isArray(workerProfile?.preferred_job_types) &&
          workerProfile.preferred_job_types.length > 0
      ),
    },
  ];

  const completedCount = checks.filter((c) => c.done).length;
  const percentage = Math.round((completedCount / checks.length) * 100);
  return { percentage, completedCount, totalChecks: checks.length, checks };
}

/**
 * Computes recruiter profile completion strictly from saved database records.
 */
export function computeRecruiterCompletionFromDb({ profile, recruiterProfile }) {
  const type = recruiterProfile?.recruiter_type;
  const needsBusinessName = type === 'BUSINESS' || type === 'ORGANIZATION';

  const checks = [
    {
      label: 'Recruiter type selected',
      done: Boolean(type),
    },
    {
      label: 'Contact information (name & phone)',
      done: Boolean(profile?.full_name?.trim() && profile?.phone?.trim()),
    },
    {
      label: needsBusinessName
        ? 'Business or organization name'
        : 'Individual profile initialized',
      done: needsBusinessName
        ? Boolean(recruiterProfile?.business_name?.trim())
        : Boolean(recruiterProfile),
    },
    {
      label: 'Location (country & city)',
      done: Boolean(
        recruiterProfile?.country_code && recruiterProfile?.city?.trim()
      ),
    },
    {
      label: 'Recruiter description',
      done: Boolean(recruiterProfile?.description?.trim()),
    },
  ];

  const completedCount = checks.filter((c) => c.done).length;
  const percentage = Math.round((completedCount / checks.length) * 100);
  return { percentage, completedCount, totalChecks: checks.length, checks };
}

/**
 * Fetches full Worker Profile editor data (catalogues, user_skills, user_interests,
 * full worker_availability row, saved category preferences, and resumes).
 */
export async function fetchWorkerProfileEditorData(userId) {
  if (isPrototypeId(userId)) {
    const onboardingData = await fetchOnboardingOptions(userId).catch(() => ({
      skills: [],
      interests: [],
      countries: [],
      languages: [],
      jobCategories: [],
      existingUserSkills: [],
      existingUserInterests: [],
      existingAvailability: null,
      existingCategorySearchId: null,
      existingCategoryIds: [],
    }));
    const protoAccount = getPrototypeUserAccount(userId);
    const skillNameSet = new Set(
      (protoAccount?.skills || []).map((s) => String(s.name || '').toLowerCase())
    );
    const matchedSkills = (onboardingData.skills || [])
      .filter((s) => skillNameSet.has(String(s.name || '').toLowerCase()))
      .map((s) => ({ skill_id: s.id, skill_level: 'INTERMEDIATE', years_experience: 1 }));
    const interestNameSet = new Set(
      (protoAccount?.interests || []).map((i) => String(i.name || '').toLowerCase())
    );
    const matchedInterestIds = (onboardingData.interests || [])
      .filter((i) => interestNameSet.has(String(i.name || '').toLowerCase()))
      .map((i) => i.id);

    return {
      ...onboardingData,
      existingUserSkills: matchedSkills,
      existingUserInterests: matchedInterestIds.map((id) => ({ interest_id: id })),
      workerProfile: protoAccount?.workerProfilePatch || null,
      availability: protoAccount?.workPreferences?.availability
        ? {
            id: `proto-avail-${userId}`,
            availability_status: protoAccount.workPreferences.availability,
            preferred_days: [],
            preferred_hours: '',
          }
        : null,
      resumes: getPrototypeResumes(userId),
    };
  }

  const [onboardingData, fullAvailabilityRes, resumes] = await Promise.all([
    fetchOnboardingOptions(userId),
    supabase
      .from('worker_availability')
      .select(
        'id, availability_status, available_from, available_until, preferred_days, preferred_hours, updated_at'
      )
      .eq('worker_id', userId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    fetchMyResumes(userId),
  ]);

  if (fullAvailabilityRes.error) throw fullAvailabilityRes.error;

  return {
    ...onboardingData,
    availability: fullAvailabilityRes.data ?? null,
    resumes,
  };
}

/**
 * Saves Personal Information (public.profiles) and Professional/Availability
 * Preferences (public.worker_profiles, public.worker_availability, public.saved_searches)
 * without overwriting unrelated fields.
 */
export async function saveWorkerProfileDetails({
  personal,
  professional,
  availability,
  selectedCategoryIds,
  existingCategorySearchId,
  existingAvailabilityId,
}) {
  const activePersona = getActiveDemoPersona();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (!user && !isPrototypeId(activePersona?.userId)) {
    throw new Error('Authentication required.');
  }

  const targetUserId = user?.id || (isPrototypeId(activePersona?.userId) ? activePersona.userId : null);

  if (isPrototypeId(targetUserId)) savePrototypeWorkerProfile(targetUserId, {
    fullName: personal.fullName.trim(),
    phone: personal.phone.trim(),
    countryCode: professional.preferredCountry || personal.countryCode || '',
    city: professional.preferredCity.trim(),
    bio: professional.bio.trim(),
    experienceYears: Number(professional.experienceYears) || 0,
    workTypes: professional.preferredJobTypes,
    availability: availability.availabilityStatus || 'AVAILABLE',
    willingToRelocate: Boolean(professional.willingToRelocate),
    expectedPayCurrency: professional.expectedPayCurrency,
    expectedPayMin: professional.expectedPayMin,
    expectedPayMax: professional.expectedPayMax,
    expectedPayFrequency: professional.expectedPayFrequency,
  });

  if (isPrototypeId(targetUserId)) {
    return {
      savedAvailabilityId: existingAvailabilityId || `proto-avail-${targetUserId}`,
      savedCategorySearchId: existingCategorySearchId || null,
    };
  }

  const nowIso = new Date().toISOString();

  // 1. Update public.profiles (only personal fields)
  const { error: profileErr } = await supabase
    .from('profiles')
    .update({
      full_name: personal.fullName.trim(),
      phone: personal.phone.trim() || null,
      country_code: personal.countryCode || null,
      preferred_language: personal.preferredLanguage || 'en',
      updated_at: nowIso,
    })
    .eq('id', user.id);
  if (profileErr) throw profileErr;

  // 2. Upsert public.worker_profiles
  const expYears = Number(professional.experienceYears);
  const { error: workerErr } = await supabase
    .from('worker_profiles')
    .upsert(
      {
        user_id: user.id,
        bio: professional.bio.trim() || null,
        experience_years: Number.isFinite(expYears) && expYears >= 0 ? expYears : 0,
        preferred_job_types: professional.preferredJobTypes,
        preferred_country: professional.preferredCountry || null,
        preferred_city: professional.preferredCity.trim() || null,
        willing_to_relocate: Boolean(professional.willingToRelocate),
        availability_status: availability.availabilityStatus || 'AVAILABLE',
        profile_visibility: Boolean(professional.profileVisibility),
        updated_at: nowIso,
      },
      { onConflict: 'user_id' }
    );
  if (workerErr) throw workerErr;

  // 3. Save worker_availability if status is provided
  let savedAvailabilityId = existingAvailabilityId;
  if (availability?.availabilityStatus) {
    const availPayload = {
      worker_id: user.id,
      availability_status: availability.availabilityStatus,
      available_from: availability.availableFrom || null,
      available_until: availability.availableUntil || null,
      preferred_days: availability.preferredDays || [],
      preferred_hours: availability.preferredHours.trim() || null,
      updated_at: nowIso,
    };

    if (existingAvailabilityId) {
      const { error: availUpdateErr } = await supabase
        .from('worker_availability')
        .update(availPayload)
        .eq('id', existingAvailabilityId)
        .eq('worker_id', user.id);
      if (availUpdateErr) throw availUpdateErr;
    } else {
      const { data: insertedAvail, error: availInsertErr } = await supabase
        .from('worker_availability')
        .insert(availPayload)
        .select('id')
        .single();
      if (availInsertErr) throw availInsertErr;
      savedAvailabilityId = insertedAvail?.id ?? null;
    }
  }

  // 4. Save preferred job categories in public.saved_searches
  let savedCategorySearchId = existingCategorySearchId;
  const categoryFilters = { category_ids: selectedCategoryIds };

  if (existingCategorySearchId) {
    const { error: prefErr } = await supabase
      .from('saved_searches')
      .update({
        query_filters: categoryFilters,
        updated_at: nowIso,
      })
      .eq('id', existingCategorySearchId)
      .eq('user_id', user.id);
    if (prefErr) throw prefErr;
  } else if (selectedCategoryIds.length > 0) {
    const { data: insertedPref, error: prefInsertErr } = await supabase
      .from('saved_searches')
      .insert({
        user_id: user.id,
        search_name: CATEGORY_PREF_SEARCH_NAME,
        query_filters: categoryFilters,
        alert_enabled: false,
      })
      .select('id')
      .single();
    if (prefInsertErr) throw prefInsertErr;
    savedCategorySearchId = insertedPref?.id ?? null;
  }

  return {
    savedAvailabilityId,
    savedCategorySearchId,
  };
}

/**
 * Deletes the authenticated worker's availability record from `public.worker_availability`
 * and clears `worker_profiles.availability_status` cleanly under RLS.
 */
export async function removeWorkerAvailability(availabilityId) {
  const activePersona = getActiveDemoPersona();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (!user && !isPrototypeId(activePersona?.userId)) {
    throw new Error('Authentication required.');
  }

  if (!user && isPrototypeId(activePersona?.userId)) {
    savePrototypeWorkerProfile(activePersona.userId, { availability: '' });
    return;
  }

  let deleteQuery = supabase
    .from('worker_availability')
    .delete()
    .eq('worker_id', user.id);

  if (availabilityId) {
    deleteQuery = deleteQuery.eq('id', availabilityId);
  }

  const { error: delErr } = await deleteQuery;
  if (delErr) throw delErr;

  const { error: wpErr } = await supabase
    .from('worker_profiles')
    .update({
      availability_status: null,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', user.id);
  if (wpErr) throw wpErr;
}

/**
 * Syncs user_skills and user_interests while preserving mandatory >= 1 counts
 * required by validate_profile_onboarding / reset_onboarding_after_removal triggers.
 */
export async function saveWorkerSkillsAndInterests({
  selectedSkills,
  selectedInterestIds,
  existingSkillIds,
  existingInterestIds,
}) {
  if (!selectedSkills.length) {
    throw new Error('At least one skill is required.');
  }
  if (!selectedInterestIds.length) {
    throw new Error('At least one interest is required.');
  }

  const activePersona = getActiveDemoPersona();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (!user && !isPrototypeId(activePersona?.userId)) {
    throw new Error('Authentication required.');
  }

  if (!user && isPrototypeId(activePersona?.userId)) {
    savePrototypeWorkerProfile(activePersona.userId, {
      skills: selectedSkills.map((s) => ({
        id: s.skill_id,
        name: s.name || String(s.skill_id),
      })),
      interests: selectedInterestIds.map((id) => ({ id, name: String(id) })),
    });
    return;
  }

  // Upsert selected skills BEFORE deleting deselected skills
  const skillRows = selectedSkills.map((item) => ({
    user_id: user.id,
    skill_id: item.skill_id,
    skill_level: item.skill_level || 'INTERMEDIATE',
    years_experience: Number(item.years_experience) || 0,
  }));

  const { error: upsertSkillsErr } = await supabase
    .from('user_skills')
    .upsert(skillRows, { onConflict: 'user_id,skill_id' });
  if (upsertSkillsErr) throw upsertSkillsErr;

  const selectedSkillIdSet = new Set(selectedSkills.map((s) => s.skill_id));
  const skillsToDelete = existingSkillIds.filter((id) => !selectedSkillIdSet.has(id));
  if (skillsToDelete.length > 0) {
    const { error: delSkillsErr } = await supabase
      .from('user_skills')
      .delete()
      .eq('user_id', user.id)
      .in('skill_id', skillsToDelete);
    if (delSkillsErr) throw delSkillsErr;
  }

  // Upsert selected interests BEFORE deleting deselected interests
  const interestRows = selectedInterestIds.map((interestId) => ({
    user_id: user.id,
    interest_id: interestId,
  }));

  const { error: upsertInterestsErr } = await supabase
    .from('user_interests')
    .upsert(interestRows, { onConflict: 'user_id,interest_id' });
  if (upsertInterestsErr) throw upsertInterestsErr;

  const selectedInterestSet = new Set(selectedInterestIds);
  const interestsToDelete = existingInterestIds.filter(
    (id) => !selectedInterestSet.has(id)
  );
  if (interestsToDelete.length > 0) {
    const { error: delInterestsErr } = await supabase
      .from('user_interests')
      .delete()
      .eq('user_id', user.id)
      .in('interest_id', interestsToDelete);
    if (delInterestsErr) throw delInterestsErr;
  }
}

/**
 * Fetches active countries for Recruiter Profile editor.
 */
export async function fetchActiveCountries() {
  const { data, error } = await supabase
    .from('countries')
    .select('country_code, country_name')
    .eq('is_active', true)
    .order('country_name', { ascending: true });

  if (error) throw error;
  return data ?? [];
}

/**
 * Saves Recruiter Profile (public.recruiter_profiles) and account contact fields
 * (full_name & phone on public.profiles) without modifying verification_status.
 */
export async function saveRecruiterProfile({ contact, recruiter }) {
  const activePersona = getActiveDemoPersona();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (!user && !isPrototypeId(activePersona?.userId)) {
    throw new Error('Authentication required.');
  }

  const targetUserId = user?.id || (isPrototypeId(activePersona?.userId) ? activePersona.userId : null);

  if (isPrototypeId(targetUserId)) savePrototypeRecruiterProfile(targetUserId, {
    fullName: contact.fullName.trim(),
    phone: contact.phone.trim(),
    recruiterType: recruiter.recruiterType || 'INDIVIDUAL',
    businessName: recruiter.businessName.trim(),
    description: recruiter.description.trim(),
    countryCode: recruiter.countryCode || '',
    city: recruiter.city.trim(),
    website: recruiter.website.trim(),
  });

  if (isPrototypeId(targetUserId)) {
    return;
  }

  const nowIso = new Date().toISOString();

  const { error: profileErr } = await supabase
    .from('profiles')
    .update({
      full_name: contact.fullName.trim(),
      phone: contact.phone.trim() || null,
      updated_at: nowIso,
    })
    .eq('id', user.id);
  if (profileErr) throw profileErr;

  const { error: recruiterErr } = await supabase
    .from('recruiter_profiles')
    .upsert(
      {
        user_id: user.id,
        recruiter_type: recruiter.recruiterType || 'INDIVIDUAL',
        business_name:
          recruiter.recruiterType === 'INDIVIDUAL'
            ? recruiter.businessName.trim() || null
            : recruiter.businessName.trim(),
        description: recruiter.description.trim() || null,
        country_code: recruiter.countryCode || null,
        city: recruiter.city.trim() || null,
        website: recruiter.website.trim() || null,
        updated_at: nowIso,
      },
      { onConflict: 'user_id' }
    );
  if (recruiterErr) throw recruiterErr;
}
