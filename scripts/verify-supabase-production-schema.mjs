import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import * as core from './verify-supabase-production-schema-core.mjs';
import {
  resolveSupabaseTarget,
  verifySupabaseManagementIdentity,
} from './supabase-target-identity.mjs';

export * from './verify-supabase-production-schema-core.mjs';

export const PRODUCTION_HISTORY_RUNTIME_ALIASES = Object.freeze({
  ...core.PRODUCTION_HISTORY_ALL_ACCEPTED_ALIASES,
  '20260822060000': '20260824004706',
  '20260824223800': Object.freeze(['20260826065736', '20261204225624']),
  '20260826012500': '20260905233953',
  '20260827060000': '20260905234133',
  '20260827061000': '20260905234009',
  '20260827062000': '20260905234019',
  '20260827063000': '20260905234039',
  '20260831233000': '20260905234048',
  '20260901000500': '20260901000535',
  '20260925082000': '20260915180126',
  '20260925082100': '20260917195220',
  '20261006025600': '20261006031559',
  '20261006040000': '20261224223629',
});

export const PRODUCTION_PGJWT_POLICY = Object.freeze({
  installed: true,
  version: '0.2.0',
  authority: 'founder-explicit',
  decision: 'retain',
  boundTo: 'supabase-dashboard:2026-08-20T21:51:28.984Z',
});

export function excludeProductionReceiptMarkers(
  repositoryMigrations,
  acceptedAliases = PRODUCTION_HISTORY_RUNTIME_ALIASES,
) {
  if (!Array.isArray(repositoryMigrations)) return repositoryMigrations;

  const migrations = repositoryMigrations
    .map((migration) => ({
      ...migration,
      version: core.normalizeSchemaVersion(migration?.version),
      name: core.normalizeMigrationName(migration?.name),
    }))
    .sort((left, right) => String(left.version ?? '').localeCompare(String(right.version ?? '')));
  const byVersion = new Map(
    migrations
      .filter((migration) => migration.version)
      .map((migration) => [migration.version, migration]),
  );
  const receiptVersions = new Set();

  for (const [canonicalVersion, receiptValue] of Object.entries(acceptedAliases ?? {})) {
    const canonical = byVersion.get(canonicalVersion);
    if (!canonical) continue;
    const receiptVersionsForCanonical = Array.isArray(receiptValue) ? receiptValue : [receiptValue];
    for (const receiptVersion of receiptVersionsForCanonical) {
      const receipt = byVersion.get(receiptVersion);
      if (!receipt) continue;
      if (!canonical.name || canonical.name !== receipt.name) continue;
      receiptVersions.add(receiptVersion);
    }
  }

  return migrations.filter((migration) => !receiptVersions.has(migration.version));
}

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

export function normalizeProviderHttpStatus(status) {
  if (typeof status !== 'number' || !Number.isInteger(status)) return null;
  switch (status) {
    case 200: return 200;
    case 400: return 400;
    case 401: return 401;
    case 403: return 403;
    case 404: return 404;
    case 405: return 405;
    case 408: return 408;
    case 409: return 409;
    case 413: return 413;
    case 415: return 415;
    case 422: return 422;
    case 425: return 425;
    case 429: return 429;
    case 500: return 500;
    case 501: return 501;
    case 502: return 502;
    case 503: return 503;
    case 504: return 504;
    default: return null;
  }
}

