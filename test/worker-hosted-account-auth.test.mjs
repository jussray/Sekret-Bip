import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { authenticate } from '../worker/auth.ts';

const issuer = 'https://synthetic.invalid/auth/v1';
const secret = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
const sharedCredential = randomUUID();
const env = {SEKRET_CLIENT_TOKEN:sharedCredential,SUPABASE_URL:'https://synthetic.invalid',SUPABASE_JWT_SECRET:secret};
const req = (token,host='https://synthetic.invalid') => new Request(host+'/api/sekret/reply',{
  method:'POST',headers:token?{authorization:'Bearer '+token}:{},
});
const jwt = ({anonymous=false,expires=true}={}) => {
  const signer = new SignJWT({is_anonymous:anonymous}).setProtectedHeader({alg:'HS256'})
    .setSubject('fixture-account').setIssuer(issuer).setAudience('authenticated');
  if(expires) signer.setExpirationTime('5m');
  return signer.sign(new TextEncoder().encode(secret));
};
test('hosted API rejects the old shared credential, even when local mode is set',async()=>{
  for(const mode of ['required','dev-open',undefined]){
    const current={...env,SEKRET_AUTH_MODE:mode};
    assert.equal((await authenticate(req(sharedCredential),current)).status,403);
    assert.equal((await authenticate(req(null),current)).status,401);
  }
});
test('hosted permanent account token succeeds, anonymous and expiration-free tokens do not',async()=>{
  assert.deepEqual(await authenticate(req(await jwt()),env),{ok:true,principal:{kind:'user',userId:'fixture-account'}});
  assert.equal((await authenticate(req(await jwt({anonymous:true})),env)).status,403);
  assert.equal((await authenticate(req(await jwt({expires:false})),env)).status,403);
});
test('loopback development escape hatch remains explicit',async()=>{
  const loopback='http://localhost:8787';
  const dev={...env,SEKRET_AUTH_MODE:'dev-open'};
  assert.equal((await authenticate(req(sharedCredential,loopback),dev)).principal?.kind,'shared-token');
  assert.equal((await authenticate(req(null,loopback),dev)).principal?.kind,'shared-token');
  assert.equal((await authenticate(req(null,loopback),env)).status,401);
});

test('client transport contains no guest bearer fallback and extras cannot override identity', async () => {
  const {readFileSync}=await import('node:fs');
  const resolver=readFileSync(new URL('../src/utils/backendAuth.ts',import.meta.url),'utf8');
  const builder=readFileSync(new URL('../src/utils/env.ts',import.meta.url),'utf8');
  assert.doesNotMatch(resolver,/BACKEND_TOKEN|CF-Access-Client-Secret/);
  assert.match(resolver,/session.user.is_anonymous !== true/);
  assert.match(resolver, /catch\s*\{[^}]*console\.warn\('BACKEND_SESSION_LOOKUP_FAILED'\);\s*return '';\s*\}/);
  assert.match(builder,/name.toLowerCase\(\) !== 'authorization'/);
});


test('development auth keeps an exact loopback allowlist with a line-scoped DevSkim waiver', async () => {
  const {readFileSync}=await import('node:fs');
  const auth=readFileSync(new URL('../worker/auth.ts',import.meta.url),'utf8');
  assert.match(auth, /hostname === 'localhost' \|\| hostname === '127\.0\.0\.1' \|\| hostname === '\[::1\]'; \/\/ DevSkim: ignore DS162092 — explicit loopback-only development auth boundary/);
  assert.doesNotMatch(auth, /hostname\.startsWith\('127\.'\)|\/\^127\\\./);
  const dev={...env,SEKRET_AUTH_MODE:'dev-open'};
  for (const host of ['http://localhost:8787','http://127.0.0.1:8787','http://[::1]:8787']) {
    assert.equal((await authenticate(req(sharedCredential,host),dev)).principal?.kind,'shared-token',host);
  }
  for (const host of ['http://127.0.0.2:8787','http://192.168.1.8:8787','https://synthetic.invalid']) {
    assert.equal((await authenticate(req(sharedCredential,host),dev)).status,403,host);
  }
});
