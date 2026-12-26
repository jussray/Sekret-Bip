// In-memory outcome only. No private content, credential, or replay queue.
export type CloudSyncReceipt =
  | { outcome: 'acknowledged'; subject: string }
  | { outcome: 'local' }
  | { outcome: 'failed' };
export type CurrentSyncSession = () => boolean;
export type CloudSyncWork = (subject: string | null, isSessionCurrent: CurrentSyncSession) => Promise<CloudSyncReceipt | void>;
export type CloudSyncWrap = (work: CloudSyncWork) => Promise<void>;
export type CloudSyncStatus = 'local' | 'syncing' | 'synced' | 'failed' | 'idle';

type Attempt = { scope: symbol; subject: string | null; sequence: number };

export function createSyncReceiptTracker() {
  let active: { scope: symbol; subject: string | null } | null = null;
  let sequence = 0;
  return {
    bind(scope: symbol, subject: string | null) {
      active = { scope, subject };
      sequence += 1;
    },
    release(scope: symbol) {
      if (active?.scope === scope) {
        active = null;
        sequence += 1;
      }
    },
    begin(scope: symbol): Attempt | null {
      if (!active || active.scope !== scope) return null;
      return { ...active, sequence: ++sequence };
    },
    isSessionCurrent(attempt: Attempt): boolean {
      return active?.scope === attempt.scope && active.subject === attempt.subject;
    },
    settle(attempt: Attempt, receipt: CloudSyncReceipt | void): CloudSyncStatus | null {
      if (!active || active.scope !== attempt.scope || active.subject !== attempt.subject ||
        sequence !== attempt.sequence) return null;
      sequence += 1; // A terminal acknowledgement is single-use.
      if (!receipt || receipt.outcome === 'local') return 'local';
      if (receipt.outcome === 'acknowledged' && attempt.subject !== null &&
        receipt.subject === attempt.subject) return 'synced';
      return 'failed';
    },
  };
}
