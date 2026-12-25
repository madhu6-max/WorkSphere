import { validateVerificationDocumentFile } from '../../../shared/utils/storageValidation.js';

export const RECRUITER_LEVEL_TYPES = {
  1: 'RECRUITER_LEVEL_1_IDENTITY',
  2: 'RECRUITER_LEVEL_2_COMPANY',
  3: 'RECRUITER_LEVEL_3_PHYSICAL',
};

export const RECRUITER_VERIFICATION_TYPE_SET = new Set([
  'INDIVIDUAL_RECRUITER',
  'BUSINESS_REGISTRATION',
  'ORGANIZATION_REGISTRATION',
  RECRUITER_LEVEL_TYPES[1],
  RECRUITER_LEVEL_TYPES[2],
  RECRUITER_LEVEL_TYPES[3],
]);

export const MAX_WALKTHROUGH_VIDEO_BYTES = 15 * 1024 * 1024; // 15 MB
export const ALLOWED_WALKTHROUGH_VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'];
export const ALLOWED_WALKTHROUGH_VIDEO_EXTENSIONS = ['.mp4', '.webm'];

export const ALLOWED_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const ALLOWED_PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const AADHAAR_RAW_PATTERN = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const PAN_RAW_PATTERN = /\b[A-Z]{5}\d{4}[A-Z]\b/;

export const RECRUITER_ASSOCIATION_OPTIONS = [
  'OWNER_FOUNDER',
  'DIRECTOR_PARTNER',
  'HR_RECRUITER',
  'AUTHORIZED_HIRING_MANAGER',
  'INDIVIDUAL_EMPLOYER',
];

export function containsRawGovernmentIdPattern(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  const normalized = text.trim().toUpperCase();
  return AADHAAR_RAW_PATTERN.test(normalized) || PAN_RAW_PATTERN.test(normalized);
}

export function validateOfficePhotoFile(file) {
  if (!file) return 'Please choose an office photograph (JPG, PNG, or WEBP).';
  if (typeof file.size !== 'number' || file.size <= 0) return 'Photo file cannot be empty.';
  if (file.size > 5 * 1024 * 1024) return 'Each office photograph must be 5 MB or smaller.';
  const lower = (file.name || '').toLowerCase();
  const validExt = ALLOWED_PHOTO_EXTENSIONS.some((ext) => lower.endsWith(ext));
  const validMime = ALLOWED_PHOTO_MIME_TYPES.includes((file.type || '').toLowerCase());
  if (!validExt || (file.type && !validMime)) {
    return 'Office photographs must be JPG, PNG, or WEBP.';
  }
  return '';
}

export function validateWalkthroughVideoFile(file) {
  if (!file) return '';
  if (typeof file.size !== 'number' || file.size <= 0) return 'Video file cannot be empty.';
  if (file.size > MAX_WALKTHROUGH_VIDEO_BYTES) {
    return 'Walkthrough video must be 15 MB or smaller.';
  }
  const lower = (file.name || '').toLowerCase();
  const validExt = ALLOWED_WALKTHROUGH_VIDEO_EXTENSIONS.some((ext) => lower.endsWith(ext));
  const validMime = ALLOWED_WALKTHROUGH_VIDEO_MIME_TYPES.includes((file.type || '').toLowerCase());
  if (!validExt || (file.type && !validMime)) {
    return 'Walkthrough video must be MP4 or WEBM.';
  }
  return '';
}

