const { RECRUITER_LEVEL_TYPES } = require('./recruiterVerification');

/**
 * First-class logical verification statuses.
 * CHANGES_REQUESTED is intentionally distinct from REJECTED.
 */
const LOGICAL_VERIFICATION_STATUSES = [
  'PENDING',
  'VERIFIED',
  'CHANGES_REQUESTED',
  'REJECTED',
  'EXPIRED',
];

/**
 * Allowed verification types in WORKSPHERE, reusing public.verification_records.verification_type.
 */
const INTEGRATED_VERIFICATION_TYPES = [
  'IDENTITY_BASIC',
  'WORKER_IDENTITY',
  'INDIVIDUAL_RECRUITER',
  'BUSINESS_REGISTRATION',
  'ORGANIZATION_REGISTRATION',
  RECRUITER_LEVEL_TYPES[1],
  RECRUITER_LEVEL_TYPES[2],
  RECRUITER_LEVEL_TYPES[3],
  'JOB_CATEGORY_EVIDENCE',
];

/**
 * Country-specific document & legal rules.
 * Never defaults global employers to Indian statutory IDs (GSTIN/CIN/Aadhaar/PAN).
 */
const COUNTRY_LEGAL_PROFILES = {
  IN: {
    countryName: 'India',
    identityNote: 'Masked government ID metadata only (raw Aadhaar/PAN numbers are never stored).',
    entityDocumentTypes: [
      'Shops & Establishments Certificate',
      'Certificate of Incorporation (MCA)',
      'Udyam / MSME Registration',
      'GST Registration Certificate',
      'Society / Trust Registration Deed',
    ],
    categoryOverrides: {
      AGRICULTURE: ['Land Ownership Extract (ROR / Patta / 7-12)', 'Registered Agricultural Lease Deed', 'FPO / Agricultural Cooperative Authorization'],
      DRIVING: ['RTO Commercial Transport Permit', 'Fleet Operator License', 'Commercial Vehicle Registration & Employer Authorization'],
      RETAIL: ['Shops & Establishments Certificate', 'Municipal Trade License', 'GST Registration Certificate'],
      HOSPITALITY: ['FSSAI Food Business License / Registration', 'Municipal Trade License', 'Hotel / Catering Establishment Permit'],
      HEALTHCARE: ['Clinical Establishments Registration', 'State Medical / Nursing Council Facility Affiliation', 'Pharmacy Drug License'],
      SECURITY: ['PSARA Private Security Agency License', 'Commercial Facility Service Contract Authorization'],
    },
  },
  US: {
    countryName: 'United States',
    identityNote: 'Government-issued photo ID verification (raw SSN or full ID numbers must never be uploaded).',
    entityDocumentTypes: [
      'State Business Registration / Articles of Incorporation',
      'IRS EIN Confirmation Letter (masked EIN)',
      'Local Municipal Business Operating License',
    ],
    categoryOverrides: {
      AGRICULTURE: ['Agricultural Property Deed / USDA Farm Operator Record', 'Written Farm Lease Authorization'],
      DRIVING: ['USDOT / FMCSA Operating Authority', 'State Commercial Fleet Registration'],
      HEALTHCARE: ['State Department of Health Facility License', 'CLIA / CMS Provider Accreditation'],
    },
  },
  GB: {
    countryName: 'United Kingdom',
    identityNote: 'Government-issued photo ID verification (do not store full passport/NIN numbers in notes).',
    entityDocumentTypes: [
      'Companies House Certificate of Incorporation',
      'HMRC Business Registration Confirmation',
      'Charity Commission Registration',
    ],
    categoryOverrides: {
      AGRICULTURE: ['Land Registry Title / Rural Payments Agency Holding Reference', 'Agricultural Tenancy Agreement'],
      DRIVING: ['DVSA Goods / PSV Vehicle Operator Licence', 'Local Council Private Hire Operator Licence'],
      HEALTHCARE: ['Care Quality Commission (CQC) Registration', 'NHS / Allied Healthcare Facility Accreditation'],
    },
  },
  AE: {
    countryName: 'United Arab Emirates',
    identityNote: 'Authorized representative identity verification (do not include raw Emirates ID numbers in text fields).',
    entityDocumentTypes: [
      'DED Commercial / Trade License',
      'Free Zone Authority Trade License',
      'MOHRE Establishment Card',
    ],
    categoryOverrides: {
      DRIVING: ['RTA Commercial Transport Permit', 'Fleet Operator License'],
      HEALTHCARE: ['DHA / DOH / MOHAP Facility License'],
    },
  },
  SG: {
    countryName: 'Singapore',
    identityNote: 'Authorized representative verification (do not submit raw NRIC/FIN numbers).',
    entityDocumentTypes: [
      'ACRA BizFile Business Profile',
      'MOM Employment Agency License (if applicable)',
    ],
    categoryOverrides: {
      HOSPITALITY: ['SFA Food Shop / Stall License'],
      DRIVING: ['LTA Commercial Fleet / Transport Operator Approval'],
    },
  },
  CA: {
    countryName: 'Canada',
    identityNote: 'Government photo ID confirmation (do not store full SIN or passport numbers).',
    entityDocumentTypes: [
      'Federal / Provincial Certificate of Incorporation',
      'CRA Business Number Registration (masked)',
      'Municipal Business License',
    ],
    categoryOverrides: {
      AGRICULTURE: ['Provincial Farm Property Deed / Agricultural Lease', 'Agricultural Employer Authorization'],
      DRIVING: ['National Safety Code (NSC) / Commercial Carrier Certificate'],
    },
  },
  AU: {
    countryName: 'Australia',
    identityNote: 'Photo ID verification (do not upload Tax File Number or raw license numbers unnecessarily).',
    entityDocumentTypes: [
      'ASIC Business Name / ACN Registration',
      'Australian Business Register (ABN) Confirmation',
    ],
    categoryOverrides: {
      CONSTRUCTION: ['State Builder / Trade Contractor Licence'],
      HEALTHCARE: ['AHPRA / State Health Care Facility Registration'],
    },
  },
  DE: {
    countryName: 'Germany',
    identityNote: 'Authorized employer verification (do not store raw national ID numbers unnecessarily).',
    entityDocumentTypes: [
      'Handelsregister Extract (Commercial Register)',
      'Gewerbeanmeldung (Trade Office Registration)',
    ],
    categoryOverrides: {
      DRIVING: ['EU Community Transport Licence (GüKG / PBefG)'],
      HOSPITALITY: ['Gaststättenerlaubnis (Hospitality Permit)'],
    },
  },
  DEFAULT: {
    countryName: 'International',
    identityNote: 'Country-appropriate government photo ID reference (masked reference only).',
    entityDocumentTypes: [
      'National Business / Corporate Registry Extract',
      'Municipal Trade or Operating License',
      'Official Tax / Employer Registration Certificate',
      'Employer Representative Authorization Letter',
    ],
    categoryOverrides: {},
  },
};

