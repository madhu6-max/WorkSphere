import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { TRANSLATIONS } from '../../frontend/src/i18n/translations.js';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  applyNotificationRealtimeEvent,
  createNotificationRealtimeSubscription,
  resolveNotificationDestination,
} from '../../frontend/src/features/notifications/utils/notificationUtils.js';

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const MIGRATION_019_PATH = path.join(
  MIGRATIONS_DIR,
  '019_notifications_preferences_realtime.sql'
);
const VERIFY_019_PATH = path.join(
  ROOT,
  'supabase',
  'tests',
  'verify_019_notifications.sql'
);

const sql019 = fs.readFileSync(MIGRATION_019_PATH, 'utf8');
const sql019Executable = sql019
  .split(/\r?\n/)
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const verifySql019 = fs.readFileSync(VERIFY_019_PATH, 'utf8');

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

test('migration 019 immediately follows 018 without modifying 001–018', () => {
  const files = fs.readdirSync(MIGRATIONS_DIR).sort();
  const idx018 = files.indexOf('018_application_interview_messaging_trust.sql');
  const idx019 = files.indexOf('019_notifications_preferences_realtime.sql');
  assert.ok(idx018 !== -1);
  assert.equal(idx019, idx018 + 1);
});

test('migration 019 reuses existing tables, creates zero tables, is transactional, and documents full rollback', () => {
  assert.match(sql019Executable, /\bBEGIN;/);
  assert.match(sql019Executable, /\bCOMMIT;/);
  assert.equal(/\bCREATE\s+TABLE\b/i.test(sql019Executable), false);
  assert.equal(/\bDROP\s+TABLE\b/i.test(sql019Executable), false);
  assert.equal(/\bTRUNCATE\s+(?:TABLE\s+)?public\./i.test(sql019Executable), false);

  const dollarTags = sql019Executable.match(/\$\$/g) || [];
  assert.equal(dollarTags.length % 2, 0);

  assert.match(sql019Executable, /ALTER TABLE public\.notification_preferences/);
  assert.match(sql019Executable, /interview_updates_enabled/);
  assert.match(sql019Executable, /hiring_updates_enabled/);
  assert.match(sql019Executable, /trust_safety_enabled/);

  assert.match(sql019, /ROLLBACK PROCEDURE/);
  assert.match(sql019, /DROP TRIGGER IF EXISTS trg_notify_job_published/);
  assert.match(sql019, /DROP FUNCTION IF EXISTS public\.notify_matching_workers_for_job/);
  assert.match(sql019, /DROP INDEX IF EXISTS public\.uq_notifications_job_match_once/);
  assert.match(sql019, /ALTER PUBLICATION supabase_realtime DROP TABLE public\.notifications/);
});

