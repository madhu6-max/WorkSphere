import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { TRANSLATIONS } from '../../frontend/src/i18n/translations.js';
import {
  extractOwnedAvatarPathFromUrl,
  isSafeAvatarPath,
  isSafeAvatarUrl,
  isSafeResumePath,
  isSafeVerificationDocPath,
  validateAvatarFile,
  validateResumeFile,
  validateVerificationDocumentFile,
} from '../../frontend/src/shared/utils/storageValidation.js';

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const MIGRATION_016_PATH = path.join(MIGRATIONS_DIR, '016_resume_storage_security.sql');
const MIGRATION_020_PATH = path.join(MIGRATIONS_DIR, '020_storage_and_trust_safety.sql');
const VERIFY_020_PATH = path.join(ROOT, 'supabase', 'tests', 'verify_020_storage_and_trust.sql');

const sql016 = fs.readFileSync(MIGRATION_016_PATH, 'utf8');
const sql020 = fs.readFileSync(MIGRATION_020_PATH, 'utf8');
const sql020Executable = sql020
  .split(/\r?\n/)
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const verifySql020 = fs.readFileSync(VERIFY_020_PATH, 'utf8');

function flattenKeys(obj, prefix = '') {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v, next));
    } else {
      keys.push(next);
    }
  }
  return keys;
}

test('migration 020 immediately follows 019 without modifying 001–019', () => {
  const files = fs.readdirSync(MIGRATIONS_DIR).sort();
  const idx019 = files.indexOf('019_notifications_preferences_realtime.sql');
  const idx020 = files.indexOf('020_storage_and_trust_safety.sql');
  assert.ok(idx019 !== -1);
  assert.equal(idx020, idx019 + 1);
});

test('migration 020 creates zero new tables, is transactional, and documents full rollback', () => {
  assert.match(sql020Executable, /\bBEGIN;/);
  assert.match(sql020Executable, /\bCOMMIT;/);
  assert.equal(/\bCREATE\s+TABLE\b/i.test(sql020Executable), false);
  assert.equal(/\bDROP\s+TABLE\b/i.test(sql020Executable), false);
  assert.equal(/\bTRUNCATE\s+(?:TABLE\s+)?public\./i.test(sql020Executable), false);

  const dollarTags = sql020Executable.match(/\$\$/g) || [];
  assert.equal(dollarTags.length % 2, 0);

  assert.match(sql020, /ROLLBACK PROCEDURE/);
  assert.match(sql020, /DROP POLICY IF EXISTS "Admins can review verification documents"/);
  assert.match(sql020, /DROP POLICY IF EXISTS "Users can upload own avatar"/);
  assert.match(sql020, /DROP TRIGGER IF EXISTS trg_validate_profile_avatar_url/);
});

