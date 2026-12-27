/**
 * Read-only Supabase migration version comparator.
 * Legacy short migration versions are immutable. Sort extracted versions,
 * never entire filenames (Supabase CLI #6036), and never repair history.
 */
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const MIGRATION_FILE = /^(\d{4}|\d{8}|\d{14})_([a-z0-9][a-z0-9_]*)\.sql$/;
const VERSION = /^(?:\d{4}|\d{8}|\d{14})$/;
const byVersion = (a, b) => a < b ? -1 : a > b ? 1 : 0;

// Exact immutable source pair observed failing an empty native Supabase replay.
// This is a diagnostic only, never a reason to edit, reorder or mark history applied.
const REVIEWED_REPLAY_DEPENDENCY = Object.freeze({
  consumer: '20260702_control_room_ux.sql',
  consumerBlob: '3cad99466b630d2c413256e1fbea89a63bab5b52',
  creator: '20260702090000_control_room_release_health.sql',
  creatorBlob: 'bd5ebfc23e82551db7fc94af5496ce6ccaa08bc1',
  relation: 'public.control_room_releases',
});
function gitBlob(bytes) {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

// The reviewed dependency belongs to this checkout only. Never expand a
// caller-selected migration directory into file reads for this diagnostic.
const CANONICAL_CHECKOUT_ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const CANONICAL_MIGRATIONS_DIR = path.resolve(fileURLToPath(new URL('../supabase/migrations/', import.meta.url)));
const MAX_REVIEWED_SQL_BYTES = 1024 * 1024;
async function readReviewedSql(url) {
  try {
    if (!Number.isInteger(constants.O_NOFOLLOW)) return null;
    const before = await fs.lstat(url);
    if (!before.isFile() || before.size > MAX_REVIEWED_SQL_BYTES) return null;
    const handle = await fs.open(url, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino ||
          opened.size > MAX_REVIEWED_SQL_BYTES) return null;
      return await handle.readFile();
    } finally { await handle.close(); }
  } catch { return null; }
}

async function knownReplayOrderBlockers(migrationsDir, localMigrations) {
  const dependency = REVIEWED_REPLAY_DEPENDENCY;
  const consumer = localMigrations.find(item => item.filename === dependency.consumer);
  const creator = localMigrations.find(item => item.filename === dependency.creator);
  if (!consumer || !creator || byVersion(consumer.version, creator.version) >= 0) return [];
  try {
    // Compare only exact input identities; never normalize a user-selected
    // path into diagnostic authority. The standard CLI literal is admitted
    // only while running from this same reviewed checkout root.
    const exactInput = migrationsDir === CANONICAL_MIGRATIONS_DIR ||
      (migrationsDir === 'supabase/migrations' && process.cwd() === CANONICAL_CHECKOUT_ROOT);
    if (!exactInput || await fs.realpath(CANONICAL_MIGRATIONS_DIR) !== CANONICAL_MIGRATIONS_DIR) return [];
  } catch { return []; }
  const [consumerBytes, creatorBytes] = await Promise.all([
    readReviewedSql(new URL('../supabase/migrations/20260702_control_room_ux.sql', import.meta.url)),
    readReviewedSql(new URL('../supabase/migrations/20260702090000_control_room_release_health.sql', import.meta.url)),
  ]);
  // Never report the historic diagnosis against changed, unavailable or unreviewed SQL.
  if (!consumerBytes || !creatorBytes || gitBlob(consumerBytes) !== dependency.consumerBlob || gitBlob(creatorBytes) !== dependency.creatorBlob) return [];
  return [{
    code: 'HISTORICAL_DEPENDENCY_CREATOR_SORTS_AFTER_CONSUMER',
    relation: dependency.relation,
    consumer: consumer.filename,
    creator: creator.filename,
    consumerBlob: dependency.consumerBlob,
    creatorBlob: dependency.creatorBlob,
  }];
}

export function indexLocalMigrations(filenames) {
  if (!Array.isArray(filenames)) throw new Error('Migration filenames must be an array.');
  const migrations = [];
  const seen = new Map();
  for (const filename of filenames) {
    if (typeof filename !== 'string' || !filename.endsWith('.sql')) continue;
    const match = filename.match(MIGRATION_FILE);
    if (!match) throw new Error('Invalid migration filename: ' + filename);
    const version = match[1];
    if (seen.has(version)) {
      throw new Error('Duplicate migration version ' + version + ': ' + seen.get(version) + ' and ' + filename);
    }
    seen.set(version, filename);
    migrations.push({ version, filename });
  }
  if (!migrations.length) throw new Error('No migration SQL files found.');
  return migrations.sort((a, b) => byVersion(a.version, b.version));
}