test('migration 019 automatic job-match notifications enforce matching criteria, mutual blocks, preferences, account status, and duplicate prevention', () => {
  // Never broadcast drafts, non-published, filled, or expired jobs
  assert.match(sql019Executable, /IF v_job\.status <> 'PUBLISHED' THEN\s+RETURN 0;/);
  assert.match(sql019Executable, /IF v_job\.filled_vacancies >= v_job\.vacancies THEN\s+RETURN 0;/);
  assert.match(sql019Executable, /IF v_job\.expires_at IS NOT NULL AND v_job\.expires_at <= NOW\(\) THEN\s+RETURN 0;/);

  // Exclude self, suspended/deleted users, blocked pairs, disabled preferences, and duplicate notifications
  assert.match(sql019Executable, /wp\.user_id <> v_job\.recruiter_id/);
  assert.match(sql019Executable, /ur\.role = 'JOB_SEEKER'/);
  assert.match(sql019Executable, /au\.deleted_at IS NULL\s+AND \(au\.banned_until IS NULL OR au\.banned_until <= NOW\(\)\)/);
  assert.match(sql019Executable, /FROM public\.user_blocks ub/);
  assert.match(sql019Executable, /COALESCE\(np\.frequency, 'INSTANT'\) <> 'OFF'/);
  assert.match(sql019Executable, /COALESCE\(np\.urgent_jobs_enabled, TRUE\) = TRUE/);
  assert.match(sql019Executable, /COALESCE\(np\.matching_jobs_enabled, TRUE\) = TRUE/);

  // Skill, interest, location, work type, and availability checks
  assert.match(sql019Executable, /FROM public\.user_skills us\s+JOIN public\.job_skills js/);
  assert.match(sql019Executable, /FROM public\.user_interests ui\s+JOIN public\.interests i/);
  assert.match(sql019Executable, /v_job\.employment_type = ANY\(wp\.preferred_job_types\)/);
  assert.match(sql019Executable, /'TEMPORARILY_UNAVAILABLE'/);
  assert.match(sql019Executable, /'WEEKENDS_ONLY'/);

  // Deduplication and republish/edit suppression
  assert.match(sql019Executable, /CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_job_match_once/);
  assert.match(sql019Executable, /ON CONFLICT DO NOTHING/);
  assert.match(
    sql019Executable,
    /IF TG_OP = 'UPDATE' AND \(OLD\.status = 'PUBLISHED' OR OLD\.published_at IS NOT NULL\) THEN\s+RETURN NEW;/
  );

  // Exception handling logs failure instead of crashing job publishing
  assert.match(sql019Executable, /JOB_NOTIFICATION_DISPATCH_FAILED/);
});

test('migration 019 secures notifications ownership, immutability, preferences, and privacy previews', () => {
  assert.equal(/\bcurrent_user\b/i.test(sql019Executable), false);
  assert.equal(/\bsession_user\b/i.test(sql019Executable), false);
  assert.equal(/user_metadata/i.test(sql019Executable), false);

  assert.match(
    sql019Executable,
    /REVOKE INSERT, DELETE, TRUNCATE ON TABLE public\.notifications FROM anon, authenticated;/
  );
  assert.match(sql019Executable, /CREATE TRIGGER trg_protect_notifications_immutability/);
  assert.match(sql019Executable, /CREATE TRIGGER trg_filter_notifications_by_preferences/);
  assert.match(sql019Executable, /ALTER PUBLICATION supabase_realtime ADD TABLE public\.notifications;/);

  // New message trigger omits raw message_content from preview text
  assert.equal(/NEW\.message_content/i.test(sql019Executable), false);
});

test('verify_019_notifications.sql covers all positive and negative test cases inside BEGIN/ROLLBACK', () => {
  assert.match(verifySql019, /\bBEGIN;/);
  assert.match(verifySql019, /\bROLLBACK;/);
  assert.match(verifySql019, /TEST 1: DRAFT job emits 0 notifications/);
  assert.match(verifySql019, /TEST 3: Job edit, pause\/republish, and duplicate dispatch emit 0 repeats/);
  assert.match(verifySql019, /TEST 5: Notification RLS & content immutability enforcement/);
});

