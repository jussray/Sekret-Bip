import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const familyManifest = JSON.parse(await fs.readFile(path.join(root, 'assets/family-scene/actors.json'), 'utf8'));
export async function generateFamilyActors(outputDir = path.join(root, 'assets/generated/family-scene')) {
  const { source, actors } = familyManifest;
  const bytes = await fs.readFile(path.join(root, source.path));
  if (createHash('sha256').update(bytes).digest('hex') !== source.sha256) throw new Error('FAMILY_REFERENCE_HASH_MISMATCH');
  const meta = await sharp(bytes).metadata();
  if (meta.width !== source.width || meta.height !== source.height) throw new Error('FAMILY_REFERENCE_SIZE_MISMATCH');
  await fs.mkdir(outputDir, { recursive: true });
  const results = [];
  for (const [id, actor] of Object.entries(actors)) {
    const [left, top, width, height] = actor.bounds;
    if (!/^[a-z0-9-]+$/.test(id) || left < 0 || top < 0 || width < 1 || height < 1 || left + width > source.width || top + height > source.height) throw new Error('FAMILY_ACTOR_BOUNDS_INVALID');
    const points = actor.outline.map(([x,y]) => {
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < left || y < top || x >= left + width || y >= top + height) throw new Error('FAMILY_ACTOR_OUTLINE_INVALID');
      return [x-left,y-top].join(',');
    }).join(' ');
    const mask = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><polygon fill="white" points="'+points+'"/></svg>');
    // Alpha-cut the visible actor, not an entire interface or a rectangular photo.
    const rgba = await sharp(bytes).extract({left,top,width,height}).ensureAlpha().composite([{input:mask,blend:'dest-in'}]).png().toBuffer();
    const target = path.join(outputDir,id+'.png');
    const previous = await fs.readFile(target).catch(()=>null);
    if (!previous || !previous.equals(rgba)) await fs.writeFile(target,rgba);
    results.push({id,width,height,sha256:createHash('sha256').update(rgba).digest('hex')});
  }
  return results;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await generateFamilyActors();
