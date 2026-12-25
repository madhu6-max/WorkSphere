// These are unit/mock tests, not live integration tests. Never load configured credentials.
for(const key of ['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SERVICE_ROLE_KEY','GEMINI_API_KEY','RESEND_API_KEY','EMAIL_FROM','WEB_PUSH_VAPID_PRIVATE_KEY']) process.env[key]='';
process.env.EMAIL_DELIVERY_ENABLED='false';