function parseMigrationHistory(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readPgjwtState(row, { allowInjectedFallback = false } = {}) {
  const rawInstalled = row?.pgjwt_installed ?? row?.pgjwtInstalled;
  const observed = rawInstalled === true
    || rawInstalled === false
    || rawInstalled === 'true'
    || rawInstalled === 'false';

  if (!observed && allowInjectedFallback) {
    return {
      observed: false,
      installed: PRODUCTION_PGJWT_POLICY.installed,
      version: PRODUCTION_PGJWT_POLICY.version,
    };
  }

  const installed = rawInstalled === true || rawInstalled === 'true';
  const version = clean(row?.pgjwt_version ?? row?.pgjwtVersion) || null;
  return { observed, installed, version };
}

export function evaluatePgjwtPolicy(row, options = {}) {
  const state = readPgjwtState(row, options);
  const expectedInstalled = PRODUCTION_PGJWT_POLICY.installed;
  const expectedVersion = expectedInstalled ? PRODUCTION_PGJWT_POLICY.version : null;
  const verified = state.observed
    ? state.installed === expectedInstalled
      && (!expectedInstalled || state.version === expectedVersion)
    : Boolean(options.allowInjectedFallback);

  return {
    ...state,
    expectedInstalled,
    expectedVersion,
    verified,
  };
}

export const SOCIAL_GUARD_EXPECTED_TABLES = Object.freeze(["friendships","circles","circle_members","circle_posts","posts","post_comments","post_reactions","crews","crew_check_ins","crew_check_in_shares","crew_encouragements","scrapbook_entries","parent_mood_summaries","parent_notes"]);

// Runtime authorization witness: query policy metadata only, never user rows.
export function evaluateSocialGuardPolicies(row, options = {}) {
  const rawCount = row?.social_guard_policy_count ?? row?.socialGuardPolicyCount;
  const observed = rawCount !== null && rawCount !== undefined;
  const count = observed ? Number(rawCount) : null;
  return {
    observed,
    count: Number.isInteger(count) ? count : null,
    expected: SOCIAL_GUARD_EXPECTED_TABLES.length,
    verified: observed
      ? Number.isInteger(count) && count === SOCIAL_GUARD_EXPECTED_TABLES.length
      : Boolean(options.allowInjectedFallback),
  };
}

export const CIRCLE_AUTH_POLICY_REQUIREMENTS = Object.freeze([
  ['circles', 'circles select owner or member'],
  ['circles', 'circles insert own'],
  ['posts', 'posts select by circle visibility'],
  ['posts', 'posts insert by author'],
]);

export function evaluateCircleAuthPolicies(row, options = {}) {
  const rawCount = row?.circle_authenticated_policy_count ?? row?.circleAuthenticatedPolicyCount;
  const observed = rawCount !== null && rawCount !== undefined;
  const count = observed ? Number(rawCount) : null;
  return {
    observed,
    count: Number.isInteger(count) ? count : null,
    expected: CIRCLE_AUTH_POLICY_REQUIREMENTS.length,
    verified: observed
      ? Number.isInteger(count) && count === CIRCLE_AUTH_POLICY_REQUIREMENTS.length
      : Boolean(options.allowInjectedFallback),
  };
}

export function evaluatePublicRolePolicies(row, options = {}) {
  const rawCount = row?.public_role_policy_count ?? row?.publicRolePolicyCount;
  const observed = rawCount !== null && rawCount !== undefined;
  const count = observed ? Number(rawCount) : null;
  return {
    observed,
    count: Number.isInteger(count) ? count : null,
    expected: 0,
    verified: observed
      ? Number.isInteger(count) && count === 0
      : Boolean(options.allowInjectedFallback),
  };
}

// Same catalog boundary as open_bip_blocking_production_verify.sql. Return only
// one boolean, not function bodies, privilege details, or application rows.
function openBipCatalogWitness() {
  const block = "to_regprocedure('public.block_public_circle_author_from_post(bigint)')";
  const feed = "to_regprocedure('public.get_public_circle_feed(integer)')";
  const clauses = [
    `${block} is not null`,
    `${feed} is not null`,
    "to_regclass('public.blocked_users') is not null",
    "to_regclass('public.blocked_users_id_seq') is not null",
  ];
  for (const rpc of [block, feed]) {
    clauses.push(`not has_function_privilege('anon', ${rpc}, 'EXECUTE')`);
    clauses.push(`has_function_privilege('authenticated', ${rpc}, 'EXECUTE')`);
  }
  for (const role of ['anon', 'authenticated']) {
    clauses.push(`not has_table_privilege('${role}', to_regclass('public.blocked_users'), 'SELECT, INSERT, UPDATE, DELETE')`);
    clauses.push(`not has_sequence_privilege('${role}', to_regclass('public.blocked_users_id_seq'), 'USAGE, SELECT')`);
  }
  for (const [rpc, markers] of [
    [feed, ['cp.public_id', 'left join public.circle_profiles cp', 'blocked_users', 'p.safety_flagged is false']],
    [block, ['auth.uid()', 'auth.jwt()', 'p.safety_flagged is false', 'blocked_users', 'security definer', 'search_path']],
  ]) {
    for (const marker of markers) {
      clauses.push(`position('${marker}' in lower(pg_get_functiondef(${rpc}))) > 0`);
    }
  }
  return `,\n  coalesce((${clauses.join('\n    and ')}), false) as open_bip_catalog_verified`;
}

export function buildReadOnlyQuery({ requireOpenBipCatalog = false } = {}) {
  return `select
  coalesce(max(version), '') as live_max_version,
  coalesce(
    jsonb_agg(
      jsonb_build_object('version', version, 'name', name)
      order by version
    ),
    '[]'::jsonb
  ) as migration_history,
  exists(
    select 1
    from pg_extension
    where extname = 'pgjwt'
  ) as pgjwt_installed,
  (
    select extversion
    from pg_extension
    where extname = 'pgjwt'
    limit 1
  ) as pgjwt_version,
  (
    select count(distinct p.tablename)
    from pg_policies p
    join pg_namespace ns on ns.nspname = p.schemaname
    join pg_class tbl on tbl.relnamespace = ns.oid and tbl.relname = p.tablename
    where p.schemaname = 'public'
      and p.tablename = any(array[
        'friendships',
        'circles',
        'circle_members',
        'circle_posts',
        'posts',
        'post_comments',
        'post_reactions',
        'crews',
        'crew_check_ins',
        'crew_check_in_shares',
        'crew_encouragements',
        'scrapbook_entries',
        'parent_mood_summaries',
        'parent_notes'
      ])
      and p.policyname = p.tablename || '_permanent_accounts_only'
      and p.permissive = 'RESTRICTIVE'
      and p.cmd = 'ALL'
      and 'authenticated' = any(p.roles)
      and p.qual like '%is_anonymous%'
      and p.with_check like '%is_anonymous%'
      and p.qual like '%IS FALSE%'
      and p.with_check like '%IS FALSE%'
      and tbl.relrowsecurity
  ) as social_guard_policy_count,
  (
    select count(*)
    from pg_policies p
    where p.schemaname = 'public'
      and (
        (p.tablename = 'circles' and p.policyname = any(array[
          'circles select owner or member',
          'circles insert own'
        ]))
        or
        (p.tablename = 'posts' and p.policyname = any(array[
          'posts select by circle visibility',
          'posts insert by author'
        ]))
      )
      and cardinality(p.roles) = 1
      and 'authenticated' = any(p.roles)
  ) as circle_authenticated_policy_count,
  (
    select count(*)
    from pg_policies p
    where p.schemaname = 'public'
      and 'public' = any(p.roles)
  ) as public_role_policy_count${requireOpenBipCatalog ? openBipCatalogWitness() : ''}
from supabase_migrations.schema_migrations;`;
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function writeEvidence(evidencePath, evidence) {
  await fs.mkdir(path.dirname(evidencePath), { recursive: true });
  await fs.writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
}

function initialEvidence(config, supabaseIdentity = null) {
  return {
    schemaVersion: 3,
    verified: false,
    status: 'initializing',
    projectRef: config.projectRef || null,
    supabaseIdentity,
    authorityFloorVersion: core.PRODUCTION_HISTORY_AUTHORITY_FLOOR,
    expectedVersion: null,
    liveMaxVersion: null,
    providerHttpStatus: null,
    schemaComparisonPerformed: false,
    pgjwtObserved: null,
    pgjwtInstalled: null,
    pgjwtVersion: null,
    pgjwtPolicy: PRODUCTION_PGJWT_POLICY,
    socialGuardObserved: false,
    socialGuardCount: null,
    socialGuardExpected: SOCIAL_GUARD_EXPECTED_TABLES.length,
    circleAuthObserved: false,
    circleAuthCount: null,
    circleAuthExpected: CIRCLE_AUTH_POLICY_REQUIREMENTS.length,
    publicRoleObserved: false,
    publicRoleCount: null,
    publicRoleExpected: 0,
    requiredCanonicalVersions: [],
    representedCanonicalVersions: [],
    acceptedAliasVersions: [],
    missingCanonicalVersions: [],
    unexpectedRecentVersions: [],
    checkedAt: new Date().toISOString(),
  };
}

async function failWithEvidence(config, evidence, status, errorCode, error) {
  evidence.status = status;
  evidence.error = errorCode;
  evidence.detail = errorMessage(error);
  evidence.checkedAt = new Date().toISOString();
  await writeEvidence(config.evidencePath, evidence);
  throw error;
}

export function classifySupabaseTargetIdentityFailure(error) {
  const message = errorMessage(error);
  if (message.startsWith('SUPABASE_ACCESS_TOKEN is required')) {
    return {
      status: 'configuration-invalid',
      errorCode: 'missing_supabase_access_token',
      detail: 'SUPABASE_ACCESS_TOKEN is required for live Supabase target verification.',
    };
  }
  if (message === 'SUPABASE_TARGET_VERIFY_HTTP_401') {
    return {
      status: 'provider-auth-failed',
      errorCode: 'supabase_access_token_rejected',
      detail: 'Supabase target verification failed with HTTP 401 before schema evaluation.',
    };
  }
  if (message === 'SUPABASE_TARGET_VERIFY_HTTP_403') {
    return {
      status: 'provider-auth-failed',
      errorCode: 'supabase_access_token_forbidden',
      detail: 'Supabase target verification failed with HTTP 403 before schema evaluation.',
    };
  }
  if (message.startsWith('SUPABASE_TARGET_PROVIDER_REF_MISMATCH')) {
    return {
      status: 'target-identity-failed',
      errorCode: 'supabase_target_provider_ref_mismatch',
      detail: 'Supabase provider readback did not match the registered project target.',
    };
  }
  if (message.startsWith('SUPABASE_TARGET_VERIFY_REQUEST_FAILED')) {
    return {
      status: 'provider-query-failed',
      errorCode: 'supabase_target_verify_request_failed',
      detail: 'Supabase target verification request failed before schema evaluation.',
    };
  }
  return {
    status: 'target-identity-failed',
    errorCode: 'supabase_target_identity_verification_failed',
    detail: 'Supabase target identity could not be verified before schema evaluation.',
  };
}

export async function retainSupabaseTargetIdentityFailureEvidence(config, error) {
  const evidence = initialEvidence(config, null);
  try {
    const repositoryMigrationCandidates = await core.deriveRepositoryMigrationIdentities(config.migrationsDir);
    const repositoryMigrations = excludeProductionReceiptMarkers(repositoryMigrationCandidates);
    evidence.expectedVersion = core.normalizeSchemaVersion(repositoryMigrations.at(-1)?.version ?? null);
  } catch {
    evidence.expectedVersion = null;
  }

  const failure = classifySupabaseTargetIdentityFailure(error);
  evidence.status = failure.status;
  evidence.error = failure.errorCode;
  evidence.detail = failure.detail;
  evidence.checkedAt = new Date().toISOString();
  await writeEvidence(config.evidencePath, evidence);
  return evidence;
}

export function classifyManagementApiHttpFailure(status) {
  const httpStatus = normalizeProviderHttpStatus(status);
  if (httpStatus === 401) {
    return {
      status: 'provider-auth-failed',
      errorCode: 'supabase_access_token_rejected',
      message: 'Supabase Management API rejected SUPABASE_ACCESS_TOKEN with HTTP 401; production schema drift was not evaluated.',
    };
  }
  if (httpStatus === 403) {
    return {
      status: 'provider-auth-failed',
      errorCode: 'supabase_access_token_forbidden',
      message: 'Supabase Management API denied SUPABASE_ACCESS_TOKEN with HTTP 403; production schema drift was not evaluated.',
    };
  }
  if (httpStatus === null) {
    return {
      status: 'provider-query-failed',
      errorCode: 'management_api_http_unrecognized',
      message: 'Supabase read-only production schema verification failed with an unrecognized HTTP status.',
    };
  }
  return {
    status: 'provider-query-failed',
    errorCode: `management_api_http_${httpStatus}`,
    message: `Supabase read-only production schema verification failed with HTTP ${httpStatus}.`,
  };
}

export async function verifySupabaseProductionSchema(options = {}) {
  const config = options.config ?? core.configFromEnv(options.env);
  const fetchImpl = options.fetchImpl ?? fetch;
  const requireOpenBipCatalog = options.requireOpenBipCatalog === true;
  const evidence = initialEvidence(config, options.supabaseIdentity ?? null);
  evidence.openBipCatalogRequired = requireOpenBipCatalog;
  evidence.openBipCatalogVerified = null;

  let expectedVersion;
  let repositoryMigrations;
  try {
    const repositoryMigrationCandidates = options.repositoryMigrations
      ?? await core.deriveRepositoryMigrationIdentities(config.migrationsDir);
    repositoryMigrations = excludeProductionReceiptMarkers(repositoryMigrationCandidates);

    expectedVersion = options.expectedVersion
      ?? repositoryMigrations.at(-1)?.version
      ?? null;
    expectedVersion = core.normalizeSchemaVersion(expectedVersion);
    if (!expectedVersion) {
      throw new Error('Expected Supabase schema version must be exactly 14 digits.');
    }
    evidence.expectedVersion = expectedVersion;
  } catch (error) {
    await failWithEvidence(
      config,
      evidence,
      'repository-schema-invalid',
      'repository_schema_version_unavailable',
      error,
    );
  }

  if (!config.token) {
    await failWithEvidence(
      config,
      evidence,
      'configuration-invalid',
      'missing_supabase_access_token',
      new Error('SUPABASE_ACCESS_TOKEN is required for production schema verification.'),
    );
  }
  if (!config.projectRef) {
    await failWithEvidence(
      config,
      evidence,
      'configuration-invalid',
      'missing_supabase_project_ref',
      new Error('SUPABASE_PROJECT_REF is required.'),
    );
  }

  let response;
  try {
    response = await fetchImpl(
      `https://api.supabase.com/v1/projects/${encodeURIComponent(config.projectRef)}/database/query`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: buildReadOnlyQuery({ requireOpenBipCatalog }), read_only: true }),
      },
    );
  } catch (error) {
    await failWithEvidence(
      config,
      evidence,
      'provider-query-failed',
      'management_api_request_failed',
      error,
    );
  }

  evidence.providerHttpStatus = normalizeProviderHttpStatus(response?.status);

  if (!response.ok) {
    const failure = classifyManagementApiHttpFailure(response.status);
    await failWithEvidence(
      config,
      evidence,
      failure.status,
      failure.errorCode,
      new Error(failure.message),
    );
  }

  let payload;
  try {
    payload = await readJson(response);
  } catch (error) {
    await failWithEvidence(
      config,
      evidence,
      'provider-query-failed',
      'management_api_response_read_failed',
      error,
    );
  }

  const rows = core.extractRows(payload);
  const row = rows[0];
  const migrationHistory = parseMigrationHistory(
    row?.migration_history ?? row?.migrationHistory,
  );

  if (!migrationHistory) {
    await failWithEvidence(
      config,
      evidence,
      'provider-query-failed',
      'production_migration_history_unavailable',
      new Error('Supabase production migration history is missing or malformed.'),
    );
  }

  evidence.schemaComparisonPerformed = true;
  const evaluated = core.evaluateMigrationHistory({
    ...row,
    migration_history: migrationHistory,
  }, repositoryMigrations, core.PRODUCTION_HISTORY_AUTHORITY_FLOOR, PRODUCTION_HISTORY_RUNTIME_ALIASES);
  const policy = evaluatePgjwtPolicy(row, {
    allowInjectedFallback: Boolean(options.fetchImpl) && options.requirePgjwtState !== true,
  });
  const socialGuard = evaluateSocialGuardPolicies(row, {
    // Synthetic API fixtures may omit the catalog readback; actual CLI/provider runs may not.
    allowInjectedFallback: Boolean(options.fetchImpl) && options.requireSocialGuardState !== true,
  });
  const circleAuth = evaluateCircleAuthPolicies(row, {
    // Production provider runs must observe this catalog readback. Synthetic fixtures may opt out.
    allowInjectedFallback: Boolean(options.fetchImpl) && options.requireCircleAuthState !== true,
  });
  const publicRoles = evaluatePublicRolePolicies(row, {
    // Production provider runs must prove no public-schema policy targets PostgreSQL PUBLIC.
    allowInjectedFallback: Boolean(options.fetchImpl) && options.requirePublicRoleState !== true,
  });

  evidence.authorityFloorVersion = evaluated.authorityFloorVersion;
  evidence.expectedVersion = evaluated.expectedVersion;
  evidence.liveMaxVersion = evaluated.liveMaxVersion;
  evidence.pgjwtObserved = policy.observed;
  evidence.pgjwtInstalled = policy.installed;
  evidence.pgjwtVersion = policy.version;
  evidence.socialGuardObserved = socialGuard.observed;
  evidence.socialGuardCount = socialGuard.count;
  evidence.circleAuthObserved = circleAuth.observed;
  evidence.circleAuthCount = circleAuth.count;
  evidence.publicRoleObserved = publicRoles.observed;
  evidence.publicRoleCount = publicRoles.count;
  evidence.requiredCanonicalVersions = evaluated.requiredCanonicalVersions;
  evidence.representedCanonicalVersions = evaluated.representedCanonicalVersions;
  evidence.acceptedAliasVersions = evaluated.acceptedAliasVersions;
  evidence.missingCanonicalVersions = evaluated.missingCanonicalVersions;
  evidence.unexpectedRecentVersions = evaluated.unexpectedRecentVersions;
  if (requireOpenBipCatalog) evidence.openBipCatalogVerified = row?.open_bip_catalog_verified === true;
  const openBipSatisfied = !requireOpenBipCatalog || evidence.openBipCatalogVerified;
  evidence.verified = evaluated.verified
    && policy.verified
    && socialGuard.verified
    && circleAuth.verified
    && publicRoles.verified
    && openBipSatisfied;
  evidence.status = !evaluated.verified
    ? 'schema-drift'
    : (!policy.verified ? 'extension-policy-drift'
      : (socialGuard.verified && circleAuth.verified && publicRoles.verified && openBipSatisfied ? 'verified' : 'authorization-drift'));
  evidence.checkedAt = new Date().toISOString();
  await writeEvidence(config.evidencePath, evidence);

  if (!evaluated.verified) {
    const missing = evaluated.missingCanonicalVersions.join(',') || 'none';
    const unexpected = evaluated.unexpectedRecentVersions
      .map((migration) => migration.liveVersion)
      .join(',') || 'none';
    throw new Error(
      `SUPABASE_PRODUCTION_SCHEMA_DRIFT: repo_head=${evaluated.expectedVersion}, `
      + `live_head=${evaluated.liveMaxVersion ?? 'missing'}, missing=${missing}, `
      + `unexpected=${unexpected}.`,
    );
  }

  if (!policy.verified) {
    throw new Error(
      'SUPABASE_EXTENSION_POLICY_DRIFT: '
      + `pgjwt expected installed=${policy.expectedInstalled} version=${policy.expectedVersion ?? 'none'}, `
      + `live installed=${policy.installed} version=${policy.version ?? 'none'}, observed=${policy.observed}.`,
    );
  }

  if (!socialGuard.verified) {
    throw new Error(
      'SUPABASE_SOCIAL_RLS_GUARD_DRIFT: '
      + `observed=${socialGuard.observed}, guarded=${socialGuard.count ?? 'unknown'}, `
      + `required=${socialGuard.expected}; production release remains blocked.`,
    );
  }

  if (!circleAuth.verified) {
    throw new Error(
      'SUPABASE_CIRCLE_POLICY_ROLE_DRIFT: '
      + `observed=${circleAuth.observed}, authenticated_only=${circleAuth.count ?? 'unknown'}, `
      + `required=${circleAuth.expected}; production release remains blocked.`,
    );
  }

  if (!publicRoles.verified) {
    throw new Error(
      'SUPABASE_PUBLIC_POLICY_ROLE_DRIFT: '
      + `observed=${publicRoles.observed}, public_role_policies=${publicRoles.count ?? 'unknown'}, `
      + 'required=0; production release remains blocked.',
    );
  }

  if (!openBipSatisfied) throw new Error('SUPABASE_OPEN_BIP_CATALOG_AUTHORIZATION_DRIFT');

  return evidence;
}

