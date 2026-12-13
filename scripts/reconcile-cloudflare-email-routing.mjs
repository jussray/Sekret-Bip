import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { cloudflareRequestFailure, safeCloudflareErrorReason } from './cloudflare-provider-error.mjs';

const API_BASE = 'https://api.cloudflare.com/client/v4';
const EVIDENCE_PATH = 'artifacts/cloudflare-email-routing-evidence.json';
const PRE_APPLY_EVIDENCE_PATH = 'artifacts/cloudflare-email-routing-pre-apply-evidence.json';

export const EMAIL_ALIASES = Object.freeze([
  'hello',
  'founder',
  'partnerships',
  'support',
  'parents',
  'safety',
  'privacy',
  'legal',
  'security',
]);

export function configFromEnv(env = process.env) {
  return {
    token: env.CLOUDFLARE_API_TOKEN || '',
    zoneName: env.BIP_EMAIL_ZONE || 'sekretbip.net',
    workerName: env.BIP_EMAIL_WORKER || 'sekret-backend',
    destinationEmail: env.BIP_EMAIL_DESTINATION || 'sekretbip@gmail.com',
    zoneId: env.CLOUDFLARE_ZONE_ID || '',
    accountId: env.CLOUDFLARE_ACCOUNT_ID || '',
  };
}

// Workflow logs on this public repository are public: never print the full destination inbox.
export function maskEmail(email) {
  const [local = '', domain = ''] = String(email || '').split('@');
  if (!local || !domain) return '[redacted]';
  return `${local[0]}***@${domain}`;
}

export function buildWorkerRule(alias, config = configFromEnv({})) {
  const address = `${alias}@${config.zoneName}`;
  return {
    name: `Route ${address} to ${config.workerName}`,
    enabled: true,
    matchers: [{ type: 'literal', field: 'to', value: address }],
    actions: [{ type: 'worker', value: [config.workerName] }],
  };
}



async function cfRequest(config, path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success === false) {
    throw cloudflareRequestFailure(payload, response.status);
  }
  return payload;
}

async function verifyToken(config) {
  const attempts = [];
  const verificationPaths = ['/user/tokens/verify'];
  if (config.accountId) {
    verificationPaths.push(`/accounts/${config.accountId}/tokens/verify`);
  }

  for (const path of verificationPaths) {
    try {
      const payload = await cfRequest(config, path);
      const status = payload?.result?.status;
      if (status === 'active') {
        process.stdout.write('CLOUDFLARE_API_TOKEN_ACTIVE');
        return payload.result;
      }
      attempts.push(`${path}: status=${status || 'unknown'}`);
    } catch (error) {
      attempts.push(safeCloudflareErrorReason(error));
    }
  }

  try {
    const payload = await cfRequest(
      config,
      `/zones?name=${encodeURIComponent(config.zoneName)}&status=active&per_page=50`,
    );
    const zone = payload?.result?.find((candidate) => candidate?.name === config.zoneName);
    if (zone?.id) {
      process.stdout.write('CLOUDFLARE_API_TOKEN_ACTIVE');
      return { id: null, status: 'active' };
    }
    attempts.push(`zone-access: ${config.zoneName} was not returned`);
  } catch (error) {
    attempts.push(safeCloudflareErrorReason(error));
  }

  throw new Error('CLOUDFLARE_API_TOKEN_INVALID_OR_UNSCOPED');
}

async function discoverZone(config) {
  if (config.zoneId) {
    const payload = await cfRequest(config, `/zones/${config.zoneId}`);
    const zone = payload?.result;
    if (zone?.id !== config.zoneId || zone?.name !== config.zoneName ||
        (config.accountId && zone.account?.id !== config.accountId)) {
      throw new Error('ZONE_ID_MISMATCH');
    }
    const accountId = config.accountId || zone.account?.id;
    if (!accountId) {
      throw new Error('ACCOUNT_ID_NOT_FOUND: grant Zone Read access or set CLOUDFLARE_ACCOUNT_ID.');
    }
    return { ...config, accountId };
  }

  const payload = await cfRequest(
    config,
    `/zones?name=${encodeURIComponent(config.zoneName)}&status=active&per_page=50`,
  );
  const zone = payload?.result?.find((candidate) => candidate?.name === config.zoneName);
  if (!zone?.id || (config.accountId && zone.account?.id !== config.accountId)) {
    throw new Error('ZONE_NOT_FOUND');
  }

  const accountId = config.accountId || zone.account?.id;
  if (!accountId) {
    throw new Error('ACCOUNT_ID_NOT_FOUND: set CLOUDFLARE_ACCOUNT_ID or grant Zone Read access.');
  }

  return { ...config, zoneId: zone.id, accountId };
}

