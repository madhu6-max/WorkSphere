import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  findCanonicalCategoryNamesForQuery,
  findCanonicalInterestNamesForQuery,
  findCanonicalSkillNamesForQuery,
} from '../../frontend/src/shared/utils/referenceLocalization.js';
import { getLocalizedNotificationTypeLabel } from '../../frontend/src/features/notifications/utils/notificationUtils.js';
import { en } from '../../frontend/src/i18n/locales/en.js';
import { te } from '../../frontend/src/i18n/locales/te.js';
import { hi } from '../../frontend/src/i18n/locales/hi.js';
import { ta } from '../../frontend/src/i18n/locales/ta.js';
import { kn } from '../../frontend/src/i18n/locales/kn.js';
import { ml } from '../../frontend/src/i18n/locales/ml.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

function collectLeafKeys(obj, prefix = '') {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v, full));
    } else {
      keys.push(full);
    }
  }
  return keys;
}

test('Migration 021 SQL and verification SQL follow security invariants', () => {
  const migPath = path.join(
    ROOT,
    'supabase/migrations/021_remaining_integration_and_support.sql'
  );
  const verPath = path.join(ROOT, 'supabase/tests/verify_021_integration.sql');

  const sql = fs.readFileSync(migPath, 'utf8');
  const verSql = fs.readFileSync(verPath, 'utf8');

  // Verify transaction wrapping and non-privileged security patterns
  assert.match(sql, /^\s*--.*\n[\s\S]*BEGIN;/m);
  assert.match(sql, /COMMIT;\s*$/);
  assert.doesNotMatch(
    sql,
    /current_user\s+IN\s*\(/i,
    'Migration 021 must not use unsafe current_user IN checks inside SECURITY DEFINER'
  );

  // Verify required RPCs exist with empty search_path and REVOKE from PUBLIC, anon
  for (const fnName of [
    'get_application_applicant_profile',
    'get_recruiter_applicants_summary',
    'get_public_job_recruiter_summary',
    'reconcile_failed_job_notifications',
  ]) {
    assert.match(sql, new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fnName}\\b`));
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fnName}\\b[\\s\\S]*FROM PUBLIC, anon`, 'i'));
  }

  // Verify request.jwt.claims / request.jwt.claim.role are NEVER mutated in 021
  assert.equal(
    /set_config\s*\(\s*'request\.jwt\.claim/i.test(sql),
    false,
    'Migration 021 must NEVER mutate request.jwt.claims or request.jwt.claim.role'
  );
  assert.match(sql, /_dispatch_matching_job_notifications_internal/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /JOB_NOTIFICATION_RECONCILE_FAILED/);
  assert.match(sql, /JOB_NOTIFICATION_RECONCILE_EXHAUSTED/);
  assert.match(sql, /idx_audit_logs_job_notif_dispatch/);
  assert.match(sql, /guard_initial_job_vacancy_count/);

  // Verify WITHDRAWN applications are excluded from applicant profile & summary RPCs
  assert.match(sql, /v_app\.status = 'WITHDRAWN'/);
  assert.match(sql, /a\.status <> 'WITHDRAWN'/);

  // Verify support_requests RLS restricts user writes to auth.uid(), OPEN status, and topic CHECK
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.support_requests/);
  assert.match(sql, /CHECK\s*\(\s*CHAR_LENGTH\s*\(\s*BTRIM\s*\(\s*topic\s*\)\s*\)\s*BETWEEN\s+2\s+AND\s+80\s*\)/);
  assert.match(
    sql,
    /CREATE POLICY "Users can submit own support requests"[\s\S]*user_id = \(SELECT auth\.uid\(\)\)[\s\S]*status = 'OPEN'/
  );

  // Verify job_translations UPDATE & DELETE ownership RLS + immutable job_id trigger
  assert.match(sql, /CREATE POLICY "Recruiters can update translations of own jobs"/);
  assert.match(sql, /CREATE POLICY "Recruiters can delete translations of own jobs"/);
  assert.match(sql, /protect_job_translation_integrity/);

  // Verify multi-zone countries are NOT assigned a single default_timezone
  for (const multiZoneCode of ['"US"', '"CA"', '"BR"', '"AU"', '"RU"', '"CN"', '"ID"']) {
    assert.doesNotMatch(
      sql,
      new RegExp(`\\[${multiZoneCode},\\s*"`),
      `Multi-zone country ${multiZoneCode} must keep default_timezone NULL`
    );
  }
  assert.match(sql, /\["IN",\s*"Asia\/Kolkata"\]/);
  assert.match(sql, /\["JP",\s*"Asia\/Tokyo"\]/);
  assert.match(sql, /\["DE",\s*"Europe\/Berlin"\]/);

  // Verify rollback-only verification script wraps in BEGIN; ... ROLLBACK;
  assert.match(verSql, /^\s*BEGIN;/m);
  assert.match(verSql, /ROLLBACK;\s*$/);
});

