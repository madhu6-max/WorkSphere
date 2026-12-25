const env = require('../../config/env');
const { pushConfigValid } = require('./pushDeliveryService');
const { getSupabaseAdminClient } = require('../../config/supabase');

const PREFERENCE_COLUMN_BY_TYPE = {
  NEW_MATCHING_JOB: 'matching_jobs_enabled',
  URGENT_JOB_MATCH: 'urgent_jobs_enabled',
  APPLICATION_SUBMITTED: 'application_updates_enabled',
  APPLICATION_STATUS_UPDATED: 'application_updates_enabled',
  APPLICATION_WITHDRAWN: 'application_updates_enabled',
  INTERVIEW_SCHEDULED: 'interview_updates_enabled',
  INTERVIEW_RESCHEDULED: 'interview_updates_enabled',
  INTERVIEW_COMPLETED: 'interview_updates_enabled',
  INTERVIEW_CANCELLED: 'interview_updates_enabled',
  NEW_MESSAGE: 'message_alerts_enabled',
  HIRING_OFFER_RECEIVED: 'hiring_updates_enabled',
  HIRING_OFFER_CONFIRMED: 'hiring_updates_enabled',
  EMPLOYMENT_JOINED: 'hiring_updates_enabled',
  EMPLOYMENT_COMPLETED: 'hiring_updates_enabled',
  EMPLOYMENT_CANCELLED: 'hiring_updates_enabled',
  VERIFICATION_UPDATE: 'trust_safety_enabled',
  VERIFICATION_APPROVED: 'trust_safety_enabled',
  VERIFICATION_REJECTED: 'trust_safety_enabled',
  DISPUTE_SUBMITTED: 'trust_safety_enabled',
  DISPUTE_RESOLVED: 'trust_safety_enabled',
  DISPUTE_UPDATE: 'trust_safety_enabled',
  APPEAL_UPDATE: 'trust_safety_enabled',
  REPORT_UPDATE: 'trust_safety_enabled',
  MODERATION_UPDATE: 'trust_safety_enabled',
  ACCOUNT_ALERT: 'trust_safety_enabled',
};

function isNotificationEnabledByPreferenceRow(prefRow, notificationType) {
  if (!prefRow || typeof prefRow !== 'object') {
    return true;
  }

  if (String(prefRow.frequency || 'INSTANT').toUpperCase() === 'OFF') {
    return false;
  }

  const normalizedType = String(notificationType || '').trim().toUpperCase();
  const column = PREFERENCE_COLUMN_BY_TYPE[normalizedType];
  if (!column) return true;

  if (Object.prototype.hasOwnProperty.call(prefRow, column) && prefRow[column] === false) {
    return false;
  }
  return true;
}

function getNotificationDeliveryCapabilities() {
  const emailConfigured =
    typeof env.hasEmailProviderConfig === 'function'
      ? env.hasEmailProviderConfig()
      : false;
  const pushConfigured = pushConfigValid(env.config) && Boolean(env.hasServiceRoleConfig?.());

  return {
    inAppRealtime: {
      configured: true,
      table: 'public.notifications',
    },
    email: {
      configured: emailConfigured,
      provider: emailConfigured ? 'resend' : null,
      implemented: true,
      requiresScheduledWorker: true,
      verifiedDelivery: false,
      requiredEnvVars: ['EMAIL_DELIVERY_ENABLED', 'EMAIL_PROVIDER', 'RESEND_API_KEY', 'EMAIL_FROM'],
    },
    push: {
      configured: pushConfigured,
      provider: pushConfigured ? 'web-push' : null,
      implemented: true,
      requiresScheduledWorker: true,
      verifiedDelivery: false,
      ...(pushConfigured ? { publicKey: env.config.vapidPublicKey } : {}),
      requiredEnvVars: [
        'WEB_PUSH_DELIVERY_ENABLED',
        'WEB_PUSH_VAPID_PUBLIC_KEY',
        'WEB_PUSH_VAPID_PRIVATE_KEY',
        'WEB_PUSH_SUBJECT',
      ],
    },
  };
}

/**
 * Evaluates whether optional external delivery (email/push) could execute for a user.
 * Never fabricates delivery when external providers or credentials are missing.
 */
function planExternalDelivery({ userId, notificationType, preferences }) {
  const caps = getNotificationDeliveryCapabilities();
  const pref = preferences || {};
  const frequency = String(pref.frequency || 'INSTANT').toUpperCase();
  const instantEnabled = frequency === 'INSTANT';

  return {
    userId,
    notificationType,
    email: {
      consented: pref.email_opt_in === true && pref.email_enabled === true && instantEnabled,
      sent: false,
      reason: !instantEnabled
        ? 'FREQUENCY_NOT_INSTANT'
        : (pref.email_opt_in !== true || pref.email_enabled !== true)
          ? 'USER_OPTED_OUT'
          : caps.email.configured
            ? 'AWAITING_OUTBOX_WORKER'
            : 'PROVIDER_NOT_CONFIGURED',
    },
    push: {
      consented: false, // device registration is separately required; preference alone is not consent
      sent: false,
      reason: !instantEnabled
        ? 'FREQUENCY_NOT_INSTANT'
        : pref.push_enabled === false
          ? 'USER_OPTED_OUT'
          : caps.push.configured
            ? 'REQUIRES_REGISTERED_DEVICE_AND_OUTBOX_WORKER'
            : 'PROVIDER_NOT_CONFIGURED',
    },
  };
}

/**
 * Inserts a genuine in-app notification row into public.notifications using
 * the backend service-role client after respecting public.notification_preferences.
 * Never fabricates delivery when service-role credentials or preferences block it.
 */
async function createServerNotification({
  userId,
  notificationType,
  title,
  message,
  relatedJobId = null,
}) {
  const adminClient = getSupabaseAdminClient();
  if (!adminClient || !userId || !notificationType || !title || !message) {
    return { created: false };
  }

  const normalizedType = String(notificationType).trim().toUpperCase().slice(0, 64);

  try {
    const prefRes = await adminClient
      .from('notification_preferences').select('*').eq('user_id', userId).maybeSingle();
    // Fail closed on an unavailable preferences table/read. Missing row alone is
    // distinct from an unavailable database and uses its documented defaults.
    if (prefRes.error) return { created: false, reason: 'PREFERENCE_LOOKUP_FAILED' };
    const prefRow = prefRes.data || null;

    if (!isNotificationEnabledByPreferenceRow(prefRow, normalizedType)) {
      return { created: false, skippedByPreference: true };
    }

    const { data, error } = await adminClient.from('notifications').insert({
      user_id: userId,
      notification_type: normalizedType,
      title: String(title).slice(0, 200),
      message: String(message).slice(0, 1000),
      related_job_id: relatedJobId || null,
      is_read: false,
    }).select('id').maybeSingle();

    if (error) return { created: false, reason: 'INSERT_FAILED' };
    // The BEFORE INSERT preference/active-account trigger can return NULL.
    if (!data?.id) return { created: false, reason: 'SUPPRESSED_BY_DATABASE' };

    const externalPlan = planExternalDelivery({
      userId,
      notificationType: normalizedType,
      preferences: prefRow,
    });

    return { created: true, notificationId: data.id, externalDelivery: externalPlan };
  } catch {
    return { created: false };
  }
}

module.exports = {
  PREFERENCE_COLUMN_BY_TYPE,
  createServerNotification,
  getNotificationDeliveryCapabilities,
  isNotificationEnabledByPreferenceRow,
  planExternalDelivery,
};