/**
 * Maps all 22 WORKSPHERE seeded job categories (plus common synonyms) to canonical compliance buckets.
 */
const CATEGORY_RULE_DEFINITIONS = [
  {
    bucket: 'DOMESTIC',
    matchPatterns: ['domestic', 'household', 'babysit', 'elderly care', 'housekeeping', 'maid'],
    requiresCorporateEntity: false,
    remoteExempt: false,
    defaultDocs: [
      'Employer Government Photo ID Proof (Masked)',
      'Residential Address Confirmation',
      'Direct Household Hiring Declaration',
    ],
    reason: 'Domestic hiring involves in-home work; employer identity and residential confirmation are required rather than corporate tax filings.',
    expiryRequired: false,
  },
  {
    bucket: 'AGRICULTURE',
    matchPatterns: ['agriculture', 'farming', 'forestry', 'crop', 'livestock', 'dairy', 'horticulture'],
    requiresCorporateEntity: false,
    remoteExempt: true,
    defaultDocs: [
      'Agricultural Land Ownership Record / Title',
      'Signed Farm Lease or Land-Use Authorization',
      'Agricultural Cooperative / Estate Operator Registration',
    ],
    reason: 'On-site agricultural work requires evidence of land ownership, tenancy lease, or farm operating authority.',
    expiryRequired: false,
  },
  {
    bucket: 'DRIVING',
    matchPatterns: ['driving', 'transport', 'chauffeur', 'fleet', 'truck', 'bus'],
    requiresCorporateEntity: false,
    remoteExempt: true,
    defaultDocs: [
      'Commercial Fleet / Transport Operator Permit',
      'Vehicle Registration & Roadworthiness Proof',
      'Transport Employer Authorization',
    ],
    reason: 'Commercial driving roles require valid transport operator permits or authorized fleet ownership evidence.',
    expiryRequired: true,
  },
  {
    bucket: 'DELIVERY',
    matchPatterns: ['delivery', 'courier', 'logistics', 'warehouse', 'dispatch'],
    requiresCorporateEntity: true,
    remoteExempt: true,
    defaultDocs: [
      'Logistics / Courier Business Registration',
      'Warehouse or Dispatch Hub Operating License',
    ],
    reason: 'Delivery and logistics recruitment requires commercial operator registration and hub authorization.',
    expiryRequired: false,
  },
  {
    bucket: 'RETAIL',
    matchPatterns: ['retail', 'sales', 'customer service', 'store', 'shop', 'cashier'],
    requiresCorporateEntity: true,
    remoteExempt: true,
    defaultDocs: [
      'Shop / Storefront Trade License',
      'Commercial Business Registration Certificate',
    ],
    reason: 'On-site retail roles require storefront trade registration or business operating approval.',
    expiryRequired: false,
  },
  {
    bucket: 'HOSPITALITY',
    matchPatterns: ['hospitality', 'food', 'beverage', 'hotel', 'restaurant', 'catering', 'kitchen'],
    requiresCorporateEntity: true,
    remoteExempt: true,
    defaultDocs: [
      'Food Safety / Hospitality Operating Permit',
      'Municipal Establishment / Hotel License',
    ],
    reason: 'Hospitality and food-handling workplaces require valid health/food safety and premises licenses.',
    expiryRequired: true,
  },
  {
    bucket: 'HEALTHCARE',
    matchPatterns: ['healthcare', 'caregiving', 'nursing', 'medical', 'clinic', 'pharmacy', 'patient'],
    requiresCorporateEntity: true,
    remoteExempt: false,
    defaultDocs: [
      'Healthcare Facility / Clinic Registration',
      'Accredited Care Agency / Practitioner License',
    ],
    reason: 'Healthcare and caregiving roles require clinical facility accreditation or licensed care agency registration.',
    expiryRequired: true,
  },
  {
    bucket: 'CONSTRUCTION',
    matchPatterns: ['construction', 'civil', 'masonry', 'carpentry', 'scaffolding'],
    requiresCorporateEntity: true,
    remoteExempt: true,
    defaultDocs: [
      'Builder / Civil Contractor License',
      'Project Work-Site Authorization / Work Order',
    ],
    reason: 'Construction roles require contractor licensing or valid site execution authority.',
    expiryRequired: true,
  },
  {
    bucket: 'SKILLED_TRADES',
    matchPatterns: ['skilled trades', 'maintenance', 'electrical', 'plumbing', 'welding', 'hvac', 'mechanic'],
    requiresCorporateEntity: false,
    remoteExempt: true,
    defaultDocs: [
      'Trade Service Workshop / Contractor Registration',
      'Service Business License or Client Work Authorization',
    ],
    reason: 'Technical trade hiring requires workshop/contractor registration or authorized service engagement proof.',
    expiryRequired: false,
  },
  {
    bucket: 'SECURITY',
    matchPatterns: ['security', 'facility management', 'patrol', 'guard'],
    requiresCorporateEntity: true,
    remoteExempt: true,
    defaultDocs: [
      'Licensed Security Agency Permit',
      'Facility Management Service Contract Authorization',
    ],
    reason: 'Security roles require statutory security agency licensing or facility operator authorization.',
    expiryRequired: true,
  },
  {
    bucket: 'EDUCATION',
    matchPatterns: ['education', 'training', 'tutoring', 'school', 'coaching'],
    requiresCorporateEntity: false,
    remoteExempt: true,
    defaultDocs: [
      'School / Training Institute Accreditation',
      'Educator / Organization Identity & Teaching Authorization',
    ],
    reason: 'In-person teaching or institutional roles require institution accreditation or verified educator authorization.',
    expiryRequired: false,
  },
  {
    bucket: 'MANUFACTURING',
    matchPatterns: ['manufacturing', 'factory', 'production', 'garment', 'assembly'],
    requiresCorporateEntity: true,
    remoteExempt: true,
    defaultDocs: [
      'Factory / Industrial Operating License',
      'Manufacturing Business Registration Certificate',
    ],
    reason: 'Factory and industrial roles require plant operating registration.',
    expiryRequired: true,
  },
  {
    bucket: 'ENERGY',
    matchPatterns: ['energy', 'utilities', 'environment', 'solar', 'water'],
    requiresCorporateEntity: true,
    remoteExempt: true,
    defaultDocs: [
      'Energy / Utility Contractor Registration',
      'Environmental / Safety Compliance Permit',
    ],
    reason: 'Energy and utility deployments require contractor registration and safety compliance authorization.',
    expiryRequired: true,
  },
  {
    bucket: 'CLEANING',
    matchPatterns: ['cleaning', 'sanitation', 'janitorial', 'waste'],
    requiresCorporateEntity: false,
    remoteExempt: true,
    defaultDocs: [
      'Sanitation / Facility Contractor Registration',
      'Municipal or Commercial Premises Service Authorization',
    ],
    reason: 'Commercial sanitation work requires facility contractor registration or premises authorization.',
    expiryRequired: false,
  },
  {
    bucket: 'BEAUTY',
    matchPatterns: ['beauty', 'wellness', 'salon', 'spa', 'fitness'],
    requiresCorporateEntity: false,
    remoteExempt: true,
    defaultDocs: [
      'Salon / Wellness Center Trade License',
      'Health & Hygiene Establishment Certificate',
    ],
    reason: 'On-site salon and wellness work requires premises trade registration.',
    expiryRequired: false,
  },
  {
    bucket: 'ANIMAL_CARE',
    matchPatterns: ['animal care', 'veterinary', 'kennel', 'pet'],
    requiresCorporateEntity: false,
    remoteExempt: true,
    defaultDocs: [
      'Veterinary Clinic / Animal Care Facility License',
      'Premises or Kennel Operator Authorization',
    ],
    reason: 'Animal care facilities require veterinary or kennel operator authorization.',
    expiryRequired: false,
  },
  {
    bucket: 'CORPORATE_DIGITAL',
    matchPatterns: [
      'information technology',
      'software',
      'engineering',
      'administration',
      'office',
      'clerical',
      'finance',
      'accounting',
      'legal',
      'media',
      'design',
      'creative',
      'technology',
      'business',
    ],
    requiresCorporateEntity: true,
    remoteExempt: false,
    defaultDocs: [
      'Company Incorporation / Business Registration',
      'Recruiter Employment or Hiring Authorization Letter',
    ],
    reason: 'Company and white-collar roles require entity registration and recruiter hiring authority; physical office walkthroughs are not required for fully remote organizations.',
    expiryRequired: false,
  },
  {
    bucket: 'GENERAL_LABOR',
    matchPatterns: ['general labor', 'seasonal', 'loading', 'moving', 'event'],
    requiresCorporateEntity: false,
    remoteExempt: true,
    defaultDocs: [
      'Organizer / Contractor Identity & Site Work Permit',
      'Business Registration (if recurring commercial employer)',
    ],
    reason: 'Seasonal and general site labor requires organizer identity and work-site authorization.',
    expiryRequired: false,
  },
];

