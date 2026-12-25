import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Briefcase,
  Check,
  CheckCheck,
  Flag,
  Info,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { Modal } from '../../../shared/components/common/Modal';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { SearchBar } from '../../../shared/components/common/SearchBar';
import { ContextualHelp } from '../../help-support/components/ContextualHelp';
import { BlockUserModal } from '../../verification/components/BlockUserModal';
import { ReportUserModal } from '../../verification/components/ReportUserModal';
import { useAuth } from '../../auth/hooks/useAuth';
import { useDisclosure } from '../../../shared/hooks/useDisclosure';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  MAX_MESSAGE_LENGTH,
  fetchConversationMessages,
  fetchEligibleConversationTargets,
  fetchUserConversations,
  findOrCreateConversation,
  markConversationMessagesRead,
  mergeUniqueMessages,
  sendConversationMessage,
} from '../services/messagingService';
import {
  checkMutualBlockStatus,
  fetchBlockedUsers,
  unblockUser,
} from '../../verification/services/trustSafetyService';
import { supabase } from '../../../config/supabase';
import { cn } from '../../../shared/utils/cn';
import { formatDate, formatShortId } from '../../../shared/utils/formatters';

function formatMessageTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function readSeenMap(userId) {
  if (!userId || typeof localStorage === 'undefined') return {};
  try {
    return JSON.parse(localStorage.getItem(`ws_msg_seen_${userId}`) || '{}');
  } catch {
    return {};
  }
}

