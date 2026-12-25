import {
  findOrCreatePrototypeConversation,
  getActiveDemoPersona,
  getPrototypeConversations,
  getPrototypeEligibleConversationTargets,
  getPrototypeJobs,
  getPrototypeMessages,
  isPrototypeId,
  markPrototypeConversationMessagesRead,
  sendPrototypeMessage,
} from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';
import { checkMutualBlockStatus } from '../../verification/services/trustSafetyService';

export const MAX_MESSAGE_LENGTH = 10000;

/**
 * Deduplicates message arrays by `id` and sorts chronologically by `created_at`.
 */
export function mergeUniqueMessages(existing = [], incoming = []) {
  const map = new Map();
  existing.forEach((msg) => {
    if (msg?.id) map.set(msg.id, msg);
  });
  incoming.forEach((msg) => {
    if (msg?.id) map.set(msg.id, msg);
  });
  return Array.from(map.values()).sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
}

/**
 * Fetches all conversations where the authenticated user is worker or recruiter,
 * enriched with job info and the latest message preview per conversation.
 */
export async function fetchUserConversations(userId) {
  if (!userId) return [];

  const protoConvs = isPrototypeId(userId) ? getPrototypeConversations(userId) : [];
  if (isPrototypeId(userId)) {
    return protoConvs;
  }
  let dbRows = [];

  try {
    const { data: conversations, error: convErr } = await supabase
      .from('conversations')
      .select(
        `
        id,
        job_id,
        worker_id,
        recruiter_id,
        created_at,
        jobs (
          id,
          title,
          status,
          city,
          country_code
        )
      `
      )
      .or(`worker_id.eq.${userId},recruiter_id.eq.${userId}`)
      .order('created_at', { ascending: false });

    if (convErr) throw convErr;
    const rows = conversations ?? [];
    if (rows.length > 0) {
      const convIds = rows.map((c) => c.id);
      const { data: recentMessages, error: msgErr } = await supabase
        .from('messages')
        .select('id, conversation_id, sender_id, message_content, read_at, created_at')
        .in('conversation_id', convIds)
        .order('created_at', { ascending: false })
        .limit(Math.max(50, convIds.length * 10));

      if (msgErr) throw msgErr;

      const latestByConv = new Map();
      (recentMessages ?? []).forEach((msg) => {
        if (!latestByConv.has(msg.conversation_id)) {
          latestByConv.set(msg.conversation_id, msg);
        }
      });

      dbRows = rows.map((conv) => ({
        ...conv,
        latest_message: latestByConv.get(conv.id) || null,
      }));
    }
  } catch (error) {
    throw error;
  }

  return [...dbRows, ...protoConvs].sort((a, b) => {
    const timeA = new Date(a.latest_message?.created_at || a.created_at).getTime();
    const timeB = new Date(b.latest_message?.created_at || b.created_at).getTime();
    return timeB - timeA;
  });
}

/**
 * Fetches chronological message history for a specific conversation.
 */