const RAW_PII_KEY_PATTERN =
  /^(aadhaar|aadhaar_?number|pan|pan_?number|ssn|social_?security|passport_?number|biometric_?template|raw_?id_?number)$/i;
const SENSITIVE_VALUE_PATTERNS = [
  /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, // Aadhaar-like 12-digit
  /\b[A-Z]{5}\d{4}[A-Z]\b/i, // Indian PAN-like
  /\b\d{3}-\d{2}-\d{4}\b/, // US SSN-like
];

function getCountryLegalProfile(countryCode) {
  const iso = String(countryCode || '').trim().toUpperCase();
  return {
    countryCode: iso || 'DEFAULT',
    ...(COUNTRY_LEGAL_PROFILES[iso] || COUNTRY_LEGAL_PROFILES.DEFAULT),
  };
}

function classifyCategoryRule(categoryName = '', customCategory = '') {
  const needle = `${categoryName || ''} ${customCategory || ''}`.trim().toLowerCase();
  if (!needle) {
    return {
      bucket: 'GENERAL',
      requiresCorporateEntity: false,
      remoteExempt: true,
      defaultDocs: ['Employer Identity & Work Authorization Proof'],
      reason: 'General employment listing requires valid employer identity or business authority.',
      expiryRequired: false,
    };
  }
  const matched = CATEGORY_RULE_DEFINITIONS.find((rule) =>
    rule.matchPatterns.some((pattern) => ['bus','spa','pet'].includes(pattern) ? new RegExp('(^|[^a-z0-9])'+pattern+'([^a-z0-9]|$)').test(needle) : needle.includes(pattern))
  );
  return (
    matched || {
      bucket: 'GENERAL',
      requiresCorporateEntity: false,
      remoteExempt: true,
      defaultDocs: ['Relevant Business, Trade, or Employer Authorization Document'],
      reason: 'Provide evidence confirming the hiring person or entity is authorized for this role.',
      expiryRequired: false,
    }
  );
}

