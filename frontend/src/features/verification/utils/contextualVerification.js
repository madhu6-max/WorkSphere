/**
 * Simple, user-friendly verification display labels required across all workflows:
 * - Not started
 * - Submitted
 * - Under review
 * - Approved
 * - Changes needed
 */
export const SIMPLE_VERIFICATION_STATUS = {
  NOT_STARTED: 'NOT_STARTED',
  SUBMITTED: 'SUBMITTED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  CHANGES_NEEDED: 'CHANGES_NEEDED',
};

export function mapVerificationRecordToSimpleStatus(record, nowMs = Date.now(), t = null) {
  const tr = typeof t === 'function' ? t : (_k, fb) => fb;
  if (!record) {
    return {
      key: SIMPLE_VERIFICATION_STATUS.NOT_STARTED,
      label: tr('enums.NOT_STARTED', 'Not started'),
      badgeVariant: 'neutral',
      rawStatus: 'UNSUBMITTED',
      reason: '',
      needsAction: false,
      isApproved: false,
      isPending: false,
    };
  }

  const raw = String(
    record.prototype_status || record.verification_status || 'PENDING'
  ).toUpperCase();
  const expiresMs = record.expires_at ? new Date(record.expires_at).getTime() : NaN;
  const isExpired =
    raw === 'EXPIRED' || (raw === 'VERIFIED' && record.expires_at && (!Number.isFinite(expiresMs) || expiresMs <= nowMs));

  if (isExpired) {
    return {
      key: SIMPLE_VERIFICATION_STATUS.CHANGES_NEEDED,
      label: tr('enums.CHANGES_NEEDED', 'Changes needed'),
      badgeVariant: 'warning',
      rawStatus: 'EXPIRED',
      reason: 'Your previous document has expired. Upload a current document to continue.',
      needsAction: true,
      isApproved: false,
      isPending: false,
    };
  }

  if (raw === 'VERIFIED' || raw === 'APPROVED') {
    return {
      key: SIMPLE_VERIFICATION_STATUS.APPROVED,
      label: tr('enums.APPROVED', 'Approved'),
      badgeVariant: 'success',
      rawStatus: raw,
      reason: record.notes || '',
      needsAction: false,
      isApproved: true,
      isPending: false,
    };
  }

  if (raw === 'CHANGES_REQUESTED' || raw === 'REJECTED') {
    return {
      key: SIMPLE_VERIFICATION_STATUS.CHANGES_NEEDED,
      label: tr('enums.CHANGES_NEEDED', 'Changes needed'),
      badgeVariant: 'warning',
      rawStatus: raw,
      reason:
        record.rejection_reason ||
        record.admin_notes ||
        record.notes ||
        'Please update your information or upload a clearer document and resubmit.',
      needsAction: true,
      isApproved: false,
      isPending: false,
    };
  }

  const isInReview =
    raw === 'UNDER_REVIEW' ||
    Boolean(record.reviewed_at) ||
    Boolean(record.reviewer_id) ||
    Boolean(record.submission_payload?.underReview);

  if (isInReview) {
    return {
      key: SIMPLE_VERIFICATION_STATUS.UNDER_REVIEW,
      label: tr('enums.UNDER_REVIEW', 'Under review'),
      badgeVariant: 'primary',
      rawStatus: raw,
      reason: record.notes || '',
      needsAction: false,
      isApproved: false,
      isPending: true,
    };
  }

  return {
    key: SIMPLE_VERIFICATION_STATUS.SUBMITTED,
    label: tr('enums.SUBMITTED', 'Submitted'),
    badgeVariant: 'warning',
    rawStatus: raw,
    reason: record.notes || '',
    needsAction: false,
    isApproved: false,
    isPending: true,
  };
}

