const { randomUUID, createHash } = require('node:crypto');
const { scrubSensitiveVerificationPayload, validateDocumentFileMagicBytes, validateFilenameExtensionForMime } = require('./verificationRequirements');
const TYPE = 'COMBINED_RECRUITER_VERIFICATION';
const MIME = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const MAX_BYTES = 5 * 1024 * 1024;
function invalid(message) { const e = new Error(message); e.statusCode = 400; throw e; }

function prepareCombinedApplication({ fields, files }, profile, userId, id = randomUUID()) {
  if (!profile || !['INDIVIDUAL','BUSINESS','ORGANIZATION'].includes(profile.recruiter_type)) invalid('Complete your recruiter profile.');
  const text = (key, max, required = false) => {
    const raw = fields?.[key];
    if (raw != null && typeof raw !== 'string') invalid('Invalid application details.');
    const value = (raw || '').trim();
    if (value.length > max || (required && !value)) invalid('Invalid or missing ' + key + '.');
    return value;
  };
  const business = profile.recruiter_type !== 'INDIVIDUAL';
  const countryCode = String(profile.country_code || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) invalid('Set your recruiter country before applying.');
  if (fields?.identityConfirmed !== true) invalid('Confirm identity declaration.');
  const details = {
    fullNameAsPerId: text('fullNameAsPerId',120,true), businessAddress: text('businessAddress',400,true),
    city: text('city',120,true), stateRegion: text('stateRegion',120), postalCode: text('postalCode',24),
    ...(business ? { companyName: text('companyName',160,true), registrationNumber: text('registrationNumber',100,true),
      companyAddress: text('companyAddress',400), officialWebsite: text('officialWebsite',240),
      officialCompanyEmail: text('officialCompanyEmail',160), recruiterAssociation: text('recruiterAssociation',100,true) } : {}),
  };
  if (scrubSensitiveVerificationPayload(details).error) invalid('Do not enter raw government identification numbers.');
  if (!Array.isArray(files) || !files.length || files.length > 8) invalid('Provide one to eight evidence files.');
  const counts = { IDENTITY_DOCUMENT: 0, BUSINESS_REGISTRATION: 0, WORKPLACE_PHOTO: 0 };
  const manifest = files.map((file, index) => {
    if (!file || !Object.hasOwn(counts,file.kind)) invalid('Unknown evidence kind.');
    const name = String(file.name || '');
    const mime = String(file.mime_type || '');
    const size = file.size;
    if (name.length > 160 || !MIME.has(mime) || !validateFilenameExtensionForMime(name,mime).valid ||
        !Number.isInteger(size) || size < 1 || size > MAX_BYTES || !/^[a-f0-9]{64}$/.test(file.sha256 || '')) invalid('Invalid evidence file; use PDF or JPG/PNG/WEBP up to 5 MB.');
    if (file.kind === 'WORKPLACE_PHOTO' && !mime.startsWith('image/')) invalid('Workplace evidence must be an image.');
    counts[file.kind]++;
    // Paths do not contain personal filenames.
    const ext = { 'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp' }[mime];
    return { path: userId+'/'+id+'/'+index+'.'+ext, name: file.kind.toLowerCase()+'.'+ext, kind:file.kind, mime_type:mime, size, sha256:file.sha256 };
  });
  if (counts.IDENTITY_DOCUMENT !== 1 || counts.BUSINESS_REGISTRATION !== Number(business) || counts.WORKPLACE_PHOTO > 6 || (business && !counts.WORKPLACE_PHOTO)) invalid('Required identity, registration and workplace evidence is missing or duplicated.');
  if (!business && counts.WORKPLACE_PHOTO) invalid('Individual employers do not need workplace images.');
  return { ...details, countryCode, recruiterType:profile.recruiter_type, providerMode:'MOCK_SIMULATED', evidenceUploadComplete:false, manifest };
}

async function verifyCombinedFiles(bucket, manifest) {
  if (!Array.isArray(manifest) || !manifest.length || manifest.length > 8) invalid('Invalid upload manifest.');
  const verified = [];
  for (const entry of manifest) {
    const { data, error } = await bucket.download(entry.path);
    if (error || !data) invalid('Required evidence is missing; retry the upload.');
    if (data.size !== entry.size || data.size > MAX_BYTES) invalid('Evidence file size does not match.');
    const bytes = Buffer.from(await data.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256 ||
        !validateDocumentFileMagicBytes(bytes.subarray(0,48).toString('base64'),entry.mime_type).valid) invalid('Evidence content does not match the declared file.');
    verified.push({ ...entry, uploaded_at:new Date().toISOString() });
  }
  return verified;
}
module.exports = { TYPE, prepareCombinedApplication, verifyCombinedFiles };