const CLOUDFLARE_MX_HOSTS = new Set([
  'route1.mx.cloudflare.net', 'route2.mx.cloudflare.net', 'route3.mx.cloudflare.net',
]);
const dnsName = (value) => typeof value === 'string' ? value.trim().toLowerCase().replace(/\.$/u, '') : '';

async function assertApexMxSafe(config) {
  const query = new URLSearchParams({ type: 'MX', name: config.zoneName, per_page: '100' });
  const payload = await cfRequest(config, `/zones/${config.zoneId}/dns_records?${query}`);
  const records = payload?.result;
  if (!Array.isArray(records) || !Number.isSafeInteger(payload?.result_info?.total_count) ||
      payload.result_info.total_count !== records.length ||
      !records.every(record => record?.type === 'MX' && dnsName(record.name) === dnsName(config.zoneName) &&
        dnsName(record.content))) {
    throw new Error('EMAIL_ROUTING_APEX_MX_UNVERIFIED');
  }
  if (records.some(record => !CLOUDFLARE_MX_HOSTS.has(dnsName(record.content)))) {
    throw new Error('EMAIL_ROUTING_FOREIGN_APEX_MX');
  }
}

async function routingDns(config) {
  // The routing settings endpoint exposes enabled/status. The /dns GET is
  // instead an array of recommended records and does not prove readiness.
  const payload = await cfRequest(config, `/zones/${config.zoneId}/email/routing`);
  const result = payload?.result;
  if (typeof result?.enabled !== 'boolean' || typeof result?.status !== 'string' || !result.status) {
    throw new Error('EMAIL_ROUTING_DNS_UNVERIFIED');
  }
  return result;
}

async function ensureRoutingDns(config) {
  const current = await routingDns(config);
  await assertApexMxSafe(config);
  if (current.enabled && current.status === 'ready') {
    process.stdout.write('EMAIL_ROUTING_DNS_OK');
    return current;
  }

  await cfRequest(config, `/zones/${config.zoneId}/email/routing/dns`, {
    method: 'POST',
    body: { name: config.zoneName },
  });

  const after = await routingDns(config);
  if (!after.enabled || after.status !== 'ready') throw new Error('EMAIL_ROUTING_DNS_NOT_READY');
  process.stdout.write('EMAIL_ROUTING_DNS_ENABLED');
  return after;
}

async function listDestinations(config) {
  const payload = await cfRequest(
    config,
    `/accounts/${config.accountId}/email/routing/addresses?per_page=100`,
  );
  return payload?.result || [];
}

function isVerifiedDestination(destination) {
  const verified = destination?.verified;
  return typeof verified === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(verified)
    && Number.isFinite(Date.parse(verified));
}

async function ensureVerifiedDestination(config) {
  const destinations = await listDestinations(config);
  let destination = destinations.find(
    (candidate) => candidate?.email?.toLowerCase() === config.destinationEmail.toLowerCase(),
  );

  if (!destination) {
    const created = await cfRequest(config, `/accounts/${config.accountId}/email/routing/addresses`, {
      method: 'POST',
      body: { email: config.destinationEmail },
    });
    destination = created?.result;
    process.stdout.write('DESTINATION_CREATED');
  }

  if (!isVerifiedDestination(destination)) {
    throw new Error('DESTINATION_VERIFICATION_REQUIRED');
  }

  process.stdout.write('DESTINATION_VERIFIED');
  return destination;
}

function recipientForRule(rule) {
  return rule?.matchers?.find(
    (matcher) => matcher?.type === 'literal' && matcher?.field === 'to',
  )?.value;
}

function workerForRule(rule) {
  return rule?.actions?.find((action) => action?.type === 'worker')?.value?.[0];
}

function ruleMatchesDesired(rule, desired) {
  return (
    rule?.enabled === true &&
    recipientForRule(rule)?.toLowerCase() === recipientForRule(desired)?.toLowerCase() &&
    workerForRule(rule) === workerForRule(desired)
  );
}

