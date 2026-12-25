import { authenticatedApiFetch } from '../../../config/api';
import { supabase } from '../../../config/supabase';

/**
 * Fetches support requests submitted by the authenticated user.
 */
export async function fetchMySupportRequests() {
  try {
    const res = await authenticatedApiFetch('/api/support/me');
    return {
      tickets: res?.data ?? [],
      persistenceConfigured: res?.persistenceConfigured !== false,
      emailRelayConfigured: Boolean(res?.emailRelayConfigured),
    };
  } catch {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user?.id) {
      return {
        tickets: [],
        persistenceConfigured: false,
        emailRelayConfigured: false,
      };
    }

    const { data, error } = await supabase
      .from('support_requests')
      .select(
        'id, user_id, contact_name, reply_email, topic, subject, message, status, resolved_at, created_at, updated_at'
      )
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (error) {
      return {
        tickets: [],
        persistenceConfigured: false,
        emailRelayConfigured: false,
      };
    }

    return {
      tickets: data ?? [],
      persistenceConfigured: true,
      emailRelayConfigured: false,
    };
  }
}

/**
 * Submits a validated support ticket to Express `/api/support` (never trusting
 * client-supplied user IDs). Falls back cleanly with structured draft if
 * backend/migration is unavailable.
 */
export async function submitSupportRequest({
  contactName,
  replyEmail,
  topic,
  subject,
  message,
}) {
  const res = await authenticatedApiFetch('/api/support', {
    method: 'POST',
    body: {
      contact_name: (contactName || '').trim(),
      reply_email: (replyEmail || '').trim(),
      topic: (topic || '').trim(),
      subject: (subject || '').trim(),
      message: (message || '').trim(),
    },
  });

  return {
    ticket: res?.data || null,
    emailRelayConfigured: Boolean(res?.emailRelayConfigured),
  };
}