/**
 * Resolves first-time onboarding / account-level verification requirements based on
 * account role, recruiter entity type, and jurisdiction.
 */
function resolveAccountVerificationRequirements({
  hasWorkerRole = true,
  hasRecruiterRole = false,
  recruiterType = 'INDIVIDUAL',
  countryCode = '',
  jurisdiction = '',
} = {}) {
  const country = getCountryLegalProfile(countryCode);
  const cleanJurisdiction = String(jurisdiction || '').trim();
  const regionSuffix = cleanJurisdiction ? ` (${cleanJurisdiction}, ${country.countryName})` : ` (${country.countryName})`;
  const requirements = [];

  if (hasWorkerRole && !hasRecruiterRole) {
    requirements.push({
      code: 'ACCOUNT_WORKER_IDENTITY',
      verificationType: 'WORKER_IDENTITY',
      requiredToPublish: false,
      optional: true,
      title: 'Optional Worker Identity Badge',
      description: `Optional government photo ID check${regionSuffix}. Workers can browse and apply without uploading identity documents unless a role specifically requires verification.`,
      acceptedDocumentTypes: [
        'Government Photo ID (Masked Reference)',
        'Trade Certificate / Vocational License',
      ],
      issuingAuthorityRequired: true,
      expiryRequired: false,
      collectDocumentNumber: false,
    });
  }

  if (hasRecruiterRole) {
    requirements.push({
      code: 'ACCOUNT_RECRUITER_COMBINED', verificationType: 'COMBINED_RECRUITER_VERIFICATION',
      requiredToPublish: true, optional: false,
      recruiterType, countryCode: country.countryCode,
      title: 'Combined recruiter verification',
      description: 'Confirm identity and, for business or organization recruiters, registration and workplace evidence.',
      acceptedDocumentTypes: ['Government Photo ID Confirmation (Masked)', ...(recruiterType === 'INDIVIDUAL' ? [] : [...country.entityDocumentTypes, 'Workplace photos'])],
      issuingAuthorityRequired: false, expiryRequired: false, collectDocumentNumber: false,
    });
  }

  return {
    countryCode: country.countryCode,
    countryName: country.countryName,
    jurisdiction: cleanJurisdiction || null,
    recruiterType: hasRecruiterRole ? recruiterType : 'WORKER',
    requirements,
  };
}

