import { authenticatedApiFetch } from '../../../config/api';

const SCRIPT = '/worksphere-push-sw.js';
function supportsPush() {
  return typeof window !== 'undefined' && window.isSecureContext &&
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
function decodeKey(key) {
  if(typeof key!=='string'||!/^[A-Za-z0-9_-]{87}$/.test(key))throw new Error('Invalid server push key.');
  const bytes=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='),x=>x.charCodeAt(0));
  if(bytes.length!==65||bytes[0]!==4)throw new Error('Invalid server push key.');
  return bytes;
}
async function existingRegistration() {
  if (!supportsPush()) return null;
  const reg=await navigator.serviceWorker.getRegistration('/');
  if(!reg) return null;
  const script=(reg.active||reg.waiting||reg.installing)?.scriptURL;
  if(script && new URL(script).pathname===SCRIPT)return reg;
  return null;
}
async function currentSubscription(){
  const registration=await existingRegistration();
  return registration ? registration.pushManager.getSubscription() : null;
}
export async function hasDevicePushSubscription(){
  return Boolean(await currentSubscription());
}
export async function enableDevicePush(publicKey){
  if(!supportsPush())throw new Error('This browser or connection does not support Web Push. HTTPS is required.');
  const key=decodeKey(publicKey);
  // This function is only invoked by an explicit Settings button click.
  const permission=await Notification.requestPermission();
  if(permission!=='granted')throw new Error('Browser notification permission was not granted.');
  let registration=await existingRegistration();
  if(!registration){
    if(await navigator.serviceWorker.getRegistration('/'))throw new Error('An existing service worker is already registered. Resolve it before enabling Web Push.');
    registration=await navigator.serviceWorker.register(SCRIPT,{scope:'/'});
  }
  if(!registration.active){
    let timer;
    try {
      registration=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Push service worker did not become ready. Try again.')),10000);})]);
    } finally {clearTimeout(timer);}
  }
  if(new URL(registration.active?.scriptURL||location.href).pathname!==SCRIPT)throw new Error('Push service worker is not ready.');
  let subscription=await registration.pushManager.getSubscription();
  const previous=Boolean(subscription);
  if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  try{
    const result=await authenticatedApiFetch('/api/notifications/push/device',{method:'POST',body:{subscription:subscription.toJSON()},signal:AbortSignal.timeout(10000)});
    if(!result?.data?.registered)throw new Error('Server did not confirm device registration.');
  }catch(error){
    if(!previous)await subscription.unsubscribe().catch(()=>false);
    throw error;
  }
}
export async function disableDevicePush(){
  const subscription=await currentSubscription();
  if(!subscription)return;
  let serverError=null;
  try{
    await authenticatedApiFetch('/api/notifications/push/device',{method:'DELETE',body:{endpoint:subscription.endpoint},signal:AbortSignal.timeout(4000)});
  }catch(error){serverError=error;}
  // Even if the API is unavailable, stop delivery locally, then report cleanup.
  const unsubscribed=await subscription.unsubscribe();
  if(!unsubscribed && await currentSubscription())throw new Error('Browser could not remove this device subscription.');
  if(serverError)throw new Error('Browser push disabled locally. Server cleanup could not be confirmed.');
}
