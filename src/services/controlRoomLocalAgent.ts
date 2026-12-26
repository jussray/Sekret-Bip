import type { FounderOperatorPlan } from '@/types/controlRoomFounderOperator';

export type LocalAgentStatus = 'checking' | 'online' | 'offline';

export type LocalMissionRun = {
  missionId: string;
  status: 'passed' | 'failed' | 'timed_out';
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  exitCode: number | null;
  signal?: string | null;
  stdout: string;
  stderr: string;
  error?: string;
};

export type LocalAgentHealth = {
  ok: true;
  mode: 'loopback-only';
  activeMission: string | null;
  allowedMissions: string[];
  latestRun: LocalMissionRun | null;
};

export type FounderOperatorPersistence = {
  ok: true;
  planId: string;
  reportPath: string;
  latestPath: string;
  evidenceLevel: 'plan-only' | 'local-evidence';
  localMissionEvidence: Pick<LocalMissionRun, 'missionId' | 'status' | 'startedAt' | 'finishedAt' | 'durationMs' | 'exitCode'> | null;
};

// The supported launcher starts Expo web and a server bound to IPv4 loopback.
// Validate the original string, not a normalized URL that can hide userinfo,
// encoded hosts, dot segments or alternate IPv4 representations.
function canonicalLoopbackOrigin(value: string): string | null {
  const match = /^http:\/\/(?:127\.0\.0\.1|localhost):([1-9][0-9]{3,4})\/?$/.exec(value);
  if (!match || match[0] !== value || Number(match[1]) < 1024 || Number(match[1]) > 65535) return null;
  return value.replace(/\/$/, '');
}

const baseUrl = canonicalLoopbackOrigin(process.env.EXPO_PUBLIC_CONTROL_ROOM_LOCAL_AGENT_URL || 'http://127.0.0.1:4317');
const token = process.env.EXPO_PUBLIC_CONTROL_ROOM_LOCAL_TOKEN || '';

function canUseLocalAgent(): boolean {
  // React Native transports need not enforce Fetch redirect mode. Only the
  // documented localhost browser launcher is supported for this bearer token.
  return typeof __DEV__ !== 'undefined' && __DEV__ && token.length >= 32 &&
    baseUrl !== null && typeof document !== 'undefined' && typeof window !== 'undefined' &&
    typeof window.fetch === 'function' && canonicalLoopbackOrigin(window.location.origin) !== null;
}

async function request<T>(path: string, init?: RequestInit, timeoutMs = 12_000, acceptMissionFailure = false): Promise<T> {
  if (!canUseLocalAgent()) throw new Error('local_agent_not_started');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response: Response;
    try {
      response = await window.fetch(`${baseUrl}${path}`, {
        ...init,
        headers: {
          ...init?.headers,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        redirect: 'error',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
    } catch {
      throw new Error('local_agent_unavailable');
    }
    if (!response.ok && !acceptMissionFailure) throw new Error(`local_agent_http_${response.status}`);
    let body: T;
    try {
      body = await response.json() as T;
    } catch {
      throw new Error('invalid_local_agent_response');
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid_local_agent_response');
    return body;
  } finally {
    clearTimeout(timer);
  }
}

function fixedMissionError(run: LocalMissionRun): LocalMissionRun {
  if (!run.error) return run;
  return { ...run, error: run.error === 'mission_timeout' ? 'mission_timeout' : 'local_agent_mission_failed' };
}

export async function getLocalControlRoomAgentHealth(): Promise<LocalAgentHealth> {
  const health = await request<LocalAgentHealth>('/health');
  return { ...health, latestRun: health.latestRun ? fixedMissionError(health.latestRun) : null };
}

export async function runLocalControlRoomMission(missionId: string): Promise<LocalMissionRun> {
  if (!/^[a-z0-9-]+$/.test(missionId)) throw new Error('invalid_mission_id');
  const run = await request<LocalMissionRun & { error?: string }>(
    `/missions/${encodeURIComponent(missionId)}`,
    { method: 'POST', body: '{}' },
    11 * 60 * 1000,
    true,
  );
  if (!run.missionId || !['passed', 'failed', 'timed_out'].includes(run.status)) throw new Error('invalid_local_agent_response');
  return fixedMissionError(run);
}

export async function persistFounderOperatorPlan(plan: FounderOperatorPlan): Promise<FounderOperatorPersistence> {
  if (plan.schemaVersion !== 1 || !/^[a-z0-9-]+$/.test(plan.id)) throw new Error('invalid_founder_operator_plan');
  if (!['plan-only', 'local-evidence'].includes(plan.evidenceLevel)) throw new Error('unsupported_founder_operator_evidence_level');
  return request<FounderOperatorPersistence>(
    '/founder-operator/plans',
    { method: 'POST', body: JSON.stringify(plan) },
    15_000,
  );
}