const { createSupabaseUserClient, getSupabaseAdminClient } = require('../../config/supabase');
const {
  getNotificationDeliveryCapabilities,
} = require('./notificationService');
const { config } = require('../../config/env');
const { validateSubscription, pushConfigValid } = require('./pushDeliveryService');
const { isValidUuid } = require('../../shared/validators');

async function getCapabilities(req, res) {
  return res.status(200).json({
    success: true,
    data: getNotificationDeliveryCapabilities(),
  });
}

async function dispatchJobNotifications(req, res, next) {
  try {
    const jobId = req.params?.jobId;
    if (!isValidUuid(jobId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_JOB_ID',
        message: 'jobId must be a valid UUID.',
      });
    }

    const userClient = createSupabaseUserClient(req.accessToken);
    const { data, error } = await userClient.rpc('notify_matching_workers_for_job', {
      p_job_id: jobId,
    });

    if (error) {
      const msg = String(error.message || '');
      if (error.code === '42501' || /owning recruiter/i.test(msg)) {
        return res.status(403).json({
          success: false,
          code: 'JOB_OWNERSHIP_REQUIRED',
          message: 'Only the owning recruiter can dispatch notifications for this job.',
        });
      }
      if (error.code === 'P0002' || /not found/i.test(msg)) {
        return res.status(404).json({
          success: false,
          code: 'JOB_NOT_FOUND',
          message: 'Job posting not found.',
        });
      }
      throw error;
    }

    return res.status(200).json({
      success: true,
      data: {
        jobId,
        notifiedCount: Number(data || 0),
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function registerPushDevice(req, res, next) {
  try {
    const client=getSupabaseAdminClient();
    if(!client || !pushConfigValid(config)) return res.status(503).json({success:false,code:'PUSH_NOT_CONFIGURED',message:'Web Push is not configured.'});
    const subscription=validateSubscription(req.body?.subscription);
    if(!subscription) return res.status(400).json({success:false,code:'INVALID_PUSH_SUBSCRIPTION',message:'This browser push provider or subscription is unsupported.'});
    const {data,error}=await client.rpc('register_notification_push_device',{
      p_user_id:req.user.id,p_endpoint:subscription.endpoint,p_p256dh:subscription.keys.p256dh,p_auth_key:subscription.keys.auth
    });
    if(error){
      if(['PGRST202','42883'].includes(error.code)) return res.status(503).json({success:false,code:'DATABASE_UPGRADE_REQUIRED',message:'The Web Push database upgrade is required.'});
      if(error.code==='55000') return res.status(409).json({success:false,code:'PUSH_REGISTRATION_CONFLICT',message:error.message});
      throw error;
    }
    if(!data) throw new Error('Device registration not confirmed');
    return res.status(200).json({success:true,data:{registered:true}});
  }catch(err){return next(err);}
}
async function removePushDevice(req,res,next){
  try {
    const client=getSupabaseAdminClient();
    if(!client) return res.status(503).json({success:false,code:'PUSH_NOT_CONFIGURED',message:'Server database configuration is required.'});
    const endpoint=req.body?.endpoint;
    if(typeof endpoint!=='string'||!endpoint||endpoint.length>2048) return res.status(400).json({success:false,code:'INVALID_PUSH_SUBSCRIPTION',message:'Invalid device endpoint.'});
    // Never remove another account's registration, even if its endpoint is known.
    const {error}=await client.from('notification_push_devices').delete().eq('user_id',req.user.id).eq('endpoint',endpoint);
    if(error) throw error;
    return res.status(200).json({success:true});
  }catch(err){return next(err);}
}

module.exports = {
  getCapabilities,
  dispatchJobNotifications,
  registerPushDevice,
  removePushDevice,
};