export async function fetchConversationMessages(conversationId) {
  if (!conversationId) return [];
  if (String(conversationId).startsWith('proto-')) {
    return getPrototypeMessages(conversationId);
  }

  const { data, error } = await supabase
    .from('messages')
    .select('id, conversation_id, sender_id, message_content, read_at, created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return data ?? [];
}

/**
 * Sends a text message in an existing conversation using the authenticated user ID.
 */
export async function sendConversationMessage(conversationId, rawContent) {
  const trimmed = (rawContent || '').trim();
  if (!trimmed) {
    throw new Error('Message cannot be empty.');
  }
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`);
  }

  const activePersona = getActiveDemoPersona();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  const effectiveSenderId = user?.id || (isPrototypeId(activePersona?.userId) ? activePersona.userId : null);
  if (!effectiveSenderId && (authErr || !user)) {
    throw new Error('Authentication required to send messages.');
  }

  if (Boolean(isPrototypeId(conversationId)) !== Boolean(isPrototypeId(effectiveSenderId))) throw new Error('Demo and real conversations cannot be mixed.');
  if (String(conversationId).startsWith('proto-')) {
    return sendPrototypeMessage(conversationId, effectiveSenderId, trimmed);
  }

  const { data: convRow, error: convErr } = await supabase
    .from('conversations')
    .select('worker_id, recruiter_id')
    .eq('id', conversationId)
    .maybeSingle();
  if (convErr) throw convErr;

  if (convRow) {
    const otherUserId =
      convRow.worker_id === user.id ? convRow.recruiter_id : convRow.worker_id;
    const blockStatus = await checkMutualBlockStatus(user.id, otherUserId);
    if (blockStatus.isBlocked) {
      throw new Error(
        blockStatus.blockedByMe
          ? 'You have blocked this user. Unblock them in Settings before sending messages.'
          : 'Messaging is unavailable because a block restriction exists between these accounts.'
      );
    }
  }

  const { data, error } = await supabase
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: user.id,
      message_content: trimmed,
    })
    .select('id, conversation_id, sender_id, message_content, read_at, created_at')
    .single();

  if (error) throw error;
  return data;
}

/**
 * Reuses an existing conversation for (jobId, workerId, recruiterId) or creates
 * a new one when authorized by public.conversations RLS.
 */
export async function findOrCreateConversation({ jobId, workerId, recruiterId }) {
  const activePersona = getActiveDemoPersona();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  const effectiveUserId = user?.id || (isPrototypeId(activePersona?.userId) ? activePersona.userId : null);
  if (!effectiveUserId && (authErr || !user)) {
    throw new Error('Authentication required to start a conversation.');
  }

  if (![workerId, recruiterId].includes(effectiveUserId)) throw new Error('You must be a conversation participant.');
  if ([jobId, workerId, recruiterId].some(id => Boolean(isPrototypeId(id)) !== Boolean(isPrototypeId(effectiveUserId)))) throw new Error('Demo and real conversations cannot be mixed.');
  if (!jobId || !workerId || !recruiterId) {
    throw new Error('Job, worker, and recruiter context are required.');
  }
  if (
    String(jobId).startsWith('proto-') ||
    isPrototypeId(workerId) ||
    isPrototypeId(recruiterId)
  ) {
    const protoJob = getPrototypeJobs().find((j) => j.id === jobId);
    return findOrCreatePrototypeConversation({
      workerId,
      recruiterId,
      jobId,
      jobTitle: protoJob?.title || 'Prototype Opportunity',
      recruiterName: protoJob?.recruiter_name || 'Recruiter',
    });
  }
  if (workerId === recruiterId) {
    throw new Error('You cannot start a conversation with yourself.');
  }
  if (user.id !== workerId && user.id !== recruiterId) {
    throw new Error('You can only start conversations you participate in.');
  }

  const otherUserId = user.id === workerId ? recruiterId : workerId;
  const blockStatus = await checkMutualBlockStatus(user.id, otherUserId);
  if (blockStatus.isBlocked) {
    throw new Error(
      blockStatus.blockedByMe
        ? 'You have blocked this user. Unblock them in Settings to start a conversation.'
        : 'Cannot start conversation because a user block is active between these accounts.'
    );
  }

  const { data: existing, error: findErr } = await supabase
    .from('conversations')
    .select('id, job_id, worker_id, recruiter_id, created_at')
    .eq('job_id', jobId)
    .eq('worker_id', workerId)
    .eq('recruiter_id', recruiterId)
    .maybeSingle();

  if (findErr) throw findErr;
  if (existing) return existing;

  const { data: created, error: insertErr } = await supabase
    .from('conversations')
    .insert({
      job_id: jobId,
      worker_id: workerId,
      recruiter_id: recruiterId,
    })
    .select('id, job_id, worker_id, recruiter_id, created_at')
    .single();

  if (insertErr) {
    // Handle concurrent creation hitting UNIQUE(job_id, worker_id, recruiter_id)
    if (insertErr.code === '23505') {
      const { data: retryExisting, error: retryErr } = await supabase
        .from('conversations')
        .select('id, job_id, worker_id, recruiter_id, created_at')
        .eq('job_id', jobId)
        .eq('worker_id', workerId)
        .eq('recruiter_id', recruiterId)
        .maybeSingle();
      if (retryErr) throw retryErr;
      if (retryExisting) return retryExisting;
    }
    throw insertErr;
  }

  return created;
}

/**
 * Fetches eligible application/job contexts where the authenticated user can
 * start or resume a conversation (both as worker and as recruiter).
 */
export async function fetchEligibleConversationTargets(userId) {
  if (!userId) return [];
  const protoTargets = getPrototypeEligibleConversationTargets(userId);
  if (isPrototypeId(userId)) {
    return protoTargets;
  }

  const [workerAppsRes, recruiterJobsRes] = await Promise.all([
    supabase
      .from('applications')
      .select(
        `
        id,
        job_id,
        worker_id,
        status,
        jobs ( id, title, recruiter_id, status )
      `
      )
      .eq('worker_id', userId)
      .order('applied_at', { ascending: false })
      .limit(30),
    supabase
      .from('jobs')
      .select('id, title, recruiter_id')
      .eq('recruiter_id', userId),
  ]);

  if (workerAppsRes.error) throw workerAppsRes.error;
  if (recruiterJobsRes.error) throw recruiterJobsRes.error;

  const targets = [];

  (workerAppsRes.data ?? []).forEach((app) => {
    if (app.jobs?.recruiter_id && app.jobs.recruiter_id !== userId) {
      targets.push({
        key: `w-${app.job_id}-${app.jobs.recruiter_id}`,
        jobId: app.job_id,
        jobTitle: app.jobs.title,
        workerId: userId,
        recruiterId: app.jobs.recruiter_id,
        roleLabel: 'Message Recruiter (Your Application)',
        otherParticipantId: app.jobs.recruiter_id,
      });
    }
  });

  const recruiterJobIds = (recruiterJobsRes.data ?? []).map((j) => j.id);
  if (recruiterJobIds.length > 0) {
    const { data: recruiterApps, error: recAppsErr } = await supabase
      .from('applications')
      .select('id, job_id, worker_id, status, jobs ( id, title, recruiter_id )')
      .in('job_id', recruiterJobIds)
      .order('applied_at', { ascending: false })
      .limit(30);

    if (recAppsErr) throw recAppsErr;

    (recruiterApps ?? []).forEach((app) => {
      if (app.worker_id && app.worker_id !== userId) {
        targets.push({
          key: `r-${app.job_id}-${app.worker_id}`,
          jobId: app.job_id,
          jobTitle: app.jobs?.title || 'Job Listing',
          workerId: app.worker_id,
          recruiterId: userId,
          roleLabel: 'Message Applicant',
          otherParticipantId: app.worker_id,
        });
      }
    });
  }

  return [...protoTargets, ...targets];
}

/**
 * Marks unread incoming messages in a conversation as read via Migration 018 RPC.
 */
export async function markConversationMessagesRead(conversationId) {
  if (!conversationId) return 0;
  if (String(conversationId).startsWith('proto-')) {
    const activePersona = getActiveDemoPersona();
    if (activePersona?.userId) {
      return markPrototypeConversationMessagesRead(conversationId, activePersona.userId);
    }
    const { data: { user } } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
    return user?.id ? markPrototypeConversationMessagesRead(conversationId, user.id) : 0;
  }
  const { data, error } = await supabase.rpc('mark_conversation_messages_read', {
    p_conversation_id: conversationId,
  });
  if (error) throw error;
  return Number(data || 0);
}
