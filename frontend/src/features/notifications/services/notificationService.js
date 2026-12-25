import { authenticatedApiFetch } from '../../../config/api';
import {
  getActiveDemoPersona,
  getPrototypeNotifications,
  isPrototypeId,
  markAllPrototypeNotificationsRead,
  markPrototypeNotificationRead,
} from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_FREQUENCY_OPTIONS,
  applyNotificationRealtimeEvent,
  createNotificationRealtimeSubscription,
  getLocalizedNotificationTypeLabel,
  resolveNotificationDestination,
} from '../utils/notificationUtils';

export {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_FREQUENCY_OPTIONS,
  applyNotificationRealtimeEvent,
  getLocalizedNotificationTypeLabel,
  resolveNotificationDestination,
};

const NOTIF_SYNC_EVENT = 'worksphere:notifications-updated';

const BASE_PREF_COLUMNS =
  'user_id, email_enabled, push_enabled, urgent_jobs_enabled, application_updates_enabled, message_alerts_enabled, matching_jobs_enabled, frequency, updated_at';

const EXTENDED_PREF_COLUMNS =
  `${BASE_PREF_COLUMNS}, interview_updates_enabled, hiring_updates_enabled, trust_safety_enabled`;

export function dispatchNotificationsChanged(detail = {}) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') {
    return;
  }
  window.dispatchEvent(new CustomEvent(NOTIF_SYNC_EVENT, { detail }));
}

export function subscribeToNotificationsChanged(listener) {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }
  const handler = (event) => listener?.(event?.detail || {});
  window.addEventListener(NOTIF_SYNC_EVENT, handler);
  return () => window.removeEventListener(NOTIF_SYNC_EVENT, handler);
}

/**
 * Subscribes to Realtime INSERT/UPDATE/DELETE events for the authenticated user's
 * notifications and cleans up safely on teardown.
 */
export function subscribeUserNotifications(userId, handlers = {}) {
  return createNotificationRealtimeSubscription(supabase, userId, handlers);
}

/**
 * Fetches paginated notifications for the authenticated user from public.notifications.
 */
export async function fetchNotifications({
  userId,
  unreadOnly = false,
  offset = 0,
  limit = 15,
}) {
  if (!userId) return { notifications: [], totalCount: 0 };

  const prototypeModeEnabled = isPrototypeId(userId);
  const protoAll = prototypeModeEnabled ? getPrototypeNotifications(userId) : [];
  const protoFiltered = unreadOnly ? protoAll.filter((n) => !n.is_read) : protoAll;

  if (isPrototypeId(userId)) {
    return {
      notifications: protoFiltered.slice(offset, offset + limit),
      totalCount: protoFiltered.length,
    };
  }

  let dbNotifs = [];
  let dbCount = 0;

  try {
    let query = supabase
      .from('notifications')
      .select(
        'id, user_id, notification_type, title, message, related_job_id, is_read, created_at',
        { count: 'exact' }
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (unreadOnly) {
      query = query.eq('is_read', false);
    }

    const { data, count, error } = await query;
    if (error) throw error;
    dbNotifs = data ?? [];
    dbCount = count ?? dbNotifs.length;
  } catch (error) {
    throw error;
  }

  const combined = [...protoFiltered, ...dbNotifs].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  return {
    notifications: offset === 0 ? combined.slice(0, limit) : dbNotifs,
    totalCount: dbCount + protoFiltered.length,
  };
}

/**
 * Returns unread notification count for the authenticated user.
 */
export async function fetchUnreadNotificationCount(userId) {
  if (!userId) return 0;
  const prototypeModeEnabled = isPrototypeId(userId);
  const protoUnread = prototypeModeEnabled
    ? getPrototypeNotifications(userId).filter((n) => !n.is_read).length
    : 0;
  if (isPrototypeId(userId)) return protoUnread;

  let dbUnread = 0;
  try {
    const { count, error } = await supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false);

    if (error) throw error;
    dbUnread = count ?? 0;
  } catch (error) {
    throw error;
  }

  return dbUnread + protoUnread;
}

/**
 * Marks a single notification as read (permitted by public.notifications UPDATE RLS).
 */
export async function markNotificationAsRead(notificationId) {
  const activePersona = getActiveDemoPersona();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  const targetUserId = user?.id || (isPrototypeId(activePersona?.userId) ? activePersona.userId : null);
  if (!targetUserId && (authErr || !user)) {
    throw new Error('Authentication required.');
  }

  if (Boolean(isPrototypeId(notificationId)) !== Boolean(isPrototypeId(targetUserId))) throw new Error('Demo and real notifications cannot be mixed.');
  if (String(notificationId).startsWith('proto-')) {
    markPrototypeNotificationRead(targetUserId, notificationId);
    dispatchNotificationsChanged({ type: 'MARK_ONE', notificationId });
    return;
  }

  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', notificationId)
    .eq('user_id', user.id);

  if (error) throw error;
  dispatchNotificationsChanged({ type: 'MARK_ONE', notificationId });
}