/**
 * Resolves exact required verification checks before publishing a job based on:
 * - Job category
 * - Country / jurisdiction
 * - Work arrangement (ONSITE, REMOTE, HYBRID)
 * - Employment type
 * - Recruiter / employer type (INDIVIDUAL, BUSINESS, ORGANIZATION)
 */
function resolveJobVerificationRequirements({
  recruiterType = 'INDIVIDUAL',
  countryCode = '',
  accountCountryCode = countryCode,
  jurisdiction = '',
  categoryName = '',
  customCategory = '',
  workMode = 'ONSITE',
  employmentType = 'FULL_TIME',
} = {}) {
  const country = getCountryLegalProfile(countryCode);
  const cleanJurisdiction = String(jurisdiction || '').trim();
  const categoryRule = classifyCategoryRule(categoryName, customCategory);
  const normalizedWorkMode = String(workMode || 'ONSITE').toUpperCase();
  const normalizedRecruiterType = String(recruiterType || 'INDIVIDUAL').toUpperCase();
  const isRemote = normalizedWorkMode === 'REMOTE';

  const accountBaseline = resolveAccountVerificationRequirements({
    hasWorkerRole: false,
    hasRecruiterRole: true,
    recruiterType: normalizedRecruiterType,
    countryCode: accountCountryCode,
    jurisdiction: cleanJurisdiction,
  });

  const requirements = [...accountBaseline.requirements];

  // Category & jurisdiction-specific evidence requirement
  const countryOverrideDocs = country.categoryOverrides?.[categoryRule.bucket];
  const acceptedCategoryDocs =
    Array.isArray(countryOverrideDocs) && countryOverrideDocs.length > 0
      ? countryOverrideDocs
      : categoryRule.defaultDocs;

  const isCategoryEvidenceWaivedByRemote = Boolean(categoryRule.remoteExempt && isRemote);

  if (!isCategoryEvidenceWaivedByRemote) {
    // Domestic hiring by an individual household already relies on Identity + Residential check rather than corporate permit
    const isHouseholdIndividual =
      categoryRule.bucket === 'DOMESTIC' && normalizedRecruiterType === 'INDIVIDUAL';
    const isStandardRemoteCompany =
      categoryRule.bucket === 'CORPORATE_DIGITAL' &&
      isRemote &&
      (normalizedRecruiterType === 'BUSINESS' || normalizedRecruiterType === 'ORGANIZATION');

    if (!isStandardRemoteCompany) {
      requirements.push({
        code: `JOB_CATEGORY_${categoryRule.bucket}`,
        verificationType: 'JOB_CATEGORY_EVIDENCE',
        categoryBucket: categoryRule.bucket,
        requiredToPublish: true,
        optional: false,
        title: isHouseholdIndividual
          ? 'Household Address & Hiring Declaration'
          : `${categoryName || customCategory || categoryRule.bucket} Authorization Evidence`,
        description: categoryRule.reason,
        acceptedDocumentTypes: acceptedCategoryDocs,
        issuingAuthorityRequired: !isHouseholdIndividual,
        expiryRequired: Boolean(categoryRule.expiryRequired),
        collectDocumentNumber: !isHouseholdIndividual,
      });
    }
  }


  return {
    countryCode: country.countryCode,
    countryName: country.countryName,
    jurisdiction: cleanJurisdiction || null,
    recruiterType: normalizedRecruiterType,
    categoryBucket: categoryRule.bucket,
    workMode: normalizedWorkMode,
    employmentType: String(employmentType || 'FULL_TIME').toUpperCase(),
    remoteCategoryExemptionApplied: isCategoryEvidenceWaivedByRemote,
    requirements,
  };
}

