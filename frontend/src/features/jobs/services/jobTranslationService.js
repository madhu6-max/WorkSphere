import { isPrototypeId } from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';

/**
 * Clear service boundary documenting automated machine-translation integration.
 * Automated external translation APIs are not active in the frontend-only prototype
 * so no API keys are exposed and no fabricated translations are created.
 */
export const EXTERNAL_TRANSLATION_BOUNDARY = {
  available: false,
  reason:
    'Automated external translation requires a dedicated backend proxy so provider API keys remain private. Recruiters can add verified translations directly via public.job_translations.',
};

/**
 * Fetches saved job translations from `public.job_translations` for an accessible job.
 * Never overwrites the original `public.jobs` row.
 */
export async function fetchJobTranslations(jobId) {
  if (!jobId || isPrototypeId(jobId)) return [];

  const { data, error } = await supabase
    .from('job_translations')
    .select(
      'id, job_id, language_tag, translated_title, translated_description, translated_requirements, created_at'
    )
    .eq('job_id', jobId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return data ?? [];
}

/**
 * Inserts a recruiter-authored translation for a job owned by the authenticated user.
 * Respects `public.job_translations` RLS (INSERT allowed for own jobs; no UPDATE/DELETE policy exists).
 */
export async function addJobTranslation({
  jobId,
  languageTag,
  translatedTitle,
  translatedDescription,
  translatedRequirements,
}) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required to add job translations.');
  }

  if (!jobId) {
    throw new Error('Job ID is required.');
  }
  if (isPrototypeId(jobId)) {
    throw new Error('Job translations can only be saved in the database for live job listings.');
  }

  const normalizedTag = (languageTag || '').trim().toLowerCase();
  if (!normalizedTag) {
    throw new Error('Please choose a target language.');
  }

  const cleanTitle = (translatedTitle || '').trim();
  const cleanDescription = (translatedDescription || '').trim();
  const cleanRequirements = (translatedRequirements || '').trim();

  if (!cleanTitle && !cleanDescription && !cleanRequirements) {
    throw new Error('Provide at least a translated title, description, or requirements.');
  }

  // Verify job ownership cleanly on client before submitting (RLS remains authoritative)
  const { data: jobRow, error: jobErr } = await supabase
    .from('jobs')
    .select('id, recruiter_id')
    .eq('id', jobId)
    .maybeSingle();

  if (jobErr) throw jobErr;
  if (!jobRow || jobRow.recruiter_id !== user.id) {
    throw new Error('Only the job owner can add translations for this listing.');
  }

  const { data, error } = await supabase
    .from('job_translations')
    .insert({
      job_id: jobId,
      language_tag: normalizedTag,
      translated_title: cleanTitle || null,
      translated_description: cleanDescription || null,
      translated_requirements: cleanRequirements || null,
    })
    .select(
      'id, job_id, language_tag, translated_title, translated_description, translated_requirements, created_at'
    )
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error(
        `A translation for "${normalizedTag}" already exists. Updating existing translations is blocked under current RLS policies.`
      );
    }
    throw error;
  }

  return data;
}

/**
 * Updates an existing recruiter-owned translation row in `public.job_translations`
 * without altering original `public.jobs` text (Migration 021 UPDATE RLS).
 */
export async function updateJobTranslation({
  translationId,
  jobId,
  translatedTitle,
  translatedDescription,
  translatedRequirements,
}) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required to update job translations.');
  }
  if (!translationId || !jobId) {
    throw new Error('Translation ID and Job ID are required.');
  }
  if (isPrototypeId(translationId) || isPrototypeId(jobId)) {
    throw new Error('Translations for prototype listings cannot be modified in the live database.');
  }

  const cleanTitle = (translatedTitle || '').trim();
  const cleanDescription = (translatedDescription || '').trim();
  const cleanRequirements = (translatedRequirements || '').trim();
  if (!cleanTitle && !cleanDescription && !cleanRequirements) {
    throw new Error('Provide at least a translated title, description, or requirements.');
  }

  const { data, error } = await supabase
    .from('job_translations')
    .update({
      translated_title: cleanTitle || null,
      translated_description: cleanDescription || null,
      translated_requirements: cleanRequirements || null,
    })
    .eq('id', translationId)
    .eq('job_id', jobId)
    .select(
      'id, job_id, language_tag, translated_title, translated_description, translated_requirements, created_at'
    )
    .single();

  if (error) throw error;
  return data;
}

/**
 * Deletes an existing translation row owned by the job's recruiter (Migration 021 DELETE RLS).
 */
export async function deleteJobTranslation({ translationId, jobId }) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required to delete job translations.');
  }
  if (!translationId || !jobId) {
    throw new Error('Translation ID and Job ID are required.');
  }
  if (isPrototypeId(translationId) || isPrototypeId(jobId)) {
    throw new Error('Translations for prototype listings cannot be modified in the live database.');
  }

  const { error } = await supabase
    .from('job_translations')
    .delete()
    .eq('id', translationId)
    .eq('job_id', jobId);

  if (error) throw error;
}

/**
 * Placeholder service boundary for future backend-proxied automated translation.
 */
export async function requestAutomatedJobTranslation() {
  throw new Error(EXTERNAL_TRANSLATION_BOUNDARY.reason);
}
