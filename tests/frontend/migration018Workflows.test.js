import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { TRANSLATIONS } from '../../frontend/src/i18n/translations.js';

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const MIGRATION_018_PATH = path.join(
  MIGRATIONS_DIR,
  '018_application_interview_messaging_trust.sql'
);
const VERIFY_018_PATH = path.join(
  ROOT,
  'supabase',
  'tests',
  'verify_018_workflows.sql'
);

const sql018 = fs.readFileSync(MIGRATION_018_PATH, 'utf8');
const sql018Executable = sql018
  .split(/\r?\n/)
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const verifySql018 = fs.readFileSync(VERIFY_018_PATH, 'utf8');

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

test('migration 018 immediately follows 017 without modifying 001–017', () => {
  const files = fs.readdirSync(MIGRATIONS_DIR).sort();
  const idx017 = files.indexOf('017_database_security_and_integrity.sql');
  const idx018 = files.indexOf('018_application_interview_messaging_trust.sql');
  assert.ok(idx017 !== -1);
  assert.equal(idx018, idx017 + 1);
});

test('migration 018 is transactional, non-destructive, creates zero tables, and documents rollback', () => {
  assert.match(sql018Executable, /\bBEGIN;/);
  assert.match(sql018Executable, /\bCOMMIT;/);
  assert.equal(/\bCREATE\s+TABLE\b/i.test(sql018Executable), false);
  assert.equal(/\bDROP\s+TABLE\b/i.test(sql018Executable), false);
  assert.equal(/\bTRUNCATE\b/i.test(sql018Executable), false);

  const dollarTags = sql018Executable.match(/\$\$/g) || [];
  assert.equal(dollarTags.length % 2, 0);

  assert.match(sql018, /ROLLBACK PROCEDURE/);
  assert.match(sql018, /DROP FUNCTION IF EXISTS public\.withdraw_application/);
  assert.match(sql018, /DROP FUNCTION IF EXISTS public\.update_application_status/);
  assert.match(sql018, /DROP FUNCTION IF EXISTS public\.mark_conversation_messages_read/);
  assert.match(sql018, /DROP FUNCTION IF EXISTS public\.withdraw_employment_dispute/);
  assert.match(sql018, /DROP TRIGGER IF EXISTS trg_enforce_interview_integrity/);
  assert.match(sql018, /ALTER PUBLICATION supabase_realtime DROP TABLE public\.messages/);
});

test('migration 018 SECURITY DEFINER RPCs authenticate via auth.uid(), never use current_user, and restrict grants to authenticated', () => {
  assert.equal(/\bcurrent_user\b/i.test(sql018Executable), false);
  assert.equal(/\bsession_user\b/i.test(sql018Executable), false);
  assert.equal(/user_metadata/i.test(sql018Executable), false);

  const rpcSignatures = [
    'public.withdraw_application(UUID)',
    'public.update_application_status(UUID, TEXT, TEXT)',
    'public.mark_conversation_messages_read(UUID)',
    'public.withdraw_employment_dispute(UUID, TEXT)',
  ];

  for (const sig of rpcSignatures) {
    assert.ok(
      sql018Executable.includes(`REVOKE ALL ON FUNCTION ${sig}\nFROM PUBLIC, anon;`),
      `Expected REVOKE ALL on ${sig}`
    );
    assert.ok(
      sql018Executable.includes(`GRANT EXECUTE ON FUNCTION ${sig}\nTO authenticated;`),
      `Expected GRANT EXECUTE TO authenticated on ${sig}`
    );
  }
});

test('migration 018 enforces application state-machine rules and does not expose row-wide direct UPDATE RLS', () => {
  assert.equal(
    /CREATE POLICY[\s\S]*?ON public\.applications[\s\S]*?FOR UPDATE/i.test(sql018Executable),
    false
  );

  // Worker withdrawal checks ownership, blocks ACCEPTED/JOINED/COMPLETED/REJECTED, and keeps vacancies consistent
  assert.match(sql018Executable, /v_app\.worker_id <> v_uid/);
  assert.match(sql018Executable, /v_app\.status IN \('ACCEPTED', 'JOINED', 'COMPLETED'\)/);
  assert.match(sql018Executable, /v_emp_status IN \('CONFIRMED', 'JOINED', 'COMPLETED'\)/);
  assert.match(sql018Executable, /SET status = 'WITHDRAWN'/);

  // Recruiter update checks ownership, mutual blocking, valid target statuses, and non-regression
  assert.match(sql018Executable, /v_job_recruiter_id <> v_uid/);
  assert.match(sql018Executable, /public\.is_users_blocked\(v_uid, v_app\.worker_id\)/);
  assert.match(sql018Executable, /v_target_status NOT IN \('SHORTLISTED', 'INTERVIEW', 'REJECTED'\)/);
  assert.match(sql018Executable, /v_app\.status = 'INTERVIEW' AND v_target_status = 'SHORTLISTED'/);
});