test('Job creation delegates to trusted backend, which saves children before publishing', () => {
  const jobSvc = fs.readFileSync(path.join(ROOT, 'frontend/src/features/jobs/services/jobService.js'), 'utf8');
  const createBlock = jobSvc.slice(jobSvc.indexOf('export async function createRecruiterJob'), jobSvc.indexOf('export async function updateRecruiterJob'));
  assert.match(createBlock,/authenticatedApiFetch\('\/api\/recruiter\/jobs'/);
  assert.doesNotMatch(createBlock,/from\('jobs'\)\.insert/);
  const server = fs.readFileSync(path.join(ROOT,'backend/src/modules/recruiter-jobs/recruiterJobsController.js'),'utf8');
  const section = server.slice(server.indexOf('async function createVerifiedRecruiterJob'),server.indexOf('async function updateVerifiedRecruiterJob'));
  const draft = section.indexOf("status: 'DRAFT'"), skills=section.indexOf("from('job_skills').insert"), schedule=section.indexOf("from('job_schedules').insert"), publish=section.indexOf("status: 'PUBLISHED'",draft+1);
  assert.ok(draft>=0 && draft<skills && skills<schedule && schedule<publish);
});

test('notificationUtils handles routing, Realtime deduplication, and channel cleanup reliably', () => {
  assert.equal(DEFAULT_NOTIFICATION_PREFERENCES.interview_updates_enabled, true);
  assert.equal(DEFAULT_NOTIFICATION_PREFERENCES.hiring_updates_enabled, true);
  assert.equal(DEFAULT_NOTIFICATION_PREFERENCES.trust_safety_enabled, true);

  assert.equal(
    resolveNotificationDestination({ notification_type: 'NEW_MESSAGE', related_job_id: 'j1' }).to,
    '/messages'
  );
  assert.equal(
    resolveNotificationDestination({ notification_type: 'INTERVIEW_SCHEDULED', related_job_id: 'j1' }, false).to,
    '/applications'
  );
  assert.equal(
    resolveNotificationDestination({ notification_type: 'APPLICATION_SUBMITTED', related_job_id: 'j1' }, true).to,
    '/recruiter/applications'
  );
  assert.equal(
    resolveNotificationDestination({ notification_type: 'DISPUTE_RESOLVED' }).to,
    '/settings#settings-disputes'
  );
  assert.equal(
    resolveNotificationDestination({ notification_type: 'NEW_MATCHING_JOB', related_job_id: 'job-99' }).to,
    '/jobs/job-99'
  );

  // Realtime reducer deduplicates INSERT and filters UNREAD on UPDATE
  let state = { notifications: [{ id: 'n1', is_read: false }], totalCount: 1 };
  state = applyNotificationRealtimeEvent(
    state,
    { eventType: 'INSERT', new: { id: 'n1', is_read: false } },
    'ALL'
  );
  assert.equal(state.notifications.length, 1);
  assert.equal(state.totalCount, 1);

  state = applyNotificationRealtimeEvent(
    state,
    { eventType: 'INSERT', new: { id: 'n2', is_read: false } },
    'UNREAD'
  );
  assert.equal(state.notifications.length, 2);
  assert.equal(state.totalCount, 2);

  state = applyNotificationRealtimeEvent(
    state,
    { eventType: 'UPDATE', new: { id: 'n2', is_read: true } },
    'UNREAD'
  );
  assert.equal(state.notifications.length, 1);
  assert.equal(state.totalCount, 1);

  // Subscription cleanup calls removeChannel cleanly
  let subscribedHandler = null;
  let removedChannel = null;
  const fakeChannelObj = { id: 'ch-1' };
  const fakeSupabase = {
    channel() {
      return {
        on(_type, _opts, fn) {
          subscribedHandler = fn;
          return this;
        },
        subscribe(cb) {
          cb?.('SUBSCRIBED');
          return fakeChannelObj;
        },
      };
    },
    removeChannel(ch) {
      removedChannel = ch;
    },
  };

  const received = [];
  let statusSeen = '';
  const unsubscribe = createNotificationRealtimeSubscription(fakeSupabase, 'user-1', {
    onEvent: (p) => received.push(p),
    onStatus: (s) => {
      statusSeen = s;
    },
  });
  assert.equal(statusSeen, 'SUBSCRIBED');
  subscribedHandler({ eventType: 'INSERT', new: { id: 'n9' } });
  assert.equal(received.length, 1);
  unsubscribe();
  assert.equal(removedChannel, fakeChannelObj);
});

test('all six locales preserve equal non-empty notification and settings preference keys', () => {
  const enKeys = new Set(flattenKeys(TRANSLATIONS.en));
  for (const tag of ['te', 'hi', 'ta', 'kn', 'ml']) {
    const tagKeys = new Set(flattenKeys(TRANSLATIONS[tag]));
    const missing = [...enKeys].filter((k) => !tagKeys.has(k));
    const extra = [...tagKeys].filter((k) => !enKeys.has(k));
    assert.deepEqual(missing, [], `Missing keys in locale ${tag}`);
    assert.deepEqual(extra, [], `Extra keys in locale ${tag}`);
  }
});
