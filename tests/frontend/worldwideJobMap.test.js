import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createServer } from 'vite';

const LOCALES = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];

test('Worldwide job map: compact counts, centroids, zoom hierarchy, migration 032 security, JobsPage wiring, 6-lang parity', async () => {
  const vite = await createServer({
    configFile: 'frontend/vite.config.js',
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const [centroidsMod, mapServiceMod, ...localeMods] = await Promise.all([
      vite.ssrLoadModule('/src/features/jobs/utils/countryCentroids.js'),
      vite.ssrLoadModule('/src/features/jobs/services/worldwideMapService.js'),
      ...LOCALES.map((code) => vite.ssrLoadModule(`/src/i18n/locales/${code}.js`)),
    ]);

    // 1. Compact number formatting (never hardcoded counts)
    assert.equal(centroidsMod.formatCompactJobCount(0), '0');
    assert.equal(centroidsMod.formatCompactJobCount(850), '850');
    assert.equal(centroidsMod.formatCompactJobCount(1250), '1.3K');
    assert.equal(centroidsMod.formatCompactJobCount(44000), '44K');
    assert.equal(centroidsMod.formatCompactJobCount(1200000), '1.2M');
    assert.equal(centroidsMod.formatCompactJobCount(15000000), '15M');

    // 2. Country centroid lookup
    assert.ok(centroidsMod.getCountryCentroid('IN'));
    assert.ok(centroidsMod.getCountryCentroid('US'));
    assert.ok(centroidsMod.getCountryCentroid('gb'));
    assert.equal(centroidsMod.getCountryCentroid('ZZ'), null);

    // 3. Zoom hierarchy mapping
    assert.equal(mapServiceMod.getAggregationLevelForZoom(2), 'country');
    assert.equal(mapServiceMod.getAggregationLevelForZoom(5), 'state');
    assert.equal(mapServiceMod.getAggregationLevelForZoom(7), 'city');
    assert.equal(mapServiceMod.getAggregationLevelForZoom(10), 'locality');
    assert.equal(mapServiceMod.getAggregationLevelForZoom(13), 'jobs');
    assert.equal(mapServiceMod.getNextZoomForLevel('country'), 5);
    assert.equal(mapServiceMod.getNextZoomForLevel('state'), 7);
    assert.equal(mapServiceMod.getNextZoomForLevel('city'), 10);
    assert.equal(mapServiceMod.getNextZoomForLevel('locality'), 13);

    // 4. Migration 032 SQL invariants & previous migrations preserved
    const m32 = fs.readFileSync(path.resolve('supabase/migrations/032_worldwide_job_map_aggregation.sql'), 'utf8');
    assert.match(m32, /SECURITY INVOKER/i);
    assert.match(m32, /search_path\s*=\s*''/i);
    assert.match(m32, /CREATE INDEX IF NOT EXISTS idx_jobs_published_geo_admin/i);
    assert.match(m32, /CREATE INDEX IF NOT EXISTS idx_jobs_published_coords/i);
    assert.match(m32, /district_available/i);
    assert.match(m32, /REVOKE ALL ON FUNCTION public\.get_worldwide_job_map/i);
    assert.match(m32, /GRANT EXECUTE ON FUNCTION public\.get_worldwide_job_map.*TO authenticated/i);
    assert.doesNotMatch(m32, /CREATE TEMP TABLE/i, 'STABLE RPC must use CTEs, not CREATE TEMP TABLE');
    assert.match(m32, /total_buckets/);
    assert.match(m32, /returned_buckets/);
    assert.match(m32, /truncated_buckets/);
    assert.match(m32, /non_mappable_jobs/);
    assert.match(m32, /unlocated_matching_region/);
    assert.match(m32, /v_crosses_idl/);
    assert.match(m32, /remote_scope_note/);

    const m31 = fs.readFileSync(path.resolve('supabase/migrations/031_nearby_jobs_500km_map.sql'), 'utf8');
    assert.match(m31, /BETWEEN 1 AND 500/i, 'Migration 031 must remain untouched');

    // 5. JobsPage lazy-loads WorldwideJobMap and clears cache on user change
    const jobsSrc = fs.readFileSync(path.resolve('frontend/src/features/jobs/pages/JobsPage.jsx'), 'utf8');
    assert.ok(jobsSrc.includes('LazyWorldwideJobMap'));
    assert.ok(jobsSrc.includes('clearWorldwideMapCache()'));
    assert.ok(jobsSrc.includes("worldMap.listViewBtn"));

    // 6. NearbyJobsPage stays separate & preserves 500 km GPS workflow
    const nearbySrc = fs.readFileSync(path.resolve('frontend/src/features/nearby-jobs/pages/NearbyJobsPage.jsx'), 'utf8');
    assert.ok(nearbySrc.includes('NEARBY_RADIUS_OPTIONS'));
    assert.ok(nearbySrc.includes('handleUseMyLocation'));

    // 7. Six-language parity for worldMap.*
    const enKeys = Object.keys(localeMods[0].en.worldMap || {}).sort();
    assert.ok(enKeys.length >= 18);
    for (let i = 0; i < LOCALES.length; i += 1) {
      const code = LOCALES[i];
      const dict = localeMods[i][code];
      const keys = Object.keys(dict.worldMap || {}).sort();
      assert.deepEqual(keys, enKeys, `worldMap.* key mismatch in ${code}`);
      for (const k of enKeys) {
        assert.ok(String(dict.worldMap[k]).trim().length > 0, `Empty worldMap.${k} in ${code}`);
      }
    }
  } finally {
    await vite.close();
  }
});
