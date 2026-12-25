import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createServer } from 'vite';

const LOCALES = ['en', 'hi', 'te', 'ta', 'kn', 'ml'];

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    dumpKeys() {
      return Array.from(map.keys());
    },
  };
}

test('Recent search history: automatic recording, dedupe, 20-cap, deletion, clear, isolation, persistence, UI cleanup, 6 langs', async () => {
  const vite = await createServer({
    configFile: 'frontend/vite.config.js',
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const [historyMod, ...localeMods] = await Promise.all([
      vite.ssrLoadModule('/src/features/jobs/services/recentSearchHistory.js'),
      ...LOCALES.map((code) => vite.ssrLoadModule(`/src/i18n/locales/${code}.js`)),
    ]);

    const {
      MAX_RECENT_SEARCHES,
      clearRecentSearches,
      filterRecentSearches,
      getRecentSearchStorageKey,
      loadRecentSearches,
      recordRecentSearch,
      removeRecentSearch,
    } = historyMod;

    const storage = createMemoryStorage();
    const userA = 'user-alpha-123';
    const userB = 'user-beta-456';

    // 1. Ignore empty/whitespace queries and unauthenticated userIds
    assert.deepEqual(recordRecentSearch(userA, { q: '   ', location: '' }, storage), []);
    assert.deepEqual(recordRecentSearch('', { q: 'Electrician', location: 'Hyderabad' }, storage), []);
    assert.equal(storage.dumpKeys().length, 0);

    // 2. Record meaningful searches (newest first, whitespace normalized)
    recordRecentSearch(userA, { q: '  Electrician  ', location: 'Hyderabad   Telangana' }, storage);
    recordRecentSearch(userA, { q: 'Delivery Driver', location: 'Bengaluru' }, storage);
    recordRecentSearch(userA, { q: '', location: 'Remote' }, storage);
    let listA = loadRecentSearches(userA, storage);
    assert.equal(listA.length, 3);
    assert.equal(listA[0].q, '');
    assert.equal(listA[0].location, 'Remote');
    assert.equal(listA[1].q, 'Delivery Driver');
    assert.equal(listA[2].q, 'Electrician');
    assert.equal(listA[2].location, 'Hyderabad Telangana');

    // 3. Privacy invariant: only id, q, location, timestamp stored
    for (const entry of listA) {
      assert.deepEqual(Object.keys(entry).sort(), ['id', 'location', 'q', 'timestamp']);
    }

    // 4. Case-insensitive duplicate moves repeated search to top instead of duplicating
    recordRecentSearch(userA, { q: 'electrician', location: 'hyderabad telangana' }, storage);
    listA = loadRecentSearches(userA, storage);
    assert.equal(listA.length, 3);
    assert.equal(listA[0].q.toLowerCase(), 'electrician');

    // 5. Filtering as user types
    assert.equal(filterRecentSearches(listA, 'deliv').length, 1);
    assert.equal(filterRecentSearches(listA, 'hyderabad').length, 1);
    assert.equal(filterRecentSearches(listA, 'nonexistent').length, 0);
    assert.equal(filterRecentSearches(listA, '').length, 3);

    // 6. Strict account isolation
    assert.deepEqual(loadRecentSearches(userB, storage), []);
    recordRecentSearch(userB, { q: 'Nurse', location: 'Chennai' }, storage);
    assert.equal(loadRecentSearches(userA, storage).length, 3);
    assert.equal(loadRecentSearches(userB, storage).length, 1);
    assert.equal(loadRecentSearches(userB, storage)[0].q, 'Nurse');

    // 7. Persistence across fresh reads
    const persisted = loadRecentSearches(userA, storage);
    assert.equal(persisted.length, 3);

    // 8. Individual deletion does not affect other entries or other accounts
    const idToRemove = persisted[1].id;
    const afterRemove = removeRecentSearch(userA, idToRemove, storage);
    assert.equal(afterRemove.length, 2);
    assert.equal(afterRemove.some((e) => e.id === idToRemove), false);
    assert.equal(loadRecentSearches(userB, storage).length, 1);

    // 9. Clear all clears only the target account
    clearRecentSearches(userA, storage);
    assert.deepEqual(loadRecentSearches(userA, storage), []);
    assert.equal(loadRecentSearches(userB, storage).length, 1);

    // 10. Cap strictly at 20 unique entries (newest retained)
    assert.equal(MAX_RECENT_SEARCHES, 20);
    for (let i = 1; i <= 25; i += 1) {
      recordRecentSearch(userA, { q: `Role ${i}`, location: 'City' }, storage);
    }
    const capped = loadRecentSearches(userA, storage);
    assert.equal(capped.length, 20);
    assert.equal(capped[0].q, 'Role 25');
    assert.equal(capped[19].q, 'Role 6');

    // 11. Corrupt JSON recovers safely
    storage.setItem(getRecentSearchStorageKey(userA), '{not-valid-json');
    assert.deepEqual(loadRecentSearches(userA, storage), []);

    // 12. Source invariants: Topbar, JobsPage, JobSearchForm, savedSearchService preserved
    const topbarSrc = fs.readFileSync(path.resolve('frontend/src/shared/layouts/navigation/Topbar.jsx'), 'utf8');
    assert.equal(topbarSrc.includes('<SearchBar'), false, 'Topbar must not render duplicate search bar');

    const jobsSrc = fs.readFileSync(path.resolve('frontend/src/features/jobs/pages/JobsPage.jsx'), 'utf8');
    assert.equal(jobsSrc.includes('savedSearchesBtn'), false, 'Saved Searches button must be removed from JobsPage header');
    assert.equal(jobsSrc.includes('saveSearchBtn'), false, 'Save Search button must be removed from JobsPage header');
    assert.equal(jobsSrc.includes('savedSearchesModal'), false, 'Saved Searches modal must be removed from JobsPage');
    assert.equal(jobsSrc.includes('<Link to="/jobs/nearby"'), false, 'Duplicate Nearby Jobs header button must be removed from JobsPage');
    assert.ok(jobsSrc.includes('Navigate to="/jobs/nearby" replace'), 'Legacy ?nearby=1 redirect must remain intact');
    assert.ok(jobsSrc.includes('enableRecentSearches'), 'JobsPage must enable automatic recent searches on JobSearchForm');
    assert.ok(jobsSrc.includes('plainLanguageBtn'), 'Plain-Language Search must remain intact');
    assert.ok(jobsSrc.includes('urgentOnlyLabel'), 'Urgent Jobs button must remain intact');
    assert.ok(jobsSrc.includes('filtersTitle'), 'Filters button must remain intact');
    assert.ok(fs.existsSync(path.resolve('frontend/src/features/jobs/services/savedSearchService.js')),
      'savedSearchService.js must be preserved untouched');

    // 13. Six-language parity for searchHistory.* and updated jobs.pageSubtitle
    const enDict = localeMods[0].en;
    const expectedKeys = Object.keys(enDict.searchHistory).sort();
    assert.ok(expectedKeys.length >= 8);
    for (let i = 0; i < LOCALES.length; i += 1) {
      const code = LOCALES[i];
      const dict = localeMods[i][code];
      const keys = Object.keys(dict.searchHistory || {}).sort();
      assert.deepEqual(keys, expectedKeys, `searchHistory.* key mismatch in ${code}`);
      for (const k of expectedKeys) {
        assert.ok(String(dict.searchHistory[k]).trim().length > 0, `Empty searchHistory.${k} in ${code}`);
      }
      assert.ok(String(dict.jobs?.pageSubtitle || '').trim().length > 0, `Empty jobs.pageSubtitle in ${code}`);
    }
    assert.equal(/saved searches/i.test(enDict.jobs.pageSubtitle), false, 'Updated English subtitle must not mention saved searches');
  } finally {
    await vite.close();
  }
});
