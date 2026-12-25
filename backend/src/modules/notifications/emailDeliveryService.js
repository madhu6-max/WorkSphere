const { isNotificationEnabledByPreferenceRow } = require('./notificationService');
const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const RETRY_SECONDS = [60, 300, 900, 3600, 3600];

function outcome(status, resultCode, providerMessageId = null) {
  return { status, resultCode, providerMessageId };
}

function permitsEmail(pref, type) {
  return pref?.email_opt_in === true && pref.email_enabled === true &&
    pref.frequency === 'INSTANT' && isNotificationEnabledByPreferenceRow(pref, type);
}

async function sendResendEmail({ config, recipient, notificationId, fetchImpl = fetch }) {
  if (!config.emailDeliveryEnabled || config.emailProvider !== 'resend' ||
    !config.resendApiKey || !config.emailFrom) return outcome('SKIPPED','PROVIDER_DISABLED');
  // No message text, job details, document references, or account metadata leaves the platform.
  // The key remains stable across retries; the provider window is 24h, queue window is 20h.
  try {
    const res = await fetchImpl(RESEND_ENDPOINT, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: 'Bearer ' + config.resendApiKey,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'worksphere-notification/' + notificationId,
      },
      body: JSON.stringify({
        from: config.emailFrom,
        to: [recipient],
        subject: 'New WORKSPHERE notification',
        text: 'You have a new notification in WORKSPHERE. Open your account to view it. You can disable email notifications in Settings.',
      }),
    });
    if (res.ok) {
      const result = await res.json();
      return typeof result.id === 'string' && result.id.length <= 128
        ? outcome('ACCEPTED','PROVIDER_ACCEPTED',result.id)
        : outcome('PENDING','INVALID_PROVIDER_RESPONSE');
    }
    if (res.status === 409) {
      // Concurrent duplicate requests may be safely retried. A different payload is terminal.
      const body = await res.json().catch(() => ({}));
      return body.name === 'invalid_idempotent_request'
        ? outcome('FAILED','PROVIDER_IDEMPOTENCY_CONFLICT')
        : outcome('PENDING','PROVIDER_CONFLICT');
    }
    if (res.status === 429 || res.status === 408 || res.status >= 500) {
      return outcome('PENDING','PROVIDER_RETRYABLE');
    }
    return outcome('FAILED','PROVIDER_REJECTED');
  } catch {
    return outcome('PENDING','PROVIDER_UNREACHABLE');
  }
}

async function deliverClaim(client, claim, config, fetchImpl) {
  const notification = await client.from('notifications')
    .select('user_id,notification_type').eq('id',claim.notification_id).maybeSingle();
  if (notification.error) return outcome('PENDING','NOTIFICATION_LOOKUP_FAILED');
  if (!notification.data) return outcome('SKIPPED','NOTIFICATION_REMOVED');
  const { user_id: userId, notification_type: type } = notification.data;
  const pref = await client.from('notification_preferences').select('*').eq('user_id',userId).maybeSingle();
  if (pref.error) return outcome('PENDING','PREFERENCE_LOOKUP_FAILED');
  if (!permitsEmail(pref.data,type)) return outcome('SKIPPED','NO_CURRENT_CONSENT');
  const auth = await client.auth.admin.getUserById(userId);
  if (auth.error) return outcome('PENDING','RECIPIENT_LOOKUP_FAILED');
  const user = auth.data?.user;
  if (!user?.email_confirmed_at || typeof user.email !== 'string' || !user.email ||
    (user.banned_until && Date.parse(user.banned_until) > Date.now())) {
    return outcome('SKIPPED','NO_ELIGIBLE_RECIPIENT');
  }
  return sendResendEmail({ config, recipient: user.email, notificationId: claim.notification_id, fetchImpl });
}

async function runEmailDeliveryBatch({ client, config, fetchImpl = fetch, limit = 5 }) {
  if (!client || !config.emailDeliveryEnabled || config.emailProvider !== 'resend' ||
      !config.resendApiKey || !config.emailFrom) return { configured:false, claimed:0 };
  const claims = await client.rpc('claim_notification_emails',{ p_limit:limit });
  if (claims.error) throw new Error('Email outbox unavailable; verify migration 025 and service role.');
  const summary = { configured:true, claimed:claims.data?.length || 0, accepted:0, skipped:0, failed:0, retry:0, leaseLost:0 };
  for (const claim of claims.data || []) {
    let result;
    try { result = await deliverClaim(client,claim,config,fetchImpl); }
    catch { result = outcome('PENDING','DELIVERY_LOOKUP_FAILED'); }
    if (result.status === 'PENDING' && claim.attempts >= 5) result = outcome('FAILED','RETRY_LIMIT');
    const write = await client.rpc('finish_notification_email',{
      p_notification_id:claim.notification_id, p_lease_token:claim.lease_token,
      p_status:result.status, p_result_code:result.resultCode,
      p_provider_message_id:result.providerMessageId,
      p_delay_seconds:RETRY_SECONDS[Math.max(0,Math.min(4,(claim.attempts||1)-1))],
    });
    if (write.error || write.data !== true) { summary.leaseLost++; continue; }
    const key = { ACCEPTED:'accepted', SKIPPED:'skipped', FAILED:'failed', PENDING:'retry' }[result.status];
    summary[key]++;
  }
  return summary;
}

module.exports = { permitsEmail, sendResendEmail, runEmailDeliveryBatch, deliverClaim };
