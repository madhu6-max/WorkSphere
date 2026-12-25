// Release-only validation; never print credential values. Local dev/test stays unchanged.
import { pathToFileURL } from 'node:url';

function keyRole(value) {
  if (!value) return null;
  if (value.startsWith('sb_publishable_')) return 'anon';
  if (value.startsWith('sb_secret_')) return 'service_role';
  try {
    const pieces = value.split('.');
    if (pieces.length === 3) return JSON.parse(Buffer.from(pieces[1], 'base64url').toString('utf8')).role;
  } catch { /* fail closed for malformed keys */ }
  return null;
}

function validOrigin(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash &&
      u.pathname === '/' && (value === u.origin || value === u.origin + '/') && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) &&
      !u.hostname.endsWith('.localhost') && !u.hostname.endsWith('.local');
  } catch { return false; }
}

export function validateRelease(env, target) {
  if (!['frontend', 'backend'].includes(target)) throw new Error('Target must be frontend or backend.');
  const errors = [];
  const requireOrigin = (name) => {
    if (!validOrigin(env[name] || '')) errors.push(name + ' must be a non-local HTTPS origin.');
  };
  const requireKey = (name, role) => {
    if (keyRole((env[name] || '').trim()) !== role) errors.push(name + ' must have the expected key type.');
  };
  // Vite embeds all VITE_ variables in its browser bundle. Disallow obvious server-only credentials.
  for (const [name, value] of Object.entries(env)) {
    if (name.startsWith('VITE_') && value &&
      (/(?:SECRET|SERVICE_ROLE|PRIVATE_KEY|API_KEY|PASSWORD|TOKEN)/i.test(name) ||
        keyRole(String(value)) === 'service_role')) {
      errors.push(name + ' is not allowed in browser build environment.');
    }
  }
  if (target === 'frontend') {
    requireOrigin('VITE_SUPABASE_URL');
    requireOrigin('VITE_API_URL');
    if ((env.VITE_API_URL || '').endsWith('/')) errors.push('VITE_API_URL must not end with a slash.');
    requireKey('VITE_SUPABASE_PUBLISHABLE_KEY', 'anon');
  } else {
    requireOrigin('SUPABASE_URL');
    requireKey('SUPABASE_PUBLISHABLE_KEY', 'anon');
    requireKey('SUPABASE_SERVICE_ROLE_KEY', 'service_role');
    const origins = (env.CORS_ORIGIN || '').split(',').map(s => s.trim());
    if (origins.some(origin => !validOrigin(origin) || origin.endsWith('/'))) {
      errors.push('CORS_ORIGIN must list exact, non-local HTTPS origins without a trailing slash.');
    }
    if (env.AI_PROVIDER && env.AI_PROVIDER !== 'gemini') errors.push('Unsupported AI_PROVIDER.');
    if (env.AI_PROVIDER === 'gemini' && !env.GEMINI_API_KEY) errors.push('GEMINI_API_KEY is required when Gemini is enabled.');
    for (const name of ['EMAIL_DELIVERY_ENABLED', 'WEB_PUSH_DELIVERY_ENABLED']) {
      if (env[name] && !['true', 'false'].includes(env[name])) errors.push(name + ' must be true or false.');
    }
    if (env.EMAIL_DELIVERY_ENABLED === 'true' &&
        (env.EMAIL_PROVIDER !== 'resend' || !env.RESEND_API_KEY || !env.EMAIL_FROM)) {
      errors.push('Enabled email delivery requires Resend configuration.');
    }
    if (env.WEB_PUSH_DELIVERY_ENABLED === 'true' &&
        (!env.WEB_PUSH_VAPID_PUBLIC_KEY || !env.WEB_PUSH_VAPID_PRIVATE_KEY || !env.WEB_PUSH_SUBJECT)) {
      errors.push('Enabled push delivery requires VAPID configuration.');
    }
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const target = process.argv[2];
    // Match Vite production-mode environment loading, including local .env files.
    const env = target === 'frontend'
      ? { ...(await import('vite')).loadEnv('production', process.cwd(), ''), ...process.env }
      : process.env;
    const errors = validateRelease(env, target);
    if (errors.length) {
      console.error('WORKSPHERE release configuration rejected:');
      for (const error of errors) console.error('- ' + error);
      process.exitCode = 1;
    } else {
      console.log('WORKSPHERE ' + process.argv[2] + ' environment format checks passed (not a credential or network test).');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
