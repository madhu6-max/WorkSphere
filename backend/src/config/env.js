const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

// Load backend/.env first (preferred for server-only credentials), then fall back to root .env
// without overwriting any variable already provided by the process environment.
const backendEnvPath = path.resolve(__dirname, '../../.env');
const rootEnvPath = path.resolve(__dirname, '../../../.env');
if (fs.existsSync(backendEnvPath)) {
  dotenv.config({ path: backendEnvPath });
}
if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath, override: false });
}

const DEFAULT_ORIGINS = ['http://localhost:5173'];

function parseAllowedOrigins(raw) {
  if (!raw || typeof raw !== 'string') return DEFAULT_ORIGINS;
  const list = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return list.length > 0 ? list : DEFAULT_ORIGINS;
}

const config = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  allowedOrigins: parseAllowedOrigins(process.env.CORS_ORIGIN),
  supabaseUrl: (process.env.SUPABASE_URL || '').trim(),
  supabasePublishableKey: (process.env.SUPABASE_PUBLISHABLE_KEY || '').trim(),
  supabaseServiceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  aiProvider: (process.env.AI_PROVIDER || '').trim().toLowerCase(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite').trim(),
  geminiTtsModel: (process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts').trim(),
  geminiSttModel: (process.env.GEMINI_STT_MODEL || process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite').trim(),
  emailDeliveryEnabled: process.env.EMAIL_DELIVERY_ENABLED === 'true',
  emailProvider: (process.env.EMAIL_PROVIDER || '').trim().toLowerCase(),
  resendApiKey: (process.env.RESEND_API_KEY || '').trim(),
  smtpHost: (process.env.SMTP_HOST || '').trim(),
  emailFrom: (process.env.EMAIL_FROM || '').trim(),
  webPushDeliveryEnabled: process.env.WEB_PUSH_DELIVERY_ENABLED === 'true',
  vapidPublicKey: (process.env.WEB_PUSH_VAPID_PUBLIC_KEY || '').trim(),
  vapidPrivateKey: (process.env.WEB_PUSH_VAPID_PRIVATE_KEY || '').trim(),
  vapidSubject: (process.env.WEB_PUSH_SUBJECT || '').trim(),
};

module.exports = {
  config,
  hasSupabaseAnonConfig() {
    return Boolean(config.supabaseUrl && config.supabasePublishableKey);
  },
  hasServiceRoleConfig() {
    return Boolean(config.supabaseUrl && config.supabaseServiceRoleKey);
  },
  hasAiProviderConfig() {
    return Boolean(config.geminiApiKey);
  },
  hasEmailProviderConfig() {
    return Boolean(config.emailDeliveryEnabled && config.emailProvider === 'resend' && config.resendApiKey && config.emailFrom);
  },
  hasPushProviderConfig() {
    return Boolean(
      config.webPushDeliveryEnabled && config.vapidPublicKey && config.vapidPrivateKey && config.vapidSubject
    );
  },
};
