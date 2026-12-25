import { supabase } from '../../../config/supabase';
import {
  extractOwnedAvatarPathFromUrl,
  isSafeAvatarUrl,
  sanitizeStorageFilename,
  validateAvatarFile,
} from '../../../shared/utils/storageValidation';

const AVATARS_BUCKET = 'avatars';

export { validateAvatarFile };

/**
 * Uploads an image file to `avatars/{auth.uid()}/{uuid}_{filename}`, updates
 * `public.profiles.avatar_url`, and removes the previous owned avatar object.
 */
export async function uploadMyAvatar(file, previousAvatarUrl = null) {
  const validationError = validateAvatarFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required to upload a profile photo.');
  }

  const uniqueId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  const safeName = sanitizeStorageFilename(file.name, 'avatar.png');
  const storagePath = `${user.id}/${uniqueId}_${safeName}`;

  const { error: uploadErr } = await supabase.storage
    .from(AVATARS_BUCKET)
    .upload(storagePath, file, {
      contentType: file.type,
      upsert: false,
    });

  if (uploadErr) throw uploadErr;

  const { data: pubData } = supabase.storage
    .from(AVATARS_BUCKET)
    .getPublicUrl(storagePath);

  const nextUrl = pubData?.publicUrl || '';
  if (!nextUrl || !isSafeAvatarUrl(nextUrl)) {
    await supabase.storage.from(AVATARS_BUCKET).remove([storagePath]);
    throw new Error('Unable to resolve valid avatar URL.');
  }

  const { error: dbErr } = await supabase
    .from('profiles')
    .update({
      avatar_url: nextUrl,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (dbErr) {
    await supabase.storage.from(AVATARS_BUCKET).remove([storagePath]);
    throw dbErr;
  }

  const oldPath = extractOwnedAvatarPathFromUrl(previousAvatarUrl, user.id);
  if (oldPath && oldPath !== storagePath) {
    await supabase.storage.from(AVATARS_BUCKET).remove([oldPath]).catch(() => null);
  }

  return nextUrl;
}

/**
 * Clears `public.profiles.avatar_url` and deletes the owned avatar object if present.
 */
export async function removeMyAvatar(currentAvatarUrl = null) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  const { error: dbErr } = await supabase
    .from('profiles')
    .update({
      avatar_url: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (dbErr) throw dbErr;

  const oldPath = extractOwnedAvatarPathFromUrl(currentAvatarUrl, user.id);
  if (oldPath) {
    await supabase.storage.from(AVATARS_BUCKET).remove([oldPath]).catch(() => null);
  }
}
