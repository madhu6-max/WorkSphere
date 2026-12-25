export const MAX_RESUME_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_RESUME_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];
const ALLOWED_RESUME_EXTENSIONS = ['.pdf', '.doc', '.docx'];

export const MAX_VERIFICATION_DOC_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_VERIFICATION_DOC_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
];
const ALLOWED_VERIFICATION_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.webp'];

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB
export const ALLOWED_AVATAR_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
];
const ALLOWED_AVATAR_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function sanitizeStorageFilename(name, fallback = 'file') {
  return (name || fallback)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 140);
}

export function validateResumeFile(file) {
  if (!file) return 'Please select a file to upload.';
  if (typeof file.size !== 'number' || file.size <= 0) {
    return 'Resume file cannot be empty.';
  }
  if (file.size > MAX_RESUME_BYTES) {
    return 'Resume file must be 5 MB or smaller.';
  }
  const lowerName = (file.name || '').toLowerCase();
  const hasValidExt = ALLOWED_RESUME_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasValidMime = ALLOWED_RESUME_MIME_TYPES.includes((file.type || '').toLowerCase());
  if (!hasValidExt || (file.type && !hasValidMime)) {
    return 'Only PDF, DOC, and DOCX files are allowed.';
  }
  return '';
}

export function isSafeResumePath(storagePath, expectedWorkerId = null) {
  if (typeof storagePath !== 'string') return false;
  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\\')) return false;
  const parts = trimmed.split('/');
  if (parts.length !== 2) return false;
  if (!UUID_REGEX.test(parts[0]) || !/^[a-zA-Z0-9._-]+$/.test(parts[1])) return false;
  if (expectedWorkerId && parts[0].toLowerCase() !== String(expectedWorkerId).toLowerCase()) {
    return false;
  }
  return true;
}

export function validateVerificationDocumentFile(file) {
  if (!file) return 'Please select a supporting document file.';
  if (typeof file.size !== 'number' || file.size <= 0) {
    return 'Verification document cannot be empty.';
  }
  if (file.size > MAX_VERIFICATION_DOC_BYTES) {
    return 'Verification document must be 5 MB or smaller.';
  }
  const lowerName = (file.name || '').toLowerCase();
  const hasValidExt = ALLOWED_VERIFICATION_EXTENSIONS.some((ext) =>
    lowerName.endsWith(ext)
  );
  const hasValidMime = ALLOWED_VERIFICATION_DOC_MIME_TYPES.includes(
    (file.type || '').toLowerCase()
  );
  if (!hasValidExt || (file.type && !hasValidMime)) {
    return 'Only PDF, JPG, PNG, and WEBP files are allowed.';
  }
  return '';
}

export function isSafeVerificationDocPath(storagePath, userId, verificationId) {
  if (typeof storagePath !== 'string') return false;
  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\\')) return false;
  const parts = trimmed.split('/');
  if (parts.length !== 3) return false;
  return (
    UUID_REGEX.test(parts[0]) &&
    UUID_REGEX.test(parts[1]) &&
    parts[0].toLowerCase() === String(userId || '').toLowerCase() &&
    parts[1].toLowerCase() === String(verificationId || '').toLowerCase() &&
    /^[a-zA-Z0-9._-]+$/.test(parts[2])
  );
}

export function validateAvatarFile(file) {
  if (!file) return 'Please choose an image file.';
  if (typeof file.size !== 'number' || file.size <= 0) {
    return 'Avatar image cannot be empty.';
  }
  if (file.size > MAX_AVATAR_BYTES) {
    return 'Profile photo must be 2 MB or smaller.';
  }
  const lowerName = (file.name || '').toLowerCase();
  const hasValidExt = ALLOWED_AVATAR_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasValidMime = ALLOWED_AVATAR_MIME_TYPES.includes(
    (file.type || '').toLowerCase()
  );
  if (!hasValidExt || !hasValidMime) {
    return 'Only JPG, PNG, and WEBP profile images are allowed.';
  }
  return '';
}

export function isSafeAvatarPath(storagePath, userId) {
  if (typeof storagePath !== 'string') return false;
  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\\')) return false;
  const parts = trimmed.split('/');
  if (parts.length !== 2) return false;
  return (
    UUID_REGEX.test(parts[0]) &&
    parts[0].toLowerCase() === String(userId || '').toLowerCase() &&
    /^[a-zA-Z0-9._-]+$/.test(parts[1])
  );
}

export function extractOwnedAvatarPathFromUrl(avatarUrl, userId) {
  if (typeof avatarUrl !== 'string' || !userId) return null;
  const marker = '/storage/v1/object/public/avatars/';
  const idx = avatarUrl.indexOf(marker);
  if (idx === -1) return null;
  const rawPath = avatarUrl.slice(idx + marker.length).split('?')[0];
  return isSafeAvatarPath(rawPath, userId) ? rawPath : null;
}

export function isSafeAvatarUrl(avatarUrl) {
  if (!avatarUrl) return true;
  if (typeof avatarUrl !== 'string') return false;
  const trimmed = avatarUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  if (/\/storage\/v1\/object\/(?:public|sign)\/(?:resumes|verification-documents)\//i.test(trimmed)) {
    return false;
  }
  return true;
}