test('Multilingual canonical reference search resolves localized skill, category, and interest queries', () => {
  const drivingEn = findCanonicalSkillNamesForQuery('driving');
  assert.ok(drivingEn.includes('Light Motor Vehicle Driving'));

  const cookingHi = findCanonicalSkillNamesForQuery('घरेलू खाना');
  assert.ok(cookingHi.includes('Home Cooking'), `Expected Home Cooking in ${JSON.stringify(cookingHi)}`);

  const drivingTa = findCanonicalSkillNamesForQuery('ஓட்டுநர்');
  assert.ok(
    drivingTa.includes('Light Motor Vehicle Driving'),
    `Expected Light Motor Vehicle Driving in ${JSON.stringify(drivingTa)}`
  );

  const plumbingTe = findCanonicalSkillNamesForQuery('ప్లంబింగ్');
  assert.ok(
    plumbingTe.includes('Plumbing & Pipefitting'),
    `Expected Plumbing & Pipefitting in ${JSON.stringify(plumbingTe)}`
  );

  const cookingKn = findCanonicalSkillNamesForQuery('ಮನೆ ಅಡುಗೆ');
  assert.ok(cookingKn.includes('Home Cooking'));

  const drivingMl = findCanonicalSkillNamesForQuery('ഡ്രൈവിംഗ്');
  assert.ok(drivingMl.includes('Light Motor Vehicle Driving'));

  // Blank query safely returns empty array
  assert.deepEqual(findCanonicalSkillNamesForQuery(''), []);
  assert.deepEqual(findCanonicalSkillNamesForQuery('   '), []);

  // Category and interest resolvers return bounded arrays without throwing
  const agCatTe = findCanonicalCategoryNamesForQuery('వ్యవసాయం');
  assert.ok(agCatTe.length >= 1);
  assert.equal(Array.isArray(findCanonicalInterestNamesForQuery('remote')), true);
});

test('getLocalizedNotificationTypeLabel formats known and unknown notification codes cleanly', () => {
  const mockT = (key, fallback) =>
    key === 'notifications.typeLabels.NEW_MESSAGE' ? 'కొత్త సందేశం' : fallback;

  assert.equal(getLocalizedNotificationTypeLabel('NEW_MESSAGE', mockT), 'కొత్త సందేశం');
  assert.equal(getLocalizedNotificationTypeLabel('CUSTOM_EVENT_ALERT', mockT), 'Custom Event Alert');
  assert.equal(getLocalizedNotificationTypeLabel('', mockT), 'Notification');
});

test('All 6 UI locales maintain strict leaf-key parity after Step 5 additions', () => {
  const enKeys = new Set(collectLeafKeys(en));
  const locales = { te, hi, ta, kn, ml };

  for (const [lang, dict] of Object.entries(locales)) {
    const keys = new Set(collectLeafKeys(dict));
    const missing = [...enKeys].filter((k) => !keys.has(k));
    const extra = [...keys].filter((k) => !enKeys.has(k));
    assert.deepEqual(missing, [], `${lang} missing keys: ${missing.join(', ')}`);
    assert.deepEqual(extra, [], `${lang} extra keys: ${extra.join(', ')}`);
  }
});
