import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  ExternalLink,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { useWorkspaceRole } from '../../../shared/hooks/useWorkspaceRole';
import {
  applyNotificationRealtimeEvent,
  fetchNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  resolveNotificationDestination,
  subscribeUserNotifications,
} from '../services/notificationService';
import { cn } from '../../../shared/utils/cn';
import { formatDate } from '../../../shared/utils/formatters';
import { getLocalizedNotificationTypeLabel } from '../utils/notificationUtils';

const PAGE_SIZE = 15;

/**
 * Notifications (/notifications) connected to public.notifications with
 * filter tabs, incremental loading, mark-as-read, mark-all-as-read, and Realtime sync.
 */
export function NotificationsPage() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const { isRecruiterMode } = useWorkspaceRole();
  const userId = user?.id;

  const [filterMode, setFilterMode] = useState('ALL');
  const [notifState, setNotifState] = useState({
    loadedMode: null,
    notifications: [],
    totalCount: 0,
    error: '',
  });
  const [realtimeStatus, setRealtimeStatus] = useState('INITIAL');
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;

    fetchNotifications({
      userId,
      unreadOnly: filterMode === 'UNREAD',
      offset: 0,
      limit: PAGE_SIZE,
    })
      .then((result) => {
        if (!active) return;
        setNotifState({
          loadedMode: filterMode,
          notifications: result.notifications,
          totalCount: result.totalCount,
          error: '',
        });
      })
      .catch((err) => {
        if (!active) return;
        setNotifState({
          loadedMode: filterMode,
          notifications: [],
          totalCount: 0,
          error: err?.message || 'Unable to load notifications.',
        });
      });

    return () => {
      active = false;
    };
  }, [userId, filterMode]);

  const isLoading = Boolean(userId && notifState.loadedMode !== filterMode);
  const notifications = notifState.notifications;
  const totalCount = notifState.totalCount;
  const error = actionError || notifState.error;

  // Realtime sync for new, updated, and deleted notifications
  useEffect(() => {
    if (!userId) return undefined;

    return subscribeUserNotifications(userId, {
      channelName: `worksphere-notifications-${userId}`,
      onStatus: (status) => setRealtimeStatus(status),
      onEvent: (payload) => {
        setNotifState((prev) =>
          applyNotificationRealtimeEvent(prev, payload, filterMode)
        );
      },
    });
  }, [userId, filterMode]);

  // Reliable polling fallback when Realtime channel is disconnected or reconnecting
  useEffect(() => {
    if (!userId || realtimeStatus === 'SUBSCRIBED') return undefined;

    const intervalId = setInterval(() => {
      fetchNotifications({
        userId,
        unreadOnly: filterMode === 'UNREAD',
        offset: 0,
        limit: PAGE_SIZE,
      })
        .then((result) => {
          setNotifState((prev) => ({
            ...prev,
            loadedMode: filterMode,
            notifications: result.notifications,
            totalCount: result.totalCount,
          }));
        })
        .catch(() => {
          // Non-fatal polling retry
        });
    }, 20000);

    return () => clearInterval(intervalId);
  }, [userId, filterMode, realtimeStatus]);

  const handleLoadMore = async () => {
    if (!userId || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const result = await fetchNotifications({
        userId,
        unreadOnly: filterMode === 'UNREAD',
        offset: notifications.length,
        limit: PAGE_SIZE,
      });
      setNotifState((prev) => {
        const existingIds = new Set(prev.notifications.map((n) => n.id));
        const additions = result.notifications.filter((n) => !existingIds.has(n.id));
        return {
          ...prev,
          notifications: [...prev.notifications, ...additions],
          totalCount: result.totalCount,
        };
      });
    } catch (err) {
      setActionError(err?.message || 'Unable to load more notifications.');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleMarkRead = async (notificationId) => {
    setActionError('');
    setBusyId(notificationId);
    try {
      await markNotificationAsRead(notificationId);
      setNotifState((prev) => {
        const updated = prev.notifications.map((n) =>
          n.id === notificationId ? { ...n, is_read: true } : n
        );
        return {
          ...prev,
          notifications:
            filterMode === 'UNREAD' ? updated.filter((n) => !n.is_read) : updated,
          totalCount:
            filterMode === 'UNREAD'
              ? Math.max(0, prev.totalCount - 1)
              : prev.totalCount,
        };
      });
    } catch (err) {
      setActionError(err?.message || 'Unable to mark notification as read.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    setActionError('');
    setIsMarkingAll(true);
    try {
      await markAllNotificationsAsRead();
      setNotifState((prev) =>
        filterMode === 'UNREAD'
          ? { ...prev, notifications: [], totalCount: 0 }
          : {
              ...prev,
              notifications: prev.notifications.map((n) => ({ ...n, is_read: true })),
            }
      );
    } catch (err) {
      setActionError(err?.message || 'Unable to mark all notifications as read.');
    } finally {
      setIsMarkingAll(false);
    }
  };

  const unreadVisibleCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('notifications.pageTitle', 'Notifications')}
        description={t(
          'notifications.pageSubtitle',
          'View updates related to your jobs, applications, and account.'
        )}
        actions={
          <Button
            variant="outline"
            size="sm"
            leftIcon={CheckCheck}
            disabled={isMarkingAll || unreadVisibleCount === 0}
            onClick={handleMarkAllRead}
          >
            {isMarkingAll
              ? 'Marking...'
              : t('notifications.markAllRead', 'Mark All as Read')}
          </Button>
        }
      />

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 border-b border-[var(--ws-border)] pb-3" role="tablist" aria-label={t('attrUi.filterNotificationsAria', 'Filter notifications')}>
        {[
          { key: 'ALL', label: t('notifications.allTab', 'All Notifications') },
          { key: 'UNREAD', label: t('notifications.unreadTab', 'Unread Only') },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={filterMode === tab.key}
            onClick={() => setFilterMode(tab.key)}
            className={cn(
              'rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
              filterMode === tab.key
                ? 'bg-[var(--ws-accent)] text-white'
                : 'border border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error ? (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {isLoading ? (
        <LoadingState fullHeight label={t('notifications.loading', 'Loading notifications...')} />
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={t('notifications.emptyTitle', 'No notifications yet')}
          description={t(
            'notifications.emptyDesc',
            'Updates on applications, interviews, hiring offers, and messages will appear here.'
          )}
        />
      ) : (
        <div className="space-y-3">
          {notifications.map((item) => (
            <Card
              key={item.id}
              padding="md"
              className={cn(
                'transition-colors',
                !item.is_read ? 'border-[#0A66C2]/40 bg-[#EEF5FC]/30' : ''
              )}
            >
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {!item.is_read ? (
                      <Badge variant="primary">
                        {t('notifications.unreadBadge', 'Unread')}
                      </Badge>
                    ) : (
                      <Badge variant="neutral">
                        {t('notifications.readBadge', 'Read')}
                      </Badge>
                    )}
                    <Badge variant="neutral">
                      {getLocalizedNotificationTypeLabel(item.notification_type, t)}
                    </Badge>
                    <span className="text-xs text-slate-500">
                      {formatDate(item.created_at, language)}{' '}
                      {new Date(item.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  <h2 className="mt-2 text-sm font-semibold text-[#0F2942]">
                    {item.title}
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">
                    {item.message}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {(() => {
                    const dest = resolveNotificationDestination(item, isRecruiterMode);
                    return (
                      <>
                        {dest.to !== `/jobs/${item.related_job_id}` ? (
                          <Link to={dest.to}>
                            <Button variant="outline" size="sm" rightIcon={ExternalLink}>
                              {t('notifications.openDestination', 'Open Details')}
                            </Button>
                          </Link>
                        ) : null}
                        {item.related_job_id ? (
                          <Link to={`/jobs/${item.related_job_id}`}>
                            <Button variant="outline" size="sm" rightIcon={ExternalLink}>
                              {t('buttons.viewJob', 'View Job')}
                            </Button>
                          </Link>
                        ) : null}
                      </>
                    );
                  })()}

                  {!item.is_read ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={Check}
                      disabled={busyId === item.id}
                      onClick={() => handleMarkRead(item.id)}
                    >
                      {busyId === item.id ? t('buttons.saving', 'Saving...') : t('buttons.save', 'Mark Read')}
                    </Button>
                  ) : null}
                </div>
              </div>
            </Card>
          ))}

          {notifications.length < totalCount ? (
            <div className="flex justify-center pt-2">
              <Button
                variant="outline"
                size="sm"
                disabled={isLoadingMore}
                onClick={handleLoadMore}
              >
                {isLoadingMore
                  ? 'Loading more...'
                  : `Load More (${totalCount - notifications.length} remaining)`}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
