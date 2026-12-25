import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRelease} from '../../scripts/release-check.mjs';

const front={VITE_SUPABASE_URL:'https://database.example.test',VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test_fixture',VITE_API_URL:'https://backend.example.test'};
const back={SUPABASE_URL:front.VITE_SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test_fixture',SUPABASE_SERVICE_ROLE_KEY:'sb_secret_test_fixture',CORS_ORIGIN:'https://site.example.test'};
test('release accepts appropriately scoped key formats and HTTPS origins',()=>{
 assert.deepEqual(validateRelease(front,'frontend'),[]);
 assert.deepEqual(validateRelease(back,'backend'),[]);
});
test('release refuses frontend missing keys, localhost and private credential exposure',()=>{
 assert.ok(validateRelease({},'frontend').length>=3);
 assert.ok(validateRelease({...front,VITE_API_URL:'http://localhost:5000'},'frontend').length);
 assert.ok(validateRelease({...front,VITE_API_URL:'https://backend.example.test/'},'frontend').length);
 assert.ok(validateRelease({...front,VITE_SUPABASE_PUBLISHABLE_KEY:'sb_secret_not_for_browser'},'frontend').length);
 assert.ok(validateRelease({...front,VITE_GEMINI_API_KEY:'private'},'frontend').length);
});
test('release refuses missing backend privileges, unsafe CORS and incomplete providers',()=>{
 assert.ok(validateRelease({...back,SUPABASE_SERVICE_ROLE_KEY:'sb_publishable_wrong'},'backend').length);
 assert.ok(validateRelease({...back,CORS_ORIGIN:'*'},'backend').length);
 assert.ok(validateRelease({...back,CORS_ORIGIN:'https://site.example.test/'},'backend').length);
 assert.ok(validateRelease({...back,EMAIL_DELIVERY_ENABLED:'true'},'backend').length);
 assert.ok(validateRelease({...back,WEB_PUSH_DELIVERY_ENABLED:'true'},'backend').length);
});
test('release recognizes scoped legacy JWTs without accepting the wrong role',()=>{
 const jwt=role=>'dummy.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.dummy';
 assert.deepEqual(validateRelease({...front,VITE_SUPABASE_PUBLISHABLE_KEY:jwt('anon')},'frontend'),[]);
 assert.ok(validateRelease({...front,VITE_SUPABASE_PUBLISHABLE_KEY:jwt('service_role')},'frontend').length);
});
