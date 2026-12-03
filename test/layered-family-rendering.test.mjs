import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { generateFamilyActors, familyManifest } from '../scripts/generate-family-actors.mjs';

test('all ten actors are distinct transparent assets from the exact reference and the interface is rendered in code',async()=>{
  const ids=['dad','mom','sy','suhana','night','cloud','bip-jr-1','bip-jr-2','bip-jr-3','bip-jr-4'];
  assert.deepEqual(Object.keys(familyManifest.actors).sort(),ids.sort());
  assert.equal(familyManifest.actors.sy.pose,'outward-shhh-left');
  assert.equal(familyManifest.actors.night.pose,'outward-shhh-right');
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bip-family-'));
  const first=await generateFamilyActors(dir);
  assert.deepEqual(await generateFamilyActors(dir),first);
  assert.equal(new Set(first.map(a=>a.sha256)).size,10);
  for(const actor of first){
    const img=sharp(path.join(dir,actor.id+'.png'));
    const meta=await img.metadata();
    assert.equal(meta.hasAlpha,true);
    assert.ok(actor.width<familyManifest.source.width&&actor.height<familyManifest.source.height);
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
});
