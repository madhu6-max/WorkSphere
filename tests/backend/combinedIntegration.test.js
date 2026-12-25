const test = require('node:test');
const assert = require('node:assert/strict');
const {createHash}=require('node:crypto');
const {prepareCombinedApplication,verifyCombinedFiles}=require('../../backend/src/modules/verification/combinedVerificationService');
const {computeAggregateRecruiterStatus}=require('../../backend/src/modules/verification/recruiterVerificationService');
const {evaluateDynamicJobVerificationCompliance}=require('../../backend/src/modules/verification/verificationRequirements');
const bytes=Buffer.from('%PDF-1.4\nexample');
const file={name:'proof.pdf',kind:'IDENTITY_DOCUMENT',mime_type:'application/pdf',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
const fields={identityConfirmed:true,fullNameAsPerId:'Test Applicant',businessAddress:'Sample address',city:'Sample City'};
const profile={recruiter_type:'INDIVIDUAL',country_code:'IN'};
const prepare=()=>prepareCombinedApplication({fields,files:[file]},profile,'sample-user','sample-record');
test('combined start creates scoped manifest without personal filenames',()=> {
 const result=prepare();
 assert.equal(result.evidenceUploadComplete,false);
 assert.equal(result.manifest[0].path,'sample-user/sample-record/0.pdf');
 assert.equal(result.manifest[0].name,'identity_document.pdf');
 assert.equal(result.countryCode,'IN');
});
test('combined evidence rejects missing identity, unsupported mime, unconfirmed and duplicate identity',()=>{
 for(const files of [[],[{...file,mime_type:'text/html'}],[file,file],[{...file,size:6000000}]]) {
  assert.throws(()=>prepareCombinedApplication({fields,files},profile,'user'));
 }
 assert.throws(()=>prepareCombinedApplication({fields:{...fields,identityConfirmed:false},files:[file]},profile,'user'));
});
test('completion validates actual downloaded bytes and hash',async()=>{
 const {manifest}=prepare();
 assert.equal((await verifyCombinedFiles({download:async()=>({data:new Blob([bytes])})},manifest)).length,1);
 await assert.rejects(verifyCombinedFiles({download:async()=>({data:new Blob([Buffer.alloc(bytes.length)])})},manifest),/content/);
 await assert.rejects(verifyCombinedFiles({download:async()=>({error:{message:'missing'}})},manifest),/missing/);
});
test('latest combined record controls approval; incomplete records fail',()=>{
 const approval={id:'a',created_at:'2026-01-01',verification_type:'COMBINED_RECRUITER_VERIFICATION',verification_status:'VERIFIED',submission_payload:{evidenceUploadComplete:true}};
 assert.equal(computeAggregateRecruiterStatus([approval]).aggregateStatus,'VERIFIED');
 assert.equal(computeAggregateRecruiterStatus([approval,{...approval,id:'b',created_at:'2026-02-01',verification_status:'PENDING'}]).aggregateStatus,'PENDING');
 assert.notEqual(computeAggregateRecruiterStatus([{...approval,submission_payload:{}}]).aggregateStatus,'VERIFIED');
});
test('category evidence requires exact country, bucket, linked document and required expiry',()=>{
 const base={recruiterType:'INDIVIDUAL',countryCode:'IN',categoryName:'Healthcare',workMode:'ONSITE',nowMs:Date.parse('2026-01-01')};
 const record={id:'a',created_at:'2025-12-01',verification_type:'JOB_CATEGORY_EVIDENCE',verification_status:'VERIFIED',document_path:'user/record/doc.pdf',expires_at:'2027-01-01',submission_payload:{categoryBucket:'HEALTHCARE',countryCode:'IN'}};
 const categorySatisfied=records=>evaluateDynamicJobVerificationCompliance({...base,verificationRecords:records}).blockingRequirements.every(x=>x.verificationType!=='JOB_CATEGORY_EVIDENCE');
 assert.equal(categorySatisfied([record]),true);
 for(const bad of [{...record,document_path:null},{...record,expires_at:null},{...record,submission_payload:{categoryBucket:'HEALTHCARE'}},{...record,submission_payload:{categoryBucket:'HEALTHCARE',countryCode:'US'}}]) assert.equal(categorySatisfied([bad]),false);
});