export function mapAppealStatusToSimpleLabel(status, t = null) {
  const tr = typeof t === 'function' ? t : (_k, fb) => fb;
  const normalized = String(status || 'PENDING').toUpperCase();
  if (normalized === 'APPROVED') return { label: tr('enums.APPROVED', 'Approved'), badgeVariant: 'success' };
  if (normalized === 'REJECTED') return { label: tr('enums.NOT_APPROVED', 'Not approved'), badgeVariant: 'danger' };
  if (normalized === 'UNDER_REVIEW') return { label: tr('enums.UNDER_REVIEW', 'Under review'), badgeVariant: 'primary' };
  return { label: tr('enums.SUBMITTED', 'Submitted'), badgeVariant: 'warning' };
}

/**
 * Country-aware legal document profiles mirroring backend/src/modules/verification/verificationRequirements.js.
 * Ensures non-Indian accounts are never required to submit Indian statutory IDs.
 */
const COUNTRY_PROFILES = {
  IN: {
    countryName: 'India',
    identityHint: 'Masked government photo ID confirmation (never enter raw Aadhaar or PAN numbers).',
    entityDocs: [
      'Shops & Establishments Certificate',
      'Certificate of Incorporation (MCA)',
      'Udyam / MSME Registration',
      'GST Registration Certificate',
      'Society / Trust Registration Deed',
    ],
    categoryOverrides: {
      AGRICULTURE: ['Land Ownership Extract (ROR / Patta / 7-12)', 'Registered Farm Lease Deed', 'FPO / Cooperative Authorization'],
      DRIVING: ['RTO Commercial Transport Permit', 'Fleet Operator License', 'Commercial Vehicle Registration'],
      RETAIL: ['Shops & Establishments Certificate', 'Municipal Trade License'],
      HOSPITALITY: ['FSSAI Food Business License', 'Municipal Establishment Permit'],
      HEALTHCARE: ['Clinical Establishments Registration', 'Medical / Nursing Facility License'],
      SECURITY: ['PSARA Private Security Agency License', 'Facility Contract Authorization'],
    },
  },
  US: {
    countryName: 'United States',
    identityHint: 'Government-issued photo ID confirmation (never enter raw SSN or full ID numbers).',
    entityDocs: [
      'State Business Registration / Articles of Incorporation',
      'IRS EIN Confirmation Letter (masked)',
      'Municipal Business Operating License',
    ],
    categoryOverrides: {
      AGRICULTURE: ['Agricultural Property Deed / USDA Farm Record', 'Written Farm Lease Authorization'],
      DRIVING: ['USDOT / FMCSA Operating Authority', 'State Commercial Fleet Registration'],
      HEALTHCARE: ['State Department of Health Facility License', 'CLIA / CMS Provider Accreditation'],
    },
  },
  GB: {
    countryName: 'United Kingdom',
    identityHint: 'Government-issued photo ID confirmation (never paste raw passport or NIN numbers).',
    entityDocs: [
      'Companies House Certificate of Incorporation',
      'HMRC Business Registration Confirmation',
      'Charity Commission Registration',
    ],
    categoryOverrides: {
      AGRICULTURE: ['Land Registry Title / RPA Holding Reference', 'Agricultural Tenancy Agreement'],
      DRIVING: ['DVSA Operator Licence', 'Local Council Hire Operator Licence'],
      HEALTHCARE: ['Care Quality Commission (CQC) Registration', 'Healthcare Facility Accreditation'],
    },
  },
  AE: {
    countryName: 'United Arab Emirates',
    identityHint: 'Representative photo ID confirmation (never enter raw Emirates ID numbers).',
    entityDocs: ['DED Commercial / Trade License', 'Free Zone Trade License', 'MOHRE Establishment Card'],
    categoryOverrides: {
      DRIVING: ['RTA Commercial Transport Permit'],
      HEALTHCARE: ['DHA / DOH / MOHAP Facility License'],
    },
  },
  SG: {
    countryName: 'Singapore',
    identityHint: 'Authorized representative confirmation (never submit raw NRIC or FIN numbers).',
    entityDocs: ['ACRA BizFile Business Profile', 'MOM Employment Agency License'],
    categoryOverrides: {
      HOSPITALITY: ['SFA Food Shop / Stall License'],
      DRIVING: ['LTA Commercial Transport Approval'],
    },
  },
  CA: {
    countryName: 'Canada',
    identityHint: 'Government photo ID confirmation (never enter full SIN or license numbers).',
    entityDocs: ['Federal / Provincial Certificate of Incorporation', 'Municipal Business License'],
    categoryOverrides: {
      AGRICULTURE: ['Provincial Farm Property Deed / Agricultural Lease'],
      DRIVING: ['National Safety Code (NSC) Commercial Carrier Certificate'],
    },
  },
  AU: {
    countryName: 'Australia',
    identityHint: 'Photo ID confirmation (never enter raw Tax File Numbers unnecessarily).',
    entityDocs: ['ASIC Business Name / ACN Registration', 'Australian Business Register (ABN) Confirmation'],
    categoryOverrides: {
      CONSTRUCTION: ['State Builder / Trade Contractor Licence'],
      HEALTHCARE: ['AHPRA / State Health Care Facility Registration'],
    },
  },
  DE: {
    countryName: 'Germany',
    identityHint: 'Authorized employer verification (do not store raw national ID numbers).',
    entityDocs: ['Handelsregister Extract', 'Gewerbeanmeldung (Trade Office Registration)'],
    categoryOverrides: {
      DRIVING: ['EU Community Transport Licence (GüKG / PBefG)'],
      HOSPITALITY: ['Gaststättenerlaubnis (Hospitality Permit)'],
    },
  },
  DEFAULT: {
    countryName: 'International',
    identityHint: 'Country-appropriate government photo ID confirmation (masked details only).',
    entityDocs: [
      'National Business / Corporate Registry Extract',
      'Municipal Trade or Operating License',
      'Official Tax / Employer Registration Certificate',
      'Employer Representative Authorization Letter',
    ],
    categoryOverrides: {},
  },
};

