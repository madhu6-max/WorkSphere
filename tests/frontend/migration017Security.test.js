import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const MIGRATION_017_PATH = path.join(
  MIGRATIONS_DIR,
  '017_database_security_and_integrity.sql'
);
const VERIFY_017_PATH = path.join(
  ROOT,
  'supabase',
  'tests',
  'verify_017_security.sql'
);

const sql017 = fs.readFileSync(MIGRATION_017_PATH, 'utf8');
const sql017Executable = sql017
  .split(/\r?\n/)
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const verifySql017 = fs.readFileSync(VERIFY_017_PATH, 'utf8');

test('migration 017 follows sequential numbering and leaves 001–016 intact', () => {
  const files = fs.readdirSync(MIGRATIONS_DIR).sort();
  assert.ok(files.includes('016_resume_storage_security.sql'));
  assert.ok(files.includes('017_database_security_and_integrity.sql'));
  const idx016 = files.indexOf('016_resume_storage_security.sql');
  const idx017 = files.indexOf('017_database_security_and_integrity.sql');
  assert.equal(idx017, idx016 + 1);
});

test('migration 017 is transactional, non-destructive, creates zero tables, and documents full rollback', () => {
  assert.match(sql017Executable, /\bBEGIN;/);
  assert.match(sql017Executable, /\bCOMMIT;/);

  assert.equal(/\bCREATE\s+TABLE\b/i.test(sql017Executable), false);
  assert.equal(/\bDISABLE\s+ROW\s+LEVEL\s+SECURITY\b/i.test(sql017Executable), false);
  assert.equal(/\bDROP\s+TABLE\b/i.test(sql017Executable), false);
  assert.equal(/\bTRUNCATE\b/i.test(sql017Executable), false);

  const dollarTags = sql017Executable.match(/\$\$/g) || [];
  assert.equal(dollarTags.length % 2, 0);

  // Full rollback restores replaced 002/003 policies, grants, triggers, functions, index, and constraints
  assert.match(sql017, /COMPLETE ROLLBACK PROCEDURE/);
  assert.match(sql017, /DROP FUNCTION IF EXISTS public\.is_privileged_or_other_admin/);
  assert.match(sql017, /DROP FUNCTION IF EXISTS public\.is_users_blocked/);
  assert.match(sql017, /DROP INDEX IF EXISTS public\.idx_user_blocks_blocked_user/);
  assert.match(sql017, /CREATE POLICY "Application participants can create interviews"/);
  assert.match(sql017, /GRANT ALL PRIVILEGES ON TABLE public\.audit_logs TO anon, authenticated, service_role/);
});

test('recruiter_profiles blocks user_id mutation and NULL verification_status on UPDATE', () => {
  assert.match(sql017Executable, /NEW\.user_id IS DISTINCT FROM OLD\.user_id/);
  assert.match(sql017Executable, /IF NEW\.verification_status IS NULL THEN/);
  assert.match(sql017Executable, /verification_status IS NOT NULL\s+AND verification_status IN/);
});

test('SECURITY DEFINER helpers rely on verified auth.role()/auth.uid() and NEVER trust current_user or user_metadata', () => {
  // Forbidden patterns in executable SQL
  assert.equal(/\bcurrent_user\b/i.test(sql017Executable), false, 'SECURITY DEFINER must never check current_user');
  assert.equal(/\bsession_user\b/i.test(sql017Executable), false);
  assert.equal(/user_metadata/i.test(sql017Executable), false, 'Never trust user_metadata for roles');
  assert.equal(/request\.jwt\.claim\.role/i.test(sql017Executable), false, 'Use canonical auth.role()');

  // Required verified JWT checks
  assert.match(sql017Executable, /v_jwt_role TEXT := auth\.role\(\);/);
  assert.match(sql017Executable, /v_uid UUID := auth\.uid\(\);/);
  assert.match(sql017Executable, /v_jwt_role = 'service_role' AND v_uid IS NULL/);
  assert.match(sql017Executable, /v_jwt_role = 'authenticated'\s+AND v_uid IS NOT NULL\s+AND p_target_user_id IS NOT NULL\s+AND v_uid <> p_target_user_id/);

  // Explicit service_role execute grants
  assert.match(sql017Executable, /GRANT EXECUTE ON FUNCTION public\.is_privileged_or_other_admin\(UUID\) TO authenticated, service_role;/);
  assert.match(sql017Executable, /GRANT EXECUTE ON FUNCTION public\.is_users_blocked\(UUID, UUID\) TO authenticated, service_role;/);
});

