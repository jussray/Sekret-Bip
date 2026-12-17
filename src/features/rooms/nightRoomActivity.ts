/** Session-only, allowlisted Night room activity. No journal or user text. */
export const NIGHT_ANCHORS = {
  window: { label: 'Window', activity: 'lookingOutWindow', pose: 'window', left: '6%' },
  desk: { label: 'Desk', activity: 'writing', pose: 'writing', left: '20%' },
  moonChair: { label: 'Moon chair', activity: 'resting', pose: 'moonChair', left: '13%' },
  door: { label: 'Door', activity: 'idle', pose: 'neutral', left: '3%' },
  journal: { label: 'Journal', activity: 'writing', pose: 'writing', left: '9%' },
  microphone: { label: 'Microphone', activity: 'usingMicrophone', pose: 'microphone', left: '22%' },
  recordPlayer: { label: 'Record player', activity: 'usingHeadphones', pose: 'headphones', left: '1%' },
  floor: { label: 'Floor', activity: 'listening', pose: 'listening', left: '16%' },
} as const;

export type NightAnchor = keyof typeof NIGHT_ANCHORS;
export type NightActivity = { anchor: NightAnchor } & typeof NIGHT_ANCHORS[NightAnchor];
export type ScopedNightActivity = { scope: string; anchor: NightAnchor };

export const defaultNightActivity: NightActivity = { anchor: 'window', ...NIGHT_ANCHORS.window };

export function selectNightActivity(value: unknown): NightActivity {
  if (typeof value !== 'string' || !Object.prototype.hasOwnProperty.call(NIGHT_ANCHORS, value)) {
    return defaultNightActivity;
  }
  const anchor = value as NightAnchor;
  return { anchor, ...NIGHT_ANCHORS[anchor] };
}

export function restoreNightActivity(record: ScopedNightActivity | null, scope: string | null): NightActivity {
  return scope && record?.scope === scope ? selectNightActivity(record.anchor) : defaultNightActivity;
}
