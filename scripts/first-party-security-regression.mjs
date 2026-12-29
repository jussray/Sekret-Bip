/** Local first-party regression evidence. Fixed, audited test cases only.
 * Never accepts a scan target, sends a request to an external target, uses a
 * service credential, grants release authority or claims DAST equivalence.
 */
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, openSync, fstatSync, closeSync, constants } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPOSITORY = 'jussray/Sekret-Bip';
const SHA = /^[a-f0-9]{40}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const isSha = value => typeof value === 'string' && SHA.test(value);
const isDigest = value => typeof value === 'string' && DIGEST.test(value);
export const SECURITY_CASES = Object.freeze([
  Object.freeze({ path: 'test/worker-hosted-account-auth.test.mjs', coverage: 'local-cryptographic-account-auth' }),
  Object.freeze({ path: 'test/worker-auth.test.mjs', coverage: 'local-limiter-and-source-contract' }),
  Object.freeze({ path: 'test/front-door-security-telemetry.test.mjs', coverage: 'denial-telemetry-source-contract' }),
  Object.freeze({ path: 'test/founder-shield-public-edge-contract.test.mjs', coverage: 'public-edge-proof-source-contract' }),
  Object.freeze({ path: 'test/first-party-security-local-boundary.test.mjs', coverage: 'local-neutral-ingress-and-guest-auth' }),
]);
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const names = ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'];
const hash = value => createHash('sha256').update(value).digest('hex');

export function parseStrictNodeSummary(output) {
  if (typeof output !== 'string') return null;
  const counts = {};
  for (const name of names) {
    const values = [...output.matchAll(new RegExp('^# ' + name + ' (\\d+)\\r?$', 'gm'))];
    if (values.length !== 1) return null;
    const value = Number(values[0][1]);
    if (!Number.isSafeInteger(value)) return null;
    counts[name] = value;
  }
  return counts;
}

function validCounts(counts) {
  return counts && names.every(name => Number.isSafeInteger(counts[name]) && counts[name] >= 0) &&
    counts.tests > 0 && counts.pass === counts.tests &&
    ['fail', 'cancelled', 'skipped', 'todo'].every(name => counts[name] === 0);
}

export function buildReceipt({ head, expectedHead, clean, results, jobIdentity = null }) {
  const rows = Array.isArray(results) ? results : [];
  const exactCases = rows.length === SECURITY_CASES.length &&
    SECURITY_CASES.every(({ path }) => rows.filter(row => row?.path === path).length === 1);
  const completed = exactCases && rows.every(row =>
    validCounts(row.counts) && row.exitCode === 0 && row.interrupted === false &&
    isDigest(row.sourceDigest) && isDigest(row.outputDigest));
  const identityFields = ['runId', 'attempt', 'job', 'source'];
  const identityValid = jobIdentity === null || (
    typeof jobIdentity === 'object' && !Array.isArray(jobIdentity) &&
    Object.keys(jobIdentity).length === identityFields.length &&
    identityFields.every(key => Object.hasOwn(jobIdentity, key) && typeof jobIdentity[key] === 'string') &&
    jobIdentity.source === 'DECLARED_GITHUB_ENV' &&
    /^\d+$/.test(jobIdentity.runId) && /^\d+$/.test(jobIdentity.attempt) &&
    /^[A-Za-z0-9_.-]{1,100}$/.test(jobIdentity.job));
  const exactHead = isSha(head) && head === expectedHead && clean === true;
  const cases = SECURITY_CASES.map(({ path, coverage }) => {
    const row = rows.find(item => item?.path === path);
    return {
      path, coverage,
      counts: row?.counts && names.every(name => Number.isSafeInteger(row.counts[name])) ?
        Object.fromEntries(names.map(name => [name, row.counts[name]])) : null,
      exitCode: Number.isInteger(row?.exitCode) ? row.exitCode : null,
      interrupted: row?.interrupted !== false,
      sourceDigest: isDigest(row?.sourceDigest) ? row.sourceDigest : null,
      outputDigest: isDigest(row?.outputDigest) ? row.outputDigest : null,
    };
  });
  return {
    schema: 'juss/bip-first-party-security-regression@v1',
    repository: REPOSITORY,
    subject: { headSha: isSha(head) ? head : null, expectedHeadSha: isSha(expectedHead) ? expectedHead : null },
    checkoutVerified: exactHead,
    state: exactHead && completed && identityValid ? 'PASSED_LOCAL_CONTRACTS' : 'BLOCKED',
    coverageClass: 'FIRST_PARTY_SECURITY_CONTRACT',
    targetClass: 'local-fixture',
    providerEvidence: 'NOT_ESTABLISHED',
    dastCoverage: 'NOT_ESTABLISHED',
    liveRuntimeCoverage: 'NOT_ESTABLISHED',
    executionAuthority: false,
    releaseAuthority: false,
    jobIdentity: identityValid && jobIdentity !== null ? Object.fromEntries(identityFields.map(key => [key, jobIdentity[key]])) : null,
    cases,
  };
}

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } }).trim();
}

