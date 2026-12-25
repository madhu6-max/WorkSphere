const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createECDH,randomBytes}=require('node:crypto');
const {validateSubscription,pushConfigValid,sendWebPush,runPushDeliveryBatch}=require('../../backend/src/modules/notifications/pushDeliveryService');
function keyPair(){
 const key=createECDH('prime256v1');key.generateKeys();
 return {pub:key.getPublicKey().toString('base64url'),priv:Buffer.concat([Buffer.alloc(32-key.getPrivateKey().length),key.getPrivateKey()]).toString('base64url')};
}
const vapid=keyPair();
const config={webPushDeliveryEnabled:true,vapidPublicKey:vapid.pub,vapidPrivateKey:vapid.priv,vapidSubject:'mailto:fixture@example.invalid'};
const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/synthetic-test',keys:{p256dh:keyPair().pub,auth:randomBytes(16).toString('base64url')}};
const noticeId='11111111-1111-4111-8111-111111111111', deviceId='22222222-2222-4222-8222-222222222222';
test('Web Push requires matching generated VAPID keys and explicit provider activation',()=>{
 assert.equal(pushConfigValid(config),true);
 assert.equal(pushConfigValid({...config,webPushDeliveryEnabled:false}),false);
 assert.equal(pushConfigValid({...config,vapidPrivateKey:keyPair().priv}),false);
 assert.equal(pushConfigValid({...config,vapidSubject:'file:///etc/passwd'}),false);
});
test('subscription validation rejects arbitrary networks, credentials, ports and malformed keys',()=>{
 assert.deepEqual(validateSubscription(subscription),subscription);
 for(const endpoint of [
   'http://fcm.googleapis.com/fcm/send/test','https://127.0.0.1/fcm/send/test','https://169.254.169.254/latest/meta-data',
   'https://fcm.googleapis.com.attacker.invalid/fcm/send/test','https://fcm.googleapis.com@attacker.invalid/fcm/send/test',
   'https://user@fcm.googleapis.com/fcm/send/test','https://fcm.googleapis.com:444/fcm/send/test',
   'https://fcm.googleapis.com/fcm/send/test?redirect=x','https://fcm.googleapis.com/unrelated',
 ]) assert.equal(validateSubscription({...subscription,endpoint}),null,endpoint);
 assert.equal(validateSubscription({...subscription,keys:{...subscription.keys,p256dh:'a'.repeat(87)}}),null);
 assert.equal(validateSubscription({...subscription,keys:{...subscription.keys,auth:'not-a-key'}}),null);
});
test('mock transport sends only generic tag, uses bounded TTL and distinguishes acceptance/retry/dead device',async()=>{
 let sent=0;
 const accepted=await sendWebPush({config,subscription,notificationId:noticeId,sendImpl:async(sub,payload,opts)=>{
   sent++;assert.deepEqual(sub,subscription);
   assert.deepEqual(Object.keys(JSON.parse(payload)),['tag']);
   assert.equal(JSON.parse(payload).tag,opts.topic);
   assert.equal(opts.TTL,300);assert.equal(opts.timeout,10000);
   return {statusCode:201};
 }});
 assert.equal(sent,1);assert.equal(accepted.status,'ACCEPTED');
 for(const [statusCode,expected] of [[404,'SKIPPED'],[410,'SKIPPED'],[429,'PENDING'],[503,'PENDING'],[401,'FAILED']]){
   const res=await sendWebPush({config,subscription,notificationId:noticeId,sendImpl:async()=>{throw {statusCode};}});
   assert.equal(res.status,expected);
   assert.equal(Boolean(res.removeDevice),[404,410].includes(statusCode));
 }
 assert.equal((await sendWebPush({config,subscription:{...subscription,endpoint:'https://example.invalid/'},notificationId:noticeId,sendImpl:()=>{throw new Error('network must not be called');}})).code,'UNSUPPORTED_ENDPOINT');
});
test('batch rechecks opt-in and active account, discards stale lease and never calls real network',async()=>{
 const claim={notification_id:noticeId,device_id:deviceId,lease_token:'lease-fixture',attempts:1,updated_at:'2026-01-01'};
 let preference={push_enabled:true,frequency:'INSTANT',message_alerts_enabled:true};
 let user={id:'user-fixture'},finish=[];let sendCount=0;
 const client={
  from(table){
   const data={
     notifications:{user_id:'user-fixture',notification_type:'NEW_MESSAGE'},
     notification_push_devices:{user_id:'user-fixture',endpoint:subscription.endpoint,p256dh:subscription.keys.p256dh,auth_key:subscription.keys.auth},
     notification_preferences:preference,
   }[table];
   return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data,error:null})};
  },
  auth:{admin:{getUserById:async()=>({data:{user},error:null})}},
  rpc:async(name,body)=>{
   if(name==='claim_notification_push')return {data:[claim],error:null};
   finish.push(body);
   return {data:true,error:null};
  }
 };
 const sendImpl=async()=>{sendCount++;return {statusCode:201};};
 let result=await runPushDeliveryBatch({client,config,sendImpl});
 assert.equal(result.accepted,1);assert.equal(sendCount,1);
 assert.equal(finish.at(-1).p_lease_token,'lease-fixture');
 preference={...preference,push_enabled:false};
 result=await runPushDeliveryBatch({client,config,sendImpl});
 assert.equal(result.skipped,1);assert.equal(sendCount,1);
 preference={...preference,push_enabled:true};user={...user,banned_until:'2099-01-01'};
 result=await runPushDeliveryBatch({client,config,sendImpl});
 assert.equal(result.skipped,1);assert.equal(sendCount,1);
 user={id:'user-fixture'};
 client.rpc=async(name)=>name==='claim_notification_push'?{data:[claim]}:{data:false};
 result=await runPushDeliveryBatch({client,config,sendImpl});
 assert.equal(result.leaseLost,1);assert.equal(result.accepted,0);
});

