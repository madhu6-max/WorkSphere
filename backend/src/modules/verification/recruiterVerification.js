const RECRUITER_LEVEL_TYPES = {
  1: 'RECRUITER_LEVEL_1_IDENTITY',
  2: 'RECRUITER_LEVEL_2_COMPANY',
  3: 'RECRUITER_LEVEL_3_PHYSICAL',
};

const RECRUITER_VERIFICATION_TYPE_SET = new Set([
  'INDIVIDUAL_RECRUITER',
  'BUSINESS_REGISTRATION',
  'ORGANIZATION_REGISTRATION',
  RECRUITER_LEVEL_TYPES[1],
  RECRUITER_LEVEL_TYPES[2],
  RECRUITER_LEVEL_TYPES[3],
]);

const MAX_STANDARD_EVIDENCE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_EVIDENCE_BYTES = 15 * 1024 * 1024;

const ALLOWED_STANDARD_EVIDENCE_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const ALLOWED_VIDEO_EVIDENCE_MIMES = new Set([
  'video/mp4',
  'video/webm',
]);

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const AADHAAR_RAW_PATTERN = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const PAN_RAW_PATTERN = /\b[A-Z]{5}\d{4}[A-Z]\b/;

function containsRawGovernmentIdPattern(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  const upper = text.trim().toUpperCase();
  return AADHAAR_RAW_PATTERN.test(upper) || PAN_RAW_PATTERN.test(upper);
}

function getEffectiveRecordStatus(record, nowMs = Date.now()) {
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

function evaluateRecruiterVerificationSummary(records = [], nowMs = Date.now()) {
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
      effectiveStatus,
      isApproved: effectiveStatus === 'VERIFIED',
      isPending: effectiveStatus === 'PENDING',
      isRejected: effectiveStatus === 'REJECTED',
      isExpired: effectiveStatus === 'EXPIRED',
      isSubmitted: ['PENDING', 'VERIFIED'].includes(effectiveStatus),
    };
  };

  const level1 = pickLevel(1);
  const level2 = pickLevel(2);
  const level3 = pickLevel(3);

  const canAccessLevel2 = level1.isSubmitted;
  const canAccessLevel3 = canAccessLevel2 && level2.isSubmitted;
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
    level1,
    level2,
    level3,
    canAccessLevel2,
    canAccessLevel3,
    isFullyVerified,
    approvedCount,
    aggregateStatus,
  };
}

function extractEmailDomainMatch(websiteUrl, email) {
  try {
    const host = new URL(websiteUrl).hostname.replace(/^www\./i, '').toLowerCase();
    const emailDomain = String(email || '').split('@')[1]?.trim().toLowerCase() || '';
    if (!host || !emailDomain) return false;
    return emailDomain === host || emailDomain.endsWith(`.${host}`);
  } catch {
    return false;
  }
}

