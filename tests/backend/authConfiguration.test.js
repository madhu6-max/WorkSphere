const test=require('node:test');
const assert=require('node:assert/strict');
const {requireAuth}=require('../../backend/src/middleware/auth');
function response(){return {statusCode:200,body:null,status(code){this.statusCode=code;return this},json(body){this.body=body;return this}}}
test('missing authentication configuration is a 503 rather than pretending a supplied JWT was checked',async()=>{
 const res=response();
 await requireAuth({headers:{authorization:'Bearer mock.jwt.token'}},res,()=>assert.fail('Unexpected authorization'));
 assert.equal(res.statusCode,503);
 assert.equal(res.body.code,'AUTH_BACKEND_NOT_CONFIGURED');
 const missing=response();
 await requireAuth({headers:{}},missing,()=>assert.fail('Unexpected authorization'));
 assert.equal(missing.statusCode,401);
});
