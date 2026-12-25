import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createServer } from 'vite';

test('Hybrid OpenFreeMap + Geoapify provider: styles, attribution, fallback safety, single-layer architecture, geocoding preserved', async () => {
  const vite = await createServer({
    configFile: 'frontend/vite.config.js',
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const [hybridMod, geoMod] = await Promise.all([
      vite.ssrLoadModule('/src/shared/utils/hybridMapProvider.js'),
      vite.ssrLoadModule('/src/features/nearby-jobs/services/geoapifyService.js'),
    ]);

    // 1. Official OpenFreeMap light & dark endpoints
    assert.equal(
      hybridMod.getOpenFreeMapStyleUrl('light'),
      'https://tiles.openfreemap.org/styles/liberty'
    );
    assert.equal(
      hybridMod.getOpenFreeMapStyleUrl('dark'),
      'https://tiles.openfreemap.org/styles/dark'
    );

    // 2. Required attributions
    const ofmAttr = hybridMod.getOpenFreeMapAttribution();
    assert.match(ofmAttr, /OpenFreeMap/);
    assert.match(ofmAttr, /OpenMapTiles/);
    assert.match(ofmAttr, /OpenStreetMap/);

    const fallbackAttr = hybridMod.getHybridGeoapifyAttribution();
    assert.match(fallbackAttr, /Geoapify/);
    assert.match(fallbackAttr, /OpenStreetMap/);

    // 3. Safe WebGL check in non-browser Node context
    assert.equal(hybridMod.isWebGLSupported(), false);

    // 4. Geoapify geocoding & reverse geocoding preserved intact
    assert.equal(typeof geoMod.searchGeoapifyPlaces, 'function');
    assert.equal(typeof geoMod.reverseGeocodeGeoapify, 'function');
    assert.equal(typeof geoMod.getGeoapifyTileUrl, 'function');

    // 5. Fallback cleanly invokes onAllFailed when WebGL unavailable and key absent
    const addedLayers = [];
    const removedLayers = [];
    let failedMsg = '';
    const fakeMap = {
      removeLayer(l) {
        removedLayers.push(l);
      },
    };
    const fakeL = {
      tileLayer(url, opts) {
        const layer = {
          url,
          opts,
          on() {},
          addTo() {
            addedLayers.push(layer);
            return layer;
          },
          bringToBack() {},
        };
        return layer;
      },
    };
    let observedProvider = null;
    const ctrl = hybridMod.createHybridBaseLayerController({
      L: fakeL,
      map: fakeMap,
      initialTheme: 'light',
      onProviderChange: (p) => {
        observedProvider = p;
      },
      onAllFailed: (msg) => {
        failedMsg = msg;
      },
    });
    assert.ok(
      observedProvider === hybridMod.MAP_PROVIDERS.GEOAPIFY ||
        observedProvider === hybridMod.MAP_PROVIDERS.NONE
    );
    if (observedProvider === hybridMod.MAP_PROVIDERS.GEOAPIFY) {
      assert.equal(addedLayers.length, 1, 'Must never attach both background layers simultaneously');
    } else {
      assert.ok(failedMsg.length > 0);
    }
    ctrl.dispose();

    // 6. Both maps reuse the shared hybrid controller with clean dispose
    for (const relPath of [
      'frontend/src/features/nearby-jobs/components/GeoapifyLocationMap.jsx',
      'frontend/src/features/jobs/components/WorldwideJobMap.jsx',
    ]) {
      const src = fs.readFileSync(path.resolve(relPath), 'utf8');
      assert.ok(src.includes('createHybridBaseLayerController'), `${relPath} must reuse createHybridBaseLayerController`);
      assert.ok(src.includes('baseLayerCtrlRef.current.dispose()'), `${relPath} must dispose hybrid controller`);
      assert.ok(src.includes('baseLayerCtrlRef.current.switchTheme'), `${relPath} must switch themes via hybrid controller`);
    }

    // 7. Pinned dependencies present in package.json
    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
    assert.equal(pkg.dependencies['maplibre-gl'], '6.23.1');
    assert.equal(pkg.dependencies['@maplibre/maplibre-gl-leaflet'], '0.1.4');
    assert.ok(pkg.dependencies.leaflet);

    // 8. Worker setup exists inside shared provider
    const providerSrc = fs.readFileSync(path.resolve('frontend/src/shared/utils/hybridMapProvider.js'), 'utf8');
    assert.ok(providerSrc.includes('maplibre-gl-worker.mjs?worker&url'));
    assert.ok(providerSrc.includes('setWorkerUrl'));
  } finally {
    await vite.close();
  }
});