export function analyzeMigrationVersions(localMigrations, remoteVersions = null) {
  if (!Array.isArray(localMigrations) || !localMigrations.length) {
    throw new Error('A nonempty local migration catalog is required.');
  }
  const versions = localMigrations.map(item => item.version);
  const localSet = new Set(versions);
  if (localSet.size !== versions.length) throw new Error('Duplicate local migration versions.');
  const prefixCollisions = localMigrations.filter(item =>
    item.version.length < 14 && versions.some(version =>
      version.length === 14 && version.startsWith(item.version),
    ),
  ).map(item => item.version);

  const report = {
    schema: 'juss/supabase-migration-version-audit@v1',
    comparison: 'extracted-version-lexical',
    localCount: versions.length,
    remoteObserved: remoteVersions !== null,
    remoteCount: null,
    missingLocal: [],
    pendingRemote: [],
    prefixCollisions,
    // Filename/history parity never proves a clean database replay.
    cleanReplayStatus: 'UNVERIFIED',
    knownReplayOrderBlockers: [],
    outcome: 'LOCAL_ONLY_REMOTE_UNVERIFIED',
    authorizesMigrationMutation: false,
    authorizesHistoryRepair: false,
    providerPreviewCheckReplaced: false,
  };
  if (remoteVersions === null) return report;
  if (!Array.isArray(remoteVersions) || !remoteVersions.length) {
    throw new Error('Remote migration history must be a nonempty array.');
  }
  const raw = remoteVersions.map(value => typeof value === 'string' ? value : value?.version);
  if (raw.some(value => typeof value !== 'string' || !VERSION.test(value))) {
    throw new Error('Remote migration history has an invalid or missing version.');
  }
  if (new Set(raw).size !== raw.length) throw new Error('Duplicate remote migration versions.');
  const remoteSet = new Set(raw);
  report.remoteCount = raw.length;
  report.missingLocal = raw.filter(version => !localSet.has(version)).sort(byVersion);
  report.pendingRemote = versions.filter(version => !remoteSet.has(version)).sort(byVersion);
  report.outcome = report.missingLocal.length ? 'REMOTE_VERSION_MISSING_LOCALLY'
    : report.pendingRemote.length ? 'HISTORY_MATCH_PENDING_MIGRATIONS'
      : 'VERSIONS_MATCH';
  return report;
}

function parseArgs(args) {
  const options = { migrationsDir: 'supabase/migrations', remoteFile: null, output: null };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--migrations-dir') options.migrationsDir = args[++i];
    else if (arg === '--remote-file') options.remoteFile = args[++i];
    else if (arg === '--output') options.output = args[++i];
    else if (arg !== '--local-only') throw new Error('Unrecognized argument: ' + arg);
  }
  if (!options.migrationsDir || (args.includes('--remote-file') && !options.remoteFile) ||
      (args.includes('--output') && !options.output)) throw new Error('Missing command argument value.');
  return options;
}

// Accept the read-only production schema verifier's aggregate SQL export without dropping legacy versions.
export function extractRemoteVersions(parsed) {
  if (parsed && !Array.isArray(parsed) && typeof parsed === 'object' && (
    (Object.hasOwn(parsed, 'success') && parsed.success !== true) ||
    (Object.hasOwn(parsed, 'errors') && (!Array.isArray(parsed.errors) || parsed.errors.length !== 0)) ||
    (Object.hasOwn(parsed, 'error') && parsed.error !== null)
  )) throw new Error('Remote history export reported failure or malformed status.');
  const keys = ['migrations', 'result', 'data', 'rows'];
  const present = parsed && !Array.isArray(parsed) && typeof parsed === 'object'
    ? keys.filter(key => Object.hasOwn(parsed, key)) : [];
  if (present.length > 1) throw new Error('Ambiguous remote history envelope.');
  const rows = Array.isArray(parsed) ? parsed : present.length === 1 ? parsed[present[0]] : null;
  if (!Array.isArray(rows)) throw new Error('Remote history must contain a JSON array.');
  const aggregates = rows.filter(row => row && typeof row === 'object' && Object.hasOwn(row, 'migration_history'));
  if (!aggregates.length) return rows;
  if (rows.length !== 1 || aggregates.length !== 1 || Object.hasOwn(aggregates[0], 'version')) {
    throw new Error('Ambiguous aggregate remote history.');
  }
  const row = aggregates[0];
  const history = typeof row.migration_history === 'string' ? JSON.parse(row.migration_history) : row.migration_history;
  if (!Array.isArray(history) || !history.length) throw new Error('Aggregate migration history must be a nonempty array.');
  const versions = history.map(item => typeof item === 'string' ? item : item?.version);
  if (versions.some(version => typeof version !== 'string' || !/^(?:\d{4}|\d{8}|\d{14})$/.test(version))) {
    throw new Error('Aggregate migration history has an invalid version.');
  }
  if (typeof row.live_max_version !== 'string' || versions.slice().sort().at(-1) !== row.live_max_version) {
    throw new Error('Aggregate migration history does not match its reported maximum.');
  }
  return history;
}

export async function auditFromFiles({ migrationsDir, remoteFile = null }) {
  const local = indexLocalMigrations(await fs.readdir(migrationsDir));
  let remote = null;
  if (remoteFile) {
    const parsed = JSON.parse(await fs.readFile(remoteFile, 'utf8'));
    remote = extractRemoteVersions(parsed);
  }
  const report = analyzeMigrationVersions(local, remote);
  report.knownReplayOrderBlockers = await knownReplayOrderBlockers(migrationsDir, local);
  if (report.knownReplayOrderBlockers.length) report.cleanReplayStatus = 'KNOWN_ORDER_BLOCKER';
  return report;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const report = await auditFromFiles(options);
  const serialized = JSON.stringify(report, null, 2) + '\n';
  if (options.output) {
    await fs.mkdir(path.dirname(options.output), { recursive: true });
    await fs.writeFile(options.output, serialized, 'utf8');
  }
  // Preserve the independent native replay failure instead of conflating a
  // version audit with a database replay or changing the release gate.
  if (report.cleanReplayStatus === 'KNOWN_ORDER_BLOCKER') {
    console.warn('SUPABASE_CLEAN_REPLAY_KNOWN_HISTORICAL_DEPENDENCY_BLOCKER');
  }
  if (report.outcome === 'REMOTE_VERSION_MISSING_LOCALLY') {
    console.error('SUPABASE_REMOTE_MIGRATION_NOT_IN_REPO');
    process.exitCode = 2;
  } else {
    console.log('SUPABASE_MIGRATION_VERSION_AUDIT_RECORDED');
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch(() => {
    // Preserve a fixed failure code without printing provider or account details.
    console.error('SUPABASE_MIGRATION_VERSION_AUDIT_FAILED');
    process.exitCode = 1;
  });
}