async function listRules(config) {
  const payload = await cfRequest(
    config,
    `/zones/${config.zoneId}/email/routing/rules?per_page=100`,
  );
  return payload?.result || [];
}

async function getCatchAll(config) {
  const payload = await cfRequest(
    config,
    `/zones/${config.zoneId}/email/routing/rules/catch_all`,
  );
  return payload?.result || null;
}

function supportedAddressSet(config) {
  return new Set(EMAIL_ALIASES.map((alias) => `${alias}@${config.zoneName}`.toLowerCase()));
}

export function findDuplicateSupportedRules(rules, config = configFromEnv({})) {
  const supported = supportedAddressSet(config);
  const grouped = new Map();
  for (const rule of rules) {
    const address = recipientForRule(rule)?.toLowerCase();
    if (!address || !supported.has(address)) continue;
    grouped.set(address, [...(grouped.get(address) || []), rule]);
  }
  return [...grouped.entries()]
    .filter(([, matches]) => matches.length > 1)
    .map(([address, matches]) => ({ address, ids: matches.map((rule) => rule?.id).filter(Boolean) }));
}

function assertNoDuplicateSupportedRules(rules, config) {
  const duplicates = findDuplicateSupportedRules(rules, config);
  if (duplicates.length) {
    throw new Error('DUPLICATE_SUPPORTED_ROUTES');
  }
}

function assertCatchAllSafe(catchAll) {
  if (typeof catchAll?.enabled !== 'boolean') {
    throw new Error('CATCH_ALL_UNVERIFIED');
  }
  if (catchAll.enabled === true) {
    throw new Error('CATCH_ALL_ENABLED: disable the Email Routing catch-all so unknown Se\'kret Bip aliases are rejected.');
  }
  process.stdout.write('CATCH_ALL_SAFE');
}

export function buildSafeEmailRoutingReceipt({
  config, phase, dns, destination, rules = [], catchAll, now = () => new Date(),
}) {
  return {
    schemaVersion: 1,
    phase,
    generatedAt: now().toISOString(),
    zone: config.zoneName,
    worker: config.workerName,
    destination: destination
      ? { configured: true, verified: isVerifiedDestination(destination) }
      : null,
    routingDns: dns
      ? { enabled: dns.enabled === true, ready: dns.status === 'ready' }
      : null,
    // Cloudflare routing matchers/actions may contain arbitrary destination
    // emails or provider-created values. Persist only supported alias labels
    // and boolean proof, never raw provider records or unrelated addresses.
    catchAll: typeof catchAll?.enabled === 'boolean' ? { enabled: catchAll.enabled } : null,
    rules: rules.map((rule) => {
      const recipient = String(recipientForRule(rule) || '').toLowerCase();
      const supportedAlias = EMAIL_ALIASES.find((alias) =>
        recipient === `${alias}@${config.zoneName}`.toLowerCase(),
      );
      return {
        alias: supportedAlias ?? null,
        enabled: rule?.enabled === true,
        canonicalWorker: workerForRule(rule) === config.workerName,
      };
    }),
  };
}

async function writeEvidence(args) {
  await mkdir('artifacts', { recursive: true });
  const evidence = buildSafeEmailRoutingReceipt(args);
  const serialized = `${JSON.stringify(evidence, null, 2)}\n`;
  if (args.phase === 'pre-apply') {
    await writeFile(PRE_APPLY_EVIDENCE_PATH, serialized, 'utf8');
  }
  await writeFile(EVIDENCE_PATH, serialized, 'utf8');
  process.stdout.write('CLOUDFLARE_EMAIL_ROUTING_EVIDENCE_WRITTEN');
}

