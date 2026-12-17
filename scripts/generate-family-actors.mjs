import fs from 'node:fs/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

// Fixed, repository-owned paths: manifest data cannot choose a read or write path.
const reference = new URL('../assets/images/family-hero-approved-20261203.jpg', import.meta.url);
const outputDirectory = new URL('../assets/generated/family-scene/', import.meta.url);
export const familyManifest = JSON.parse(await fs.readFile(new URL('../assets/family-scene/actors.json', import.meta.url), 'utf8'));
const IDS = ["dad","mom","sy","suhana","night","bip-jr-1","bip-jr-2","bip-jr-3","bip-jr-4","cloud"];
export async function buildFamilyActors(bytes) {
  // The public reference digest is pinned here; the manifest cannot replace it.
  const expectedDigest = Buffer.from('d6f1f653f2a3fc19c7ba1c2cc3ede867d09ffc634c4785fa26f51bbc23f454e7', 'hex');
  if (!timingSafeEqual(createHash('sha256').update(bytes).digest(), expectedDigest)) throw new Error('FAMILY_REFERENCE_HASH_MISMATCH');
  const meta = await sharp(bytes).metadata();
  if (meta.width !== 941 || meta.height !== 885) throw new Error('FAMILY_REFERENCE_SIZE_MISMATCH');
  if (Object.keys(familyManifest.actors).length !== IDS.length || IDS.some(id => !Object.hasOwn(familyManifest.actors,id))) throw new Error('FAMILY_ACTOR_SET_INVALID');
  const results = {};
  for (const id of IDS) {
    const actor = familyManifest.actors[id];
    const [left,top,width,height] = actor.bounds;
    if (![left,top,width,height].every(Number.isInteger) || left<0 || top<0 || width<1 || height<1 || left+width>941 || top+height>885) throw new Error('FAMILY_ACTOR_BOUNDS_INVALID');
    const points = actor.outline.map(([x,y]) => {
      if (!Number.isInteger(x)||!Number.isInteger(y)||x<left||y<top||x>=left+width||y>=top+height) throw new Error('FAMILY_ACTOR_OUTLINE_INVALID');
      return [x-left,y-top].join(',');
    }).join(' ');
    const mask = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><polygon fill="white" points="'+points+'"/></svg>');
    results[id] = await sharp(bytes).extract({left,top,width,height}).ensureAlpha().composite([{input:mask,blend:'dest-in'}]).png().toBuffer();
  }
  return results;
}
export async function generateFamilyActors() {
  const layers = await buildFamilyActors(await fs.readFile(reference));
  await fs.mkdir(outputDirectory, { recursive: true });
  // Only these ten generated build files are writable; no caller-selected destinations.
  await fs.writeFile(new URL('../assets/generated/family-scene/dad.png', import.meta.url), layers['dad']);
  await fs.writeFile(new URL('../assets/generated/family-scene/mom.png', import.meta.url), layers['mom']);
  await fs.writeFile(new URL('../assets/generated/family-scene/sy.png', import.meta.url), layers['sy']);
  await fs.writeFile(new URL('../assets/generated/family-scene/suhana.png', import.meta.url), layers['suhana']);
  await fs.writeFile(new URL('../assets/generated/family-scene/night.png', import.meta.url), layers['night']);
  await fs.writeFile(new URL('../assets/generated/family-scene/bip-jr-1.png', import.meta.url), layers['bip-jr-1']);
  await fs.writeFile(new URL('../assets/generated/family-scene/bip-jr-2.png', import.meta.url), layers['bip-jr-2']);
  await fs.writeFile(new URL('../assets/generated/family-scene/bip-jr-3.png', import.meta.url), layers['bip-jr-3']);
  await fs.writeFile(new URL('../assets/generated/family-scene/bip-jr-4.png', import.meta.url), layers['bip-jr-4']);
  await fs.writeFile(new URL('../assets/generated/family-scene/cloud.png', import.meta.url), layers['cloud']);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await generateFamilyActors();
