const { randomUUID } = require('node:crypto');
const { getSupabaseAdminClient } = require('../../config/supabase');
const { getRecruiterEligibilityState } = require('./recruiterVerificationService');
const { TYPE, prepareCombinedApplication, verifyCombinedFiles } = require('./combinedVerificationService');
const { isValidUuid } = require('../../shared/validators');
const { recordAuditLog } = require('../../shared/auditService');
function fail(res,status,message) { return res.status(status).json({success:false,message}); }
function handle(err,res,next) { return err.statusCode===400 ? fail(res,400,err.message) : next(err); }
async function start(req,res,next) {
  try {
    const client = getSupabaseAdminClient();
    if (!client) return fail(res,503,'Server service-role configuration is required.');
    const state = await getRecruiterEligibilityState(client,req.user.id);
    if (!state.hasRecruiterRole || !state.recruiterProfile) return fail(res,403,'Recruiter profile required.');
    if (state.isFullyVerified) return fail(res,409,'Account is already verified.');
    const pending = state.records.find(r=>r.verification_type===TYPE && r.verification_status==='PENDING');
    const id = pending?.id || randomUUID();
    const payload = prepareCombinedApplication(req.body||{},state.recruiterProfile,req.user.id,id);
    if (pending) {
      if (pending.submission_payload?.evidenceUploadComplete===true) return fail(res,409,'Application is awaiting review.');
      // Same manifest and details can resume after a network interruption.
      const { isDeepStrictEqual } = require('node:util');
      if (!isDeepStrictEqual(pending.submission_payload,payload)) return fail(res,409,'An unfinished upload exists. Cancel it before submitting different files.');
      return res.json({success:true,data:pending});
    }
    const {data,error} = await client.from('verification_records').insert({
      id,user_id:req.user.id,verification_type:TYPE,verification_status:'PENDING',
      submission_payload:payload,evidence_files:[],notes:'Combined recruiter application'
    }).select('*').single();
    if(error?.code==='23505') return fail(res,409,'Another application is already pending. Refresh and retry.');
    if(error) throw error;
    return res.status(201).json({success:true,data});
  } catch(err) { return handle(err,res,next); }
}
async function getOwned(client,req) {
  if (!isValidUuid(req.params.id)) return null;
  const {data,error}=await client.from('verification_records').select('*')
    .eq('id',req.params.id).eq('user_id',req.user.id).eq('verification_type',TYPE).maybeSingle();
  if(error) throw error;
  return data;
}
async function complete(req,res,next) {
  try {
    const client=getSupabaseAdminClient();
    if(!client) return fail(res,503,'Server service-role configuration is required.');
    const row=await getOwned(client,req);
    if(!row) return fail(res,404,'Application not found.');
    if(row.verification_status!=='PENDING') return fail(res,409,'Application is no longer pending.');
    if(row.submission_payload?.evidenceUploadComplete===true) return res.json({success:true,data:row});
    const evidence=await verifyCombinedFiles(client.storage.from('verification-documents'),row.submission_payload.manifest);
    const {data,error}=await client.from('verification_records').update({
      evidence_files:evidence, submission_payload:{...row.submission_payload,evidenceUploadComplete:true},
      document_path:evidence[0].path,document_name:evidence[0].name,document_mime_type:evidence[0].mime_type,document_size:evidence[0].size
    }).eq('id',row.id).eq('user_id',req.user.id).eq('verification_status','PENDING')
      .eq('submission_payload->>evidenceUploadComplete','false').select('*').maybeSingle();
    if(error) throw error;
    if(!data) return fail(res,409,'Application changed. Refresh before retrying.');
    await recordAuditLog({actorUserId:req.user.id,action:'COMBINED_VERIFICATION_SUBMITTED',entityType:'verification_records',entityId:row.id,metadata:{evidence_count:evidence.length}});
    return res.json({success:true,data});
  } catch(err) {return handle(err,res,next);}
}
async function cancel(req,res,next) {
  try {
    const client=getSupabaseAdminClient();
    if(!client) return fail(res,503,'Server service-role configuration is required.');
    const row=await getOwned(client,req);
    if(!row) return fail(res,404,'Application not found.');
    const {data,error}=await client.from('verification_records').update({verification_status:'REJECTED',notes:'Applicant cancelled unfinished upload.'})
      .eq('id',row.id).eq('user_id',req.user.id).eq('verification_status','PENDING')
      .eq('submission_payload->>evidenceUploadComplete','false').select('id').maybeSingle();
    if(error) throw error;
    if(!data) return fail(res,409,'Only unfinished uploads may be cancelled.');
    const paths=(row.submission_payload.manifest||[]).map(x=>x.path);
    const result=paths.length ? await client.storage.from('verification-documents').remove(paths) : {};
    return res.json({success:true,cleanupPending:Boolean(result.error)});
  } catch(err) {return handle(err,res,next);}
}
module.exports={start,complete,cancel};
