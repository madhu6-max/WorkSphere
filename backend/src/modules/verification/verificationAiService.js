const { hasAiProviderConfig } = require('../../config/env');
const { generateStructuredAi } = require('../ai/aiProviderService');
const {
  classifyCategoryRule,
  getCountryLegalProfile,
  resolveJobVerificationRequirements,
  validateDocumentFileMagicBytes,
  validateFilenameExtensionForMime,
} = require('./verificationRequirements');
const { cleanOptionalText, sanitizeStringArray } = require('../../shared/validators');

const ADVISORY_DISCLAIMER =
  'AI inspection is strictly advisory and does not certify official legal or government authenticity. An authorized human administrator must perform final verification approval.';

const SUSPICIOUS_MARKER_REGEX =
  /\b(sample|specimen|template|dummy|fake|photoshop|canva|edited|forged|test_doc|placeholder)\b/i;

/**
 * Deterministic advisory document verification inspection + optional Gemini analysis.
 * Strictly advisory: never marks a verification record VERIFIED or certifies authenticity.
 */
async function inspectVerificationDocument({
  userId = '',
  verificationType = 'JOB_CATEGORY_EVIDENCE',
  claimedDocType = '',
  issuingAuthority = '',
  countryCode = '',
  jurisdiction = '',
  recruiterType = 'INDIVIDUAL',
  categoryName = '',
  workMode = 'ONSITE',
  businessName = '',
  expiresAt = null,
  documentName = '',
  documentMimeType = '',
  documentSize = null,
  documentFileSampleBase64 = '',
  extractedTextSummary = '',
  otherUsersDocuments = [],
  nowMs = Date.now(),
} = {}) {
  const cleanDocType = cleanOptionalText(claimedDocType, 160) || '';
  const cleanAuthority = cleanOptionalText(issuingAuthority, 160) || '';
  const cleanTextSummary = cleanOptionalText(extractedTextSummary, 2500) || '';
  const cleanDocName = cleanOptionalText(documentName, 180) || '';
  const cleanBusinessName = cleanOptionalText(businessName, 160) || '';
  const country = getCountryLegalProfile(countryCode);
  const categoryRule = classifyCategoryRule(categoryName, '');
  const expectedPlan = resolveJobVerificationRequirements({
    recruiterType,
    countryCode: country.countryCode,
    jurisdiction,
    categoryName,
    workMode,
  });

  const missingFields = [];
  const inconsistencyFlags = [];
  const duplicateSignals = [];
  const alterationSignals = [];
  const manualReviewReasons = [];

  // 1. File signature & extension integrity check when metadata supplied
  let fileIntegrityStatus = 'NOT_SUPPLIED';
  if (cleanDocName && documentMimeType) {
    const extCheck = validateFilenameExtensionForMime(cleanDocName, documentMimeType);
    if (!extCheck.valid) {
      alterationSignals.push(extCheck.reason);
      manualReviewReasons.push('Uploaded file extension mismatches its declared MIME type.');
    }
    const sigCheck = validateDocumentFileMagicBytes(documentFileSampleBase64, documentMimeType);
    if (sigCheck.checked && !sigCheck.valid) {
      alterationSignals.push(sigCheck.reason);
      manualReviewReasons.push('Binary file header failed magic-byte signature validation.');
    } else if (sigCheck.checked && sigCheck.valid) {
      fileIntegrityStatus = 'SIGNATURE_MATCHED';
    } else if (extCheck.valid) {
      fileIntegrityStatus = 'METADATA_CHECKED';
    }
  } else {
    missingFields.push('Attached document file metadata');
    manualReviewReasons.push('No attached private storage file metadata was supplied for inspection.');
  }

  // 2. Completeness checks against resolved requirements
  if (!cleanDocType) {
    missingFields.push('Document type');
    manualReviewReasons.push('Document type was not specified.');
  }

  const matchingReq = expectedPlan.requirements.find(
    (r) => r.verificationType === verificationType
  );
  if (matchingReq?.issuingAuthorityRequired && !cleanAuthority) {
    missingFields.push('Issuing authority');
    manualReviewReasons.push('Issuing authority is missing for this document category.');
  }
  if (matchingReq?.expiryRequired && !expiresAt) {
    missingFields.push('Expiry / validity date');
    manualReviewReasons.push('Expiry date is expected for this license or permit category.');
  }

  // 3. Expiry assessment
  let expiryStatus = 'NOT_SPECIFIED';
  if (expiresAt) {
    const expMs = new Date(expiresAt).getTime();
    if (!Number.isFinite(expMs)) {
      inconsistencyFlags.push('Expiry date could not be parsed cleanly.');
      expiryStatus = 'INVALID_DATE';
      manualReviewReasons.push('Submitted expiry date format is invalid.');
    } else if (expMs <= nowMs) {
      expiryStatus = 'EXPIRED';
      inconsistencyFlags.push('Submitted document expiry date is already in the past.');
      manualReviewReasons.push('Document appears expired and cannot verify active compliance.');
    } else if (expMs - nowMs <= 30 * 24 * 60 * 60 * 1000) {
      expiryStatus = 'EXPIRING_SOON';
      manualReviewReasons.push('Document expires within 30 days; verify renewal plan.');
    } else {
      expiryStatus = 'UNEXPIRED';
    }
  }

  // 4. Category & country consistency checks
  if (cleanDocType && matchingReq?.acceptedDocumentTypes?.length > 0) {
    const lowerType = cleanDocType.toLowerCase();
    const matchesExpected = matchingReq.acceptedDocumentTypes.some(
      (opt) =>
        lowerType.includes(opt.toLowerCase().slice(0, 8)) ||
        opt.toLowerCase().includes(lowerType)
    );
    if (!matchesExpected && categoryRule.bucket !== 'GENERAL') {
      inconsistencyFlags.push(
        `Declared document type "${cleanDocType}" may not align with expected ${country.countryName} ${categoryRule.bucket} documents (${matchingReq.acceptedDocumentTypes.slice(0, 2).join(', ')}).`
      );
      manualReviewReasons.push('Declared document type differs from typical documents for this category/country.');
    }
  }

  if (
    country.countryCode !== 'IN' &&
    country.countryCode !== 'DEFAULT' &&
    /\b(gstin|aadhaar|udyam|fssai|psara|mca cin)\b/i.test(`${cleanDocType} ${cleanTextSummary}`)
  ) {
    inconsistencyFlags.push(
      `Document references Indian statutory terms while target jurisdiction is ${country.countryName} (${country.countryCode}).`
    );
    manualReviewReasons.push('Jurisdiction mismatch between job country and referenced document type.');
  }

  if (
    cleanBusinessName &&
    cleanTextSummary &&
    cleanTextSummary.length >= 15 &&
    !cleanTextSummary.toLowerCase().includes(cleanBusinessName.toLowerCase().slice(0, Math.min(8, cleanBusinessName.length)))
  ) {
    inconsistencyFlags.push(
      `Document text summary does not clearly mention registered entity name "${cleanBusinessName}".`
    );
    manualReviewReasons.push('Confirm the entity/holder name on the document matches the recruiter profile.');
  }

  // 5. Duplicate & alteration signal detection
  const combinedInspectText = `${cleanDocName} ${cleanDocType} ${cleanAuthority} ${cleanTextSummary}`;
  if (SUSPICIOUS_MARKER_REGEX.test(combinedInspectText)) {
    alterationSignals.push('Suspicious template, sample, or editing tool keyword detected in document metadata/text.');
    manualReviewReasons.push('Metadata or text contains template/editing keywords requiring visual inspection.');
  }

  if (Array.isArray(otherUsersDocuments) && otherUsersDocuments.length > 0 && cleanDocName) {
    const dupMatch = otherUsersDocuments.find(
      (other) =>
        other &&
        other.user_id !== userId &&
        other.document_name &&
        other.document_name.toLowerCase() === cleanDocName.toLowerCase() &&
        (!documentSize || !other.document_size || Number(other.document_size) === Number(documentSize))
    );
    if (dupMatch) {
      duplicateSignals.push(
        'A document with the identical filename and file size exists on another account verification record.'
      );
      manualReviewReasons.push('Potential cross-account document reuse detected; confirm uniqueness manually.');
    }
  }

  if (manualReviewReasons.length === 0) {
    manualReviewReasons.push(
      'Metadata and file checks passed baseline screening; human admin review is still required to confirm document legibility and authority.'
    );
  }

  const baseResult = {
    advisoryOnly: true,
    claimsOfficialAuthenticity: false,
    canAutoApprove: false,
    finalDecisionByAdminRequired: true,
    aiProviderConfigured: hasAiProviderConfig(),
    source: 'DETERMINISTIC_RULES',
    detectedDocumentType: cleanDocType || 'Unclassified Document',
    fileIntegrityStatus,
    expiryStatus,
    completenessOk: missingFields.length === 0,
    missingFields,
    inconsistencyFlags,
    duplicateSignals,
    alterationSignals,
    manualReviewReasons: Array.from(new Set(manualReviewReasons)),
    advisoryDisclaimer: ADVISORY_DISCLAIMER,
  };

  if (!hasAiProviderConfig()) {
    return baseResult;
  }

  try {
    const aiData = await generateStructuredAi({
      systemInstruction:
        'You are an advisory compliance triage assistant for WORKSPHERE admin reviewers. Inspect ONLY the supplied verification metadata and summary text. Identify apparent document type, completeness gaps, apparent inconsistencies, potential alteration/duplicate cues, and concise reasons why human Admin review is needed. NEVER claim a document is officially authentic, NEVER issue legal verification approval, and never output raw ID numbers. Return JSON with keys: detectedDocumentType (string), missingFields (string[]), inconsistencyFlags (string[]), alterationSignals (string[]), manualReviewReasons (string[]).',
      userPrompt: JSON.stringify({
        verificationType,
        claimedDocType: cleanDocType,
        issuingAuthority: cleanAuthority,
        countryCode: country.countryCode,
        categoryBucket: categoryRule.bucket,
        recruiterType,
        businessName: cleanBusinessName,
        expiresAt,
        documentName: cleanDocName,
        documentMimeType,
        extractedTextSummary: cleanTextSummary,
      }),
    });

    return {
      ...baseResult,
      source: 'LIVE_AI_ADVISORY',
      detectedDocumentType:
        cleanOptionalText(aiData?.detectedDocumentType, 160) || baseResult.detectedDocumentType,
      missingFields: Array.from(
        new Set([
          ...baseResult.missingFields,
          ...sanitizeStringArray(aiData?.missingFields, { maxItems: 8, maxItemLength: 160 }),
        ])
      ),
      inconsistencyFlags: Array.from(
        new Set([
          ...baseResult.inconsistencyFlags,
          ...sanitizeStringArray(aiData?.inconsistencyFlags, { maxItems: 8, maxItemLength: 200 }),
        ])
      ),
      alterationSignals: Array.from(
        new Set([
          ...baseResult.alterationSignals,
          ...sanitizeStringArray(aiData?.alterationSignals, { maxItems: 8, maxItemLength: 200 }),
        ])
      ),
      manualReviewReasons: Array.from(
        new Set([
          ...baseResult.manualReviewReasons,
          ...sanitizeStringArray(aiData?.manualReviewReasons, { maxItems: 8, maxItemLength: 220 }),
        ])
      ),
    };
  } catch {
    return {
      ...baseResult,
      aiFallbackReason: 'Live AI provider unavailable or returned an error; returning deterministic checks.',
    };
  }
}

module.exports = {
  ADVISORY_DISCLAIMER,
  inspectVerificationDocument,
};