function sanitizeAndValidateLevelSubmission(levelNumber, rawPayload = {}) {
  const level = Number(levelNumber);
  if (![1, 2, 3].includes(level)) {
    return { error: 'Verification level must be 1, 2, or 3.' };
  }

  // Strictly refuse raw government Aadhaar/PAN field keys or embedded number strings
  if (
    Object.prototype.hasOwnProperty.call(rawPayload, 'aadhaar_number') ||
    Object.prototype.hasOwnProperty.call(rawPayload, 'aadhaarNumber') ||
    Object.prototype.hasOwnProperty.call(rawPayload, 'pan_number') ||
    Object.prototype.hasOwnProperty.call(rawPayload, 'panNumber') ||
    Object.prototype.hasOwnProperty.call(rawPayload, 'biometric_template')
  ) {
    return {
      error: 'Raw Aadhaar numbers, PAN numbers, and biometric templates cannot be submitted in MOCK / SIMULATED mode.',
    };
  }

  if (level === 1) {
    const fullName = String(rawPayload.fullNameAsPerId || '').trim();
    const identityNotes = String(rawPayload.identityNotes || '').trim().slice(0, 300);

    if (fullName.length < 2 || fullName.length > 120) {
      return { error: 'Full legal name (2–120 characters) is required for Level 1 verification.' };
    }
    if (containsRawGovernmentIdPattern(fullName) || containsRawGovernmentIdPattern(identityNotes)) {
      return {
        error: 'Do not include raw Aadhaar or PAN digits in text fields while provider checks are MOCK / SIMULATED.',
      };
    }
    if (
      !rawPayload.mockAadhaarAcknowledged ||
      !rawPayload.mockPanAcknowledged ||
      !rawPayload.mockSelfieLivenessAcknowledged ||
      !rawPayload.recruiterIdentityMatchConfirmed
    ) {
      return {
        error: 'All Level 1 provider-mode acknowledgments and identity match confirmation are required.',
      };
    }

    const sanitizedPayload = {
      level: 1,
      providerMode: 'MOCK_SIMULATED',
      fullNameAsPerId: fullName,
      aadhaarProviderStatus: 'MOCK / SIMULATED (not integrated)',
      panProviderStatus: 'MOCK / SIMULATED (not integrated)',
      selfieLivenessStatus: 'MOCK / SIMULATED (not integrated)',
      recruiterIdentityMatchConfirmed: true,
      identityNotes: identityNotes || null,
    };

    const summaryText = `Level 1 (Identity - MOCK/SIMULATED Providers) | Name: ${fullName}${identityNotes ? ` | Note: ${identityNotes}` : ''}`;
    return { level: 1, verificationType: RECRUITER_LEVEL_TYPES[1], sanitizedPayload, summaryText };
  }

  if (level === 2) {
    const companyName = String(rawPayload.companyName || '').trim();
    const gstin = String(rawPayload.gstin || '').trim().toUpperCase();
    const cin = String(rawPayload.cin || '').trim().toUpperCase();
    const website = String(rawPayload.officialWebsite || '').trim();
    const email = String(rawPayload.officialCompanyEmail || '').trim().toLowerCase();
    const address = String(rawPayload.companyAddress || '').trim();
    const contactPhone = String(rawPayload.companyContactPhone || '').trim();
    const association = String(rawPayload.recruiterAssociation || '').trim();

    if (companyName.length < 2 || companyName.length > 160) {
      return { error: 'Company name (2–160 characters) is required.' };
    }
    if (gstin && !GSTIN_REGEX.test(gstin)) {
      return { error: 'Invalid GSTIN format.' };
    }
    if (cin && !CIN_REGEX.test(cin)) {
      return { error: 'Invalid CIN format.' };
    }
    let parsedUrl;
    try {
      parsedUrl = new URL(website);
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return { error: 'Official website must use http:// or https://.' };
      }
    } catch {
      return { error: 'A valid official company website URL is required.' };
    }
    if (!EMAIL_REGEX.test(email)) {
      return { error: 'A valid official company email address is required.' };
    }
    if (address.length < 8 || address.length > 280) {
      return { error: 'Company address (8–280 characters) is required.' };
    }
    if (!/^[+\d\s()-]{7,20}$/.test(contactPhone)) {
      return { error: 'Valid official company contact phone is required.' };
    }
    if (association.length < 2 || association.length > 100) {
      return { error: 'Recruiter company association is required.' };
    }
    if (containsRawGovernmentIdPattern([companyName, address, association].join(' '))) {
      return { error: 'Raw Aadhaar or PAN digits are not allowed in company verification metadata.' };
    }

    const domainMatchesWebsite = extractEmailDomainMatch(parsedUrl.toString(), email);
    const sanitizedPayload = {
      level: 2,
      companyName,
      gstin: gstin || null,
      cin: cin || null,
      officialWebsite: parsedUrl.toString(),
      officialCompanyEmail: email,
      domainMatchesWebsite,
      companyAddress: address,
      companyContactPhone: contactPhone,
      recruiterAssociation: association,
    };

    const summaryText = [
      `Level 2 (Company) | ${companyName}`,
      gstin ? `GSTIN: ${gstin}` : null,
      cin ? `CIN: ${cin}` : null,
      `Web: ${parsedUrl.hostname}`,
      `Email: ${email}`,
      `Role: ${association}`,
    ]
      .filter(Boolean)
      .join(' | ');

    return { level: 2, verificationType: RECRUITER_LEVEL_TYPES[2], sanitizedPayload, summaryText };
  }

  // Level 3: Physical Business Verification
  const addressEvidence = String(rawPayload.businessAddressEvidence || '').trim();
  const city = String(rawPayload.locationCity || '').trim();
  const stateRegion = String(rawPayload.locationState || '').trim().slice(0, 100);
  const country = String(rawPayload.locationCountry || '').trim().toUpperCase();
  const postalCode = String(rawPayload.postalCode || '').trim().slice(0, 24);
  const geoNote = String(rawPayload.locationCoordinates || '').trim().slice(0, 80);

  if (addressEvidence.length < 10 || addressEvidence.length > 400) {
    return { error: 'Business address evidence summary (10–400 characters) is required.' };
  }
  if (city.length < 2 || city.length > 100) {
    return { error: 'Office city/locality (2–100 characters) is required.' };
  }
  if (!/^[A-Z]{2}$/.test(country)) {
    return { error: 'Valid 2-letter ISO country code is required.' };
  }
  if (!rawPayload.reverificationAcknowledged) {
    return { error: 'Periodic re-verification acknowledgment is required.' };
  }
  if (containsRawGovernmentIdPattern([addressEvidence, city, geoNote].join(' '))) {
    return { error: 'Raw Aadhaar or PAN digits are not allowed in physical verification metadata.' };
  }

  const sanitizedPayload = {
    level: 3,
    businessAddressEvidence: addressEvidence,
    locationCity: city,
    locationState: stateRegion || null,
    locationCountry: country,
    postalCode: postalCode || null,
    locationCoordinates: geoNote || null,
    reverificationAcknowledged: true,
  };

  const summaryText = `Level 3 (Physical Business) | ${city}, ${country} | Evidence: ${addressEvidence}`;
  return { level: 3, verificationType: RECRUITER_LEVEL_TYPES[3], sanitizedPayload, summaryText };
}

module.exports = {
  RECRUITER_LEVEL_TYPES,
  RECRUITER_VERIFICATION_TYPE_SET,
  MAX_STANDARD_EVIDENCE_BYTES,
  MAX_VIDEO_EVIDENCE_BYTES,
  ALLOWED_STANDARD_EVIDENCE_MIMES,
  ALLOWED_VIDEO_EVIDENCE_MIMES,
  containsRawGovernmentIdPattern,
  getEffectiveRecordStatus,
  evaluateRecruiterVerificationSummary,
  sanitizeAndValidateLevelSubmission,
};
