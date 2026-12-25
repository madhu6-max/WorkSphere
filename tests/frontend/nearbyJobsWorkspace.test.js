import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createServer } from 'vite';

const EXPECTED_RADII = [5, 10, 25, 50, 100, 150, 200, 300, 400, 500];
const LOCALES = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];

test('Nearby Jobs workspace: nav order, route order, 500 km boundaries, migration 031, 6-lang parity', async () => {
  const vite = await createServer({
    configFile: 'frontend/vite.config.js',
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const [navMod, contactMod, ...localeMods] = await Promise.all([
      vite.ssrLoadModule('/src/shared/layouts/navigation/navigationItems.js'),
      vite.ssrLoadModule('/src/features/recruitment-contact/services/recruitmentContactService.js'),
      ...LOCALES.map((code) => vite.ssrLoadModule(`/src/i18n/locales/${code}.js`)),
    ]);

    // 1. Radius options & defaults
    assert.deepEqual(contactMod.NEARBY_RADIUS_OPTIONS, EXPECTED_RADII);
    assert.equal(contactMod.DEFAULT_NEARBY_RADIUS_KM, 100);
    assert.equal(contactMod.MAX_NEARBY_RADIUS_KM, 500);

    // 2. Boundary validation on findNearbyJobs
    for (const bad of [
      { latitude: '', longitude: 78, radius: 100 },
      { latitude: 91, longitude: 78, radius: 100 },
      { latitude: -91, longitude: 78, radius: 100 },
      { latitude: 17, longitude: 181, radius: 100 },
      { latitude: 17, longitude: -181, radius: 100 },
      { latitude: 17, longitude: 78, radius: 0 },
      { latitude: 17, longitude: 78, radius: 501 },
      { latitude: 17, longitude: 78, radius: -10 },
    ]) {
      await assert.rejects(
        () => contactMod.findNearbyJobs(bad),
        /valid coordinates|between 1 and 500/i,
        `Expected rejection for ${JSON.stringify(bad)}`
      );
    }

    // 3. Valid zero coordinates (0, 0) must pass validation (may fail at RPC in offline test, not validator)
    let zeroErr = '';
    try {
      await contactMod.findNearbyJobs({ latitude: 0, longitude: 0, radius: 500, page: 1 });
    } catch (err) {
      zeroErr = err?.message || '';
    }
    assert.doesNotMatch(zeroErr, /Provide valid coordinates/, 'Valid 0,0 coordinates must not be rejected as invalid');

    // 4. Sidebar placement: Find Jobs -> Nearby Jobs -> My Applications
    const coreItems = navMod.JOB_SEEKER_NAV_GROUPS[0].items;
    const findIdx = coreItems.findIndex((i) => i.to === '/jobs');
    const nearbyIdx = coreItems.findIndex((i) => i.to === '/jobs/nearby');
    const appsIdx = coreItems.findIndex((i) => i.to === '/applications');
    assert.ok(findIdx >= 0 && nearbyIdx === findIdx + 1 && appsIdx === nearbyIdx + 1,
      'Nearby Jobs must sit immediately after Find Jobs and before My Applications');
    assert.equal(coreItems[nearbyIdx].i18nKey, 'nav.nearbyJobs');

    // 5. Route order: /jobs/nearby must precede /jobs/:id
    const routesSrc = fs.readFileSync(path.resolve('frontend/src/routes/AppRoutes.jsx'), 'utf8');
    const nearbyRoutePos = routesSrc.indexOf('path="/jobs/nearby"');
    const detailRoutePos = routesSrc.indexOf('path="/jobs/:id"');
    assert.ok(nearbyRoutePos > 0 && detailRoutePos > nearbyRoutePos,
      '/jobs/nearby route must be registered before /jobs/:id');

    // 6. Legacy ?nearby=1 redirect compatibility preserved
    const jobsPageSrc = fs.readFileSync(path.resolve('frontend/src/features/jobs/pages/JobsPage.jsx'), 'utf8');
    assert.ok(jobsPageSrc.includes("Navigate to=\"/jobs/nearby\" replace"),
      'JobsPage must redirect ?nearby=1 links to /jobs/nearby');

    // 7. Migration 031 invariants & migration 030 untouched
    const m31 = fs.readFileSync(path.resolve('supabase/migrations/031_nearby_jobs_500km_map.sql'), 'utf8');
    assert.match(m31, /BETWEEN 1 AND 500/i);
    assert.match(m31, /SECURITY INVOKER/i);
    assert.match(m31, /search_path\s*=\s*''/i);
    assert.match(m31, /j\.latitude/);
    assert.match(m31, /j\.longitude/);

    const m30 = fs.readFileSync(path.resolve('supabase/migrations/030_nearby_jobs_contact_agent.sql'), 'utf8');
    assert.match(m30, /BETWEEN 1 AND 100/i, 'Applied migration 030 must remain unmodified');

    // 8. Six-language parity for nearby.* and nav.nearbyJobs
    const enDict = localeMods[0].en;
    const enNearbyKeys = Object.keys(enDict.nearby).sort();
    for (let i = 0; i < LOCALES.length; i += 1) {
      const code = LOCALES[i];
      const dict = localeMods[i][code];
      assert.ok(dict.nav?.nearbyJobs?.trim(), `Missing nav.nearbyJobs in ${code}`);
      const keys = Object.keys(dict.nearby || {}).sort();
      assert.deepEqual(keys, enNearbyKeys, `nearby.* key mismatch in ${code}`);
      for (const k of enNearbyKeys) {
        assert.ok(String(dict.nearby[k]).trim().length > 0, `Empty nearby.${k} in ${code}`);
      }
      assert.ok(dict.nearby.desc.includes('500'), `nearby.desc should mention 500 km in ${code}`);
      assert.ok(dict.exploreJobs.subtitles.nearby.includes('500'), `exploreJobs.subtitles.nearby should mention 500 in ${code}`);
      assert.ok(dict.marketplace.nearbyBannerTitle.includes('500'), `marketplace.nearbyBannerTitle should mention 500 in ${code}`);
    }

    // 9. .env.example contains only placeholder for Geoapify key
    const envExample = fs.readFileSync(path.resolve('.env.example'), 'utf8');
    assert.match(envExample, /VITE_GEOAPIFY_API_KEY=YOUR_GEOAPIFY_API_KEY/);
  } finally {
    await vite.close();
  }
});