async function ensureWorkerRules(config) {
  let rules = await listRules(config);
  assertNoDuplicateSupportedRules(rules, config);

  for (const alias of EMAIL_ALIASES) {
    const desired = buildWorkerRule(alias, config);
    const address = recipientForRule(desired);
    const existing = rules.find(
      (rule) => recipientForRule(rule)?.toLowerCase() === address.toLowerCase(),
    );

    if (!existing) {
      const created = await cfRequest(config, `/zones/${config.zoneId}/email/routing/rules`, {
        method: 'POST',
        body: desired,
      });
      rules.push(created?.result);
      process.stdout.write('ROUTE_CREATED');
      continue;
    }

    if (ruleMatchesDesired(existing, desired)) {
      process.stdout.write('ROUTE_OK');
      continue;
    }

    if (!existing.id) {
      throw new Error('ROUTE_ID_MISSING');
    }

    const repaired = await cfRequest(
      config,
      `/zones/${config.zoneId}/email/routing/rules/${existing.id}`,
      { method: 'PUT', body: desired },
    );
    rules = rules.map((rule) => (rule?.id === existing.id ? repaired?.result : rule));
    process.stdout.write('ROUTE_REPAIRED');
  }

  const finalRules = await listRules(config);
  assertNoDuplicateSupportedRules(finalRules, config);
  for (const alias of EMAIL_ALIASES) {
    const desired = buildWorkerRule(alias, config);
    const address = recipientForRule(desired);
    const actual = finalRules.find(
      (rule) => recipientForRule(rule)?.toLowerCase() === address.toLowerCase(),
    );
    if (!actual || !ruleMatchesDesired(actual, desired)) {
      throw new Error('ROUTE_VERIFICATION_FAILED');
    }
  }
  return finalRules;
}

export async function reconcileCloudflareEmailRouting(config = configFromEnv()) {
  if (!config.token) {
    throw new Error(
      'CLOUDFLARE_API_TOKEN_MISSING: add a GitHub Actions secret with Zone Read, Zone Settings Write, Email Routing Rules Write, and Email Routing Addresses Write.',
    );
  }

  await verifyToken(config);
  const resolved = await discoverZone(config);
  await assertApexMxSafe(resolved);
  const preDns = await routingDns(resolved);
  const preDestinations = await listDestinations(resolved);
  const preDestination = preDestinations.find(
    (candidate) => candidate?.email?.toLowerCase() === resolved.destinationEmail.toLowerCase(),
  ) || null;
  const preRules = await listRules(resolved);
  const preCatchAll = await getCatchAll(resolved);
  await writeEvidence({
    config: resolved,
    phase: 'pre-apply',
    dns: preDns,
    destination: preDestination,
    rules: preRules,
    catchAll: preCatchAll,
  });

  assertNoDuplicateSupportedRules(preRules, resolved);
  assertCatchAllSafe(preCatchAll);

  await ensureRoutingDns(resolved);
  await ensureVerifiedDestination(resolved);
  const finalRules = await ensureWorkerRules(resolved);
  const finalDns = await routingDns(resolved);
  const finalDestinations = await listDestinations(resolved);
  const finalDestination = finalDestinations.find(
    (candidate) => candidate?.email?.toLowerCase() === resolved.destinationEmail.toLowerCase(),
  ) || null;
  const finalCatchAll = await getCatchAll(resolved);
  assertCatchAllSafe(finalCatchAll);

  await writeEvidence({
    config: resolved,
    phase: 'post-apply',
    dns: finalDns,
    destination: finalDestination,
    rules: finalRules,
    catchAll: finalCatchAll,
  });

  if (!finalDns.enabled || finalDns.status !== 'ready') throw new Error('EMAIL_ROUTING_DNS_NOT_READY');
  if (!isVerifiedDestination(finalDestination)) throw new Error('DESTINATION_VERIFICATION_REQUIRED');
  process.stdout.write('EMAIL_ROUTING_RECONCILED');
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const config = configFromEnv(env);
  const apply = argv.includes('--apply');

  if (apply) process.stdout.write('CLOUDFLARE_EMAIL_ROUTING_APPLY');
  else process.stdout.write('CLOUDFLARE_EMAIL_ROUTING_PLAN');

  if (!apply) return;
  await reconcileCloudflareEmailRouting(config);
}

const invokedDirectly = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  main().catch((error) => {
    if (error?.message === 'EMAIL_ROUTING_FOREIGN_APEX_MX') {
      process.stderr.write('EMAIL_ROUTING_FOREIGN_APEX_MX');
    } else if (error?.message === 'EMAIL_ROUTING_APEX_MX_UNVERIFIED') {
      process.stderr.write('EMAIL_ROUTING_APEX_MX_UNVERIFIED');
    } else {
      process.stderr.write('CLOUDFLARE_EMAIL_ROUTING_RECONCILIATION_FAILED');
    }
    process.exitCode = 1;
  });
}