/**
 * Marks all unread notifications for the authenticated user as read.
 */
export async function markAllNotificationsAsRead() {
  const activePersona = getActiveDemoPersona();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  const targetUserId = user?.id || (isPrototypeId(activePersona?.userId) ? activePersona.userId : null);
  if (!targetUserId && (authErr || !user)) {
    throw new Error('Authentication required.');
  }

  if (isPrototypeId(targetUserId)) {
    markAllPrototypeNotificationsRead(targetUserId);
  }
  if (isPrototypeId(targetUserId)) {
    dispatchNotificationsChanged({ type: 'MARK_ALL' });
    return;
  }

  try {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', user.id)
      .eq('is_read', false);

    if (error) throw error;
  } catch (error) {
    throw error;
  }
  dispatchNotificationsChanged({ type: 'MARK_ALL' });
}

/**
 * Fetches notification preferences for the authenticated user from
 * public.notification_preferences with clean backwards compatibility before 019.
 */
export async function fetchNotificationPreferences(userId) {
  if (!userId) return { ...DEFAULT_NOTIFICATION_PREFERENCES };

  if (isPrototypeId(userId)) return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  const result = await supabase.from('notification_preferences').select('*').eq('user_id', userId).maybeSingle();
  if (result.error) throw result.error;
  return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...result.data };

}

/**
 * Saves notification preferences via UPSERT on public.notification_preferences.
 */
export async function saveNotificationPreferences(preferences) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  const basePayload = {
    user_id: user.id,
    email_enabled: preferences.email_opt_in === true,
    push_enabled: Boolean(preferences.push_enabled),
    urgent_jobs_enabled: Boolean(preferences.urgent_jobs_enabled),
    application_updates_enabled: Boolean(preferences.application_updates_enabled),
    message_alerts_enabled: Boolean(preferences.message_alerts_enabled),
    matching_jobs_enabled: Boolean(preferences.matching_jobs_enabled),
    frequency: preferences.frequency || 'INSTANT',
    updated_at: new Date().toISOString(),
  };

  const extendedPayload = {
    ...basePayload,
    interview_updates_enabled:
      preferences.interview_updates_enabled !== undefined
        ? Boolean(preferences.interview_updates_enabled)
        : true,
    hiring_updates_enabled:
      preferences.hiring_updates_enabled !== undefined
        ? Boolean(preferences.hiring_updates_enabled)
        : true,
    trust_safety_enabled:
      preferences.trust_safety_enabled !== undefined
        ? Boolean(preferences.trust_safety_enabled)
        : true,
  };

  const extRes = await supabase
    .from('notification_preferences')
    .upsert({ ...extendedPayload, email_opt_in: preferences.email_opt_in === true }, { onConflict: 'user_id' })
    .select(EXTENDED_PREF_COLUMNS + ', email_opt_in')
    .single();

  if (!extRes.error) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...extRes.data };
  }

  if (/does not exist|column|schema cache/i.test(extRes.error.message || '')) {
    if (preferences.email_opt_in === true) throw new Error('Email opt-in requires database migration 025. Other preferences have not been saved.');
    const legacyExt = await supabase.from('notification_preferences')
      .upsert(extendedPayload, { onConflict: 'user_id' })
      .select(EXTENDED_PREF_COLUMNS).single();
    if (!legacyExt.error) return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...legacyExt.data };
    if (!/does not exist|column|schema cache/i.test(legacyExt.error.message || '')) throw legacyExt.error;
    const baseRes = await supabase
      .from('notification_preferences')
      .upsert(basePayload, { onConflict: 'user_id' })
      .select(BASE_PREF_COLUMNS)
      .single();

    if (baseRes.error) throw baseRes.error;
    return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...baseRes.data };
  }

  throw extRes.error;
}

/**
 * Checks Express backend notification delivery capabilities without fabricating delivery.
 */
export async function fetchNotificationDeliveryCapabilities() {
  try {
    const res = await authenticatedApiFetch('/api/notifications/capabilities', {
      method: 'GET',
    });
    if (res?.data) return { available: true, ...res.data };
  } catch {
    // Backend unavailable or unconfigured; report honestly
  }
  return {
    available: false,
    inAppRealtime: { configured: true, table: 'public.notifications' },
    email: { configured: false, provider: null },
    push: { configured: false, provider: null },
  };
}