function cleanTrackedCheckout() {
  return git('status', '--porcelain', '--untracked-files=no') === '';
}

function declaredJobIdentity(env) {
  if (env.GITHUB_ACTIONS !== 'true') return null;
  if (env.GITHUB_REPOSITORY?.toLowerCase() !== REPOSITORY.toLowerCase()) {
    throw new Error('UNEXPECTED_GITHUB_REPOSITORY');
  }
  return { runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, job: env.GITHUB_JOB, source: 'DECLARED_GITHUB_ENV' };
}

function executeCase(path) {
  const file = join(root, path);
  git('ls-files', '--error-unmatch', '--', path);
  if (!Number.isInteger(constants.O_NOFOLLOW)) throw new Error('TEST_FILE_UNAVAILABLE');
  let fd;
  let sourceDigest;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    if (!fstatSync(fd).isFile()) throw new Error('TEST_FILE_UNAVAILABLE');
    sourceDigest = hash(readFileSync(fd));
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', path], {
    cwd: root, env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test' },
    encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
  });
  // Retain counts and the digest only; don't persist raw test output or inputs.
  return { path, sourceDigest, outputDigest: hash(result.stdout ?? ''),
    counts: parseStrictNodeSummary(result.stdout), exitCode: result.status,
    interrupted: Boolean(result.error || result.signal) };
}

function main(args) {
  if (args.length !== 1 || !SHA.test(args[0])) throw new Error('EXACT_EXPECTED_HEAD_REQUIRED');
  const expectedHead = args[0], head = git('rev-parse', 'HEAD');
  if (head !== expectedHead || !cleanTrackedCheckout()) throw new Error('EXACT_CLEAN_CHECKOUT_REQUIRED');
  const jobIdentity = declaredJobIdentity(process.env);
  const results = SECURITY_CASES.map(({ path }) => executeCase(path));
  const clean = cleanTrackedCheckout() && git('rev-parse', 'HEAD') === head;
  const receipt = buildReceipt({ head, expectedHead, clean, results, jobIdentity });
  const output = join(root, 'artifacts', 'first-party-security-regression');
  mkdirSync(output, { recursive: true });
  const receiptPath = join(output, head + '-' + randomUUID() + '.json');
  writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  if (receipt.state === 'PASSED_LOCAL_CONTRACTS') console.log('FIRST_PARTY_SECURITY_REGRESSION_PASSED_LOCAL_CONTRACTS');
  else console.error('FIRST_PARTY_SECURITY_REGRESSION_BLOCKED');
  return receipt.state === 'PASSED_LOCAL_CONTRACTS' ? 0 : 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch { console.error('FIRST_PARTY_SECURITY_REGRESSION_BLOCKED'); process.exitCode = 1; }
}
