import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createServer } from 'vite';

const LOCALES = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];

test('Real-time job map sync: debounce, reconnect, cleanup, publication migration 033, 6-lang parity', async () => {
  const vite = await createServer({
    configFile: 'frontend/vite.config.js',
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const [rtMod, ...localeMods] = await Promise.all([
      vite.ssrLoadModule('/src/features/jobs/services/jobsRealtimeService.js'),
      ...LOCALES.map((code) => vite.ssrLoadModule(`/src/i18n/locales/${code}.js`)),
    ]);

    // 1. Mock Supabase channel to verify event subscription, debouncing, reconnect, and cleanup
    let eventHandler = null;
    let statusHandler = null;
    let removedChannel = null;
    let filterCfg = null;

    const fakeChannel = {
      on(type, config, cb) {
        assert.equal(type, 'postgres_changes');
        filterCfg = config;
        eventHandler = cb;
        return fakeChannel;
      },
      subscribe(cb) {
        statusHandler = cb;
        cb('SUBSCRIBED');
        return fakeChannel;
      },
    };
    const fakeSupabase = {
      channel() {
        return fakeChannel;
      },
      removeChannel(ch) {
        removedChannel = ch;
      },
    };

    const calls = [];
    const statuses = [];
    const unsubscribe = rtMod.createJobsRealtimeSubscription({
      supabaseClient: fakeSupabase,
      channelName: 'test-jobs-sync',
      debounceMs: 40,
      fallbackPollMs: 0,
      safetyRevalidateMs: 0,
      onJobsChanged: (info) => calls.push(info.reason),
      onStatus: (s) => statuses.push(s),
    });

    assert.deepEqual(filterCfg, { event: '*', schema: 'public', table: 'jobs' });
    assert.deepEqual(statuses, ['SUBSCRIBED']);

    // Burst of 5 rapid events collapses into a single debounced refresh
    for (let i = 0; i < 5; i += 1) {
      eventHandler({ eventType: 'UPDATE', new: { id: `job-${i}` } });
    }
    await new Promise((r) => setTimeout(r, 90));
    assert.equal(calls.length, 1, 'Rapid burst of 5 events must debounce into 1 refresh');
    assert.equal(calls[0], 'realtime');

    // Disconnect -> reconnect triggers automatic missed-event refresh
    statusHandler('CHANNEL_ERROR');
    statusHandler('SUBSCRIBED');
    await new Promise((r) => setTimeout(r, 170));
    assert.equal(calls.length, 2, 'Reconnect after disconnect must trigger refresh');
    assert.equal(calls[1], 'reconnect');

    // Unsubscribe removes channel and suppresses subsequent events
    unsubscribe();
    assert.equal(removedChannel, fakeChannel);
    eventHandler({ eventType: 'INSERT', new: { id: 'after-cleanup' } });
    await new Promise((r) => setTimeout(r, 90));
    assert.equal(calls.length, 2, 'Events after unsubscribe must be ignored');

    // 2. Migration 033 SQL invariants & previous migrations untouched
    const m33 = fs.readFileSync(path.resolve('supabase/migrations/033_jobs_realtime_publication.sql'), 'utf8');
    assert.match(m33, /ALTER PUBLICATION supabase_realtime ADD TABLE public\.jobs/i);
    assert.match(m33, /pg_publication_tables/i, 'Migration 033 must be idempotent');
    assert.doesNotMatch(m33, /DISABLE ROW LEVEL SECURITY/i);
    assert.ok(fs.existsSync(path.resolve('supabase/migrations/031_nearby_jobs_500km_map.sql')));
    assert.ok(fs.existsSync(path.resolve('supabase/migrations/032_worldwide_job_map_aggregation.sql')));

    // 3. All 3 views integrate createJobsRealtimeSubscription cleanly
    for (const relPath of [
      'frontend/src/features/jobs/components/WorldwideJobMap.jsx',
      'frontend/src/features/jobs/pages/JobsPage.jsx',
      'frontend/src/features/nearby-jobs/pages/NearbyJobsPage.jsx',
    ]) {
      const src = fs.readFileSync(path.resolve(relPath), 'utf8');
      assert.ok(src.includes('createJobsRealtimeSubscription'), `${relPath} must use createJobsRealtimeSubscription`);
    }

    // 4. Six-language parity for jobsRealtime.*
    const enKeys = Object.keys(localeMods[0].en.jobsRealtime || {}).sort();
    assert.ok(enKeys.length >= 3);
    for (let i = 0; i < LOCALES.length; i += 1) {
      const code = LOCALES[i];
      const dict = localeMods[i][code];
      assert.deepEqual(Object.keys(dict.jobsRealtime || {}).sort(), enKeys, `jobsRealtime.* mismatch in ${code}`);
      for (const k of enKeys) {
        assert.ok(String(dict.jobsRealtime[k]).trim().length > 0, `Empty jobsRealtime.${k} in ${code}`);
      }
    }
  } finally {
    await vite.close();
  }
});
