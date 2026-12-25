import { supabase } from '../../../config/supabase';
import { clearWorldwideMapCache } from './worldwideMapService';

const DEFAULT_DEBOUNCE_MS = 650;
const DEFAULT_FALLBACK_POLL_MS = 60_000;
const DEFAULT_SAFETY_REVALIDATE_MS = 120_000;
const MIN_FOCUS_REFRESH_INTERVAL_MS = 10_000;

/**
 * Creates a debounced, reconnect-safe Supabase Realtime subscription for `public.jobs`.
 *
 * Why both Realtime AND background revalidation?
 * - Realtime delivers instant INSERT/UPDATE events for published jobs visible under RLS.
 * - Under Supabase RLS, transitions OUT of visibility (unpublish, close, fill, expire,
 *   delete, or newly blocked recruiter) may not be delivered to job seekers.
 * - Revalidation on reconnect, window focus/visibility, online recovery, and a gentle
 *   interval guarantees stale pins and counts are removed without hammering the DB.
 *
 * @returns {() => void} Cleanup function removing channel, timers, and listeners.
 */
export function createJobsRealtimeSubscription({
  supabaseClient = supabase,
  channelName,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  fallbackPollMs = DEFAULT_FALLBACK_POLL_MS,
  safetyRevalidateMs = DEFAULT_SAFETY_REVALIDATE_MS,
  onJobsChanged,
  onStatus,
} = {}) {
  if (!supabaseClient || typeof onJobsChanged !== 'function') {
    return () => {};
  }

  let disposed = false;
  let debounceTimer = null;
  let lastStatus = 'INITIAL';
  let hadDisconnect = false;
  let lastTriggerAt = 0;

  const scheduleRefresh = (reason, { force = false } = {}) => {
    if (disposed) return;
    const now = Date.now();
    if (!force && reason === 'focus' && now - lastTriggerAt < MIN_FOCUS_REFRESH_INTERVAL_MS) {
      return;
    }

    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (disposed) return;
      lastTriggerAt = Date.now();
      clearWorldwideMapCache();
      onJobsChanged({ reason });
    }, reason === 'realtime' ? debounceMs : 120);
  };

  const uniqueName =
    channelName ||
    `worksphere-jobs-sync-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  const channel = supabaseClient
    .channel(uniqueName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'jobs',
      },
      (payload) => {
        if (disposed) return;
        scheduleRefresh('realtime', { force: true });
        void payload;
      }
    )
    .subscribe((status) => {
      if (disposed) return;
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        hadDisconnect = true;
      } else if (status === 'SUBSCRIBED' && hadDisconnect) {
        hadDisconnect = false;
        scheduleRefresh('reconnect', { force: true });
      }
      lastStatus = status;
      onStatus?.(status);
    });

  const hasWindow = typeof window !== 'undefined';
  const hasDoc = typeof document !== 'undefined';

  const handleFocus = () => {
    if (!hasDoc || document.visibilityState === 'visible') {
      scheduleRefresh('focus');
    }
  };
  const handleVisibility = () => {
    if (hasDoc && document.visibilityState === 'visible') {
      scheduleRefresh('focus');
    }
  };
  const handleOnline = () => {
    scheduleRefresh('online', { force: true });
  };

  if (hasWindow) {
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);
  }
  if (hasDoc) {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  // Fallback polling when Realtime is not SUBSCRIBED (60s) + gentle safety revalidation (120s)
  const pollInterval =
    fallbackPollMs > 0
      ? setInterval(() => {
          if (disposed) return;
          if (hasDoc && document.visibilityState !== 'visible') return;
          if (lastStatus !== 'SUBSCRIBED') {
            scheduleRefresh('fallback_poll', { force: true });
          }
        }, fallbackPollMs)
      : null;

  const revalidateInterval =
    safetyRevalidateMs > 0
      ? setInterval(() => {
          if (disposed) return;
          if (hasDoc && document.visibilityState !== 'visible') return;
          if (lastStatus === 'SUBSCRIBED') {
            scheduleRefresh('safety_revalidate', { force: true });
          }
        }, safetyRevalidateMs)
      : null;

  return () => {
    disposed = true;
    if (debounceTimer) clearTimeout(debounceTimer);
    if (pollInterval) clearInterval(pollInterval);
    if (revalidateInterval) clearInterval(revalidateInterval);
    if (hasWindow) {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
    }
    if (hasDoc) {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
    if (channel && typeof supabaseClient.removeChannel === 'function') {
      supabaseClient.removeChannel(channel);
    }
  };
}
