// Tests do not require or contact a real Supabase account. Local fixture URL
// permits client construction only; tests needing reads install explicit mocks.
process.env.VITE_SUPABASE_URL='http://127.0.0.1:1';
process.env.VITE_SUPABASE_PUBLISHABLE_KEY='local-test-only-not-a-real-key';
process.env.VITE_API_URL='http://127.0.0.1:1';

// Preload on-demand i18n dictionaries/catalogues for synchronous Node unit tests only.
// Browser production bundles continue to load non-English chunks strictly on demand.
const [{ loadAllLocales }, { loadAllCatalogues }] = await Promise.all([
  import('../../frontend/src/i18n/localeLoader.js'),
  import('../../frontend/src/i18n/catalogueLoader.js'),
]);
await Promise.all([loadAllLocales(), loadAllCatalogues()]);
