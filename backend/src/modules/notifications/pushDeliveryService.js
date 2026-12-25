const { ECDH, createECDH, createHash } = require('node:crypto');
const webPush = require('web-push');
// Limit requests to known provider endpoints; arbitrary subscription URLs are SSRF risks.
const PROVIDERS = new Map([
  ['fcm.googleapis.com', /^\/fcm\/send\/[A-Za-z0-9_:.~-]+$/],
  ['updates.push.services.mozilla.com', /^\/wpush\/v[12]\/[A-Za-z0-9_:.~-]+$/],
  ['web.push.apple.com', /^\/[A-Za-z0-9_./:~-]+$/],
]);
function validateSubscription(input) {
  try {
    const endpoint = input?.endpoint;
    const p256dh = input?.keys?.p256dh;
    const auth = input?.keys?.auth;
    if (typeof endpoint !== 'string' || endpoint.length > 2048 || !/^https:\/\//.test(endpoint) || typeof p256dh !== 'string' || typeof auth !== 'string' ||
      !/^[A-Za-z0-9_-]{87}$/.test(p256dh || '') || !/^[A-Za-z0-9_-]{22}$/.test(auth || '')) return null;
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash ||
      url.href !== endpoint || !PROVIDERS.get(url.hostname)?.test(url.pathname)) return null;
    const publicBytes = Buffer.from(p256dh,'base64url');
    const authBytes = Buffer.from(auth,'base64url');
    if (publicBytes.length !== 65 || publicBytes[0] !== 4 || authBytes.length !== 16 ||
      publicBytes.toString('base64url') !== p256dh || authBytes.toString('base64url') !== auth) return null;
    ECDH.convertKey(publicBytes,'prime256v1',undefined,undefined,'uncompressed');
    return {endpoint,keys:{p256dh,auth}};
  } catch { return null; }
}

function pushConfigValid(config) {
  if (!config?.webPushDeliveryEnabled || !config.vapidPublicKey || !config.vapidPrivateKey || !config.vapidSubject) return false;
  try {
    const pub = Buffer.from(config.vapidPublicKey,'base64url');
    const priv = Buffer.from(config.vapidPrivateKey,'base64url');
    if (pub.length !== 65 || priv.length !== 32 || pub.toString('base64url') !== config.vapidPublicKey || priv.toString('base64url') !== config.vapidPrivateKey) return false;
    const ec = createECDH('prime256v1'); ec.setPrivateKey(priv);
    if (!ec.getPublicKey().equals(pub)) return false;
    const subject = new URL(config.vapidSubject);
    return (subject.protocol === 'mailto:' && subject.pathname.includes('@')) ||
      (subject.protocol === 'https:' && subject.hostname !== 'localhost' && !subject.username && !subject.password);
  } catch { return false; }
}
function outcome(status,code) {return {status,code};}

async function sendWebPush({config,subscription,notificationId,sendImpl=webPush.sendNotification}) {
  if (!pushConfigValid(config)) return outcome('SKIPPED','PROVIDER_DISABLED');
  const safe = validateSubscription(subscription);
  if (!safe) return outcome('FAILED','UNSUPPORTED_ENDPOINT');
  const tag = createHash('sha256').update(notificationId).digest('base64url').slice(0,32);
  try {
    // No personal message/job details or account identifiers in payload. A stable
    // tag/topic coalesces retries on devices; provider acceptance isn't delivery.
    const result = await sendImpl(safe,JSON.stringify({tag}),{
      TTL:300, urgency:'normal', topic:tag, timeout:10000,
      vapidDetails:{subject:config.vapidSubject,publicKey:config.vapidPublicKey,privateKey:config.vapidPrivateKey},
    });
    if (result?.statusCode >= 200 && result.statusCode < 300) return outcome('ACCEPTED','PROVIDER_ACCEPTED');
    return outcome('PENDING','UNEXPECTED_RESPONSE');
  } catch (err) {
    const status=err?.statusCode;
    if (status===404 || status===410) return {...outcome('SKIPPED','DEVICE_GONE'), removeDevice:true};
    if (!status || status===408 || status===429 || status>=500) return outcome('PENDING','PROVIDER_RETRYABLE');
    return outcome('FAILED','PROVIDER_REJECTED');
  }
}

