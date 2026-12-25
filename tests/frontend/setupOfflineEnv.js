// Tests do not require or contact a real Supabase account. Local fixture URL
// permits client construction only; tests needing reads install explicit mocks.
process.env.VITE_SUPABASE_URL='http://127.0.0.1:1';
process.env.VITE_SUPABASE_PUBLISHABLE_KEY='local-test-only-not-a-real-key';
process.env.VITE_API_URL='http://127.0.0.1:1';