const CATEGORY_RULES = [
  {
    bucket: 'DOMESTIC',
    patterns: ['domestic', 'household', 'babysit', 'elderly care', 'housekeeping', 'maid'],
    remoteExempt: false,
    docs: ['Government Photo ID Proof (Masked)', 'Residential Address Confirmation', 'Household Hiring Declaration'],
    why: 'In-home work requires confirming the household employer identity and residential address rather than a corporate license.',
  },
  {
    bucket: 'AGRICULTURE',
    patterns: ['agriculture', 'farming', 'forestry', 'crop', 'livestock', 'dairy', 'horticulture'],
    remoteExempt: true,
    docs: ['Agricultural Land Ownership Record', 'Signed Farm Lease Authorization', 'Estate / Cooperative Operator Registration'],
    why: 'On-site agricultural work requires proof of land ownership, tenancy lease, or farm operating authority.',
  },
  {
    bucket: 'DRIVING',
    patterns: ['driving', 'transport', 'chauffeur', 'fleet', 'truck', 'bus'],
    remoteExempt: true,
    docs: ['Commercial Fleet / Transport Permit', 'Vehicle Registration & Roadworthiness Proof'],
    why: 'Transport and driving positions require confirming valid commercial transport permits or fleet authorization.',
  },
  {
    bucket: 'DELIVERY',
    patterns: ['delivery', 'courier', 'logistics', 'warehouse', 'dispatch'],
    remoteExempt: true,
    docs: ['Logistics / Courier Business Registration', 'Warehouse or Dispatch Hub License'],
    why: 'Delivery and warehouse roles require active commercial operator or dispatch hub registration.',
  },
  {
    bucket: 'RETAIL',
    patterns: ['retail', 'sales', 'customer service', 'store', 'shop', 'cashier'],
    remoteExempt: true,
    docs: ['Storefront Trade License', 'Commercial Business Registration Certificate'],
    why: 'In-store retail roles require storefront trade registration or business operating approval.',
  },
  {
    bucket: 'HOSPITALITY',
    patterns: ['hospitality', 'food', 'beverage', 'hotel', 'restaurant', 'catering', 'kitchen'],
    remoteExempt: true,
    docs: ['Food Safety / Hospitality Operating Permit', 'Municipal Establishment License'],
    why: 'Hospitality and food-service workplaces require valid health, food safety, or premises permits.',
  },
  {
    bucket: 'HEALTHCARE',
    patterns: ['healthcare', 'caregiving', 'nursing', 'medical', 'clinic', 'pharmacy', 'patient'],
    remoteExempt: false,
    docs: ['Healthcare Facility / Clinic Registration', 'Accredited Care Agency / Practitioner License'],
    why: 'Healthcare and patient care roles require clinical facility accreditation or licensed care agency registration.',
  },
  {
    bucket: 'CONSTRUCTION',
    patterns: ['construction', 'civil', 'masonry', 'carpentry', 'scaffolding'],
    remoteExempt: true,
    docs: ['Builder / Civil Contractor License', 'Project Work-Site Authorization'],
    why: 'Construction jobs require contractor licensing or valid site execution authority for worker safety.',
  },
  {
    bucket: 'SKILLED_TRADES',
    patterns: ['skilled trades', 'maintenance', 'electrical', 'plumbing', 'welding', 'hvac', 'mechanic'],
    remoteExempt: true,
    docs: ['Trade Service / Contractor Registration', 'Workshop License or Client Work Authorization'],
    why: 'Technical trade hiring requires workshop registration or authorized service engagement proof.',
  },
  {
    bucket: 'SECURITY',
    patterns: ['security', 'facility management', 'patrol', 'guard'],
    remoteExempt: true,
    docs: ['Licensed Security Agency Permit', 'Facility Service Contract Authorization'],
    why: 'Security positions require statutory agency licensing or facility operator authorization.',
  },
  {
    bucket: 'EDUCATION',
    patterns: ['education', 'training', 'tutoring', 'school', 'coaching'],
    remoteExempt: true,
    docs: ['School / Training Institute Accreditation', 'Teaching Authorization'],
    why: 'In-person teaching roles require institution accreditation or verified educator authorization.',
  },
  {
    bucket: 'MANUFACTURING',
    patterns: ['manufacturing', 'factory', 'production', 'garment', 'assembly'],
    remoteExempt: true,
    docs: ['Factory / Industrial Operating License', 'Manufacturing Business Registration'],
    why: 'Factory and industrial roles require plant operating registration.',
  },
  {
    bucket: 'ENERGY',
    patterns: ['energy', 'utilities', 'environment', 'solar', 'water'],
    remoteExempt: true,
    docs: ['Energy / Utility Contractor Registration', 'Safety Compliance Permit'],
    why: 'Energy and utility deployments require contractor registration and safety compliance authorization.',
  },
  {
    bucket: 'CLEANING',
    patterns: ['cleaning', 'sanitation', 'janitorial', 'waste'],
    remoteExempt: true,
    docs: ['Sanitation / Facility Contractor Registration', 'Premises Service Authorization'],
    why: 'Commercial sanitation work requires facility contractor registration or premises authorization.',
  },
  {
    bucket: 'BEAUTY',
    patterns: ['beauty', 'wellness', 'salon', 'spa', 'fitness'],
    remoteExempt: true,
    docs: ['Salon / Wellness Trade License', 'Health & Hygiene Establishment Certificate'],
    why: 'On-site salon and wellness jobs require premises trade registration.',
  },
  {
    bucket: 'ANIMAL_CARE',
    patterns: ['animal care', 'veterinary', 'kennel', 'pet'],
    remoteExempt: true,
    docs: ['Veterinary Clinic / Animal Care Facility License', 'Kennel Operator Authorization'],
    why: 'Animal care facilities require veterinary or kennel operator authorization.',
  },
  {
    bucket: 'CORPORATE_DIGITAL',
    patterns: ['information technology', 'software', 'engineering', 'administration', 'office', 'clerical', 'finance', 'accounting', 'legal', 'media', 'design', 'creative', 'technology', 'business'],
    remoteExempt: false,
    docs: ['Company Incorporation / Business Registration', 'Employer Hiring Authorization Letter'],
    why: 'Company roles confirm employer registration and hiring authority; physical office photos are skipped for remote roles.',
  },
  { bucket: 'GENERAL_LABOR', patterns: ['general labor','seasonal','loading','moving','event'], remoteExempt: true, docs: ['Site Work Permit or Organizer Authorization'], why: 'Confirm authorization for general or seasonal work.' },
];