export function validateLevel1Input(input = {}, documentFile = null) {
  const fullName = String(input.fullNameAsPerId || '').trim();
  const declarationNotes = String(input.identityNotes || '').trim();

  if (fullName.length < 2 || fullName.length > 120) {
    return 'Enter your full legal name as shown on official identification (2–120 characters).';
  }
  if (containsRawGovernmentIdPattern(fullName) || containsRawGovernmentIdPattern(declarationNotes)) {
    return 'Do not enter raw Aadhaar or PAN numbers in MOCK / SIMULATED mode.';
  }
  if (!input.mockAadhaarAcknowledged) {
    return 'Acknowledge the MOCK / SIMULATED Aadhaar provider status to continue.';
  }
  if (!input.mockPanAcknowledged) {
    return 'Acknowledge the MOCK / SIMULATED PAN provider status to continue.';
  }
  if (!input.mockSelfieLivenessAcknowledged) {
    return 'Acknowledge the MOCK / SIMULATED selfie & liveness check notice to continue.';
  }
  if (!input.recruiterIdentityMatchConfirmed) {
    return 'Confirm that your recruiter identity matches your WORKSPHERE account details.';
  }
  if (documentFile) {
    const docErr = validateVerificationDocumentFile(documentFile);
    if (docErr) return docErr;
  }
  return '';
}

export function validateLevel2Input(input = {}, documentFile = null, { requireDocument = true } = {}) {
  const companyName = String(input.companyName || '').trim();
  const gstin = String(input.gstin || '').trim().toUpperCase();
  const cin = String(input.cin || '').trim().toUpperCase();
  const website = String(input.officialWebsite || '').trim();
  const email = String(input.officialCompanyEmail || '').trim().toLowerCase();
  const companyAddress = String(input.companyAddress || '').trim();
  const companyContact = String(input.companyContactPhone || '').trim();
  const association = String(input.recruiterAssociation || '').trim();

  if (companyName.length < 2 || companyName.length > 160) {
    return 'Company or organization name must be between 2 and 160 characters.';
  }
  if (gstin && !GSTIN_REGEX.test(gstin)) {
    return 'Enter a valid 15-character GSTIN (e.g. 22AAAAA0000A1Z5) or leave blank if not applicable.';
  }
  if (cin && !CIN_REGEX.test(cin)) {
    return 'Enter a valid 21-character CIN or leave blank if not applicable.';
  }
  if (!website) {
    return 'Official company website URL is required.';
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(website);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return 'Official website must begin with https:// or http://.';
    }
  } catch {
    return 'Enter a valid official company website URL (e.g. https://company.com).';
  }
  if (!EMAIL_REGEX.test(email)) {
    return 'Enter a valid official company email address.';
  }
  if (companyAddress.length < 8 || companyAddress.length > 280) {
    return 'Enter the registered company address (8–280 characters).';
  }
  if (!/^[+\d\s()-]{7,20}$/.test(companyContact)) {
    return 'Enter a valid official company contact phone number.';
  }
  if (!association || association.length < 2) {
    return 'Specify your association with the company.';
  }
  if (containsRawGovernmentIdPattern([companyName, companyAddress, association].join(' '))) {
    return 'Do not enter raw personal Aadhaar or PAN numbers into company verification fields.';
  }
  if (requireDocument && !documentFile) {
    return 'Upload a business registration document (PDF, JPG, PNG, or WEBP, max 5 MB).';
  }
  if (documentFile) {
    const docErr = validateVerificationDocumentFile(documentFile);
    if (docErr) return docErr;
  }
  return '';
}

export function validateLevel3Input(
  input = {},
  { officePhotos = [], walkthroughVideo = null, requirePhoto = true } = {}
) {
  const addressEvidence = String(input.businessAddressEvidence || '').trim();
  const city = String(input.locationCity || '').trim();
  const country = String(input.locationCountry || '').trim().toUpperCase();

  if (addressEvidence.length < 10 || addressEvidence.length > 400) {
    return 'Provide clear business address evidence details (10–400 characters).';
  }
  if (city.length < 2 || city.length > 100) {
    return 'Enter the office city or locality.';
  }
  if (!/^[A-Z]{2}$/.test(country)) {
    return 'Select a valid 2-letter ISO country code for the business location.';
  }
  if (!input.reverificationAcknowledged) {
    return 'Confirm acknowledgment of periodic business re-verification.';
  }
  if (requirePhoto && (!Array.isArray(officePhotos) || officePhotos.length === 0)) {
    return 'Upload at least 1 office photograph for physical verification review.';
  }
  if (Array.isArray(officePhotos)) {
    if (officePhotos.length > 3) {
      return 'You may upload at most 3 office photographs.';
    }
    for (const photo of officePhotos) {
      const photoErr = validateOfficePhotoFile(photo);
      if (photoErr) return photoErr;
    }
  }
  if (walkthroughVideo) {
    const videoErr = validateWalkthroughVideoFile(walkthroughVideo);
    if (videoErr) return videoErr;
  }
  return '';
}

