import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, writeFile, rm, copyFile, mkdir, symlink, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import {
  indexLocalMigrations,
  analyzeMigrationVersions,
  auditFromFiles,
  extractRemoteVersions,
} from '../scripts/audit-supabase-migration-versions.mjs';

const collision = [
  '20260626013453_push_tokens.sql',
  '20260626_parent_teen_snapshot_view.sql',
  '20260626013458_media_columns.sql',
  '0001_init.sql',
];

test('reproduces filename sorting collision and compares extracted versions', () => {
  assert.deepEqual(collision.slice().sort().slice(1, 3), [
    '20260626013453_push_tokens.sql', '20260626013458_media_columns.sql',
  ]);
  const local = indexLocalMigrations(collision);
  assert.deepEqual(local.map(x => x.version), ['0001', '20260626', '20260626013453', '20260626013458']);
  const report = analyzeMigrationVersions(local, ['20260626013453', '0001', '20260626']);
  assert.equal(report.outcome, 'HISTORY_MATCH_PENDING_MIGRATIONS');
  assert.deepEqual(report.missingLocal, []);
  assert.deepEqual(report.pendingRemote, ['20260626013458']);
  assert.deepEqual(report.prefixCollisions, ['20260626']);
});

test('real missing remote version fails closed even with a prefix collision', () => {
  const report = analyzeMigrationVersions(indexLocalMigrations(collision), [
    '20260626', '20260626013453', '20260626019999',
  ]);
  assert.deepEqual(report.missingLocal, ['20260626019999']);
  assert.equal(report.outcome, 'REMOTE_VERSION_MISSING_LOCALLY');
  assert.equal(report.authorizesHistoryRepair, false);
});

test('local-only pass is not a provider preview pass', () => {
  const report = analyzeMigrationVersions(indexLocalMigrations(collision));
  assert.equal(report.remoteObserved, false);
  assert.equal(report.outcome, 'LOCAL_ONLY_REMOTE_UNVERIFIED');
  assert.equal(report.providerPreviewCheckReplaced, false);
  assert.equal(report.authorizesMigrationMutation, false);
});

test('malformed and duplicate migrations or empty remote evidence fail closed', () => {
  assert.throws(() => indexLocalMigrations(['0001_a.sql', '0001_b.sql']), /Duplicate/);
  assert.throws(() => indexLocalMigrations(['202606261_invalid_length.sql']), /Invalid/);
  assert.throws(() => analyzeMigrationVersions(indexLocalMigrations(collision), []), /nonempty/);
  assert.throws(() => analyzeMigrationVersions(indexLocalMigrations(collision), ['0001', '0001']), /Duplicate remote/);
});

