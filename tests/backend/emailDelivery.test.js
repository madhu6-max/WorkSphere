const test=require('node:test');
const assert=require('node:assert/strict');
const {permitsEmail,sendResendEmail,runEmailDeliveryBatch}=require('../../backend/src/modules/notifications/emailDeliveryService');
const config={emailDeliveryEnabled:true,emailProvider:'resend',resendApiKey:'test-not-real',emailFrom:'alerts@example.test'};
const id='11111111-1111-4111-8111-111111111111';
const pref={email_opt_in:true,email_enabled:true,frequency:'INSTANT',message_alerts_enabled:true};
test('delivery requires explicit current opt-in, instant frequency and category permission',()=>{
 assert.equal(permitsEmail(pref,'NEW_MESSAGE'),true);
 for(const bad of [null,{email_enabled:true,frequency:'INSTANT'},{...pref,email_opt_in:false},{...pref,email_enabled:false},{...pref,frequency:'DAILY'},{...pref,message_alerts_enabled:false}])
  assert.equal(permitsEmail(bad,'NEW_MESSAGE'),false);
});
test('Resend call keeps notification contents private, uses same idempotency key, distinguishes acceptance from delivery',async()=>{
 const calls=[];
 const fetchImpl=async(url,init)=>{calls.push({url,init});return new Response(JSON.stringify({id:'example-provider-id'}),{status:200});};
 for(let i=0;i<2;i++){
  const result=await sendResendEmail({config,recipient:'test@example.test',notificationId:id,fetchImpl});
  assert.equal(result.status,'ACCEPTED'); assert.equal(result.providerMessageId,'example-provider-id');
 }
 assert.equal(calls[0].url,'https://api.resend.com/emails');
 assert.equal(calls[0].init.headers['Idempotency-Key'],calls[1].init.headers['Idempotency-Key']);
 assert.deepEqual(JSON.parse(calls[0].init.body),{from:'alerts@example.test',to:['test@example.test'],subject:'New WORKSPHERE notification',text:'You have a new notification in WORKSPHERE. Open your account to view it. You can disable email notifications in Settings.'});
});
test('retryable provider failures, permanent rejection, invalid response and disabled provider are safe',async()=>{
 for(const status of [429,500,408]){
  const out=await sendResendEmail({config,recipient:'test@example.test',notificationId:id,fetchImpl:async()=>new Response('{}',{status})});
  assert.equal(out.status,'PENDING');
 }
 const reject=await sendResendEmail({config,recipient:'test@example.test',notificationId:id,fetchImpl:async()=>new Response('{}',{status:400})});
 assert.equal(reject.status,'FAILED');
 const off=await sendResendEmail({config:{...config,emailDeliveryEnabled:false},recipient:'test@example.test',notificationId:id,fetchImpl:async()=>{throw new Error('must not execute');}});
 assert.equal(off.status,'SKIPPED');
 const mismatch=await sendResendEmail({config,recipient:'test@example.test',notificationId:id,fetchImpl:async()=>new Response('{"name":"invalid_idempotent_request"}',{status:409})});
 assert.equal(mismatch.status,'FAILED');
});
function mockClient({preferences=pref,attempts=1,finish=true,confirmed=true}={}){
 const calls=[];
 const client={
  rpc:async(name,params)=>{
   calls.push({name,params});
   if(name==='claim_notification_emails') return {data:[{notification_id:id,lease_token:'lease',attempts}]};
   return {data:finish};
  },
  from:(table)=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:table==='notifications'?{user_id:id,notification_type:'NEW_MESSAGE'}:preferences})})})}),
  auth:{admin:{getUserById:async()=>({data:{user:{email:'test@example.test',email_confirmed_at:confirmed?'2026-01-01':null}}})}},
 };
 return {calls,client};
}
test('worker checks consent again and never calls provider for opted out or unconfirmed accounts',async()=>{
 for(const options of [{preferences:{...pref,email_opt_in:false}},{confirmed:false}]){
  const {calls,client}=mockClient(options);
  const summary=await runEmailDeliveryBatch({client,config,fetchImpl:async()=>{assert.fail('Provider must not be called');}});
  assert.equal(summary.skipped,1);
  assert.equal(calls[1].params.p_status,'SKIPPED');
 }
});
test('worker retry cap, lost lease, and disabled configuration report accurately',async()=>{
 for(const [attempts,expected] of [[1,'PENDING'],[5,'FAILED']]){
  const {calls,client}=mockClient({attempts});
  await runEmailDeliveryBatch({client,config,fetchImpl:async()=>new Response('{}',{status:503})});
  assert.equal(calls[1].params.p_status,expected);
  assert.equal(calls[1].params.p_lease_token,'lease');
 }
 const {client}=mockClient({finish:false});
 const summary=await runEmailDeliveryBatch({client,config,fetchImpl:async()=>new Response('{"id":"test-id"}',{status:200})});
 assert.equal(summary.leaseLost,1);
 assert.equal(summary.accepted,0);
 assert.deepEqual(await runEmailDeliveryBatch({client:null,config}),{configured:false,claimed:0});
});
