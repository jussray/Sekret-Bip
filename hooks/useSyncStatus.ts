import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createSyncReceiptTracker, type CloudSyncReceipt, type CloudSyncStatus, type CloudSyncWork, type CurrentSyncSession } from '@/utils/syncReceipt';

type WorkResult = { ok: true; receipt: CloudSyncReceipt | void } | { ok: false };

async function observeCloudWork(work: CloudSyncWork, subject: string | null, current: CurrentSyncSession): Promise<WorkResult> {
  try {
    return { ok: true, receipt: await work(subject, current) };
  } catch {
    return { ok: false };
  }
}

/**
 * Observes only explicit cloud acknowledgement. Legacy void operations remain
 * unconfirmed; changing account/session invalidates all earlier attempts.
 * No data is queued or replayed, and the session object is never read or stored.
 */
export function useSyncStatus(subject: string | null, sessionIdentity: object | null) {
  // An ephemeral identity epoch; never a token or persisted identifier.
  const scope = useMemo(() => Symbol('sync-attempt-scope'), [subject, sessionIdentity]);
  const tracker = useRef(createSyncReceiptTracker()).current;
  const [record, setRecord] = useState<{ scope: symbol; status: CloudSyncStatus }>({ scope, status: 'idle' });

  useLayoutEffect(() => {
    tracker.bind(scope, subject);
    return () => tracker.release(scope);
  }, [scope, subject, tracker]);

  const withSyncWrap = useCallback(async (work: CloudSyncWork) => {
    const attempt = tracker.begin(scope);
    if (!attempt) return; // A stale callback has no authority to start a write.
    setRecord({ scope, status: attempt.subject ? 'syncing' : 'local' });
    const result = await observeCloudWork(work, attempt.subject, () => tracker.isSessionCurrent(attempt));
    const status = tracker.settle(attempt, result.ok ? result.receipt : { outcome: 'failed' });
    if (status !== null) setRecord({ scope, status });
  }, [scope, tracker]);

  return { syncStatus: record.scope === scope ? record.status : 'idle', withSyncWrap };
}
