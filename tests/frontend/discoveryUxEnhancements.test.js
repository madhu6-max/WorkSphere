import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createServer } from 'vite';

const LOCALES = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];

test('Intelligent job discovery UX: clustering, nav exact match, collapsible panels, salary slider, remote scope, Load More, 6 langs', async () => {
  const vite = await createServer({
    configFile: 'frontend/vite.config.js',
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const [clusterMod, navMod, ...localeMods] = await Promise.all([
      vite.ssrLoadModule('/src/features/nearby-jobs/utils/clusterJobs.js'),
      vite.ssrLoadModule('/src/shared/layouts/navigation/navigationItems.js'),
      ...LOCALES.map((code) => vite.ssrLoadModule(`/src/i18n/locales/${code}.js`)),
    ]);

    // 1. Pixel-proximity clustering engine
    const sampleJobs = [
      { id: '1', latitude: 17.385, longitude: 78.4867 },
      { id: '2', latitude: 17.39, longitude: 78.49 },
      { id: '3', latitude: 12.9716, longitude: 77.5946 },
      { id: 'bad-null', latitude: null, longitude: 78.48 },
      { id: 'bad-range', latitude: 95, longitude: 78.48 },
    ];
    // Zoomed-out projection: Hyderabad pair collapses into 1 cluster of 2; Bengaluru stands alone
    const zoomedOut = clusterMod.clusterJobsByPixel(
      sampleJobs,
      (lat, lng) => ({ x: lng * 20, y: lat * 20 }),
      48
    );
    assert.equal(zoomedOut.length, 2, 'Expected 1 cluster + 1 singleton');
    const hydCluster = zoomedOut.find((c) => c.isCluster);
    assert.ok(hydCluster && hydCluster.count === 2, 'Hyderabad jobs must cluster with accurate count 2');
    assert.equal(
      zoomedOut.reduce((sum, c) => sum + c.count, 0),
      3,
      'Invalid coordinates must be excluded from clusters'
    );

    // Zoomed-in projection: all 3 valid jobs split into individual markers
    const zoomedIn = clusterMod.clusterJobsByPixel(
      sampleJobs,
      (lat, lng) => ({ x: lng * 20000, y: lat * 20000 }),
      48
    );
    assert.equal(zoomedIn.length, 3, 'Zoomed-in view must split cluster into 3 individual markers');
    assert.ok(zoomedIn.every((c) => !c.isCluster && c.count === 1));

    // 2. Sidebar exact matching prevents dual highlight on /jobs/nearby
    const core = navMod.JOB_SEEKER_NAV_GROUPS[0].items;
    const findJobsItem = core.find((i) => i.to === '/jobs');
    const nearbyItem = core.find((i) => i.to === '/jobs/nearby');
    assert.equal(findJobsItem?.end, true, 'Find Jobs nav item must set end: true so /jobs/nearby does not dual-highlight');
    assert.equal(nearbyItem?.end, true, 'Nearby Jobs nav item must set end: true');

    // 3. NearbyJobsPage & GeoapifyLocationMap invariants
    const nearbySrc = fs.readFileSync(path.resolve('frontend/src/features/nearby-jobs/pages/NearbyJobsPage.jsx'), 'utf8');
    assert.ok(nearbySrc.includes('data-toggle-results-panel'), 'NearbyJobsPage must have collapsible results panel toggle');
    assert.ok(nearbySrc.includes('data-mobile-tab="map"') && nearbySrc.includes('data-mobile-tab="list"'), 'NearbyJobsPage must provide mobile Map/List tabs');
    assert.ok(nearbySrc.includes('handleExploreArea'), 'NearbyJobsPage must wire Explore This Area');
    assert.ok(nearbySrc.includes('onToggleSaveJob'), 'NearbyJobsPage must wire Save-in-popup');
    assert.ok(nearbySrc.includes('nearby.loadMore'), 'NearbyJobsPage must include Load More');
    assert.ok(nearbySrc.includes('ResultSkeleton'), 'NearbyJobsPage must include loading skeletons');

    const mapSrc = fs.readFileSync(path.resolve('frontend/src/features/nearby-jobs/components/GeoapifyLocationMap.jsx'), 'utf8');
    assert.ok(mapSrc.includes('clusterJobsByPixel'), 'GeoapifyLocationMap must use clustering');
    assert.ok(mapSrc.includes('data-explore-this-area'), 'GeoapifyLocationMap must expose Explore This Area');
    assert.ok(mapSrc.includes('data-ws-job-save'), 'GeoapifyLocationMap popup must support Save Job');
    assert.ok(mapSrc.includes('data-map-marker-count'), 'GeoapifyLocationMap must show loaded/total pin badge');

    // 4. JobsPage & jobService enhancements (preserving removed duplicate Topbar/header actions)
    const jobsSrc = fs.readFileSync(path.resolve('frontend/src/features/jobs/pages/JobsPage.jsx'), 'utf8');
    assert.ok(jobsSrc.includes('remoteScope'), 'JobsPage must support remote eligibility scope');
    assert.ok(jobsSrc.includes('disclosedSalaryOnly'), 'JobsPage must support disclosed salary only filter');
    assert.ok(jobsSrc.includes('type="range"'), 'JobsPage must include salary range sliders');
    assert.ok(jobsSrc.includes('handleLoadMore'), 'JobsPage must support Load More incremental browsing');
    assert.equal(jobsSrc.includes('savedSearchesBtn'), false);
    assert.equal(jobsSrc.includes('saveSearchBtn'), false);

    const jobServiceSrc = fs.readFileSync(path.resolve('frontend/src/features/jobs/services/jobService.js'), 'utf8');
    assert.ok(jobServiceSrc.includes('disclosedSalaryOnly'));
    assert.ok(jobServiceSrc.includes('currencyCode'));
    assert.ok(jobServiceSrc.includes('remoteScope'));

    // 5. Six-language parity for new keys
    const enDict = localeMods[0].en;
    const requiredPaths = [
      'nearby.clusterTooltip',
      'nearby.loadedMarkersBadge',
      'nearby.exploreThisArea',
      'nearby.hideResultsPanel',
      'nearby.showResultsPanel',
      'nearby.mapViewTab',
      'nearby.listViewTab',
      'nearby.loadMore',
      'nearby.loadedOfTotal',
      'jobs.remoteScopeLabel',
      'jobs.remoteScopeWorldwide',
      'jobs.disclosedSalaryOnly',
      'jobs.salaryRangeSliderTitle',
      'jobs.salaryCurrencyDisclaimer',
      'buttons.retry',
      'common.any',
    ];
    const getDot = (o, p) => p.split('.').reduce((a, k) => (a && typeof a === 'object' ? a[k] : undefined), o);
    for (let i = 0; i < LOCALES.length; i += 1) {
      const code = LOCALES[i];
      const dict = localeMods[i][code];
      for (const kp of requiredPaths) {
        const val = getDot(dict, kp);
        assert.ok(typeof val === 'string' && val.trim().length > 0, `Missing ${kp} in ${code}`);
      }
    }
    assert.ok(getDot(enDict, 'jobs.salaryCurrencyDisclaimer').includes('exchange rates'));
  } finally {
    await vite.close();
  }
});
