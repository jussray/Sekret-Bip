import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { buildFamilyActors, familyManifest } from '../scripts/generate-family-actors.mjs';

test('all ten actors are independent transparent assets; interface is rendered in code',async()=>{
  const ids=['dad','mom','sy','suhana','night','cloud','bip-jr-1','bip-jr-2','bip-jr-3','bip-jr-4'];
  assert.deepEqual(Object.keys(familyManifest.actors).sort(),ids.sort());
  assert.equal(familyManifest.actors.sy.pose,'outward-shhh-left');
  assert.equal(familyManifest.actors.night.pose,'outward-shhh-right');
  const bytes=await fs.readFile(new URL('../assets/images/family-hero-approved-20261203.jpg',import.meta.url));
  await assert.rejects(buildFamilyActors(Buffer.from('incorrect reference')),/FAMILY_REFERENCE_HASH_MISMATCH/);
  const tampered=Buffer.from(bytes);
  tampered[tampered.length-1]^=1;
  await assert.rejects(buildFamilyActors(tampered),/FAMILY_REFERENCE_HASH_MISMATCH/);
  const first=await buildFamilyActors(bytes);
  assert.deepEqual(await buildFamilyActors(bytes),first);
  assert.equal(new Set(Object.values(first).map(b=>createHash('sha256').update(b).digest('hex'))).size,10);
  for(const id of ids){
    const img=sharp(first[id]);
    const meta=await img.metadata();
    assert.equal(meta.hasAlpha,true);
    assert.ok(meta.width<941&&meta.height<885);
    const alpha=(await img.stats()).channels[3];
    assert.equal(alpha.min,0);
    assert.equal(alpha.max,255);
  }
  const runtime=await fs.readFile('components/companions/CanonCompanionShowcase.tsx','utf8');
  assert.doesNotMatch(runtime,/family-hero-approved|FAMILY_HERO|CANON_FAMILY_POSTER/);
  for(const id of ids) assert.ok(runtime.includes('family-scene/'+id+'.png'));
  assert.match(runtime,/source=\{ACTORS\[id\]\}/);
  for(const marker of ['family-world-background','family-world-stars','family-world-foreground','family-actor-motion-']) assert.ok(runtime.includes(marker));
  assert.match(runtime,/if \(!motionEnabled\) return/);
  assert.doesNotMatch(runtime,/router\.push|AsyncStorage|supabase/);
  const generator=await fs.readFile('scripts/generate-family-actors.mjs','utf8');
  assert.doesNotMatch(generator,/source\.path|outputDir\s*=|path\.join/);
  assert.match(generator, /timingSafeEqual\s*\(/);
  assert.equal(familyManifest.source.integrityPolicy, 'generator-pinned-sha256');
  assert.equal(Object.hasOwn(familyManifest.source, 'sha256'), false);
});
