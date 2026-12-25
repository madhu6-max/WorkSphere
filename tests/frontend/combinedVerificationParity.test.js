import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolveClientJobRequirements, matchRecordForRequirement, mapVerificationRecordToSimpleStatus } from '../../frontend/src/features/verification/utils/contextualVerification.js';
const require=createRequire(import.meta.url);
const {resolveJobVerificationRequirements,evaluateDynamicJobVerificationCompliance}=require('../../backend/src/modules/verification/verificationRequirements.js');
const seed=readFileSync(new URL('../../supabase/migrations/015_seed_reference_catalogues.sql',import.meta.url),'utf8');
const categorySection=seed.slice(seed.indexOf('INSERT INTO public.job_categories'),seed.indexOf('ON CONFLICT (name)',seed.indexOf('INSERT INTO public.job_categories')));
const names=[...categorySection.matchAll(/^\s*\('([^']+)',/gm)].map(m=>m[1]);
test('frontend and backend category classification agree for seeded categories and work modes',()=>{
 assert.ok(names.length>=20);
 for (const categoryName of [...names,'Business','Bus driving','Spa services','Pet care','General seasonal work']) {
  for (const workMode of ['ONSITE','REMOTE','HYBRID']) {
   for(const recruiterType of ['INDIVIDUAL','BUSINESS','ORGANIZATION']){
    const context={categoryName,workMode,recruiterType,countryCode:'IN'};
    const frontend=resolveClientJobRequirements(context), backend=resolveJobVerificationRequirements(context);
    assert.equal(frontend.categoryBucket,backend.categoryBucket,categoryName);
    const a=frontend.requirements.find(x=>x.verificationType==='JOB_CATEGORY_EVIDENCE');
    const b=backend.requirements.find(x=>x.verificationType==='JOB_CATEGORY_EVIDENCE');
    assert.equal(Boolean(a),Boolean(b),categoryName+' '+workMode);
    if(a) assert.equal(a.expiryRequired,b.expiryRequired,categoryName);
   }
  }
 }
 assert.equal(resolveJobVerificationRequirements({categoryName:'Business'}).categoryBucket,'CORPORATE_DIGITAL');
});
test('combined approval scope is tied to profile country, not job country, and latest evidence wins',()=>{
 const context={categoryName:'Healthcare',workMode:'ONSITE',recruiterType:'BUSINESS',countryCode:'US',accountCountryCode:'IN'};
 const account={id:'a',verification_type:'COMBINED_RECRUITER_VERIFICATION',verification_status:'VERIFIED',created_at:'2026-01-01',submission_payload:{recruiterType:'BUSINESS',countryCode:'IN',evidenceUploadComplete:true}};
 const doc={id:'b',verification_type:'JOB_CATEGORY_EVIDENCE',verification_status:'VERIFIED',created_at:'2026-01-01',document_path:'test.pdf',expires_at:'2099-01-01',submission_payload:{countryCode:'US',categoryBucket:'HEALTHCARE'}};
 const reqs=resolveClientJobRequirements(context).requirements;
 const frontendPass=records=>reqs.every(r=>mapVerificationRecordToSimpleStatus(matchRecordForRequirement(r,records)).isApproved);
 const backendPass=records=>evaluateDynamicJobVerificationCompliance({...context,verificationRecords:records}).eligibleToPublish;
 assert.equal(frontendPass([account,doc]),true);
 assert.equal(backendPass([account,doc]),true);
 for(const invalid of [[{...account,submission_payload:{...account.submission_payload,evidenceUploadComplete:false}},doc],
  [account,{...doc,document_path:null}],
  [account,{...doc,submission_payload:{...doc.submission_payload,countryCode:'IN'}}],
  [account,doc,{...doc,id:'c',created_at:'2026-02-01',verification_status:'CHANGES_REQUESTED'}]]){
   assert.equal(frontendPass(invalid),false);
   assert.equal(backendPass(invalid),false);
 }
});
