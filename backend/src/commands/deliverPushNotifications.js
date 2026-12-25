const {config}=require('../config/env');
const {getSupabaseAdminClient}=require('../config/supabase');
const {runPushDeliveryBatch}=require('../modules/notifications/pushDeliveryService');
(async()=>{
 try{
   const result=await runPushDeliveryBatch({client:getSupabaseAdminClient(),config});
   console.log(JSON.stringify(result));
   if(!result.configured||result.leaseLost||result.deviceCleanupFailed)process.exitCode=1;
 }catch{
   console.error('Web Push batch failed; verify migration and server-only configuration.');
   process.exitCode=1;
 }
})();