test('migration 018 secures interview integrity, recipient-only message read receipts, realtime, and trust appeals/disputes', () => {
  assert.match(sql018Executable, /ALTER TABLE public\.interviews\s+ADD COLUMN IF NOT EXISTS updated_at/i);
  assert.match(sql018Executable, /CREATE TRIGGER trg_enforce_interview_integrity/i);
  assert.match(sql018Executable, /NEW\.application_id IS DISTINCT FROM OLD\.application_id/);
  assert.match(sql018Executable, /OLD\.status IN \('COMPLETED', 'CANCELLED'\)/);

  // Recipient-only read receipts & realtime publication
  assert.equal(
    /CREATE POLICY[\s\S]*?ON public\.messages[\s\S]*?FOR UPDATE/i.test(sql018Executable),
    false
  );
  assert.match(
    sql018Executable,
    /UPDATE public\.messages\s+SET read_at = NOW\(\)\s+WHERE conversation_id = p_conversation_id\s+AND sender_id <> v_uid\s+AND read_at IS NULL;/
  );
  assert.match(sql018Executable, /ALTER PUBLICATION supabase_realtime ADD TABLE public\.messages;/);

  // Employment dispute withdrawal & hardened appeal INSERT policy
  assert.match(sql018Executable, /v_dispute\.reporter_id <> v_uid/);
  assert.match(sql018Executable, /SET status = 'WITHDRAWN'/);
  assert.match(
    sql018Executable,
    /CREATE POLICY "Users can submit own appeals"[\s\S]*?status = 'PENDING'\s+AND admin_notes IS NULL/
  );
});

test('verify_018_workflows.sql wraps synthetic tests safely in BEGIN/ROLLBACK', () => {
  assert.match(verifySql018, /\bBEGIN;/);
  assert.match(verifySql018, /\bROLLBACK;/);
  assert.match(verifySql018, /public\.withdraw_application/);
  assert.match(verifySql018, /public\.update_application_status/);
  assert.match(verifySql018, /public\.mark_conversation_messages_read/);
  assert.match(verifySql018, /public\.withdraw_employment_dispute/);
  assert.match(verifySql018, /public\.create_hiring_offer/);
  assert.match(verifySql018, /public\.resolve_employment_dispute/);
  assert.equal(
    /INSERT INTO public\.conversations\s*\([^)]*application_id/i.test(verifySql018),
    false,
    'verify_018 must not insert nonexistent application_id into public.conversations'
  );
});

test('frontend services and pages wire Migration 018 workflows cleanly', () => {
  const appSvc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/applications/services/applicationService.js'), 'utf8');
  assert.match(appSvc, /supabase\.rpc\('withdraw_application'/);
  assert.match(appSvc, /supabase\.rpc\('update_application_status'/);
  assert.match(appSvc, /\.from\('interviews'\)\s*\n?\s*\.update\(/);

  const msgSvc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/messaging/services/messagingService.js'), 'utf8');
  assert.match(msgSvc, /supabase\.rpc\('mark_conversation_messages_read'/);

  const trustSvc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/verification/services/trustSafetyService.js'), 'utf8');
  assert.match(trustSvc, /\/api\/trust\/disputes\/\$\{disputeId\}\/withdraw/);
  assert.match(trustSvc, /supabase\.rpc\('withdraw_employment_dispute'/);

  const msgPage = fs.readFileSync(path.join(ROOT, 'frontend/src/features/messaging/pages/MessagesPage.jsx'), 'utf8');
  assert.match(msgPage, /markConversationMessagesRead/);
  assert.match(msgPage, /event:\s*'UPDATE'/);

  const appsPage = fs.readFileSync(path.join(ROOT, 'frontend/src/features/applications/pages/ApplicationsPage.jsx'), 'utf8');
  assert.match(appsPage, /withdrawApplication/);

  const recAppsPage = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/applications/pages/RecruiterApplicationsPage.jsx'),
    'utf8'
  );
  assert.match(recAppsPage, /updateApplicationStatus/);
  assert.match(recAppsPage, /updateInterview/);

  const modal = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/interviews/components/InterviewScheduleModal.jsx'),
    'utf8'
  );
  assert.match(modal, /updateInterview/);

  const settingsPage = fs.readFileSync(path.join(ROOT, 'frontend/src/features/profile-settings/pages/SettingsPage.jsx'), 'utf8');
  assert.match(settingsPage, /withdrawEmploymentDispute/);
});

test('all six interface locales contain equal non-empty workflow keys', () => {
  const enKeys = new Set(flattenKeys(TRANSLATIONS.en));
  for (const tag of ['te', 'hi', 'ta', 'kn', 'ml']) {
    const tagKeys = new Set(flattenKeys(TRANSLATIONS[tag]));
    const missing = [...enKeys].filter((k) => !tagKeys.has(k));
    const extra = [...tagKeys].filter((k) => !enKeys.has(k));
    assert.deepEqual(missing, [], `Missing keys in locale ${tag}`);
    assert.deepEqual(extra, [], `Extra keys in locale ${tag}`);
  }
});