function isRecordActiveVerified(record, nowMs = Date.now()) {
  if (!record || record.verification_status !== 'VERIFIED') return false;
  if (!record.expires_at) return true;
  const expMs = new Date(record.expires_at).getTime();
  return Number.isFinite(expMs) && expMs > nowMs;
}

function parseRecordMetadata(record) {
  if (!record) return {};
  if (record.submission_payload && typeof record.submission_payload === 'object') {
    return record.submission_payload;
  }
  return {};
}

function evaluateRequirementAgainstRecords(reqItem, verificationRecords = [], jobContext = {}, nowMs = Date.now()) {
  const safeRecords = Array.isArray(verificationRecords) ? verificationRecords : [];
  const matching = safeRecords.filter((rec) => {
    if (rec.verification_type !== reqItem.verificationType) return false;
    if (reqItem.verificationType !== 'JOB_CATEGORY_EVIDENCE') return true;
    const meta = parseRecordMetadata(rec);
    return Boolean(reqItem.categoryBucket && meta.categoryBucket === reqItem.categoryBucket &&
      String(meta.countryCode || '').toUpperCase() === String(jobContext.countryCode || '').toUpperCase());
  });

  const sorted = [...matching].sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime() || String(b.id).localeCompare(String(a.id))
  );
  const activeVerified = reqItem.verificationType === 'JOB_CATEGORY_EVIDENCE'
    ? (isRecordActiveVerified(sorted[0], nowMs) && sorted[0].document_path &&
      (!reqItem.expiryRequired || sorted[0].expires_at) ? sorted[0] : null)
    : reqItem.verificationType === 'COMBINED_RECRUITER_VERIFICATION'
      ? (isRecordActiveVerified(sorted[0], nowMs) &&
        sorted[0].submission_payload?.evidenceUploadComplete === true &&
        sorted[0].submission_payload?.recruiterType === reqItem.recruiterType &&
        sorted[0].submission_payload?.countryCode === reqItem.countryCode ? sorted[0] : null)
      : sorted.find((r) => isRecordActiveVerified(r, nowMs));
  const latest = activeVerified || sorted[0] || null;
  // CHANGES_REQUESTED is kept logically separate from REJECTED
  const rawStatus = latest?.verification_status || 'UNSUBMITTED';
  const effectiveStatus =
    rawStatus === 'VERIFIED' && !activeVerified
      ? (isRecordActiveVerified(latest, nowMs) ? 'CHANGES_REQUESTED' : 'EXPIRED')
      : rawStatus;

  return {
    ...reqItem,
    satisfied: Boolean(activeVerified),
    status: activeVerified ? 'VERIFIED' : effectiveStatus,
    latestRecordId: latest?.id || null,
    latestNotes: latest?.rejection_reason || latest?.notes || null,
  };
}

