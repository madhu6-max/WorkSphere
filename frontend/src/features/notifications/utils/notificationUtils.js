export const NOTIFICATION_FREQUENCY_OPTIONS = [
  { value: 'INSTANT', label: 'Instant' },
  { value: 'DAILY', label: 'Daily Digest' },
  { value: 'WEEKLY', label: 'Weekly Digest' },
  { value: 'OFF', label: 'Off' },
];

export const DEFAULT_NOTIFICATION_PREFERENCES = {
  email_enabled: false,
  email_opt_in: false,
  push_enabled: true,
  urgent_jobs_enabled: true,
  application_updates_enabled: true,
  interview_updates_enabled: true,
  hiring_updates_enabled: true,
  message_alerts_enabled: true,
  matching_jobs_enabled: true,
  trust_safety_enabled: true,
  frequency: 'INSTANT',
};

const NOTIFICATION_TYPE_FALLBACKS = {
  MATCHING_JOB: 'Matching Job',
  URGENT_JOB: 'Urgent Job',
  JOB_PUBLISHED: 'Job Published',
  APPLICATION_SUBMITTED: 'Application Submitted',
  APPLICATION_WITHDRAWN: 'Application Withdrawn',
  APPLICATION_STATUS_UPDATED: 'Application Updated',
  INTERVIEW_SCHEDULED: 'Interview Scheduled',
  INTERVIEW_UPDATED: 'Interview Updated',
  INTERVIEW_CANCELLED: 'Interview Cancelled',
  HIRING_OFFER: 'Hiring Offer',
  EMPLOYMENT_UPDATED: 'Employment Updated',
  NEW_MESSAGE: 'New Message',
  VERIFICATION_UPDATED: 'Verification Update',
  DISPUTE_UPDATED: 'Dispute Update',
  APPEAL_UPDATED: 'Appeal Update',
  REPORT_UPDATED: 'Report Update',
  ACCOUNT_ALERT: 'Account Alert',
};

/**
 * Returns a localized display label for a notification_type enum without altering
 * the stored title/message text in public.notifications.
 */
export function getLocalizedNotificationTypeLabel(type, t) {
  const code = String(type || '').trim().toUpperCase();
  if (!code) return t ? t('notifications.typeLabels.GENERAL', 'Notification') : 'Notification';
  const fallback =
    NOTIFICATION_TYPE_FALLBACKS[code] ||
    code
      .toLowerCase()
      .split('_')
      .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
      .join(' ');
  return t ? t(`notifications.typeLabels.${code}`, fallback) : fallback;
}

/**
 * Resolves the safe in-app destination route for a notification item.
 */
export function resolveNotificationDestination(notification, isRecruiterMode = false) {
  const type = String(notification?.notification_type || '').toUpperCase();
  const jobId = notification?.related_job_id;

  if (type === 'NEW_MESSAGE') {
    return { to: '/messages', key: 'messages' };
  }

  if (type.startsWith('VERIFICATION_')) {
    return {
      to: isRecruiterMode ? '/recruiter/verification' : '/profile',
      key: 'verification',
    };
  }

  if (type.startsWith('DISPUTE_')) {
    return {
      to: '/settings#settings-disputes',
      key: 'disputes',
    };
  }

  if (type.startsWith('REPORT_')) {
    return {
      to: '/settings#settings-safety',
      key: 'reports',
    };
  }

  if (
    type.startsWith('APPEAL_') ||
    type.startsWith('MODERATION_') ||
    type === 'ACCOUNT_ALERT'
  ) {
    if (jobId && isRecruiterMode) {
      return { to: '/recruiter/jobs', key: 'recruiterJobs' };
    }
    return { to: '/settings#moderation-review', key: 'moderationReview' };
  }

  if (type === 'APPLICATION_SUBMITTED' || type === 'APPLICATION_WITHDRAWN') {
    return { to: '/recruiter/applications', key: 'recruiterApplications' };
  }

  if (
    type === 'APPLICATION_STATUS_UPDATED' ||
    type.startsWith('INTERVIEW_') ||
    type.startsWith('HIRING_') ||
    type.startsWith('EMPLOYMENT_')
  ) {
    return {
      to: isRecruiterMode ? '/recruiter/applications' : '/applications',
      key: 'applications',
    };
  }

  if (jobId) {
    return { to: `/jobs/${jobId}`, key: 'job' };
  }

  return { to: '/jobs', key: 'jobs' };
}

/**
 * Applies a Supabase Realtime postgres_changes payload cleanly to notification state,
 * preventing duplicates on INSERT and keeping UNREAD/totalCount accurate on UPDATE/DELETE.
 */
export function applyNotificationRealtimeEvent(prevState, payload, filterMode = 'ALL') {
  if (!payload || typeof payload !== 'object') return prevState;

  if (payload.eventType === 'INSERT' && payload.new?.id) {
    if (prevState.notifications.some((n) => n.id === payload.new.id)) {
      return prevState;
    }
    if (filterMode === 'UNREAD' && payload.new.is_read) {
      return prevState;
    }
    return {
      ...prevState,
      notifications: [payload.new, ...prevState.notifications],
      totalCount: prevState.totalCount + 1,
    };
  }

  if (payload.eventType === 'UPDATE' && payload.new?.id) {
    const exists = prevState.notifications.some((n) => n.id === payload.new.id);
    const updated = prevState.notifications.map((n) =>
      n.id === payload.new.id ? payload.new : n
    );
    const filtered =
      filterMode === 'UNREAD' ? updated.filter((n) => !n.is_read) : updated;
    const removedFromUnread =
      filterMode === 'UNREAD' && exists && payload.new.is_read ? 1 : 0;

    return {
      ...prevState,
      notifications: filtered,
      totalCount: Math.max(0, prevState.totalCount - removedFromUnread),
    };
  }

  if (payload.eventType === 'DELETE' && payload.old?.id) {
    const existed = prevState.notifications.some((n) => n.id === payload.old.id);
    return {
      ...prevState,
      notifications: prevState.notifications.filter((n) => n.id !== payload.old.id),
      totalCount: existed ? Math.max(0, prevState.totalCount - 1) : prevState.totalCount,
    };
  }

  return prevState;
}

/**
 * Subscribes to Realtime INSERT/UPDATE/DELETE events for userId using the supplied
 * Supabase client and returns a cleanup function that removes the channel.
 */
export function createNotificationRealtimeSubscription(
  supabaseClient,
  userId,
  { channelName, onEvent, onStatus } = {}
) {
  if (!supabaseClient || !userId) return () => {};

  const name = channelName || `worksphere-notifications-${userId}`;
  const channel = supabaseClient
    .channel(name)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        onEvent?.(payload);
      }
    )
    .subscribe((status) => {
      onStatus?.(status);
    });

  return () => {
    supabaseClient.removeChannel(channel);
  };
}