export function getEffectiveRecordStatus(record, nowMs = Date.now()) {
  if (!record) return 'UNSUBMITTED';
  const raw = record.verification_status || 'PENDING';
  if (raw === 'VERIFIED' && record.expires_at) {
    const expiresMs = new Date(record.expires_at).getTime();
    if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
      return 'EXPIRED';
    }
  }
  return raw;
}

/**
 * Computes authoritative level-by-level progression and publishing eligibility
 * strictly from stored `verification_records` (never from mock flags).
 */
export function evaluateRecruiterVerificationSummary(
  records = [],
  nowMs = Date.now()
) {
  const safeRecords = Array.isArray(records) ? records : records ? [records] : [];
  const sorted = [...safeRecords].sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );

  const pickLevel = (levelNumber) => {
    const verificationType = RECRUITER_LEVEL_TYPES[levelNumber];
    const history = sorted.filter((r) => r.verification_type === verificationType);
    const latest = history[0] || null;
    const effectiveStatus = getEffectiveRecordStatus(latest, nowMs);

    return {
      level: levelNumber,
      verificationType,
      record: latest,
      history,
      effectiveStatus,
      isApproved: effectiveStatus === 'VERIFIED',
      isPending: effectiveStatus === 'PENDING',
      isRejected: effectiveStatus === 'REJECTED',
      isExpired: effectiveStatus === 'EXPIRED',
      isSubmitted: ['PENDING', 'VERIFIED'].includes(effectiveStatus),
      canResubmit: ['UNSUBMITTED', 'REJECTED', 'EXPIRED'].includes(effectiveStatus),
    };
  };

  const level1 = pickLevel(1);
  const level2 = pickLevel(2);
  const level3 = pickLevel(3);

  const canAccessLevel1 = true;
  const canAccessLevel2 = level1.isSubmitted;
  const canAccessLevel3 = canAccessLevel2 && level2.isSubmitted;
  const allLevelsSubmitted = level1.isSubmitted && level2.isSubmitted && level3.isSubmitted;
  const isFullyVerified = level1.isApproved && level2.isApproved && level3.isApproved;
  const approvedCount = [level1, level2, level3].filter((l) => l.isApproved).length;

  let aggregateStatus = 'UNVERIFIED';
  if (isFullyVerified) {
    aggregateStatus = 'VERIFIED';
  } else if (level1.isRejected || level2.isRejected || level3.isRejected) {
    aggregateStatus = 'REJECTED';
  } else if (level1.isExpired || level2.isExpired || level3.isExpired) {
    aggregateStatus = 'EXPIRED';
  } else if (level1.isPending || level2.isPending || level3.isPending || approvedCount > 0) {
    aggregateStatus = 'PENDING';
  }

  return {
    levels: { 1: level1, 2: level2, 3: level3 },
    level1,
    level2,
    level3,
    canAccessLevel1,
    canAccessLevel2,
    canAccessLevel3,
    allLevelsSubmitted,
    isFullyVerified,
    approvedCount,
    aggregateStatus,
  };
}

export function extractEmailDomainMatch(websiteUrl, email) {
  try {
    const host = new URL(websiteUrl).hostname.replace(/^www\./i, '').toLowerCase();
    const emailDomain = String(email || '').split('@')[1]?.trim().toLowerCase() || '';
    if (!host || !emailDomain) return false;
    return emailDomain === host || emailDomain.endsWith(`.${host}`);
  } catch {
    return false;
  }
}