/**
 * Evaluates a recruiter's verification records against dynamic job requirements.
 */
function evaluateDynamicJobVerificationCompliance({
  recruiterType = 'INDIVIDUAL',
  countryCode = '',
  accountCountryCode = countryCode,
  jurisdiction = '',
  categoryName = '',
  customCategory = '',
  workMode = 'ONSITE',
  employmentType = 'FULL_TIME',
  verificationRecords = [],
  nowMs = Date.now(),
} = {}) {
  const plan = resolveJobVerificationRequirements({
    recruiterType,
    countryCode,
    accountCountryCode,
    jurisdiction,
    categoryName,
    customCategory,
    workMode,
    employmentType,
  });

  const evaluated = plan.requirements.map((item) =>
    evaluateRequirementAgainstRecords(
      item,
      verificationRecords,
      { countryCode: plan.countryCode, categoryBucket: plan.categoryBucket },
      nowMs
    )
  );

  const blockingRequirements = evaluated.filter(
    (item) => item.requiredToPublish && !item.satisfied
  );
  const satisfiedRequirements = evaluated.filter((item) => item.satisfied);

  return {
    ...plan,
    eligibleToPublish: blockingRequirements.length === 0,
    requirements: evaluated,
    blockingRequirements,
    satisfiedRequirements,
  };
}

/**
 * Masks any non-empty reference to last 4 characters and blocks raw gov PII strings/keys.
 */
function scrubSensitiveVerificationPayload(raw = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'Verification metadata must be a valid object.' };
  }

  for (const key of Object.keys(raw)) {
    if (RAW_PII_KEY_PATTERN.test(key)) {
      return {
        error:
          'Sensitive government ID numbers (such as full Aadhaar, PAN, SSN, or passport numbers) must not be stored directly. Provide document type, issuing authority, and optional masked last-4 reference only.',
      };
    }
  }

  for (const val of Object.values(raw)) {
    if (typeof val === 'string' && SENSITIVE_VALUE_PATTERNS.some((re) => re.test(val))) {
      return {
        error:
          'Do not enter full 12-digit Aadhaar, PAN, or SSN numbers in metadata fields. Provide masked last-4 digits only if needed.',
      };
    }
  }

  let maskedReference = null;
  if (typeof raw.maskedReference === 'string' && raw.maskedReference.trim()) {
    const cleaned = raw.maskedReference.trim().replace(/\s+/g, '');
    if (cleaned.length > 20) {
      return { error: 'Masked reference must not exceed 20 characters.' };
    }
    const tail = cleaned.slice(-4);
    maskedReference = cleaned.length > 4 ? `****${tail}` : cleaned;
  }

  return {
    error: null,
    maskedReference,
  };
}