test('is_users_blocked blocks outsider probing and protects conversations/messages/applications/interviews', () => {
  assert.match(
    sql017Executable,
    /ELSIF v_jwt_role = 'authenticated'\s+AND v_uid IS NOT NULL\s+AND \(v_uid = p_user_a OR v_uid = p_user_b\) THEN/
  );
  assert.match(sql017Executable, /RAISE EXCEPTION 'Unauthorized block relationship lookup\.'\s+USING ERRCODE = '42501';/);

  assert.match(
    sql017Executable,
    /CREATE POLICY "Eligible participants can start conversations"[\s\S]*?NOT public\.is_users_blocked\(worker_id, recruiter_id\)/
  );
  assert.match(
    sql017Executable,
    /CREATE POLICY "Participants can send messages"[\s\S]*?NOT public\.is_users_blocked\(c\.worker_id, c\.recruiter_id\)/
  );
  assert.match(
    sql017Executable,
    /CREATE POLICY "Workers can apply to published jobs"[\s\S]*?recruiter_notes IS NULL[\s\S]*?NOT public\.is_users_blocked\(\(SELECT auth\.uid\(\)\), j\.recruiter_id\)/
  );
  assert.match(
    sql017Executable,
    /CREATE POLICY "Recruiters can create interviews for own jobs"[\s\S]*?NOT public\.is_users_blocked\(a\.worker_id, j\.recruiter_id\)/
  );

  // Preserve read access to existing history
  assert.equal(/DROP POLICY IF EXISTS "Conversation participants can view conversations"/i.test(sql017Executable), false);
  assert.equal(/DROP POLICY IF EXISTS "Participants can read conversation messages"/i.test(sql017Executable), false);
  assert.equal(/DROP POLICY IF EXISTS "Application participants can view interviews"/i.test(sql017Executable), false);
});

test('applications, interviews, job_reports, and audit_logs enforce required schema & permission rules', () => {
  assert.match(
    sql017Executable,
    /CREATE POLICY "Workers can apply to published jobs"[\s\S]*?status = 'APPLIED'[\s\S]*?j\.expires_at IS NULL OR j\.expires_at > NOW\(\)/
  );
  assert.match(
    sql017Executable,
    /CREATE POLICY "Workers can apply to published jobs"[\s\S]*?j\.resume_requirement <> 'MANDATORY'\s+OR applications\.resume_id IS NOT NULL/
  );

  assert.match(sql017Executable, /DROP POLICY IF EXISTS "Application participants can create interviews"/);
  assert.match(sql017Executable, /CREATE POLICY "Recruiters can update interviews for own jobs"/);

  assert.match(sql017Executable, /job_reports_target_required/);
  assert.match(sql017Executable, /job_reports_no_self_report/);
  assert.match(sql017Executable, /CREATE POLICY "Admins can view all job reports"/);

  assert.match(sql017Executable, /GRANT SELECT, INSERT\s+ON TABLE public\.audit_logs\s+TO service_role;/);
  assert.match(sql017Executable, /CREATE POLICY "Admins can view audit logs"/);
  assert.match(sql017Executable, /BEFORE UPDATE OR DELETE\s+ON public\.audit_logs/);
});

test('migration 017 respects integrity exclusions and verify_017_security.sql covers all runtime cases cleanly', () => {
  assert.equal(/ALTER TABLE\s+public\.worker_availability[\s\S]*?UNIQUE/i.test(sql017Executable), false);
  assert.equal(/ALTER TABLE\s+public\.job_schedules[\s\S]*?UNIQUE/i.test(sql017Executable), false);
  assert.equal(/start_time\s*<\s*end_time/i.test(sql017Executable), false);
  assert.equal(/ADD COLUMN.*account_status/i.test(sql017Executable), false);

  assert.match(verifySql017, /SET LOCAL ROLE authenticated/);
  assert.match(verifySql017, /SET LOCAL ROLE service_role/);
  assert.match(verifySql017, /'user_metadata'/);
  assert.match(verifySql017, /SET user_id = v_outsider/);
  assert.match(verifySql017, /SET verification_status = NULL/);
  assert.match(verifySql017, /SERVICE_ROLE_TEST/);
  assert.match(verifySql017, /ROLLBACK;/);
});