async function main() {
  let target;
  try {
    target = await resolveSupabaseTarget();
    process.env.SUPABASE_PROJECT_REF = target.projectRef;
    if (!clean(process.env.SUPABASE_URL)) process.env.SUPABASE_URL = target.projectUrl;
  } catch (error) {
    const config = core.configFromEnv(process.env);
    await retainSupabaseTargetIdentityFailureEvidence(config, error);
    throw new Error('SUPABASE_TARGET_RESOLUTION_FAILED');
  }

  let supabaseIdentity;
  try {
    supabaseIdentity = await verifySupabaseManagementIdentity({ target });
  } catch (error) {
    const config = core.configFromEnv(process.env);
    await retainSupabaseTargetIdentityFailureEvidence(config, error);
    throw new Error(classifySupabaseTargetIdentityFailure(error).errorCode);
  }

  await verifySupabaseProductionSchema({
    supabaseIdentity,
    requireOpenBipCatalog: process.env.REQUIRE_OPEN_BIP_CATALOG === 'true',
  });
  // Detailed witness data stays in the retained evidence file, not CI logs.
  console.log('SUPABASE_PRODUCTION_SCHEMA_VERIFY_PASSED');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(() => {
    console.error('SUPABASE_PRODUCTION_SCHEMA_VERIFY_FAILED');
    process.exitCode = 1;
  });
}
