import {
  addPrototypeResume,
  buildPrototypeFilePreview,
  deletePrototypeResume,
  getActiveDemoPersona,
  getPrototypeResumes,
  isPrototypeId,
  resolvePrototypeFilePreviewUrl,
} from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';
import {
  ALLOWED_RESUME_MIME_TYPES,
  MAX_RESUME_BYTES,
  isSafeResumePath,
  sanitizeStorageFilename,
  validateResumeFile,
} from '../../../shared/utils/storageValidation';

export { ALLOWED_RESUME_MIME_TYPES, MAX_RESUME_BYTES, validateResumeFile };

/**
 * Fetches resumes owned by the authenticated worker from public.resumes (or prototypeStore).
 */
export async function fetchMyResumes(workerId) {
  if (!workerId) return [];
  if (isPrototypeId(workerId)) {
    return getPrototypeResumes(workerId);
  }
  const { data, error } = await supabase
    .from('resumes')
    .select('id, worker_id, file_name, storage_path, file_type, file_size, created_at')
    .eq('worker_id', workerId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

/**
 * Uploads a resume file to the private `resumes` bucket at
 * `{authenticated_user_uuid}/{unique_filename}` and inserts a public.resumes row.
 */
export async function uploadMyResume(file) {
  const validationError = validateResumeFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const activePersona = getActiveDemoPersona();
  if (activePersona) {
    const preview = await buildPrototypeFilePreview(file).catch(() => ({
      name: file.name,
      size: file.size,
      type: file.type,
      dataUrl: '',
      previewUrl: '',
    }));
    return addPrototypeResume(activePersona.userId, preview);
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required to upload a resume.');
  }

  const uniqueId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  const safeName = sanitizeStorageFilename(file.name, 'resume.pdf');
  const storagePath = `${user.id}/${uniqueId}_${safeName}`;

  const { error: uploadErr } = await supabase.storage
    .from('resumes')
    .upload(storagePath, file, {
      contentType: file.type || undefined,
      upsert: false,
    });

  if (uploadErr) throw uploadErr;

  const { data: insertedRow, error: insertErr } = await supabase
    .from('resumes')
    .insert({
      worker_id: user.id,
      file_name: file.name,
      storage_path: storagePath,
      file_type: file.type || null,
      file_size: file.size,
    })
    .select('id, worker_id, file_name, storage_path, file_type, file_size, created_at')
    .single();

  if (insertErr) {
    // Roll back orphaned storage object if metadata insert fails
    await supabase.storage.from('resumes').remove([storagePath]);
    throw insertErr;
  }

  return insertedRow;
}

/**
 * Deletes a worker's own resume metadata record and private storage object.
 */
export async function deleteMyResume(resume) {
  const activePersona = getActiveDemoPersona();
  if (activePersona && resume?.is_prototype) {
    deletePrototypeResume(activePersona.userId, resume.id);
    return;
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  if (resume?.is_prototype) {
    deletePrototypeResume(user.id, resume.id);
    return;
  }

  const { error: dbErr } = await supabase
    .from('resumes')
    .delete()
    .eq('id', resume.id)
    .eq('worker_id', user.id);

  if (dbErr) throw dbErr;

  if (resume.storage_path) {
    await supabase.storage.from('resumes').remove([resume.storage_path]);
  }
}

/**
 * Generates a short-lived (60s) signed URL for private resume viewing.
 * Never generates or exposes permanent public URLs.
 */
export async function createSignedResumeUrl(storagePath, expiresInSeconds = 60) {
  if (isPrototypeId(storagePath)) {
    const activePersona = getActiveDemoPersona();
    const match = activePersona
      ? getPrototypeResumes(activePersona.userId).find((r) => r.storage_path === storagePath)
      : null;
    const protoUrl = match ? resolvePrototypeFilePreviewUrl(match) : '';
    if (protoUrl) return protoUrl;
    throw new Error('Prototype sample resume reference (no binary attached in localStorage).');
  }
  if (!isSafeResumePath(storagePath)) {
    throw new Error('Resume storage path is invalid or missing.');
  }

  const ttl = Math.min(300, Math.max(15, Number(expiresInSeconds) || 60));
  const { data, error } = await supabase.storage
    .from('resumes')
    .createSignedUrl(storagePath, ttl);

  if (error) throw error;
  if (!data?.signedUrl) {
    throw new Error('Unable to generate authorized resume access URL.');
  }

  return data.signedUrl;
}