function writeSeenTimestamp(userId, conversationId, isoTime) {
  if (!userId || !conversationId || typeof localStorage === 'undefined') return;
  try {
    const current = readSeenMap(userId);
    current[conversationId] = isoTime;
    localStorage.setItem(`ws_msg_seen_${userId}`, JSON.stringify(current));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Private Two-Person Messaging (/messages) backed by public.conversations,
 * public.messages, and Supabase Realtime with polling fallback.
 */
export function MessagesPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const userId = user?.id;
  const [searchParams, setSearchParams] = useSearchParams();
  const activeConversationId = searchParams.get('conversationId') || '';

  const [conversations, setConversations] = useState([]);
  const [isLoadingConvs, setIsLoadingConvs] = useState(true);
  const [convError, setConvError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [messagesState, setMessagesState] = useState({
    loadedConvId: null,
    rows: [],
    error: '',
  });
  const [actionMsgError, setActionMsgError] = useState('');
  const [composerText, setComposerText] = useState('');
  const [isSending, setIsSending] = useState(false);

  const [realtimeStatus, setRealtimeStatus] = useState('CONNECTING');
  const [seenMap, setSeenMap] = useState(() => readSeenMap(userId));
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [blockTarget, setBlockTarget] = useState(null);
  const [reportTarget, setReportTarget] = useState(null);
  const [mutualBlockInfo, setMutualBlockInfo] = useState({ targetId: null, blockedMe: false });
  const [isUnblocking, setIsUnblocking] = useState(false);

  // New Conversation modal
  const newConvModal = useDisclosure(false);
  const [targets, setTargets] = useState([]);
  const [isLoadingTargets, setIsLoadingTargets] = useState(false);
  const [targetError, setTargetError] = useState('');
  const [creatingTargetKey, setCreatingTargetKey] = useState('');

  const messagesEndRef = useRef(null);

  const markThreadSeenLocal = useCallback(
    (convId, timestampIso = new Date().toISOString()) => {
      if (!userId || !convId) return;
      writeSeenTimestamp(userId, convId, timestampIso);
      setSeenMap((prev) => ({ ...prev, [convId]: timestampIso }));
    },
    [userId]
  );

  const loadConversations = useCallback(async () => {
    if (!userId) return;
    try {
      const list = await fetchUserConversations(userId);
      setConversations(list);
      setConvError('');
    } catch (err) {
      setConvError(err?.message || 'Unable to load conversations.');
    } finally {
      setIsLoadingConvs(false);
    }
  }, [userId]);

  const refreshBlockedUsers = useCallback(async () => {
    if (!userId) return;
    try {
      const list = await fetchBlockedUsers(userId);
      setBlockedUsers(list);
    } catch {
      // Non-fatal if user_blocks fails to reload
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;

    Promise.all([fetchUserConversations(userId), fetchBlockedUsers(userId).catch(() => [])])
      .then(([list, blocks]) => {
        if (!active) return;
        setConversations(list);
        setBlockedUsers(blocks);
        setConvError('');
      })
      .catch((err) => {
        if (!active) return;
        setConvError(err?.message || 'Unable to load conversations.');
      })
      .finally(() => {
        if (active) setIsLoadingConvs(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  // Load messages whenever activeConversationId changes
  useEffect(() => {
    if (!activeConversationId) return undefined;

    let active = true;

    const persistIncomingReadReceipt = (convId, messageRows) => {
      const hasUnreadIncoming = (messageRows || []).some(
        (m) => m.sender_id && m.sender_id !== userId && !m.read_at
      );
      if (!hasUnreadIncoming) return;
      const nowIso = new Date().toISOString();
      markConversationMessagesRead(convId)
        .then((updatedCount) => {
          if (!active || updatedCount <= 0) return;
          setMessagesState((prev) =>
            prev.loadedConvId === convId
              ? {
                  ...prev,
                  rows: prev.rows.map((m) =>
                    m.sender_id !== userId && !m.read_at
                      ? { ...m, read_at: nowIso }
                      : m
                  ),
                }
              : prev
          );
          setConversations((prev) =>
            prev.map((c) =>
              c.id === convId &&
              c.latest_message &&
              c.latest_message.sender_id !== userId &&
              !c.latest_message.read_at
                ? { ...c, latest_message: { ...c.latest_message, read_at: nowIso } }
                : c
            )
          );
        })
        .catch(() => {
          // Graceful fallback to local seen tracking if RPC is unavailable
        });
    };

    fetchConversationMessages(activeConversationId)
      .then((rows) => {
        if (!active) return;
        setMessagesState({
          loadedConvId: activeConversationId,
          rows,
          error: '',
        });
        const latestIso =
          rows[rows.length - 1]?.created_at || new Date().toISOString();
        markThreadSeenLocal(activeConversationId, latestIso);
        persistIncomingReadReceipt(activeConversationId, rows);
      })
      .catch((err) => {
        if (!active) return;
        setMessagesState({
          loadedConvId: activeConversationId,
          rows: [],
          error: err?.message || 'Unable to load conversation messages.',
        });
      });

    return () => {
      active = false;
    };
  }, [activeConversationId, markThreadSeenLocal, userId]);

  const messages = useMemo(
    () => (activeConversationId ? messagesState.rows : []),
    [activeConversationId, messagesState.rows]
  );
  const isLoadingMessages = Boolean(
    activeConversationId && messagesState.loadedConvId !== activeConversationId
  );
  const msgError = actionMsgError || (activeConversationId ? messagesState.error : '');

  // Auto-scroll to latest message when messages update
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeConversationId]);

  // Supabase Realtime subscription for incoming messages
  useEffect(() => {
    if (!userId) return undefined;

    const channel = supabase
      .channel(`worksphere-messages-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
        },
        (payload) => {
          const newMsg = payload?.new;
          if (!newMsg?.id) return;

          // Update conversation list preview & move thread to top
          setConversations((prev) => {
            const exists = prev.some((c) => c.id === newMsg.conversation_id);
            if (!exists) return prev;
            const updated = prev.map((c) =>
              c.id === newMsg.conversation_id
                ? { ...c, latest_message: newMsg }
                : c
            );
            return updated.sort((a, b) => {
              const tA = new Date(a.latest_message?.created_at || a.created_at).getTime();
              const tB = new Date(b.latest_message?.created_at || b.created_at).getTime();
              return tB - tA;
            });
          });

          if (newMsg.conversation_id === activeConversationId) {
            setMessagesState((prev) => ({
              ...prev,
              rows: mergeUniqueMessages(prev.rows, [newMsg]),
            }));
            markThreadSeenLocal(activeConversationId, newMsg.created_at);
            if (newMsg.sender_id && newMsg.sender_id !== userId && !newMsg.read_at) {
              const readIso = new Date().toISOString();
              markConversationMessagesRead(activeConversationId)
                .then((cnt) => {
                  if (cnt <= 0) return;
                  setConversations((prev) =>
                    prev.map((c) =>
                      c.id === activeConversationId &&
                      c.latest_message?.id === newMsg.id
                        ? { ...c, latest_message: { ...c.latest_message, read_at: readIso } }
                        : c
                    )
                  );
                })
                .catch(() => {
                  // Fallback to local tracking
                });
            }
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
        },
        (payload) => {
          const updatedMsg = payload?.new;
          if (!updatedMsg?.id) return;

          setConversations((prev) =>
            prev.map((c) =>
              c.id === updatedMsg.conversation_id &&
              c.latest_message?.id === updatedMsg.id
                ? { ...c, latest_message: { ...c.latest_message, ...updatedMsg } }
                : c
            )
          );

          if (updatedMsg.conversation_id === activeConversationId) {
            setMessagesState((prev) => ({
              ...prev,
              rows: prev.rows.map((m) =>
                m.id === updatedMsg.id ? { ...m, ...updatedMsg } : m
              ),
            }));
          }
        }
      )
      .subscribe((status) => {
        setRealtimeStatus(status);
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, activeConversationId, markThreadSeenLocal]);

  // Reliable polling fallback when Realtime is not SUBSCRIBED
  useEffect(() => {
    if (!userId || realtimeStatus === 'SUBSCRIBED') return undefined;

    const timer = setInterval(() => {
      loadConversations();
      if (activeConversationId) {
        fetchConversationMessages(activeConversationId)
          .then((rows) => {
            setMessagesState((prev) => ({
              ...prev,
              rows: mergeUniqueMessages(prev.rows, rows),
            }));
          })
          .catch(() => {
            // Silent fallback refresh
          });
      }
    }, 10000);

    return () => clearInterval(timer);
  }, [userId, activeConversationId, realtimeStatus, loadConversations]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId]
  );

  const blockedIdSet = useMemo(
    () => new Set(blockedUsers.map((entry) => entry.blocked_user_id)),
    [blockedUsers]
  );

  const activeOtherId = activeConversation
    ? activeConversation.worker_id === userId
      ? activeConversation.recruiter_id
      : activeConversation.worker_id
    : null;
  const activeOtherLabel = activeConversation
    ? `${activeConversation.worker_id === userId ? 'Recruiter' : 'Applicant'} #${formatShortId(activeOtherId, 'User')}`
    : '';
  const isActiveOtherBlocked = Boolean(activeOtherId && blockedIdSet.has(activeOtherId));
  const isBlockedByOther = Boolean(
    activeOtherId &&
      mutualBlockInfo.targetId === activeOtherId &&
      mutualBlockInfo.blockedMe
  );

  useEffect(() => {
    if (!userId || !activeOtherId) return undefined;
    let active = true;
    checkMutualBlockStatus(userId, activeOtherId)
      .then((status) => {
        if (!active) return;
        setMutualBlockInfo({
          targetId: activeOtherId,
          blockedMe: Boolean(status?.blockedMe),
        });
      })
      .catch(() => {
        // Non-blocking fallback
      });
    return () => {
      active = false;
    };
  }, [userId, activeOtherId]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((conv) => {
      const jobTitle = (conv.jobs?.title || '').toLowerCase();
      const jobLoc = [conv.jobs?.city, conv.jobs?.country_code]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      const otherId =
        conv.worker_id === userId ? conv.recruiter_id : conv.worker_id;
      const preview = (conv.latest_message?.message_content || '').toLowerCase();
      return (
        jobTitle.includes(q) ||
        jobLoc.includes(q) ||
        (otherId || '').toLowerCase().includes(q) ||
        preview.includes(q)
      );
    });
  }, [conversations, searchQuery, userId]);

  const isConversationUnread = useCallback(
    (conv) => {
      if (!conv?.latest_message) return false;
      if (conv.latest_message.sender_id === userId) return false;
      if (conv.latest_message.read_at) return false;
      if (conv.id === activeConversationId) return false;
      const seenIso = seenMap[conv.id];
      if (!seenIso) return true;
      return new Date(conv.latest_message.created_at) > new Date(seenIso);
    },
    [userId, activeConversationId, seenMap]
  );

  const handleSelectConversation = (convId) => {
    setActionMsgError('');
    setSearchParams({ conversationId: convId });
    markThreadSeenLocal(convId);
  };

  const handleBackToList = () => {
    setActionMsgError('');
    setSearchParams({});
  };

  const handleUnblockActiveUser = async (targetUserId) => {
    if (!targetUserId || isUnblocking) return;
    setIsUnblocking(true);
    setActionMsgError('');
    try {
      await unblockUser(targetUserId);
      await refreshBlockedUsers();
    } catch (err) {
      setActionMsgError(err?.message || 'Unable to unblock user.');
    } finally {
      setIsUnblocking(false);
    }
  };

  const handleSendMessage = async (event) => {
    event.preventDefault();
    if (!activeConversationId || isSending || isActiveOtherBlocked) return;
    const trimmed = composerText.trim();
    if (!trimmed) return;

    setActionMsgError('');
    setIsSending(true);
    try {
      const sent = await sendConversationMessage(activeConversationId, trimmed);
      setComposerText('');
      setMessagesState((prev) => ({
        ...prev,
        rows: mergeUniqueMessages(prev.rows, [sent]),
      }));
      markThreadSeenLocal(activeConversationId, sent.created_at);
      setConversations((prev) =>
        prev
          .map((c) =>
            c.id === activeConversationId ? { ...c, latest_message: sent } : c
          )
          .sort((a, b) => {
            const tA = new Date(a.latest_message?.created_at || a.created_at).getTime();
            const tB = new Date(b.latest_message?.created_at || b.created_at).getTime();
            return tB - tA;
          })
      );
    } catch (err) {
      setActionMsgError(err?.message || 'Unable to send message.');
    } finally {
      setIsSending(false);
    }
  };

  const handleOpenNewConversationModal = async () => {
    newConvModal.open();
    setTargetError('');
    setIsLoadingTargets(true);
    try {
      const list = await fetchEligibleConversationTargets(userId);
      setTargets(list);
    } catch (err) {
      setTargetError(err?.message || 'Unable to load eligible contacts.');
    } finally {
      setIsLoadingTargets(false);
    }
  };

  const handleStartTargetConversation = async (target) => {
    setTargetError('');
    setCreatingTargetKey(target.key);
    try {
      const conv = await findOrCreateConversation({
        jobId: target.jobId,
        workerId: target.workerId,
        recruiterId: target.recruiterId,
      });
      await loadConversations();
      newConvModal.close();
      setSearchParams({ conversationId: conv.id });
    } catch (err) {
      setTargetError(err?.message || 'Unable to start conversation.');
    } finally {
      setCreatingTargetKey('');
    }
  };

  const handleManualRefresh = async () => {
    await loadConversations();
    if (activeConversationId) {
      try {
        const rows = await fetchConversationMessages(activeConversationId);
        setMessagesState((prev) => ({
          ...prev,
          rows: mergeUniqueMessages(prev.rows, rows),
        }));
      } catch (err) {
        setActionMsgError(err?.message || 'Unable to refresh messages.');
      }
    }
  };

  if (isLoadingConvs) {
    return <LoadingState fullHeight label={t('messages.loading', 'Loading conversations...')} />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('messages.pageTitle', 'Messages')}
        description={t(
          'messages.pageSubtitle',
          'Direct job-scoped conversations between workers and recruiters.'
        )}
        badge={
          <Badge variant={realtimeStatus === 'SUBSCRIBED' ? 'success' : 'neutral'}>
            {realtimeStatus === 'SUBSCRIBED' ? 'Realtime Connected' : 'Sync Polling Active'}
          </Badge>
        }
        actions={
          <>
            <ContextualHelp
              title={t('contextual.messagesTitle', 'Messaging safety & blocking')}
              summary={t(
                'contextual.messagesSummary',
                'Conversations are scoped to eligible jobs and enforce user blocks cleanly without erasing prior history.'
              )}
              helpCategory="messaging-notifications"
              label={t('contextual.messagesHelpLabel', 'Messaging safety guide')}
            />
            <Button
              variant="outline"
              size="sm"
              leftIcon={RefreshCw}
              onClick={handleManualRefresh}
            >
              {t('buttons.refresh', 'Refresh')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={Plus}
              onClick={handleOpenNewConversationModal}
            >
              {t('messages.newConversation', 'New Conversation')}
            </Button>
          </>
        }
      />

      {convError ? (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{convError}</p>
        </div>
      ) : null}

      {/* Two-Pane Messaging Container */}
      <div className="grid min-h-[540px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs lg:grid-cols-12">
        {/* Conversation List Sidebar */}
        <aside
          className={cn(
            'flex flex-col border-slate-200 lg:col-span-4 lg:border-r',
            activeConversationId ? 'hidden lg:flex' : 'flex'
          )}
        >
          <div className="border-b border-slate-200 p-3">
            <SearchBar
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onClear={() => setSearchQuery('')}
              placeholder={t('messages.searchConversations', 'Search conversations...')}
              ariaLabel={t('messages.searchConversations', 'Search conversations')}
              inputClassName="py-2"
            />
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {filteredConversations.length === 0 ? (
              <div className="p-6 text-center">
                <MessageSquare className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-slate-700">
                  {t('messages.emptyTitle', 'No conversations yet')}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {t(
                    'messages.emptyDesc',
                    'Start a conversation from a published job listing or a candidate application.'
                  )}
                </p>
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = conv.id === activeConversationId;
                const isWorkerSide = conv.worker_id === userId;
                const otherId = isWorkerSide ? conv.recruiter_id : conv.worker_id;
                const unread = isConversationUnread(conv);

                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => handleSelectConversation(conv.id)}
                    className={cn(
                      'w-full px-4 py-3 text-left transition-colors cursor-pointer',
                      isSelected ? 'bg-[#EEF5FC]' : 'hover:bg-slate-50'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {unread ? (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full bg-[#0A66C2]"
                              aria-label={t('messagesUi.unreadAria', 'Unread messages')}
                            />
                          ) : null}
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="truncate text-sm font-semibold text-[#0F2942]">
                              {isWorkerSide ? 'Recruiter' : 'Applicant'} #{formatShortId(otherId, 'User')}
                            </p>
                            {blockedIdSet.has(otherId) ? (
                              <Badge variant="danger" className="shrink-0">
                                Blocked
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                        <p className="mt-0.5 truncate text-xs font-medium text-slate-700">
                          {conv.jobs?.title || 'Job Conversation'}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] text-slate-400">
                        {formatDate(conv.latest_message?.created_at || conv.created_at)}
                      </span>
                    </div>

                    <p
                      className={cn(
                        'mt-1.5 truncate text-xs',
                        unread ? 'font-semibold text-slate-900' : 'text-slate-500'
                      )}
                    >
                      {conv.latest_message
                        ? `${
                            conv.latest_message.sender_id === userId ? 'You: ' : ''
                          }${conv.latest_message.message_content}`
                        : 'Conversation started — send a message'}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Active Chat Thread */}
        <section
          className={cn(
            'flex flex-col lg:col-span-8',
            activeConversationId ? 'flex' : 'hidden lg:flex'
          )}
        >
          {!activeConversation ? (
            <div className="flex flex-1 items-center justify-center p-8">
              <EmptyState
                icon={MessageSquare}
                title={t('messages.emptyTitle', 'Select a conversation')}
                description={t(
                  'messages.selectPrompt',
                  'Select a conversation on the left to view message history.'
                )}
              />
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={handleBackToList}
                    aria-label={t('messagesUi.backToConvsAria', 'Back to conversations')}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0F2942] text-white">
                    <User className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#0F2942]">
                      {activeConversation.worker_id === userId
                        ? `Recruiter #${formatShortId(activeConversation.recruiter_id, 'User')}`
                        : `Applicant #${formatShortId(activeConversation.worker_id, 'User')}`}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {activeConversation.jobs?.title || 'Job'}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {activeOtherId ? (
                    <>
                      {isActiveOtherBlocked ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          leftIcon={ShieldCheck}
                          disabled={isUnblocking}
                          onClick={() => handleUnblockActiveUser(activeOtherId)}
                        >
                          {isUnblocking ? 'Unblocking...' : 'Unblock'}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          leftIcon={ShieldAlert}
                          className="text-red-700 hover:bg-red-50 hover:text-red-800"
                          onClick={() =>
                            setBlockTarget({
                              id: activeOtherId,
                              label: activeOtherLabel,
                            })
                          }
                        >
                          Block User
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        leftIcon={Flag}
                        onClick={() =>
                          setReportTarget({
                            id: activeOtherId,
                            label: activeOtherLabel,
                          })
                        }
                      >
                        {t('trust.reportUserBtn', 'Report')}
                      </Button>
                    </>
                  ) : null}
                  {activeConversation.job_id ? (
                    <Link
                      to={`/jobs/${activeConversation.job_id}`}
                      className="shrink-0 text-xs font-semibold text-[#0A66C2] hover:underline"
                    >
                      {t('buttons.viewJob', 'View Job')} →
                    </Link>
                  ) : null}
                </div>
              </div>

              {/* Privacy / RLS Notice */}
              <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-[11px] text-slate-500">
                <Info className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span>
                  Participant names in <code>profiles</code> are protected by RLS; threads
                  display verified job titles and participant IDs.
                </span>
              </div>

              {/* Message History */}
              <div className="flex-1 space-y-3 overflow-y-auto bg-[#F8FAFC] p-4 max-h-[400px]">
                {isLoadingMessages ? (
                  <LoadingState label={t('messages.loading', 'Loading messages...')} />
                ) : messages.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-500">
                    No messages in this conversation yet. Send the first message below.
                  </p>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.sender_id === userId;
                    return (
                      <div
                        key={msg.id}
                        className={cn(
                          'flex flex-col',
                          isMine ? 'items-end' : 'items-start'
                        )}
                      >
                        <div
                          className={cn(
                            'max-w-[80%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed shadow-xs',
                            isMine
                              ? 'bg-[#0F2942] text-white'
                              : 'border border-slate-200 bg-white text-slate-800'
                          )}
                        >
                          <p className="whitespace-pre-wrap break-words">
                            {msg.message_content}
                          </p>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                          <span>{formatMessageTime(msg.created_at)}</span>
                          {isMine ? (
                            msg.read_at ? (
                              <span className="inline-flex items-center gap-0.5 text-[#0A66C2]">
                                <CheckCheck className="h-3 w-3" aria-hidden="true" />
                                Read
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5">
                                <Check className="h-3 w-3" aria-hidden="true" />
                                Sent
                              </span>
                            )
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Error Bar */}
              {msgError ? (
                <div role="alert" className="flex items-center gap-2 border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
                  <span>{msgError}</span>
                </div>
              ) : null}

              {/* Message Composer or Blocked Notice */}
              {isActiveOtherBlocked || isBlockedByOther ? (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-red-200 bg-red-50/70 px-4 py-3 text-xs text-red-900">
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                    <p>
                      {isActiveOtherBlocked
                        ? t(
                            'trust.msgBlockedByYouNotice',
                            'You have blocked this account. Existing message history is preserved, and sending new messages is disabled while this block is active.'
                          )
                        : t(
                            'trust.msgBlockedByOtherNotice',
                            'Messaging is restricted because a user block exists on this conversation. Existing message history remains preserved.'
                          )}
                    </p>
                  </div>
                  {isActiveOtherBlocked ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isUnblocking}
                      onClick={() => handleUnblockActiveUser(activeOtherId)}
                    >
                      {isUnblocking ? 'Unblocking...' : 'Unblock User'}
                    </Button>
                  ) : null}
                </div>
              ) : (
                <form
                  onSubmit={handleSendMessage}
                  className="flex items-end gap-2 border-t border-slate-200 bg-white p-3"
                >
                  <textarea
                    rows={2}
                    maxLength={MAX_MESSAGE_LENGTH}
                    value={composerText}
                    onChange={(e) => setComposerText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendMessage(e);
                      }
                    }}
                    placeholder={t(
                      'messages.sendPlaceholder',
                      'Write a message... (Press Enter to send, Shift+Enter for new line)'
                    )}
                    aria-label={t('messagesUi.messageContentAria', 'Message content')}
                    className="flex-1 resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    leftIcon={Send}
                    disabled={isSending || !composerText.trim()}
                  >
                    {isSending ? t('buttons.saving', 'Sending...') : t('buttons.send', 'Send')}
                  </Button>
                </form>
              )}
            </>
          )}
        </section>
      </div>

      {/* New Conversation Modal */}
      <Modal
        isOpen={newConvModal.isOpen}
        onClose={newConvModal.close}
        title={t('messagesUi.startConvTitle', 'Start a Conversation')}
        description={t('messagesUi.startConvDesc', 'Choose an active application context to message a recruiter or applicant.')}
        maxWidth="max-w-lg"
      >
        {targetError ? (
          <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <p>{targetError}</p>
          </div>
        ) : null}

        {isLoadingTargets ? (
          <LoadingState label={t('messagesUi.findingEligible', 'Finding eligible applications...')} />
        ) : targets.length === 0 ? (
          <EmptyState
            icon={Briefcase}
            title={t('messagesUi.noEligibleTitle', 'No eligible conversation contexts')}
            description={t('messagesUi.noEligibleDesc', 'Apply to a published job (or open a published job listing directly) to start a conversation with a recruiter, or wait for applicants on your jobs.')}
            action={
              <Link to="/jobs" onClick={newConvModal.close}>
                <Button variant="primary" size="sm">
                  Browse Published Jobs
                </Button>
              </Link>
            }
          />
        ) : (
          <ul className="max-h-72 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200">
            {targets.map((target) => {
              const isTargetBlocked = blockedIdSet.has(target.otherParticipantId);
              return (
                <li
                  key={target.key}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-semibold text-slate-900">
                        {target.jobTitle}
                      </p>
                      {isTargetBlocked ? (
                        <Badge variant="danger">{t('residualUi.blockedBadge', 'Blocked')}</Badge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-slate-500">
                      {target.roleLabel} · #{formatShortId(target.otherParticipantId, 'User')}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isTargetBlocked || creatingTargetKey === target.key}
                    onClick={() => handleStartTargetConversation(target)}
                  >
                    {isTargetBlocked
                      ? 'Blocked'
                      : creatingTargetKey === target.key
                      ? 'Opening...'
                      : 'Message'}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Modal>

      <BlockUserModal
        isOpen={Boolean(blockTarget)}
        onClose={() => setBlockTarget(null)}
        targetUserId={blockTarget?.id}
        targetLabel={blockTarget?.label || 'this user'}
        onBlocked={async () => {
          await refreshBlockedUsers();
        }}
      />

      <ReportUserModal
        isOpen={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        targetUserId={reportTarget?.id}
        targetLabel={reportTarget?.label || 'this user'}
      />
    </div>
  );
}
