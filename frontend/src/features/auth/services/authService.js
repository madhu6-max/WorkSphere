import { isPrototypeId } from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';

/**
 * Loads the authenticated user's profile, roles, worker profile, and recruiter profile
 * from existing Supabase tables without mutating any records.
 *
 * @param {string} userId
 */
export async function fetchUserAccountData(userId) {
  if (!userId || isPrototypeId(userId)) {
    return {
      profile: null,
      roles: [],
      workerProfile: null,
      recruiterProfile: null,
    };
  }
  const [profileRes, rolesRes, workerRes, recruiterRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, full_name, phone, country_code, preferred_language, avatar_url, onboarding_completed_at, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle(),
    supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', userId),
    supabase
      .from('worker_profiles')
      .select('user_id, bio, experience_years, preferred_job_types, preferred_country, preferred_city, willing_to_relocate, availability_status, profile_visibility')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('recruiter_profiles')
      .select('user_id, recruiter_type, business_name, description, country_code, city, website, verification_status')
      .eq('user_id', userId)
      .maybeSingle(),
  ]);

  if (profileRes.error) throw profileRes.error;
  if (rolesRes.error) throw rolesRes.error;
  if (workerRes.error) throw workerRes.error;
  if (recruiterRes.error) throw recruiterRes.error;

  return {
    profile: profileRes.data ?? null,
    roles: (rolesRes.data ?? []).map((row) => row.role),
    workerProfile: workerRes.data ?? null,
    recruiterProfile: recruiterRes.data ?? null,
  };
}
