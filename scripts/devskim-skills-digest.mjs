import { createHash, timingSafeEqual } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const RULE = 'DS173237';
const LOCK = 'skills-lock.json';
const SOURCE = 'cloudflare/skills';

function folderDigests(root, name) {
  let dir = root;
  for (const part of ['.agents', 'skills', name]) {
    dir = join(dir, part);
    if (!lstatSync(dir).isDirectory()) throw new Error('non-directory');
  }
  const files = [];
  function walk(base, prefix = '') {
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      const path = join(base, entry.name);
      const relative = prefix + entry.name;
      if (entry.isDirectory() && !['.git', 'node_modules'].includes(entry.name)) walk(path, relative + '/');
      else if (entry.isFile()) files.push([relative, readFileSync(path)]);
      else throw new Error('unsupported entry');
    }
  }
  walk(dir);
  if (!files.some(([name]) => name === 'SKILL.md')) throw new Error('missing skill');
  // Legacy installer: locale-sorted path followed by raw bytes. Newer installer:
  // byte-sorted path, NUL, decimal byte length, NUL, raw bytes. This establishes
  // digest provenance, not upstream authenticity or authorization to run a skill.
  const legacy = createHash('sha256');
  for (const [path, bytes] of [...files].sort((a,b) => a[0].localeCompare(b[0]))) legacy.update(path).update(bytes);
  const framed = createHash('sha256');
  for (const [path, bytes] of [...files].sort((a,b) => Buffer.compare(Buffer.from(a[0]), Buffer.from(b[0])))) framed.update(path).update('\0').update(String(bytes.length)).update('\0').update(bytes);
  return new Set([legacy.digest('hex'), framed.digest('hex')]);
}

function isSkillRecord(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).length !== 4) return false;
  return Object.hasOwn(entry, 'source') &&
    Object.hasOwn(entry, 'sourceType') &&
    Object.hasOwn(entry, 'skillPath') &&
    Object.hasOwn(entry, 'computedHash');
}

function verifiedLines(root) {
  const lines = new Map();
  try {
    const path = join(root, LOCK);
    // Validate and read the same open file; never follow a lockfile symlink.
    if (typeof constants.O_NOFOLLOW !== 'number' || typeof constants.O_NONBLOCK !== 'number') return lines;
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    let source;
    try {
      if (!fstatSync(fd).isFile()) return lines;
      source = readFileSync(fd, 'utf8');
    } finally {
      closeSync(fd);
    }
    const lock = JSON.parse(source);
    if (lock.version !== 1 || !lock.skills || Object.keys(lock).length !== 2 || JSON.stringify(lock, null, 2) + '\n' !== source) return lines;
    const text = source.split('\n');
    for (const [name, entry] of Object.entries(lock.skills)) {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(name) || !isSkillRecord(entry) || entry.source !== SOURCE || entry.sourceType !== 'github' || entry.skillPath !== `skills/${name}/SKILL.md` || !/^[a-f0-9]{64}$/.test(entry.computedHash)) continue;
      const start = text.indexOf(`    "${name}": {`);
      if (start < 0) continue;
      const quoted = JSON.stringify(entry.computedHash);
      const line = text.indexOf(`      "computedHash": ${quoted}`, start + 1);
      if (line <= start || line > start + 4) continue;
      try {
        const expected = Buffer.from(entry.computedHash, 'hex');
        const matches = [...folderDigests(root, name)].some(digest =>
          timingSafeEqual(Buffer.from(digest, 'hex'), expected));
        if (matches) lines.set(line + 1, { name, quoted });
      } catch { /* Unproven remains a blocking finding. */ }
    }
  } catch { /* Missing/invalid lock: no classification. */ }
  return lines;
}

export function reviewSkillDigests(root, sarif) {
  const verified = verifiedLines(root);
  const reviewed = structuredClone(sarif);
  const receipt = { schema: 'juss/devskim-skill-digest-review@v1', scope: 'recomputed-lock-digest-only', confirmed: [] };
  for (const run of reviewed.runs ?? []) {
    if (run.tool?.driver?.name !== 'devskim' || !Array.isArray(run.results)) continue;
    run.results = run.results.filter(result => {
      if (result.ruleId !== RULE || result.locations?.length !== 1 || result.relatedLocations?.length || result.codeFlows?.length) return true;
      const location = result.locations[0]?.physicalLocation;
      const region = location?.region;
      if (location?.artifactLocation?.uri !== LOCK || location.artifactLocation.uriBaseId || !region) return true;
      const proof = verified.get(region.startLine);
      if (!proof || region.endLine !== region.startLine || region.snippet?.text !== proof.quoted || !((region.startColumn === 22 && region.endColumn === 88) || (region.startColumn === 23 && region.endColumn === 89))) return true;
      receipt.confirmed.push({ path: LOCK, rule: RULE, line: region.startLine, skill: proof.name, reason: 'exact digest recomputed from local skill files' });
      return false;
    });
  }
  return { reviewed, receipt };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [raw, output, evidence] = process.argv.slice(2);
  if (!raw || !output || !evidence || new Set([raw, output, evidence].map(p => resolve(p))).size !== 3) throw new Error('Expected three distinct SARIF/receipt paths');
  const { reviewed, receipt } = reviewSkillDigests(process.cwd(), JSON.parse(readFileSync(raw, 'utf8')));
  writeFileSync(output, JSON.stringify(reviewed));
  writeFileSync(evidence, JSON.stringify(receipt, null, 2) + '\n');
  console.log('DEVSKIM_SKILL_DIGEST_REVIEW_COMPLETE');
}