async function deliverPushClaim(client,claim,config,sendImpl) {
  const [notice,device]=await Promise.all([
    client.from('notifications').select('user_id,notification_type').eq('id',claim.notification_id).maybeSingle(),
    client.from('notification_push_devices').select('user_id,endpoint,p256dh,auth_key').eq('id',claim.device_id).maybeSingle(),
  ]);
  if (notice.error || device.error) return outcome('PENDING','LOOKUP_FAILED');
  if (!notice.data || !device.data || notice.data.user_id!==device.data.user_id) return outcome('SKIPPED','DEVICE_OR_NOTICE_REMOVED');
  const userId=notice.data.user_id;
  const pref=await client.from('notification_preferences').select('*').eq('user_id',userId).maybeSingle();
  if(pref.error) return outcome('PENDING','PREFERENCE_LOOKUP_FAILED');
  const {isNotificationEnabledByPreferenceRow}=require('./notificationService');
  if (pref.data?.push_enabled!==true || pref.data.frequency!=='INSTANT' ||
      !isNotificationEnabledByPreferenceRow(pref.data,notice.data.notification_type)) return outcome('SKIPPED','NO_CURRENT_CONSENT');
  const auth=await client.auth.admin.getUserById(userId);
  if(auth.error) return outcome('PENDING','RECIPIENT_LOOKUP_FAILED');
  const user=auth.data?.user;
  if(!user || user.deleted_at || (user.banned_until && Date.parse(user.banned_until)>Date.now())) return outcome('SKIPPED','ACCOUNT_INACTIVE');
  return sendWebPush({config,subscription:{endpoint:device.data.endpoint,keys:{p256dh:device.data.p256dh,auth:device.data.auth_key}},notificationId:claim.notification_id,sendImpl});
}

async function runPushDeliveryBatch({client,config,sendImpl,limit=5}) {
  if(!client || !pushConfigValid(config)) return {configured:false,claimed:0};
  const batch=await client.rpc('claim_notification_push',{p_limit:limit});
  if(batch.error) throw new Error('Push outbox unavailable; verify migration 029.');
  const summary={configured:true,claimed:batch.data?.length||0,accepted:0,skipped:0,failed:0,retry:0,leaseLost:0,deviceCleanupFailed:0};
  for(const claim of batch.data||[]) {
    let result;
    try {result=await deliverPushClaim(client,claim,config,sendImpl);} catch {result=outcome('PENDING','LOOKUP_FAILED');}
    if(result.status==='PENDING' && claim.attempts>=5) result=outcome('FAILED','RETRY_LIMIT');
    const done=await client.rpc('finish_notification_push',{p_notification_id:claim.notification_id,p_device_id:claim.device_id,
      p_lease_token:claim.lease_token,p_status:result.status,p_result_code:result.code,p_delay_seconds:[60,300,900,3600,3600][Math.max(0,Math.min(4,(claim.attempts||1)-1))]});
    if(done.error || done.data!==true){summary.leaseLost++;continue;}
    summary[{ACCEPTED:'accepted',SKIPPED:'skipped',FAILED:'failed',PENDING:'retry'}[result.status]]++;
    if(result.removeDevice){
      // Delete only if the endpoint is actually gone; do not remove a updated
      // subscription from a concurrent re-registration. A future notice can retry cleanup.
      const device=await client.from('notification_push_devices').delete()
        .eq('id',claim.device_id).lte('updated_at',claim.updated_at);
      if(device.error)summary.deviceCleanupFailed++;
    }
  }
  return summary;
}
module.exports={validateSubscription,pushConfigValid,sendWebPush,deliverPushClaim,runPushDeliveryBatch};