export function resolveClientAccountRequirements({
  hasWorkerRole = true,
  hasRecruiterRole = false,
  recruiterType = 'INDIVIDUAL',
  countryCode = '',
  jurisdiction = '',
} = {}) {
  const iso = String(countryCode || '').trim().toUpperCase();
  const profile = COUNTRY_PROFILES[iso] || COUNTRY_PROFILES.DEFAULT;
  const cleanJurisdiction = String(jurisdiction || '').trim();
  const regionSuffix = cleanJurisdiction
    ? ` (${cleanJurisdiction}, ${profile.countryName})`
    : ` (${profile.countryName})`;
  const requirements = [];

  if (hasWorkerRole && !hasRecruiterRole) {
    requirements.push({
      code: 'ACCOUNT_WORKER_IDENTITY',
      verificationType: 'WORKER_IDENTITY',
      requiredToApply: false,
      optional: true,
      title: 'Optional Identity Badge',
      whyRequested: `Optional confirmation${regionSuffix}. You can browse and apply to jobs without uploading ID documents unless a specific employer requires one.`,
      acceptedDocumentTypes: ['Government Photo ID (Masked)', 'Trade Certificate / License'],
    });
  }

  if (hasRecruiterRole) {
    requirements.push({
      code: 'ACCOUNT_RECRUITER_COMBINED', verificationType: 'COMBINED_RECRUITER_VERIFICATION',
      recruiterType, countryCode: iso, requiredToPublish: true, optional: false,
      title: 'Combined recruiter verification',
      whyRequested: 'Confirm your identity and, for a business or organization, registration and workplace evidence in one application.',
      acceptedDocumentTypes: ['Government Photo ID (Masked)', ...(recruiterType === 'INDIVIDUAL' ? [] : [...profile.entityDocs, 'Workplace photos'])],
    });
  }

  return {
    countryCode: iso || 'DEFAULT',
    countryName: profile.countryName,
    jurisdiction: cleanJurisdiction || null,
    recruiterType: hasRecruiterRole ? recruiterType : 'WORKER',
    requirements,
  };
}