test('reads remote ledger without mutating user data or migration files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'supabase-migration-audit-'));
  try {
    await writeFile(join(dir, '0001_init.sql'), '-- preserved historical migration\n');
    await writeFile(join(dir, '20260626_legacy.sql'), '-- preserved short version\n');
    await writeFile(join(dir, '20260626000000_new.sql'), '-- current version\n');
    const ledger = join(dir, 'remote.json');
    await writeFile(ledger, JSON.stringify([{ version: '0001' }, { version: '20260626' }]));
    const report = await auditFromFiles({ migrationsDir: dir, remoteFile: ledger });
    assert.deepEqual(report.missingLocal, []);
    assert.deepEqual(report.pendingRemote, ['20260626000000']);
    assert.deepEqual((await readdir(dir)).sort(), [
      '0001_init.sql', '20260626000000_new.sql', '20260626_legacy.sql', 'remote.json',
    ].sort());
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test('reads aggregate management history exports and rejects inconsistent evidence', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'supabase-aggregate-audit-'));
  try {
    await writeFile(join(dir, '0001_init.sql'), '-- fixture\n');
    await writeFile(join(dir, '20260626_legacy.sql'), '-- fixture\n');
    const ledger = join(dir, 'remote.json');
    const rows = [{"version":"0001"},{"version":"20260626"},{"version":"20261207121252"}];
    const aggregate = { live_max_version: '20261207121252', migration_history: rows };
    const valid = [rows, { migrations: rows }, [aggregate], { result: [aggregate] }, { data: [{ ...aggregate, migration_history: JSON.stringify(rows) }] }, { rows: [aggregate] }];
    for (const payload of valid) {
      await writeFile(ledger, JSON.stringify(payload));
      const report = await auditFromFiles({ migrationsDir: dir, remoteFile: ledger });
      assert.deepEqual(report.missingLocal, ['20261207121252']);
      assert.equal(report.authorizesHistoryRepair, false);
      assert.equal(report.providerPreviewCheckReplaced, false);
    }
    const invalid = [{ result: [aggregate], data: [aggregate] }, [aggregate, rows[0]], [{ ...aggregate, live_max_version: '20261204230802' }], [{ ...aggregate, migration_history: [] }], [{ ...aggregate, migration_history: [{ version: 'bad' }] }], [{ ...aggregate, version: '0001' }]];
    for (const payload of invalid) {
      await writeFile(ledger, JSON.stringify(payload));
      await assert.rejects(auditFromFiles({ migrationsDir: dir, remoteFile: ledger }));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const providerRows = [{ version: '0001' }];
const providerAggregate = { live_max_version: '0001', migration_history: providerRows };
for (const [name, payload] of Object.entries({
  'explicit provider failure': { success: false, result: [providerAggregate] },
  'nonboolean success': { success: 'true', result: providerRows },
  'provider errors': { success: true, data: providerRows, errors: [{ message: 'synthetic private detail' }] },
  'malformed error list': { rows: providerRows, errors: {} },
  'single provider error': { migrations: providerRows, error: { message: 'synthetic private detail' } },
})) test(`rejects ${name}`, () => assert.throws(() => extractRemoteVersions(payload), /^Error: Remote history export reported failure or malformed status\.$/));

test('accepts successful envelope and legacy array', () => {
  assert.deepEqual(extractRemoteVersions({ success: true, errors: [], error: null, result: [providerAggregate] }), providerRows);
  assert.deepEqual(extractRemoteVersions(providerRows), providerRows);
});

test('identifies the exact immutable historical creator-after-consumer replay blocker without authorizing repair', async () => {
  const report = await auditFromFiles({ migrationsDir: fileURLToPath(new URL('../supabase/migrations', import.meta.url)) });
  assert.equal(report.cleanReplayStatus, 'KNOWN_ORDER_BLOCKER');
  assert.deepEqual(report.knownReplayOrderBlockers, [{
    code: 'HISTORICAL_DEPENDENCY_CREATOR_SORTS_AFTER_CONSUMER',
    relation: 'public.control_room_releases',
    consumer: '20260702_control_room_ux.sql',
    creator: '20260702090000_control_room_release_health.sql',
    consumerBlob: '3cad99466b630d2c413256e1fbea89a63bab5b52',
    creatorBlob: 'bd5ebfc23e82551db7fc94af5496ce6ccaa08bc1',
  }]);
  assert.equal(report.providerPreviewCheckReplaced, false);
  assert.equal(report.authorizesHistoryRepair, false);
  assert.equal(report.authorizesMigrationMutation, false);
});

test('unreviewed or absent replay dependency bytes cannot establish the old blocker or a replay pass', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'supabase-order-diagnostic-'));
  try {
    await writeFile(join(dir, '20260702_control_room_ux.sql'), '-- changed synthetic history\n');
    await writeFile(join(dir, '20260702090000_control_room_release_health.sql'), '-- changed synthetic creator\n');
    const report = await auditFromFiles({ migrationsDir: dir });
    assert.equal(report.cleanReplayStatus, 'UNVERIFIED');
    assert.deepEqual(report.knownReplayOrderBlockers, []);
    assert.equal(report.providerPreviewCheckReplaced, false);
    assert.equal(analyzeMigrationVersions(indexLocalMigrations(collision)).cleanReplayStatus, 'UNVERIFIED');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test('alternate migration directory can be version-audited but exact copied bytes do not establish checkout replay evidence', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'supabase-order-external-'));
  const files = ['20260702_control_room_ux.sql', '20260702090000_control_room_release_health.sql'];
  try {
    for (const name of files) await copyFile(new URL('../supabase/migrations/' + name, import.meta.url), join(dir, name));
    const report = await auditFromFiles({ migrationsDir: dir });
    assert.equal(report.localCount, 2);
    assert.equal(report.cleanReplayStatus, 'UNVERIFIED');
    assert.deepEqual(report.knownReplayOrderBlockers, []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('canonical fixture refuses symlinked historical SQL even when target bytes exactly match', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'supabase-order-symlink-'));
  const scriptDir = join(fixture, 'scripts');
  const migrationDir = join(fixture, 'supabase', 'migrations');
  const consumer = '20260702_control_room_ux.sql';
  const creator = '20260702090000_control_room_release_health.sql';
  try {
    await mkdir(scriptDir, { recursive: true });
    await mkdir(migrationDir, { recursive: true });
    await copyFile(new URL('../scripts/audit-supabase-migration-versions.mjs', import.meta.url), join(scriptDir, 'audit.mjs'));
    await copyFile(new URL('../supabase/migrations/' + consumer, import.meta.url), join(fixture, 'external-synthetic.sql'));
    await copyFile(new URL('../supabase/migrations/' + creator, import.meta.url), join(migrationDir, creator));
    await symlink(join(fixture, 'external-synthetic.sql'), join(migrationDir, consumer));
    const localAudit = await import(pathToFileURL(join(scriptDir, 'audit.mjs')).href);
    const report = await localAudit.auditFromFiles({ migrationsDir: migrationDir });
    assert.equal(report.localCount, 2);
    assert.equal(report.cleanReplayStatus, 'UNVERIFIED');
    assert.deepEqual(report.knownReplayOrderBlockers, []);
  } finally { await rm(fixture, { recursive: true, force: true }); }
});


test('canonical absolute identity and default literal CLI from the reviewed checkout preserve dependency evidence', async () => {
  const { spawnSync } = await import('node:child_process');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const script = fileURLToPath(new URL('../scripts/audit-supabase-migration-versions.mjs', import.meta.url));
  const canonical = fileURLToPath(new URL('../supabase/migrations', import.meta.url));
  const exact = await auditFromFiles({ migrationsDir: canonical });
  assert.equal(exact.cleanReplayStatus, 'KNOWN_ORDER_BLOCKER');
  const dir = await mkdtemp(join(tmpdir(), 'supabase-order-cli-'));
  try {
    const output = join(dir, 'report.json');
    const run = spawnSync(process.execPath, [script, '--local-only', '--output', output], { cwd: root, encoding: 'utf8' });
    assert.equal(run.status, 0);
    assert.equal(JSON.parse(await readFile(output, 'utf8')).cleanReplayStatus, 'KNOWN_ORDER_BLOCKER');
    const otherRoot = join(dir, 'other-root');
    const otherMigrations = join(otherRoot, 'supabase', 'migrations');
    await mkdir(otherMigrations, { recursive: true });
    for (const name of ['20260702_control_room_ux.sql', '20260702090000_control_room_release_health.sql']) {
      await copyFile(new URL('../supabase/migrations/' + name, import.meta.url), join(otherMigrations, name));
    }
    const otherOutput = join(dir, 'other-report.json');
    const other = spawnSync(process.execPath, [script, '--local-only', '--output', otherOutput], { cwd: otherRoot, encoding: 'utf8' });
    assert.equal(other.status, 0);
    const report = JSON.parse(await readFile(otherOutput, 'utf8'));
    assert.equal(report.localCount, 2);
    assert.equal(report.cleanReplayStatus, 'UNVERIFIED');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('alias and non-string canonical directory identities never grant diagnostic authority', async () => {
  const canonical = fileURLToPath(new URL('../supabase/migrations', import.meta.url));
  for (const alias of [canonical + '/.', canonical + '/', new URL('../supabase/migrations', import.meta.url)]) {
    const report = await auditFromFiles({ migrationsDir: alias });
    assert.ok(report.localCount >= 2);
    assert.equal(report.cleanReplayStatus, 'UNVERIFIED');
    assert.deepEqual(report.knownReplayOrderBlockers, []);
  }
});