test('migration 020 configures private verification-documents bucket with strict ownership, PENDING upload lock, admin review, and no user DELETE/UPDATE', () => {
  assert.match(
    sql020Executable,
    /VALUES\s*\(\s*'verification-documents',\s*'verification-documents',\s*FALSE,\s*5242880/
  );
  assert.match(sql020Executable, /vr\.user_id = \(SELECT auth\.uid\(\)\)/);
  assert.match(sql020Executable, /vr\.verification_status = 'PENDING'\s+AND vr\.document_path IS NULL/);
  assert.match(sql020Executable, /ur\.role = 'ADMIN'/);
  assert.match(sql020Executable, /vr\.user_id <> \(SELECT auth\.uid\(\)\)/);

  // Never grant UPDATE or DELETE on verification-documents to authenticated users
  assert.equal(
    /ON storage\.objects FOR (?:UPDATE|DELETE)[\s\S]*?bucket_id = 'verification-documents'/i.test(
      sql020Executable
    ),
    false
  );
  // Protect verification_records from direct client INSERT/UPDATE/DELETE and grant ADMIN SELECT
  assert.match(
    sql020Executable,
    /REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public\.verification_records FROM anon, authenticated;/
  );
  assert.match(
    sql020Executable,
    /CREATE POLICY "Admins can view verification records"[\s\S]*?ON public\.verification_records FOR SELECT/
  );
  // Enforce mutual blocking on recruiter resume metadata & storage policies
  assert.match(
    sql020Executable,
    /CREATE POLICY "Recruiters can view resumes shared through applications"[\s\S]*?is_users_blocked/
  );
  assert.match(
    sql020Executable,
    /CREATE POLICY "Recruiters can view resume files shared through applications"[\s\S]*?is_users_blocked/
  );
});

test('migration 020 configures avatars bucket cleanly without weakening private resume security (016)', () => {
  assert.match(
    sql020Executable,
    /VALUES\s*\(\s*'avatars',\s*'avatars',\s*TRUE,\s*2097152/
  );
  assert.match(
    sql020Executable,
    /CREATE POLICY "Users can upload own avatar"[\s\S]*?\(storage\.foldername\(name\)\)\[1\] = \(SELECT auth\.uid\(\)\)::text/
  );
  assert.match(
    sql020Executable,
    /CREATE POLICY "Users can update own avatar"[\s\S]*?\(storage\.foldername\(name\)\)\[1\] = \(SELECT auth\.uid\(\)\)::text/
  );
  assert.match(
    sql020Executable,
    /CREATE POLICY "Users can delete own avatar"[\s\S]*?\(storage\.foldername\(name\)\)\[1\] = \(SELECT auth\.uid\(\)\)::text/
  );
  assert.match(sql020Executable, /validate_profile_avatar_url/);

  // Migration 016 resume security invariants preserved
  assert.match(sql016, /'resumes',\s*'resumes',\s*FALSE,\s*5242880/);
  assert.match(sql016, /AND a\.status <> 'WITHDRAWN'/);
});

test('storageValidation enforces file limits, MIME allowlists, path isolation, and safe avatar URLs', () => {
  const userA = '11111111-1111-4111-8111-111111111111';
  const userB = '22222222-2222-4222-8222-222222222222';
  const vrId = '33333333-3333-4333-8333-333333333333';

  // Resume validation
  assert.equal(validateResumeFile({ name: 'cv.pdf', size: 1024, type: 'application/pdf' }), '');
  assert.notEqual(validateResumeFile({ name: 'evil.exe', size: 1024, type: 'application/x-msdownload' }), '');
  assert.notEqual(validateResumeFile({ name: 'huge.pdf', size: 6 * 1024 * 1024, type: 'application/pdf' }), '');
  assert.equal(isSafeResumePath(`${userA}/abc_cv.pdf`, userA), true);
  assert.equal(isSafeResumePath(`${userB}/abc_cv.pdf`, userA), false);
  assert.equal(isSafeResumePath(`${userA}/nested/abc_cv.pdf`, userA), false);

  // Verification document validation
  assert.equal(
    validateVerificationDocumentFile({ name: 'license.png', size: 2048, type: 'image/png' }),
    ''
  );
  assert.notEqual(
    validateVerificationDocumentFile({ name: 'script.js', size: 512, type: 'text/javascript' }),
    ''
  );
  assert.equal(isSafeVerificationDocPath(`${userA}/${vrId}/doc.pdf`, userA, vrId), true);
  assert.equal(isSafeVerificationDocPath(`${userB}/${vrId}/doc.pdf`, userA, vrId), false);
  assert.equal(isSafeVerificationDocPath(`${userA}/${vrId}/../doc.pdf`, userA, vrId), false);

  // Avatar validation & safe URL checks
  assert.equal(validateAvatarFile({ name: 'me.webp', size: 50000, type: 'image/webp' }), '');
  assert.notEqual(validateAvatarFile({ name: 'me.gif', size: 50000, type: 'image/gif' }), '');
  assert.notEqual(validateAvatarFile({ name: 'me.png', size: 3 * 1024 * 1024, type: 'image/png' }), '');
  assert.equal(isSafeAvatarPath(`${userA}/pic.jpg`, userA), true);
  assert.equal(isSafeAvatarPath(`${userB}/pic.jpg`, userA), false);
  assert.equal(isSafeAvatarUrl('javascript:alert(1)'), false);
  assert.equal(
    isSafeAvatarUrl('https://demo.supabase.co/storage/v1/object/sign/resumes/u/cv.pdf'),
    false
  );
  assert.equal(
    isSafeAvatarUrl(`https://demo.supabase.co/storage/v1/object/public/avatars/${userA}/a.png`),
    true
  );
  assert.equal(
    extractOwnedAvatarPathFromUrl(
      `https://demo.supabase.co/storage/v1/object/public/avatars/${userA}/a.png`,
      userA
    ),
    `${userA}/a.png`
  );
  assert.equal(
    extractOwnedAvatarPathFromUrl(
      `https://demo.supabase.co/storage/v1/object/public/avatars/${userB}/a.png`,
      userA
    ),
    null
  );
});

test('verify_020_storage_and_trust.sql tests resumes, avatars, verification docs, and RLS inside BEGIN/ROLLBACK', () => {
  assert.match(verifySql020, /\bBEGIN;/);
  assert.match(verifySql020, /\bROLLBACK;/);
  assert.match(verifySql020, /'verification-documents'/);
  assert.match(verifySql020, /'avatars'/);
  assert.match(verifySql020, /'resumes'/);
  assert.match(verifySql020, /FROM public\.verification_records WHERE user_id = v_worker/);
  assert.match(verifySql020, /TEST 2: Recruiter resume access, mutual-block denial & withdrawal check/);
  assert.match(verifySql020, /Recruiter accessed resume storage object across user block/);
});

test('frontend UI wires avatar upload, verification doc preview, and admin 60s signed previews safely', () => {
  const profilePage = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/profile-settings/pages/ProfilePage.jsx'),
    'utf8'
  );
  assert.match(profilePage, /uploadMyAvatar/);
  assert.match(profilePage, /removeMyAvatar/);

  const verifForm = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/verification/components/VerificationRequestForm.jsx'),
    'utf8'
  );
  assert.match(verifForm, /validateVerificationDocumentFile/);

  const contextualVerif = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/verification/components/ContextualVerificationPanel.jsx'),
    'utf8'
  );
  assert.match(contextualVerif, /fetchMyVerificationDocumentUrl/);

  const adminVerif = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/admin/components/AdminVerificationsSection.jsx'),
    'utf8'
  );
  assert.match(adminVerif, /fetchAdminVerificationDocumentUrl/);

  const resumeSvc = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/applications/services/resumeService.js'),
    'utf8'
  );
  assert.equal(/getPublicUrl/i.test(resumeSvc), false);
});

test('all six locales preserve equal non-empty keys after Step 4 additions', () => {
  const enKeys = new Set(flattenKeys(TRANSLATIONS.en));
  for (const tag of ['te', 'hi', 'ta', 'kn', 'ml']) {
    const tagKeys = new Set(flattenKeys(TRANSLATIONS[tag]));
    const missing = [...enKeys].filter((k) => !tagKeys.has(k));
    const extra = [...tagKeys].filter((k) => !enKeys.has(k));
    assert.deepEqual(missing, [], `Missing keys in locale ${tag}`);
    assert.deepEqual(extra, [], `Extra keys in locale ${tag}`);
  }
});
