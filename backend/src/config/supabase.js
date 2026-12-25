const { createClient } = require('@supabase/supabase-js');
const { config, hasServiceRoleConfig, hasSupabaseAnonConfig } = require('./env');

let anonClient = null;
let serviceClient = null;

const CLIENT_OPTIONS = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};

function getSupabaseAnonClient() {
  if (!hasSupabaseAnonConfig()) return null;
  if (!anonClient) {
    anonClient = createClient(
      config.supabaseUrl,
      config.supabasePublishableKey,
      CLIENT_OPTIONS
    );
  }
  return anonClient;
}

function createSupabaseUserClient(accessToken) {
  if (!hasSupabaseAnonConfig() || !accessToken) return null;
  return createClient(config.supabaseUrl, config.supabasePublishableKey, {
    ...CLIENT_OPTIONS,
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

function getSupabaseAdminClient() {
  if (!hasServiceRoleConfig()) return null;
  if (!serviceClient) {
    serviceClient = createClient(
      config.supabaseUrl,
      config.supabaseServiceRoleKey,
      CLIENT_OPTIONS
    );
  }
  return serviceClient;
}

module.exports = {
  getSupabaseAnonClient,
  createSupabaseUserClient,
  getSupabaseAdminClient,
};
