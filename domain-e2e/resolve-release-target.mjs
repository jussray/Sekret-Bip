import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {releaseProbeUrl, verifyReleaseIdentity} from './release-identity.mjs';

const exactSha = /^[0-9a-f]{40}$/u;
const surfaces = [
  ['frontend-marker', 'https://sekretbip.net'],
  ['frontend-marker', 'https://app.sekretbip.net'],
  ['api-health', 'https://api.sekretbip.net'],
];

export async function resolveReleaseTarget({repositoryHead, cwd = process.cwd(), fetchImpl = fetch}) {
  if (typeof repositoryHead !== 'string' || !exactSha.test(repositoryHead)) throw new Error('Exact repository head required');
  const git = (...args) => execFileSync('git', args, {cwd, encoding:'utf8', timeout:15000, maxBuffer:8*1024*1024});
  const observations = await Promise.all(surfaces.map(async ([surface, origin]) => {
    const url = releaseProbeUrl(surface, origin);
    const response = await fetchImpl(url, {redirect:'error', headers:{Accept:'application/json', 'Cache-Control':'no-cache, no-store'}, signal:AbortSignal.timeout(15000)});
    if (!response.ok || response.redirected || (response.url && response.url !== url)) throw new Error('Production release probe failed');
    return {surface, origin, payload:await response.json()};
  }));
  const releaseTargetSha = observations[0].payload?.commitSha;
  if (typeof releaseTargetSha !== 'string' || !exactSha.test(releaseTargetSha)) throw new Error('Missing exact production release target');
  for (const observation of observations) verifyReleaseIdentity({...observation, expectedSha:releaseTargetSha});

  const history = git('rev-list', '--first-parent', '--max-count=201', repositoryHead).trim().split('\n');
  const index = history.indexOf(releaseTargetSha);
  if (index < 0) throw new Error('Release target is outside bounded first-parent main history');
  const intervening = [];
  if (index > 0) {
    const classifier = git('show', `${releaseTargetSha}:scripts/classify-production-impact.mjs`);
    if (!classifier.trim()) throw new Error('Trusted production classifier unavailable');
    const commits = history.slice(0,index).reverse();
    let previous = releaseTargetSha;
    for (const commit of commits) {
      const raw = git('diff', '--name-only', '--no-renames', '-z', previous, commit);
      const paths = raw.split('\0').slice(0,-1);
      if (!raw.endsWith('\0') || !paths.length || paths.some(path => !path || path.trim() !== path || /[\u0000-\u001f\u007f\ufffd]/u.test(path))) throw new Error('Empty or ambiguous changed path evidence');
      const result = JSON.parse(execFileSync(process.execPath, ['--input-type=module','-e', classifier + '\nimport {readFileSync as readClassifierInput} from "node:fs";\nprocess.stdout.write(JSON.stringify(classifyProductionImpact(JSON.parse(readClassifierInput(0,"utf8")))));'], {cwd, input:JSON.stringify(paths), encoding:'utf8', timeout:15000, maxBuffer:8*1024*1024}));
      if (result.productionImpact !== false || result.reason !== 'verified-non-production-only' || !Array.isArray(result.productionPaths) || result.productionPaths.length !== 0 || !Array.isArray(result.nonProductionPaths) || JSON.stringify([...result.nonProductionPaths].sort()) !== JSON.stringify([...paths].sort())) throw new Error('Intervening commit is production-impacting or unknown');
      intervening.push({commit, previous, paths, reason:result.reason});
      previous = commit;
    }
  }
  return {repositoryHeadSha:repositoryHead, releaseTargetSha, intervening};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const receipt = await resolveReleaseTarget({repositoryHead:process.argv[2]});
    process.stdout.write(JSON.stringify(receipt, null, 2) + '\n');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Release target resolution failed');
    process.exitCode = 1;
  }
}