export function resolveClientJobRequirements({
  recruiterType = 'INDIVIDUAL',
  countryCode = '',
  jurisdiction = '',
  categoryName = '',
  customCategory = '',
  accountCountryCode = countryCode,
  workMode = 'ONSITE',
} = {}) {
  const iso = String(countryCode || '').trim().toUpperCase();
  const profile = COUNTRY_PROFILES[iso] || COUNTRY_PROFILES.DEFAULT;
  const normalizedWorkMode = String(workMode || 'ONSITE').toUpperCase();
  const normalizedRecruiterType = String(recruiterType || 'INDIVIDUAL').toUpperCase();
  const isRemote = normalizedWorkMode === 'REMOTE';
  const needle = `${categoryName || ''} ${customCategory || ''}`.trim().toLowerCase();

  const matchedRule =
    CATEGORY_RULES.find((rule) => rule.patterns.some((p) => ['bus','spa','pet'].includes(p) ? new RegExp('(^|[^a-z0-9])'+p+'([^a-z0-9]|$)').test(needle) : needle.includes(p))) || {
      bucket: 'GENERAL',
      remoteExempt: true,
      docs: ['Employer Identity & Work Authorization Proof'],
      why: 'Confirms the hiring employer is authorized to offer this role.',
    };

  const baseline = resolveClientAccountRequirements({
    hasWorkerRole: false,
    hasRecruiterRole: true,
    recruiterType: normalizedRecruiterType,
    countryCode: accountCountryCode,
    jurisdiction,
  });

  const requirements = [...baseline.requirements];
  const categoryWaivedByRemote = Boolean(matchedRule.remoteExempt && isRemote);
  const isStandardRemoteCompany =
    matchedRule.bucket === 'CORPORATE_DIGITAL' &&
    isRemote &&
    (normalizedRecruiterType === 'BUSINESS' || normalizedRecruiterType === 'ORGANIZATION');

  if (!categoryWaivedByRemote && !isStandardRemoteCompany && needle) {
    const isHouseholdIndividual =
      matchedRule.bucket === 'DOMESTIC' && normalizedRecruiterType === 'INDIVIDUAL';
    const overrideDocs = profile.categoryOverrides?.[matchedRule.bucket];
    requirements.push({
      code: `JOB_CATEGORY_${matchedRule.bucket}`,
      verificationType: 'JOB_CATEGORY_EVIDENCE',
      categoryBucket: matchedRule.bucket,
      countryCode: iso || 'DEFAULT',
      expiryRequired: ['DRIVING','HOSPITALITY','HEALTHCARE','CONSTRUCTION','SECURITY','MANUFACTURING','ENERGY'].includes(matchedRule.bucket),
      requiredToPublish: true,
      optional: false,
      title: isHouseholdIndividual
        ? 'Household Address & Hiring Declaration'
        : `${categoryName || customCategory || matchedRule.bucket} Work Authorization`,
      whyRequested: matchedRule.why,
      acceptedDocumentTypes: overrideDocs?.length ? overrideDocs : matchedRule.docs,
    });
  }


  return {
    countryCode: iso || 'DEFAULT',
    countryName: profile.countryName,
    recruiterType: normalizedRecruiterType,
    categoryBucket: matchedRule.bucket,
    workMode: normalizedWorkMode,
    remoteCategoryExemptionApplied: categoryWaivedByRemote,
    requirements,
  };
}

