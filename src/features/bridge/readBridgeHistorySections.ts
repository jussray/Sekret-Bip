import type { BridgeSignal, BridgeSignalsReadResult } from '@/utils/parentBridgeCompat';
import type { BridgeShare, BridgeSharesReadResult } from '@/features/bridge/bridgeShareCompat';
import type { BridgeSummaryListItem } from '@/types/bridgeSummary';
import type { RelationshipResult } from '@/types/relationshipLayer';

type PermanentUser = { id: string; is_anonymous?: boolean };
type BridgeHistoryReads = {
  signals: (userId: string) => Promise<BridgeSignalsReadResult>;
  shares: (userId: string) => Promise<BridgeSharesReadResult>;
  summaries: () => Promise<RelationshipResult<BridgeSummaryListItem[]>>;
};

type BridgeHistoryResult =
  | { ok: false; reason: 'not_authenticated' | 'read_failed' }
  | { ok: true; signals: BridgeSignal[]; shares: BridgeShare[];
      summaries: BridgeSummaryListItem[]; summaryAvailability: 'available' | 'not_configured' };

// Ordinary intentional Bridge signals and S2Tell shares do not depend on the
// separate gated summary feature. A disabled summary lane is not a successful
// read, and an enabled summary lane that fails is not an empty history.
export async function readBridgeHistorySections(
  user: PermanentUser | null,
  summariesEnabled: boolean,
  reads: BridgeHistoryReads,
): Promise<BridgeHistoryResult> {
  if (!user?.id || user.is_anonymous) return { ok: false, reason: 'not_authenticated' };
  try {
    const [signals, shares, summaries] = await Promise.all([
      reads.signals(user.id),
      reads.shares(user.id),
      summariesEnabled ? reads.summaries() : Promise.resolve(null),
    ]);
    if (!signals.ok || !shares.ok || (summariesEnabled && (!summaries || !summaries.ok))) {
      return { ok: false, reason: 'read_failed' };
    }
    return {
      ok: true,
      signals: signals.signals,
      shares: shares.shares,
      summaries: summaries?.ok ? summaries.value : [],
      summaryAvailability: summariesEnabled ? 'available' : 'not_configured',
    };
  } catch {
    return { ok: false, reason: 'read_failed' };
  }
}