test('push device controller binds writes to authenticated user, rejects invalid endpoints and hides keys',async(t)=>{
 const path=require('node:path');
 const supa=path.resolve(__dirname,'../../backend/src/config/supabase.js');
 const env=path.resolve(__dirname,'../../backend/src/config/env.js');
 const controller=path.resolve(__dirname,'../../backend/src/modules/notifications/notificationController.js');
 const service=path.resolve(__dirname,'../../backend/src/modules/notifications/notificationService.js');
 const original=new Map([supa,env,controller,service].map(x=>[x,require.cache[x]]));
 const calls=[];let dbResult={data:deviceId,error:null};
 const client={
  async rpc(name,params){calls.push({name,params});return dbResult;},
  from(table){assert.equal(table,'notification_push_devices');return {
   delete(){calls.push({name:'delete'});return this;},
   eq(column,value){calls.push({column,value});return this;},
   then(resolve){resolve({error:null});}
  };}
 };
 require.cache[supa]={id:supa,filename:supa,loaded:true,exports:{getSupabaseAdminClient:()=>client}};
 require.cache[env]={id:env,filename:env,loaded:true,exports:{config,hasServiceRoleConfig:()=>true,hasEmailProviderConfig:()=>false}};
 delete require.cache[controller];delete require.cache[service];
 t.after(()=>{for(const [name,value] of original){if(value)require.cache[name]=value;else delete require.cache[name];}});
 const ctrl=require(controller);
 const reqUser='authenticated-user';
 const res=()=>({statusCode:0,body:null,status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;}});
 const next=err=>{throw err;};
 let response=res();
 await ctrl.registerPushDevice({user:{id:reqUser},body:{subscription:{...subscription,endpoint:'https://evil.invalid/'}}},response,next);
 assert.equal(response.statusCode,400);assert.equal(calls.length,0);
 response=res();
 await ctrl.registerPushDevice({user:{id:reqUser},body:{user_id:'different-user',subscription}},response,next);
 assert.equal(response.statusCode,200);
 assert.equal(calls[0].name,'register_notification_push_device');
 assert.equal(calls[0].params.p_user_id,reqUser);
 assert.deepEqual(response.body,{success:true,data:{registered:true}});
 dbResult={data:null,error:{code:'PGRST202'}};
 response=res();await ctrl.registerPushDevice({user:{id:reqUser},body:{subscription}},response,next);
 assert.equal(response.statusCode,503);
 response=res();await ctrl.removePushDevice({user:{id:reqUser},body:{endpoint:subscription.endpoint,user_id:'different-user'}},response,next);
 assert.equal(response.statusCode,200);
 assert.deepEqual(calls.slice(-3),[{name:'delete'},{column:'user_id',value:reqUser},{column:'endpoint',value:subscription.endpoint}]);
 response=res();await ctrl.getCapabilities({},response);
 assert.equal(response.body.data.push.publicKey,config.vapidPublicKey);
 assert.ok(!JSON.stringify(response.body).includes(config.vapidPrivateKey));
});
