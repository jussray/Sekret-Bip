export function releaseProbeUrl(surface: 'frontend-marker' | 'api-health', origin: string): string;
export function verifyReleaseIdentity(input: {
  surface: 'frontend-marker' | 'api-health';
  origin: string;
  expectedSha?: string;
  payload: unknown;
}): void;