/**
 * Validates file signature magic bytes (from base64 header sample) against declared MIME type.
 */
function validateDocumentFileMagicBytes(base64Sample, declaredMimeType) {
  if (!base64Sample || typeof base64Sample !== 'string') {
    return { checked: false, valid: true };
  }
  const cleanB64 = base64Sample.replace(/^data:[^;]+;base64,/i, '').trim();
  let buf;
  try {
    buf = Buffer.from(cleanB64.slice(0, 64), 'base64');
  } catch {
    return { checked: true, valid: false, reason: 'Invalid file encoding.' };
  }
  if (buf.length < 4) {
    return { checked: true, valid: false, reason: 'Uploaded file sample is empty or truncated.' };
  }

  const mime = String(declaredMimeType || '').trim().toLowerCase();
  const hex = buf.toString('hex').toLowerCase();
  const ascii4 = buf.subarray(0, 4).toString('ascii');

  if (mime === 'application/pdf') {
    return {
      checked: true,
      valid: ascii4 === '%PDF',
      reason: ascii4 === '%PDF' ? null : 'File content does not match a valid PDF (%PDF) header.',
    };
  }
  if (mime === 'image/jpeg') {
    const ok = hex.startsWith('ffd8ff');
    return {
      checked: true,
      valid: ok,
      reason: ok ? null : 'File content does not match a valid JPEG signature.',
    };
  }
  if (mime === 'image/png') {
    const ok = hex.startsWith('89504e47');
    return {
      checked: true,
      valid: ok,
      reason: ok ? null : 'File content does not match a valid PNG signature.',
    };
  }
  if (mime === 'image/webp') {
    const ok =
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.length >= 12 &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP';
    return {
      checked: true,
      valid: ok,
      reason: ok ? null : 'File content does not match a valid WEBP signature.',
    };
  }
  if (mime === 'video/mp4') {
    const ok = buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
    return {
      checked: true,
      valid: ok,
      reason: ok ? null : 'File content does not match a valid MP4 video header.',
    };
  }
  if (mime === 'video/webm') {
    const ok = hex.startsWith('1a45dfa3');
    return {
      checked: true,
      valid: ok,
      reason: ok ? null : 'File content does not match a valid WEBM video signature.',
    };
  }

  return { checked: false, valid: true };
}

const MIME_ALLOWED_EXTENSIONS = {
  'application/pdf': new Set(['.pdf']),
  'image/jpeg': new Set(['.jpg', '.jpeg']),
  'image/png': new Set(['.png']),
  'image/webp': new Set(['.webp']),
  'video/mp4': new Set(['.mp4']),
  'video/webm': new Set(['.webm']),
};

function validateFilenameExtensionForMime(fileName, declaredMimeType) {
  const cleanName = String(fileName || '').trim().toLowerCase();
  const mime = String(declaredMimeType || '').trim().toLowerCase();
  const allowedExts = MIME_ALLOWED_EXTENSIONS[mime];
  if (!allowedExts) {
    return { valid: false, reason: 'Unsupported verification MIME type.' };
  }
  const dotIdx = cleanName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? cleanName.slice(dotIdx) : '';
  if (!allowedExts.has(ext)) {
    return {
      valid: false,
      reason: `File extension "${ext || 'none'}" does not match declared MIME type "${mime}".`,
    };
  }
  return { valid: true, reason: null };
}

module.exports = {
  LOGICAL_VERIFICATION_STATUSES,
  INTEGRATED_VERIFICATION_TYPES,
  COUNTRY_LEGAL_PROFILES,
  CATEGORY_RULE_DEFINITIONS,
  getCountryLegalProfile,
  classifyCategoryRule,
  resolveAccountVerificationRequirements,
  resolveJobVerificationRequirements,
  evaluateDynamicJobVerificationCompliance,
  scrubSensitiveVerificationPayload,
  validateDocumentFileMagicBytes,
  validateFilenameExtensionForMime,
};
