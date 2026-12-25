const env = require('../../config/env');
const { createSupabaseUserClient } = require('../../config/supabase');
const { recordAuditLog } = require('../../shared/auditService');
const { cleanRequiredText } = require('../../shared/validators');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isMissingTableError(error) {
  const msg = String(error?.message || '');
  return (
    error?.code === '42P01' ||
    /relation .*support_requests.* does not exist/i.test(msg) ||
    /could not find the table .*support_requests/i.test(msg)
  );
}

async function listMySupportRequests(req, res, next) {
  try {
    const userClient = createSupabaseUserClient(req.accessToken);
    if (!userClient) {
      return res.status(503).json({
        success: false,
        code: 'DB_UNAVAILABLE',
        message: 'Supabase client unavailable.',
      });
    }

    const { data, error } = await userClient
      .from('support_requests')
      .select(
        'id, user_id, contact_name, reply_email, topic, subject, message, status, resolved_at, created_at, updated_at'
      )
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        return res.status(200).json({
          success: true,
          persistenceConfigured: false,
          emailRelayConfigured:
            typeof env.hasEmailProviderConfig === 'function'
              ? env.hasEmailProviderConfig()
              : false,
          data: [],
        });
      }
      throw error;
    }

    return res.status(200).json({
      success: true,
      persistenceConfigured: true,
      emailRelayConfigured:
        typeof env.hasEmailProviderConfig === 'function'
          ? env.hasEmailProviderConfig()
          : false,
      data: data ?? [],
    });
  } catch (err) {
    return next(err);
  }
}

async function submitSupportRequest(req, res, next) {
  try {
    const {
      contact_name: contactName,
      reply_email: replyEmail,
      topic,
      subject,
      message,
    } = req.body || {};

    const nameCheck = cleanRequiredText(contactName, 'Contact name', {
      minLength: 2,
      maxLength: 120,
    });
    if (nameCheck.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_NAME',
        message: nameCheck.error,
      });
    }

    const cleanEmail = String(replyEmail || '').trim();
    if (!cleanEmail || cleanEmail.length > 160 || !EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_EMAIL',
        message: 'A valid reply email address is required.',
      });
    }

    const topicCheck = cleanRequiredText(topic, 'Help topic', {
      minLength: 2,
      maxLength: 80,
    });
    if (topicCheck.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_TOPIC',
        message: topicCheck.error,
      });
    }

    const subjectCheck = cleanRequiredText(subject, 'Subject', {
      minLength: 5,
      maxLength: 160,
    });
    if (subjectCheck.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_SUBJECT',
        message: subjectCheck.error,
      });
    }

    const messageCheck = cleanRequiredText(message, 'Message details', {
      minLength: 20,
      maxLength: 3000,
    });
    if (messageCheck.error) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_MESSAGE',
        message: messageCheck.error,
      });
    }

    const userClient = createSupabaseUserClient(req.accessToken);
    if (!userClient) {
      return res.status(503).json({
        success: false,
        code: 'DB_UNAVAILABLE',
        message: 'Supabase client unavailable.',
      });
    }

    // Derive user_id, status='OPEN', and admin_notes=null strictly server-side
    const { data, error } = await userClient
      .from('support_requests')
      .insert({
        user_id: req.user.id,
        contact_name: nameCheck.value,
        reply_email: cleanEmail,
        topic: topicCheck.value,
        subject: subjectCheck.value,
        message: messageCheck.value,
        status: 'OPEN',
        admin_notes: null,
        resolved_by: null,
        resolved_at: null,
      })
      .select(
        'id, user_id, contact_name, reply_email, topic, subject, message, status, created_at, updated_at'
      )
      .single();

    if (error) {
      if (isMissingTableError(error)) {
        return res.status(503).json({
          success: false,
          code: 'SUPPORT_TABLE_NOT_MIGRATED',
          message:
            'Support ticket persistence awaits Migration 021 execution in Supabase. Please copy the validated draft summary.',
        });
      }
      throw error;
    }

    await recordAuditLog({
      actorUserId: req.user.id,
      action: 'USER_SUPPORT_REQUEST_SUBMITTED',
      entityType: 'support_requests',
      entityId: data.id,
      metadata: {
        topic: topicCheck.value,
      },
    });

    const emailRelayConfigured =
      typeof env.hasEmailProviderConfig === 'function'
        ? env.hasEmailProviderConfig()
        : false;

    return res.status(201).json({
      success: true,
      emailRelayConfigured,
      data,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listMySupportRequests,
  submitSupportRequest,
};
