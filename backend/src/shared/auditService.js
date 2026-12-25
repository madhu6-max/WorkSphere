const { getSupabaseAdminClient } = require('../config/supabase');

/**
 * Writes an audit trail entry into public.audit_logs when the service-role client is configured.
 * Returns { recorded: boolean } without throwing if audit writes are skipped or blocked.
 */
async function recordAuditLog({
  actorUserId,
  action,
  entityType,
  entityId = null,
  metadata = {},
}) {
  const adminClient = getSupabaseAdminClient();
  if (!adminClient || !action || !entityType) {
    return { recorded: false };
  }

  try {
    const { error } = await adminClient.from('audit_logs').insert({
      actor_user_id: actorUserId || null,
      action,
      entity_type: entityType,
      entity_id: entityId || null,
      metadata: metadata && typeof metadata === 'object' ? metadata : {},
    });

    if (error) {
      return { recorded: false };
    }
    return { recorded: true };
  } catch {
    return { recorded: false };
  }
}

module.exports = { recordAuditLog };
