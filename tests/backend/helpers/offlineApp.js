// Real Express middleware with deterministic invalid-token Auth provider.
// This keeps API tests offline; production middleware is not replaced.
const config = require('../../../backend/src/config/supabase');
const original = config.getSupabaseAnonClient;
config.getSupabaseAnonClient = () => ({ auth: { getUser: async () => ({data:{user:null},error:{message:'Invalid token'}}) } });
try { module.exports = require('../../../backend/src/server'); }
finally { config.getSupabaseAnonClient = original; }