export function matchRecordForRequirement(reqItem, records = []) {
  const list = (Array.isArray(records) ? records : []).filter(r => {
    if (r.verification_type !== reqItem.verificationType) return false;
    if (reqItem.verificationType === 'JOB_CATEGORY_EVIDENCE') {
      return r.submission_payload?.categoryBucket === reqItem.categoryBucket &&
        String(r.submission_payload?.countryCode || '').toUpperCase() === String(reqItem.countryCode || '').toUpperCase();
    }
    return true;
  }).sort((a,b)=>Date.parse(b.created_at||0)-Date.parse(a.created_at||0)||String(b.id).localeCompare(String(a.id)));
  const record = list[0];
  if (!record) return null;
  if (record.verification_status === 'VERIFIED') {
    const combinedInvalid = reqItem.verificationType === 'COMBINED_RECRUITER_VERIFICATION' &&
      (record.submission_payload?.evidenceUploadComplete !== true ||
       record.submission_payload?.recruiterType !== reqItem.recruiterType ||
       record.submission_payload?.countryCode !== reqItem.countryCode);
    const categoryInvalid = reqItem.verificationType === 'JOB_CATEGORY_EVIDENCE' &&
      (!record.document_path || (reqItem.expiryRequired && !record.expires_at));
    if (combinedInvalid || categoryInvalid) return {...record, verification_status:'CHANGES_REQUESTED', notes:'Verification scope or required evidence is incomplete.'};
  }
  return record;
}
