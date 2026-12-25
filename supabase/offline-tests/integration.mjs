import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../migrations/',import.meta.url));
const db=new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb, deleted_at timestamptz,banned_until timestamptz);
GRANT SELECT,INSERT ON auth.users TO service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.role',true),'') $$;
GRANT USAGE ON SCHEMA auth,storage,public TO anon,authenticated,service_role;
CREATE TABLE storage.buckets (id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects (id uuid DEFAULT gen_random_uuid() PRIMARY KEY,bucket_id text REFERENCES storage.buckets(id),name text,owner uuid,metadata jsonb, UNIQUE(bucket_id,name));
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name,'/'))[1:cardinality(string_to_array(name,'/'))-1] $$;
GRANT ALL ON storage.objects,storage.buckets TO anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
CREATE PUBLICATION supabase_realtime;
`);
// Reconciliation mode exercises the exact non-destructive upgrade scripts used
// for projects whose baseline tables exist but whose migration ledger is empty.
const reconciliation=['1','bundle'].includes(process.env.WS_RECONCILE);
const reconcileDir=fileURLToPath(new URL('../reconciliation/',import.meta.url));
const existingId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
let existingBefore=null;
const bundleMode=process.env.WS_RECONCILE==='bundle';
const snapshotExisting=async()=> (await db.query(`SELECT jsonb_build_object(
 'profile',(SELECT to_jsonb(p) FROM public.profiles p WHERE id=$1),
 'roles',(SELECT jsonb_agg(to_jsonb(r) ORDER BY role) FROM public.user_roles r WHERE user_id=$1),
 'auth',(SELECT to_jsonb(u) FROM auth.users u WHERE id=$1)
 ) AS state`,[existingId])).rows[0].state;
const alternatives=(await readdir(reconcileDir)).filter(f=>/^0[1-5]_reconcile_/.test(f)).sort();
for(const file of (await readdir(root)).sort()){
 let path=root+'/'+file;
 let label=file;
 const number=Number(file.slice(0,3));
 if(reconciliation && number===17){
  await db.query('INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES($1,$2,$3)',[existingId,'existing@example.test','{}']);
  existingBefore=await snapshotExisting();
  assert.ok(existingBefore.profile);
 }
 if(bundleMode && number>=17 && number<=29){
  if(number===17){
   const bundle='07_live_forward_017_029.sql';
   await db.exec(await readFile(reconcileDir+'/'+bundle,'utf8'));
   console.log('PASS',bundle);
  }
  continue;
 }
 if(reconciliation && number>=17 && number<=21){
  label=alternatives[number-17];path=reconcileDir+'/'+label;
 }
 try {await db.exec(await readFile(path,'utf8'));console.log('PASS',label)}
 catch(e){console.error('FAIL',label,e.message,e.code);throw e;}
}
if(reconciliation){
 assert.deepEqual(await snapshotExisting(),existingBefore,'Existing auth/profile/role data must be preserved');
 console.log('CHECK PASS reconciliation preserves pre-existing auth, profile and role records');
 if(bundleMode){
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='public' AND p.prorettype IN ('trigger'::regtype,'event_trigger'::regtype) AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))`)).rows[0].n,0);
  console.log('CHECK PASS trigger-only functions cannot be executed by browser roles');
 }
}
if(bundleMode){
 await db.exec(await readFile(fileURLToPath(new URL('../diagnostics/11_live_rollback_workflow_smoke.sql',import.meta.url)),'utf8'));
 console.log('CHECK PASS 20-check rollback workflow smoke script');
 await db.exec(await readFile(fileURLToPath(new URL('../diagnostics/13_nearby_contact_smoke.sql',import.meta.url)),'utf8'));
 console.log('CHECK PASS 21-check nearby, matching and contact rollback smoke script');
}
// Synthetic fixture accounts, no actual platform credentials or external network.
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const W='33333333-3333-4333-8333-333333333333', X='44444444-4444-4444-8444-444444444444';
const V='55555555-5555-4555-8555-555555555555', J='66666666-6666-4666-8666-666666666666';
const C='77777777-7777-4777-8777-777777777777', N='88888888-8888-4888-8888-888888888888';
const U='99999999-9999-4999-8999-999999999999', J2='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', R='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const q=async(text,params=[])=>db.query(text,params);
const as=async(role,id='')=>{
  await db.exec('RESET ROLE');
  await q("SELECT set_config('request.jwt.claim.role',$1,false),set_config('request.jwt.claim.sub',$2,false)",[role,id]);
  await db.exec('SET ROLE '+role);
};
const service=()=>as('service_role');
let checks=0;
async function check(name,fn){
 await fn();checks++;console.log('CHECK PASS',name);
}
try {
 await service();
 for(const id of [A,B,W,X,U]) await q('INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES ($1,$2,$3)',[id,'synthetic-'+id.slice(0,1)+'@example.test','{}']);
 for(const id of [A,B]) {
   await q("INSERT INTO public.user_roles(user_id,role) VALUES ($1,'RECRUITER')",[id]);
   await q("INSERT INTO public.recruiter_profiles(user_id,recruiter_type,country_code) VALUES ($1,'BUSINESS','IN')",[id]);
 }
 await q("INSERT INTO public.user_roles(user_id,role) VALUES ($1,'ADMIN')",[U]);
 await as('authenticated',A);
 await check('recruiter cannot self-approve',async()=>assert.rejects(q("UPDATE public.recruiter_profiles SET verification_status='VERIFIED' WHERE user_id=$1",[A]),e=>e.code==='42501'));
 await check('unverified recruiter can save draft, cannot publish',async()=>{
   await q("INSERT INTO public.jobs(id,recruiter_id,title,description,status,custom_category,work_mode,country_code) VALUES ($1,$2,'Farm Supervisor','Synthetic test description','DRAFT','Agriculture','ONSITE','IN')",[J,A]);
   await assert.rejects(q("UPDATE public.jobs SET status='PUBLISHED' WHERE id=$1",[J]),e=>e.code==='42501');
 });
 await check('direct verification record insertion denied',async()=>assert.rejects(q("INSERT INTO public.verification_records(user_id,verification_type) VALUES ($1,'COMBINED_RECRUITER_VERIFICATION')",[A]),e=>e.code==='42501'));
 await service();
 const path=A+'/'+V+'/0.pdf';
 const manifest={evidenceUploadComplete:false,recruiterType:'BUSINESS',countryCode:'IN',manifest:[{path}]};
 await q("INSERT INTO public.verification_records(id,user_id,verification_type,verification_status,submission_payload) VALUES($1,$2,'COMBINED_RECRUITER_VERIFICATION','PENDING',$3)",[V,A,JSON.stringify(manifest)]);
 await check('incomplete verification cannot be approved',async()=>assert.rejects(q("UPDATE public.verification_records SET verification_status='VERIFIED' WHERE id=$1",[V]),e=>e.code==='42501'));
 await as('authenticated',B);
 await check('cross-user private verification inaccessible',async()=>{
   const result=await q('SELECT id FROM public.verification_records WHERE id=$1',[V]);
   assert.equal(result.rows.length,0);
   await assert.rejects(q("INSERT INTO storage.objects(bucket_id,name) VALUES ('verification-documents',$1)",[path]),e=>e.code==='42501');
 });
 await as('authenticated',A);
 await check('only exact manifest object upload allowed',async()=>{
   await assert.rejects(q("INSERT INTO storage.objects(bucket_id,name) VALUES ('verification-documents',$1)",[A+'/'+V+'/other.pdf']),e=>e.code==='42501');
   await q("INSERT INTO storage.objects(bucket_id,name) VALUES ('verification-documents',$1)",[path]);
 });
 await service();
 await q("UPDATE public.verification_records SET document_path=$1, evidence_files=$2, submission_payload=$3 WHERE id=$4",
   [path,JSON.stringify([{path}]),JSON.stringify({...manifest,evidenceUploadComplete:true}),V]);
 await q("UPDATE public.verification_records SET verification_status='VERIFIED' WHERE id=$1",[V]);
 await q("UPDATE public.recruiter_profiles SET verification_status='VERIFIED' WHERE user_id=$1",[A]);
 await check('finalized evidence immutable even to service role',async()=>assert.rejects(q("UPDATE public.verification_records SET document_path='changed' WHERE id=$1",[V]),e=>e.code==='42501'));
 await as('authenticated',U);
 await check('admin can view attached private evidence but cannot directly change verification records',async()=>{
   assert.equal((await q('SELECT id FROM public.verification_records WHERE id=$1',[V])).rows.length,1);
   assert.equal((await q("SELECT id FROM storage.objects WHERE bucket_id='verification-documents' AND name=$1",[path])).rows.length,1);
   await assert.rejects(q("UPDATE public.verification_records SET verification_status='REJECTED' WHERE id=$1",[V]),e=>e.code==='42501');
 });
 await as('authenticated',A);
 await check('approved combined verification still needs country/category evidence',async()=>assert.rejects(q("UPDATE public.jobs SET status='PUBLISHED' WHERE id=$1",[J]),e=>e.code==='42501'));
 await service();
 await q("INSERT INTO public.verification_records(user_id,verification_type,verification_status,document_path,submission_payload) VALUES($1,'JOB_CATEGORY_EVIDENCE','VERIFIED','fake.pdf',$2)",[A,JSON.stringify({categoryBucket:'AGRICULTURE',countryCode:'IN'})]);
 await as('authenticated',A);
 await check('matching evidence allows owner publication',async()=>{
   const result=await q("UPDATE public.jobs SET status='PUBLISHED' WHERE id=$1 RETURNING id,status",[J]);
   assert.equal(result.rows[0]?.status,'PUBLISHED');
 });
 await as('authenticated',B);
 await check('other recruiter cannot modify published job',async()=>{
   const result=await q("UPDATE public.jobs SET title='Tampered' WHERE id=$1 RETURNING id",[J]);
   assert.equal(result.rows.length,0);
 });
 await as('authenticated',W);
 await check('worker can apply and only own application is visible',async()=>{
   await q("INSERT INTO public.applications(job_id,worker_id,cover_message) VALUES($1,$2,'Synthetic application')",[J,W]);
   assert.equal((await q('SELECT id FROM public.applications WHERE job_id=$1',[J])).rows.length,1);
 });
 await as('authenticated',X);
 await check('unrelated worker cannot see application',async()=>assert.equal((await q('SELECT id FROM public.applications WHERE job_id=$1',[J])).rows.length,0));
 await as('authenticated',A);
 await q("INSERT INTO public.jobs(id,recruiter_id,title,description,status,custom_category,work_mode,country_code,resume_requirement) VALUES ($1,$2,'Farm Coordinator','Synthetic test description','PUBLISHED','Agriculture','ONSITE','IN','MANDATORY')",[J2,A]);
 await as('authenticated',W);
 const resumePath=W+'/resume.pdf';
 await q("INSERT INTO storage.objects(bucket_id,name) VALUES('resumes',$1)",[resumePath]);
 await q("INSERT INTO public.resumes(id,worker_id,file_name,storage_path) VALUES($1,$2,'resume.pdf',$3)",[R,W,resumePath]);
 await check('mandatory resume blocks application without evidence',async()=>assert.rejects(q('INSERT INTO public.applications(job_id,worker_id) VALUES($1,$2)',[J2,W]),e=>e.code==='42501'));
 await as('authenticated',X);
 await check('another worker cannot attach or inspect the private resume',async()=>{
   assert.equal((await q('SELECT id FROM public.resumes WHERE id=$1',[R])).rows.length,0);
   assert.equal((await q('SELECT public.owns_application_resume($1) AS owns',[R])).rows[0].owns,false);
   await assert.rejects(q('INSERT INTO public.applications(job_id,worker_id,resume_id) VALUES($1,$2,$3)',[J2,X,R]),e=>e.code==='42501');
 });
 await as('authenticated',W);
 await check('worker can attach their own required resume',async()=>{
   await q('INSERT INTO public.applications(job_id,worker_id,resume_id) VALUES($1,$2,$3)',[J2,W,R]);
   assert.equal((await q('SELECT public.owns_application_resume($1) AS owns',[R])).rows[0].owns,true);
 });
 await as('authenticated',A);
 await check('own recruiting recipient can read resume shared through application',async()=>{
   assert.equal((await q('SELECT id FROM public.resumes WHERE id=$1',[R])).rows.length,1);
   assert.equal((await q("SELECT id FROM storage.objects WHERE bucket_id='resumes' AND name=$1",[resumePath])).rows.length,1);
 });
 await as('authenticated',B);
 await check('unrelated recruiter cannot access shared resume',async()=>{
   assert.equal((await q('SELECT id FROM public.resumes WHERE id=$1',[R])).rows.length,0);
   assert.equal((await q("SELECT id FROM storage.objects WHERE bucket_id='resumes' AND name=$1",[resumePath])).rows.length,0);
 });
 await as('authenticated',W);
 await q('INSERT INTO public.conversations(id,job_id,worker_id,recruiter_id) VALUES($1,$2,$3,$4)',[C,J,W,A]);
 await q("INSERT INTO public.messages(conversation_id,sender_id,message_content) VALUES($1,$2,'Synthetic private message')",[C,W]);
 await as('authenticated',X);
 await check('unrelated worker cannot read or send private messages',async()=>{
   assert.equal((await q('SELECT id FROM public.messages WHERE conversation_id=$1',[C])).rows.length,0);
   await assert.rejects(q("INSERT INTO public.messages(conversation_id,sender_id,message_content) VALUES($1,$2,'Bad')",[C,X]),e=>e.code==='42501');
 });
 await as('authenticated',W);
 await check('worker can explicitly opt in to email, cannot query queue',async()=>{
   await q("INSERT INTO public.notification_preferences(user_id,email_opt_in,email_enabled,frequency) VALUES($1,true,true,'INSTANT')",[W]);
   await assert.rejects(q('SELECT * FROM public.notification_email_outbox'),e=>e.code==='42501');
   await assert.rejects(q('SELECT * FROM public.claim_notification_emails(5)'),e=>e.code==='42501');
 });
 await service();
 await q("INSERT INTO public.notifications(id,user_id,notification_type,title,message) VALUES($1,$2,'NEW_MESSAGE','Synthetic','Private synthetic contents')",[N,W]);
 await q("INSERT INTO public.notifications(user_id,notification_type,title,message) VALUES($1,'NEW_MESSAGE','Synthetic','No consent')",[X]);
 await check('email outbox queues only opt-in',async()=>{
   const rows=await q('SELECT notification_id,status FROM public.notification_email_outbox');
   assert.deepEqual(rows.rows,[{notification_id:N,status:'PENDING'}]);
 });
 await as('authenticated',X);
 await check('notifications RLS hides another user',async()=>assert.equal((await q('SELECT id FROM public.notifications WHERE id=$1',[N])).rows.length,0));
 await service();
 await check('outbox claims once and enforces lease token',async()=>{
   const claimed=(await q('SELECT * FROM public.claim_notification_emails(5)')).rows;
   assert.equal(claimed.length,1);
   assert.equal((await q('SELECT * FROM public.claim_notification_emails(5)')).rows.length,0);
   const wrong=await q("SELECT public.finish_notification_email($1,gen_random_uuid(),'ACCEPTED','TEST') AS ok",[N]);
   assert.equal(wrong.rows[0].ok,false);
   const done=await q("SELECT public.finish_notification_email($1,$2,'ACCEPTED','TEST') AS ok",[N,claimed[0].lease_token]);
   assert.equal(done.rows[0].ok,true);
   assert.equal((await q('SELECT * FROM public.claim_notification_emails(5)')).rows.length,0);
 });
 await as('authenticated',X);
 await check('self-scoped workspace activation permits duplicate-safe recruiter role and profile',async()=>{
   for(let i=0;i<2;i++){
     await q("INSERT INTO public.user_roles(user_id,role) VALUES ($1,'RECRUITER') ON CONFLICT(user_id,role) DO NOTHING",[X]);
     await q("INSERT INTO public.recruiter_profiles(user_id,recruiter_type) VALUES ($1,'INDIVIDUAL') ON CONFLICT(user_id) DO NOTHING",[X]);
   }
   assert.equal((await q("SELECT role FROM public.user_roles WHERE user_id=$1 AND role='RECRUITER'",[X])).rows.length,1);
   assert.equal((await q("SELECT recruiter_type FROM public.recruiter_profiles WHERE user_id=$1",[X])).rows[0].recruiter_type,'INDIVIDUAL');
 });
 await check('workspace activation cannot grant admin or roles to other users',async()=>{
   await assert.rejects(q("INSERT INTO public.user_roles(user_id,role) VALUES ($1,'ADMIN') ON CONFLICT(user_id,role) DO NOTHING",[X]),e=>e.code==='42501');
   await assert.rejects(q("INSERT INTO public.user_roles(user_id,role) VALUES ($1,'RECRUITER') ON CONFLICT(user_id,role) DO NOTHING",[W]),e=>e.code==='42501');
 });
 await check('onboarding cannot complete without real catalogue selections',async()=>{
   await assert.rejects(q("UPDATE public.profiles SET onboarding_completed_at=now() WHERE id=$1",[X]),e=>e.message.includes('skill') && e.message.includes('interest'));
 });

 // Pass 10: transactional account and admin workflows in actual SQL (offline fixtures only).
 const Y='cccccccc-cccc-4ccc-8ccc-cccccccccccc', Z='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 await service();
 await q("INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES ($1,'synthetic-y@example.test','{}')",[Y]);
 await q("INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES ($1,'synthetic-z@example.test','{}')",[Z]);
 const skillIds=(await q('SELECT id FROM public.skills ORDER BY name LIMIT 2')).rows.map(r=>r.id);
 const interestIds=(await q('SELECT id FROM public.interests ORDER BY name LIMIT 2')).rows.map(r=>r.id);
 const categoryId=(await q('SELECT id FROM public.job_categories WHERE is_active LIMIT 1')).rows[0]?.id;
 assert.equal(skillIds.length,2); assert.equal(interestIds.length,2);
 const onboard={fullName:'Synthetic Y',phone:'12345',selectedSkills:[{skill_id:skillIds[0],skill_level:'INTERMEDIATE'}],
   selectedInterestIds:[interestIds[0]],enableWorker:true,enableRecruiter:true,experienceYears:2,preferredLanguage:'en',
   preferredCountry:'IN',preferredCity:'Test City',preferredJobTypes:['FULL_TIME'],willingToRelocate:false,workerBio:'Test',
   selectedCategoryIds:categoryId?[categoryId]:[],availabilityStatus:'AVAILABLE',recruiterType:'INDIVIDUAL',recruiterCountry:'IN'};
 await as('authenticated',Y);
 await check('onboarding RPC rejects injected user identity and missing catalogue selections',async()=>{
   await assert.rejects(q('SELECT public.save_my_onboarding($1)',[JSON.stringify({...onboard,userId:Z})]),e=>e.code==='22023');
   await assert.rejects(q('SELECT public.save_my_onboarding($1)',[JSON.stringify({...onboard,selectedInterestIds:[]})]),e=>e.code==='22023');
   await assert.rejects(q('SELECT public.save_my_onboarding($1)',[JSON.stringify({...onboard,selectedSkills:[{skill_id:Z}]})]),e=>e.code==='22023');
 });
 await check('onboarding late failure rolls back skills, profile and workspace writes',async()=>{
   await assert.rejects(q('SELECT public.save_my_onboarding($1)',[JSON.stringify({...onboard,availabilityStatus:'AVAILABLE_FROM_DATE',availableFrom:'bad date'})]),e=>['22007','22008'].includes(e.code));
   assert.equal((await q('SELECT * FROM public.user_skills WHERE user_id=$1',[Y])).rows.length,0);
   assert.equal((await q('SELECT * FROM public.worker_profiles WHERE user_id=$1',[Y])).rows.length,0);
   assert.equal((await q('SELECT onboarding_completed_at FROM public.profiles WHERE id=$1',[Y])).rows[0].onboarding_completed_at,null);
 });
 await check('onboarding retry is duplicate-safe and replaces actual self-scoped selections',async()=>{
   for(let i=0;i<2;i++) assert.ok((await q('SELECT public.save_my_onboarding($1) AS completed',[JSON.stringify(onboard)])).rows[0].completed);
   assert.equal((await q('SELECT * FROM public.worker_availability WHERE worker_id=$1',[Y])).rows.length,1);
   assert.equal((await q("SELECT * FROM public.saved_searches WHERE user_id=$1 AND search_name='Onboarding Category Preferences'",[Y])).rows.length,categoryId?1:0);
   assert.equal((await q('SELECT * FROM public.user_roles WHERE user_id=$1',[Y])).rows.length,2);
   assert.equal((await q('SELECT * FROM public.recruiter_profiles WHERE user_id=$1',[Y])).rows.length,1);
   await q('SELECT public.save_my_onboarding($1)',[JSON.stringify({...onboard,selectedSkills:[{skill_id:skillIds[1]}],selectedInterestIds:[interestIds[1]]})]);
   assert.deepEqual((await q('SELECT skill_id FROM public.user_skills WHERE user_id=$1',[Y])).rows,[{skill_id:skillIds[1]}]);
   assert.ok((await q('SELECT onboarding_completed_at FROM public.profiles WHERE id=$1',[Y])).rows[0].onboarding_completed_at);
 });
 await check('workspace RPC rejects ADMIN, ignores duplicate requests and preserves existing profile',async()=>{
   await assert.rejects(q("SELECT public.activate_my_workspace('ADMIN')"),e=>e.code==='22023');
   await q("UPDATE public.recruiter_profiles SET business_name='Preserve me' WHERE user_id=$1",[Y]);
   await q("SELECT public.activate_my_workspace('RECRUITER')");
   await q("SELECT public.activate_my_workspace('RECRUITER')");
   assert.equal((await q('SELECT business_name FROM public.recruiter_profiles WHERE user_id=$1',[Y])).rows[0].business_name,'Preserve me');
   assert.equal((await q("SELECT role FROM public.user_roles WHERE user_id=$1 AND role='RECRUITER'",[Y])).rows.length,1);
 });
 await as('anon');
 await check('anonymous users cannot call the account functions',async()=>{
   await assert.rejects(q("SELECT public.activate_my_workspace('RECRUITER')"),e=>e.code==='42501');
   await assert.rejects(q('SELECT public.save_my_onboarding($1)',[JSON.stringify(onboard)]),e=>e.code==='42501');
 });
 await service();
 await check('admin review transaction cannot be invoked with a nonadmin actor',async()=>{
   await assert.rejects(q("SELECT public.admin_review_verification($1,$2,'VERIFIED',NULL,NULL)",[X,V]),e=>e.code==='42501');
 });
 const newReview=(await q("INSERT INTO public.verification_records(user_id,verification_type,verification_status,document_path,evidence_files,submission_payload) VALUES($1,'COMBINED_RECRUITER_VERIFICATION','PENDING','test.pdf',$2,$3) RETURNING id",[Y,JSON.stringify([{path:'test.pdf'}]),JSON.stringify({evidenceUploadComplete:true,recruiterType:'INDIVIDUAL',countryCode:'IN'})])).rows[0].id;
 await check('combined submission synchronizes the profile as pending',async()=>{
   assert.equal((await q('SELECT verification_status FROM public.recruiter_profiles WHERE user_id=$1',[Y])).rows[0].verification_status,'PENDING');
 });
 await as('authenticated',U);
 await check('authenticated admin cannot bypass the transactional server review',async()=>{
   await assert.rejects(q("SELECT public.admin_review_verification($1,$2,'VERIFIED',NULL,NULL)",[U,newReview]),e=>e.code==='42501');
   await assert.rejects(q("UPDATE public.recruiter_profiles SET verification_status='VERIFIED' WHERE user_id=$1",[Y]),e=>e.code==='42501');
 });
 await service();
 await check('review cannot approve stale profile evidence or expired dates',async()=>{
   await q("UPDATE public.recruiter_profiles SET country_code='US' WHERE user_id=$1",[Y]);
   await assert.rejects(q("SELECT public.admin_review_verification($1,$2,'VERIFIED',NULL,NULL)",[U,newReview]),e=>e.code==='55000');
   await q("UPDATE public.recruiter_profiles SET country_code='IN' WHERE user_id=$1",[Y]);
   await assert.rejects(q("SELECT public.admin_review_verification($1,$2,'VERIFIED',NULL,now()-interval '1 day')",[U,newReview]),e=>e.code==='22023');
 });
 // Force a late audit insertion failure in the disposable database. This proves actual rollback.
 await db.exec('RESET ROLE');
 await db.exec("ALTER TABLE public.audit_logs ADD CONSTRAINT test_reject_review CHECK(action <> 'ADMIN_VERIFICATION_DECISION') NOT VALID");
 await service();
 await check('late audit failure rolls back decision, profile and notification',async()=>{
   await assert.rejects(q("SELECT public.admin_review_verification($1,$2,'VERIFIED','Test',NULL)",[U,newReview]),e=>e.code==='23514');
   assert.equal((await q('SELECT verification_status FROM public.verification_records WHERE id=$1',[newReview])).rows[0].verification_status,'PENDING');
   assert.equal((await q('SELECT verification_status FROM public.recruiter_profiles WHERE user_id=$1',[Y])).rows[0].verification_status,'PENDING');
   assert.equal((await q("SELECT * FROM public.notifications WHERE user_id=$1 AND notification_type='VERIFICATION_UPDATE'",[Y])).rows.length,0);
 });
 await db.exec('RESET ROLE');
 await db.exec('ALTER TABLE public.audit_logs DROP CONSTRAINT test_reject_review');
 await service();
 await check('review commits approval, profile, single audit and notification and retries safely',async()=>{
   for(let i=0;i<2;i++){
     const data=(await q("SELECT public.admin_review_verification($1,$2,'VERIFIED','Test',NULL) AS result",[U,newReview])).rows[0].result;
     assert.equal(data.verification_status,'VERIFIED'); assert.ok(data.expires_at);
   }
   assert.equal((await q('SELECT verification_status FROM public.recruiter_profiles WHERE user_id=$1',[Y])).rows[0].verification_status,'VERIFIED');
   assert.equal((await q("SELECT * FROM public.audit_logs WHERE entity_id=$1 AND action='ADMIN_VERIFICATION_DECISION'",[newReview])).rows.length,1);
   assert.equal((await q("SELECT * FROM public.notifications WHERE user_id=$1 AND notification_type='VERIFICATION_UPDATE'",[Y])).rows.length,1);
   await assert.rejects(q("SELECT public.admin_review_verification($1,$2,'REJECTED','Different decision',NULL)",[U,newReview]),e=>e.code==='55000');
 });
 await check('review expiration is atomic and notification opt-out is honored',async()=>{
   await q("INSERT INTO public.notification_preferences(user_id,trust_safety_enabled) VALUES($1,false) ON CONFLICT(user_id) DO UPDATE SET trust_safety_enabled=false",[Y]);
   const result=(await q("SELECT public.admin_review_verification($1,$2,'EXPIRED',NULL,NULL) AS result",[U,newReview])).rows[0].result;
   assert.equal(result.verification_status,'EXPIRED');
   assert.equal((await q('SELECT verification_status FROM public.recruiter_profiles WHERE user_id=$1',[Y])).rows[0].verification_status,'EXPIRED');
   assert.equal((await q("SELECT * FROM public.audit_logs WHERE entity_id=$1 AND action='ADMIN_VERIFICATION_DECISION'",[newReview])).rows.length,2);
   assert.equal((await q("SELECT * FROM public.notifications WHERE user_id=$1 AND notification_type='VERIFICATION_UPDATE'",[Y])).rows.length,1);
 });

 // Pass 10 Web Push: fake device IDs/keys, no provider network access.
 await service();
 const endpoint='https://fcm.googleapis.com/fcm/send/synthetic_y';
 const publicKey='A'.repeat(87),authKey='A'.repeat(22);
 await q("UPDATE public.notification_preferences SET push_enabled=true,frequency='INSTANT' WHERE user_id=$1",[Y]);
 await q("INSERT INTO public.notification_preferences(user_id,push_enabled,frequency) VALUES($1,true,'INSTANT') ON CONFLICT(user_id) DO UPDATE SET push_enabled=true,frequency='INSTANT'",[Z]);
 await check('default push preference without explicit registered device queues nothing',async()=>{
   const nid=(await q("INSERT INTO public.notifications(user_id,notification_type,title,message) VALUES($1,'NEW_MESSAGE','Test','Test') RETURNING id",[Z])).rows[0].id;
   assert.equal((await q('SELECT * FROM public.notification_push_outbox WHERE notification_id=$1',[nid])).rows.length,0);
 });
 let device;
 await check('push registration is idempotent and cannot be claimed by another account',async()=>{
   device=(await q('SELECT public.register_notification_push_device($1,$2,$3,$4) AS id',[Y,endpoint,publicKey,authKey])).rows[0].id;
   assert.equal((await q('SELECT public.register_notification_push_device($1,$2,$3,$4) AS id',[Y,endpoint,publicKey,authKey])).rows[0].id,device);
   await assert.rejects(q('SELECT public.register_notification_push_device($1,$2,$3,$4)',[Z,endpoint,publicKey,authKey]),e=>e.code==='55000');
   assert.equal((await q('SELECT user_id FROM public.notification_push_devices WHERE id=$1',[device])).rows[0].user_id,Y);
 });
 await as('authenticated',Y);
 await check('device keys, outbox and send RPC are inaccessible to ordinary users',async()=>{
   await assert.rejects(q('SELECT * FROM public.notification_push_devices'),e=>e.code==='42501');
   await assert.rejects(q('SELECT * FROM public.notification_push_outbox'),e=>e.code==='42501');
   await assert.rejects(q('SELECT public.register_notification_push_device($1,$2,$3,$4)',[Y,endpoint,publicKey,authKey]),e=>e.code==='42501');
   await assert.rejects(q('SELECT public.claim_notification_push(5)'),e=>e.code==='42501');
 });
 await service();
 let pushNotice;
 await check('explicit device consent queues only own notification and claims once',async()=>{
   pushNotice=(await q("INSERT INTO public.notifications(user_id,notification_type,title,message) VALUES($1,'NEW_MESSAGE','Test','Test') RETURNING id",[Y])).rows[0].id;
   assert.deepEqual((await q('SELECT notification_id,device_id,status FROM public.notification_push_outbox')).rows,[{notification_id:pushNotice,device_id:device,status:'PENDING'}]);
   const claim=(await q('SELECT * FROM public.claim_notification_push(10)')).rows;
   assert.equal(claim.length,1);
   assert.equal((await q('SELECT * FROM public.claim_notification_push(10)')).rows.length,0);
   assert.equal((await q("SELECT public.finish_notification_push($1,$2,gen_random_uuid(),'ACCEPTED','TEST',0) AS ok",[pushNotice,device])).rows[0].ok,false);
   assert.equal((await q("SELECT public.finish_notification_push($1,$2,$3,'ACCEPTED','TEST',0) AS ok",[pushNotice,device,claim[0].lease_token])).rows[0].ok,true);
 });
 await check('push opt-out cancels pending work and new notices do not queue',async()=>{
   const nid=(await q("INSERT INTO public.notifications(user_id,notification_type,title,message) VALUES($1,'NEW_MESSAGE','Test','Test') RETURNING id",[Y])).rows[0].id;
   await q('UPDATE public.notification_preferences SET push_enabled=false WHERE user_id=$1',[Y]);
   assert.equal((await q('SELECT status FROM public.notification_push_outbox WHERE notification_id=$1',[nid])).rows[0].status,'SKIPPED');
   await assert.rejects(q('SELECT public.register_notification_push_device($1,$2,$3,$4)',[Y,endpoint,publicKey,authKey]),e=>e.code==='55000');
   const other=(await q("INSERT INTO public.notifications(user_id,notification_type,title,message) VALUES($1,'NEW_MESSAGE','Test','Test') RETURNING id",[Y])).rows[0].id;
   assert.equal((await q('SELECT * FROM public.notification_push_outbox WHERE notification_id=$1',[other])).rows.length,0);
   assert.equal((await q('SELECT * FROM public.claim_notification_push(10)')).rows.length,0);
   await q('UPDATE public.notification_preferences SET push_enabled=true WHERE user_id=$1',[Y]);
   assert.equal((await q('SELECT * FROM public.claim_notification_push(10)')).rows.length,0);
 });
 await check('removing a push device cascades its queue and not in-app notification records',async()=>{
   await q('DELETE FROM public.notification_push_devices WHERE id=$1 AND user_id=$2',[device,Y]);
   assert.equal((await q('SELECT * FROM public.notification_push_outbox WHERE device_id=$1',[device])).rows.length,0);
   assert.equal((await q('SELECT id FROM public.notifications WHERE id=$1',[pushNotice])).rows.length,1);
 });
 await db.exec('RESET ROLE');
 await check('read-only staging metadata diagnostic executes without mutations',async()=>{
   await db.exec(await readFile(fileURLToPath(new URL('../diagnostics/027_029_read_only_readiness.sql',import.meta.url)),'utf8'));
 });
 await service();
 await check('worldwide map RPC: >200 groups truncation, viewport accuracy, unlocated drilldown, IDL wrapping, remote honesty, salary filters & strict validation',async()=>{
   const mapRec=A;
   const mapViewer='f2222222-2222-4222-8222-222222222222';
   await q('INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES($1,$2,$3) ON CONFLICT (id) DO NOTHING',[mapViewer,'mapview@example.test','{}']);
   await q("INSERT INTO public.user_roles(user_id,role) VALUES($1,'JOB_SEEKER') ON CONFLICT (user_id,role) DO NOTHING",[mapViewer]);

   await db.exec('RESET ROLE');
   await db.exec('ALTER TABLE public.jobs DISABLE TRIGGER USER');
   try {
     // 15 Hyderabad INR MONTHLY jobs (salary 18000-24000)
     for(let i=0;i<15;i++){
       await q(`INSERT INTO public.jobs(recruiter_id,title,description,custom_category,work_mode,employment_type,country_code,state_region,city,locality,salary_min,salary_max,currency_code,payment_frequency,latitude,longitude,status,vacancies)
         VALUES($1,$2,'Field role','Software','ONSITE','FULL_TIME','IN','Telangana','Hyderabad','Madhapur',18000,24000,'INR','MONTHLY',$3,$4,'PUBLISHED',2)`,
         [mapRec,'IN Hyd Job '+i,17.448+(i*0.001),78.391+(i*0.001)]);
     }
     // 5 Bengaluru USD YEARLY jobs (verifies currency/frequency separation)
     for(let i=0;i<5;i++){
       await q(`INSERT INTO public.jobs(recruiter_id,title,description,custom_category,work_mode,employment_type,country_code,state_region,city,locality,salary_min,salary_max,currency_code,payment_frequency,latitude,longitude,status,vacancies)
         VALUES($1,$2,'Tech role','Software','HYBRID','FULL_TIME','IN','Karnataka','Bengaluru','Indiranagar',18000,24000,'USD','YEARLY',$3,$4,'PUBLISHED',1)`,
         [mapRec,'IN Blr USD Job '+i,12.971+(i*0.002),77.641+(i*0.002)]);
     }
     // 2 US jobs without coordinates (counted in US/California drilldown, NEVER in zoomed bbox total_in_view)
     for(let i=0;i<2;i++){
       await q(`INSERT INTO public.jobs(recruiter_id,title,description,custom_category,work_mode,employment_type,country_code,state_region,city,status,vacancies)
         VALUES($1,$2,'US role','Software','ONSITE','CONTRACT','US','California','San Jose','PUBLISHED',1)`,
         [mapRec,'US Job '+i]);
     }
     // 2 remote jobs with country_code='IN' (even though text says "worldwide", MUST NOT infer worldwide!)
     for(let i=0;i<2;i++){
       await q(`INSERT INTO public.jobs(recruiter_id,title,description,custom_category,work_mode,employment_type,country_code,status,vacancies)
         VALUES($1,$2,'Worldwide remote role','Software','REMOTE','FULL_TIME','IN','PUBLISHED',1)`,
         [mapRec,'Remote IN Job '+i]);
     }
     // 1 remote job with NULL country_code (unspecified)
     await q(`INSERT INTO public.jobs(recruiter_id,title,description,custom_category,work_mode,employment_type,status,vacancies)
       VALUES($1,'Remote Unspecified','Remote work','Software','REMOTE','FULL_TIME','PUBLISHED',1)`,[mapRec]);
     // 2 IDL-straddling jobs: Fiji (+178.065) and Samoa (-172.104)
     await q(`INSERT INTO public.jobs(recruiter_id,title,description,custom_category,work_mode,employment_type,country_code,state_region,city,latitude,longitude,status,vacancies)
       VALUES($1,'Fiji Port Job','Pacific role','Software','ONSITE','FULL_TIME','FJ','Central','Suva',-18.1416,178.4419,'PUBLISHED',1),
             ($1,'Samoa Dock Job','Pacific role','Software','ONSITE','FULL_TIME','WS','Upolu','Apia',-13.8333,-171.7667,'PUBLISHED',1)`,[mapRec]);
     // 215 distinct cities in Rajasthan (tests >200 bucket truncation accuracy!)
     for(let i=1;i<=215;i++){
       await q(`INSERT INTO public.jobs(recruiter_id,title,description,custom_category,work_mode,employment_type,country_code,state_region,city,latitude,longitude,status,vacancies)
         VALUES($1,$2,'Regional role','Software','ONSITE','FULL_TIME','IN','Rajasthan',$3,$4,$5,'PUBLISHED',1)`,
         [mapRec,'RJ Job '+i,'City-'+String(i).padStart(3,'0'),26.0+(i*0.005),74.0+(i*0.005)]);
     }
     // 1 draft job (excluded everywhere)
     await q(`INSERT INTO public.jobs(recruiter_id,title,description,custom_category,work_mode,country_code,state_region,city,status,vacancies)
       VALUES($1,'Draft Hidden','Should not count','Software','ONSITE','IN','Telangana','Hyderabad','DRAFT',5)`,[mapRec]);
   } finally {
     await db.exec('ALTER TABLE public.jobs ENABLE TRIGGER USER');
   }

   // Unauthenticated / anon rejected
   await as('anon','');
   await assert.rejects(q("SELECT public.get_worldwide_job_map('country',-90,-180,90,180,'{}'::jsonb,50)"),e=>e.code==='42501');

   await as('authenticated',mapViewer);
   // Input validation guards
   await assert.rejects(q("SELECT public.get_worldwide_job_map('district',-90,-180,90,180,'{}'::jsonb,50)"),e=>e.code==='22023');
   await assert.rejects(q("SELECT public.get_worldwide_job_map('country',-90,-180,90,180,'{}'::jsonb,201)"),e=>e.code==='22023');
   await assert.rejects(q("SELECT public.get_worldwide_job_map('country',40,-180,10,180,'{}'::jsonb,50)"),e=>e.code==='22023');
   await assert.rejects(q("SELECT public.get_worldwide_job_map('country',-90,-180,90,180,$1::jsonb,50)",[JSON.stringify({salaryMin:'50000',salaryMax:'20000'})]),e=>e.code==='22023');
   await assert.rejects(q("SELECT public.get_worldwide_job_map('country',-90,-180,90,180,$1::jsonb,50)",[JSON.stringify({countryCode:'IND'})]),e=>e.code==='22023');

   // World view counts & non-mappable separation
   const world=(await q("SELECT public.get_worldwide_job_map('country',-90,-180,90,180,'{}'::jsonb,50) AS res")).rows[0].res;
   assert.equal(world.district_available,false);
   assert.ok(world.non_mappable_jobs>=2,'Unlocated US jobs must be tracked in non_mappable_jobs');
   assert.ok(world.remote_jobs>=3,'Remote jobs must be tracked separately');
   const usBucket=world.buckets.find(b=>b.country_code==='US');
   assert.equal(usBucket.count,2);
   assert.equal(usBucket.coord_count,0);
   assert.equal(usBucket.non_mappable_count,2);
   assert.equal(usBucket.lat,null);

   // >200 geographical groups truncation check (215 Rajasthan cities, limit=200)
   const rjCities=(await q("SELECT public.get_worldwide_job_map('city',-90,-180,90,180,$1::jsonb,200) AS res",[JSON.stringify({countryCode:'IN',stateRegion:'Rajasthan'})])).rows[0].res;
   assert.equal(rjCities.total_buckets,215,'total_buckets must be calculated BEFORE LIMIT');
   assert.equal(rjCities.returned_buckets,200,'returned_buckets must equal LIMIT');
   assert.equal(rjCities.truncated_buckets,15,'truncated_buckets must equal 215 - 200');
   assert.equal(rjCities.truncated,true);

   // Zoomed viewport excludes unlocated US jobs from total_in_view
   const hydOnly=(await q("SELECT public.get_worldwide_job_map('jobs',17.0,78.0,18.0,79.0,'{}'::jsonb,100) AS res")).rows[0].res;
   assert.equal(hydOnly.total_in_view,15);
   assert.equal(hydOnly.returned_street_jobs,15);
   assert.equal(hydOnly.truncated_street_jobs,0);
   assert.equal(hydOnly.jobs.some(j=>j.work_mode==='REMOTE'),false);
   assert.equal(hydOnly.jobs.some(j=>j.country_code==='US'),false);

   // Explicit US region drilldown includes unlocated California jobs honestly
   const usStates=(await q("SELECT public.get_worldwide_job_map('state',24,-125,50,-66,$1::jsonb,50) AS res",[JSON.stringify({countryCode:'US'})])).rows[0].res;
   assert.equal(usStates.total_in_view,0,'Unlocated US jobs must NOT be counted as mappable viewport pins');
   assert.equal(usStates.unlocated_matching_region,2,'Explicit US drilldown must report 2 unlocated region jobs');
   assert.equal(usStates.buckets.find(b=>b.state_region==='California').count,2);

   // IDL / Antimeridian crossing (170°E to 170°W) finds BOTH Fiji (+178.4) and Samoa (-171.8), NOT India (+78.4)
   const idl=(await q("SELECT public.get_worldwide_job_map('jobs',-25,170,-10,-170,'{}'::jsonb,50) AS res")).rows[0].res;
   assert.equal(idl.total_in_view,2,'IDL crossing bbox must capture both Fiji and Samoa');
   assert.deepEqual(idl.jobs.map(j=>j.country_code).sort(),['FJ','WS']);

   // Wrapped full-world span (-200 to +200) captures everything mappable
   const wrappedFull=(await q("SELECT public.get_worldwide_job_map('jobs',-90,-200,90,200,'{}'::jsonb,200) AS res")).rows[0].res;
   assert.ok(wrappedFull.total_in_view>=237,'Wrapped >=360 longitude span must act as full world');
   assert.equal(wrappedFull.truncated,true);

   // Honest remote scope: worldwide MUST NOT infer from free-text or employer country
   const remWorld=(await q("SELECT public.get_worldwide_job_map('country',-90,-180,90,180,$1::jsonb,50) AS res",[JSON.stringify({workMode:'REMOTE',remoteScope:'worldwide'})])).rows[0].res;
   assert.equal(remWorld.total_jobs,0,'Unstructured worldwide remote filter must return 0 without fake inference');
   assert.ok(remWorld.remote_scope_note);

   const remCountry=(await q("SELECT public.get_worldwide_job_map('country',-90,-180,90,180,$1::jsonb,50) AS res",[JSON.stringify({workMode:'REMOTE',remoteScope:'country'})])).rows[0].res;
   assert.equal(remCountry.total_jobs,2);

   const remUnspec=(await q("SELECT public.get_worldwide_job_map('country',-90,-180,90,180,$1::jsonb,50) AS res",[JSON.stringify({workMode:'REMOTE',remoteScope:'unspecified'})])).rows[0].res;
   assert.equal(remUnspec.total_jobs,1);

   // Salary / currency / frequency / disclosedOnly consistency
   const inrMonthly=(await q("SELECT public.get_worldwide_job_map('country',-90,-180,90,180,$1::jsonb,50) AS res",[JSON.stringify({currencyCode:'INR',paymentFrequency:'MONTHLY',salaryMin:'18000',salaryMax:'25000',disclosedSalaryOnly:true})])).rows[0].res;
   assert.equal(inrMonthly.total_jobs,15,'INR MONTHLY 18k-25k must exclude USD YEARLY jobs');

   const usdYearly=(await q("SELECT public.get_worldwide_job_map('country',-90,-180,90,180,$1::jsonb,50) AS res",[JSON.stringify({currencyCode:'USD',paymentFrequency:'YEARLY',disclosedSalaryOnly:true})])).rows[0].res;
   assert.equal(usdYearly.total_jobs,5,'USD YEARLY must count exactly 5');
 });
 await check('two-session real-time job lifecycle: publication membership, publish, relocate, fill, close, unpublish & delete reflect immediately for job seeker',async()=>{
   // 1. Confirm migration 033 registered public.jobs in supabase_realtime
   await db.exec('RESET ROLE');
   const pubRows=(await q("SELECT tablename FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='jobs'")).rows;
   assert.equal(pubRows.length,1,'public.jobs must be included in supabase_realtime publication');

   const recId=A;
   const seekerId='f2222222-2222-4222-8222-222222222222';
   const liveJobId='f3333333-3333-4333-8333-333333333333';

   // Session 2 (Job Seeker) baseline in Pune/Mumbai region
   await as('authenticated',seekerId);
   const baselinePune=(await q("SELECT public.get_worldwide_job_map('jobs',18.2,73.5,18.9,74.2,'{}'::jsonb,50) AS res")).rows[0].res;
   assert.equal(baselinePune.total_in_view,0);

   // Session 1 (Recruiter) publishes authorized job in Pune
   await db.exec('RESET ROLE');
   await db.exec('ALTER TABLE public.jobs DISABLE TRIGGER USER');
   try {
     await q(`INSERT INTO public.jobs(id,recruiter_id,title,description,custom_category,work_mode,employment_type,country_code,state_region,city,locality,latitude,longitude,status,vacancies,filled_vacancies)
       VALUES($1,$2,'Pune Solar Tech','Live sync test','Software','ONSITE','FULL_TIME','IN','Maharashtra','Pune','Hinjewadi',18.5913,73.7389,'PUBLISHED',1,0)`,[liveJobId,recId]);
   } finally { await db.exec('ALTER TABLE public.jobs ENABLE TRIGGER USER'); }

   // Job Seeker sees Pune pin & updated city count
   await as('authenticated',seekerId);
   const afterPub=(await q("SELECT public.get_worldwide_job_map('jobs',18.2,73.5,18.9,74.2,'{}'::jsonb,50) AS res")).rows[0].res;
   assert.equal(afterPub.total_in_view,1);
   assert.equal(afterPub.jobs[0].id,liveJobId);

   // Recruiter edits job location -> Mumbai
   await db.exec('RESET ROLE');
   await db.exec('ALTER TABLE public.jobs DISABLE TRIGGER USER');
   try {
     await q("UPDATE public.jobs SET city='Mumbai',locality='Andheri',latitude=19.1136,longitude=72.8697 WHERE id=$1",[liveJobId]);
   } finally { await db.exec('ALTER TABLE public.jobs ENABLE TRIGGER USER'); }

   // Job Seeker sees Pune cleared (0) and Mumbai updated (1)
   await as('authenticated',seekerId);
   assert.equal((await q("SELECT public.get_worldwide_job_map('jobs',18.2,73.5,18.9,74.2,'{}'::jsonb,50) AS res")).rows[0].res.total_in_view,0);
   assert.equal((await q("SELECT public.get_worldwide_job_map('jobs',18.9,72.6,19.3,73.1,'{}'::jsonb,50) AS res")).rows[0].res.total_in_view,1);

   // Recruiter marks job FILLED -> disappears for Job Seeker
   await db.exec('RESET ROLE');
   await q("UPDATE public.jobs SET filled_vacancies=1 WHERE id=$1",[liveJobId]);
   await as('authenticated',seekerId);
   assert.equal((await q("SELECT public.get_worldwide_job_map('jobs',18.9,72.6,19.3,73.1,'{}'::jsonb,50) AS res")).rows[0].res.total_in_view,0);

   // Recruiter reopens & marks CLOSED -> disappears
   await db.exec('RESET ROLE');
   await q("UPDATE public.jobs SET filled_vacancies=0,status='CLOSED' WHERE id=$1",[liveJobId]);
   await as('authenticated',seekerId);
   assert.equal((await q("SELECT public.get_worldwide_job_map('jobs',18.9,72.6,19.3,73.1,'{}'::jsonb,50) AS res")).rows[0].res.total_in_view,0);

   // Recruiter marks DRAFT (unpublished) -> disappears
   await db.exec('RESET ROLE');
   await q("UPDATE public.jobs SET status='DRAFT' WHERE id=$1",[liveJobId]);
   await as('authenticated',seekerId);
   assert.equal((await q("SELECT public.get_worldwide_job_map('jobs',18.9,72.6,19.3,73.1,'{}'::jsonb,50) AS res")).rows[0].res.total_in_view,0);

   // Recruiter deletes job -> gone
   await db.exec('RESET ROLE');
   await q("DELETE FROM public.jobs WHERE id=$1",[liveJobId]);
   await as('authenticated',seekerId);
   assert.equal((await q("SELECT public.get_worldwide_job_map('jobs',18.9,72.6,19.3,73.1,'{}'::jsonb,50) AS res")).rows[0].res.total_in_view,0);
 });
 console.log('Offline SQL/RLS checks passed:',checks);
} finally { await db.close(); }
