/** Local, consent-based general wellness suggestions. No provider or persistence. */
export type Need = 'rest' | 'reset' | 'connection';
export type Anchor = 'after_waking' | 'after_school' | 'before_bed';
export type Place = 'quiet_space' | 'desk' | 'shared_space';
export type RoutineInput = { consent: boolean; source: 'self_report'; need: Need; anchor: Anchor; place: Place };
export type Habit = Readonly<{ id: Need; habit: string; durationSeconds: number; busyVersion: string; busySeconds: number; when: string; where: string; source: 'self_report' }>;
const habits = {
  rest: { habit: 'Take two minutes away from notifications and settle comfortably.', durationSeconds: 120, busyVersion: 'Take a fifteen-second quiet pause.', busySeconds: 15 },
  reset: { habit: 'Take one minute to notice the sounds and objects around you.', durationSeconds: 60, busyVersion: 'Notice one thing around you for ten seconds.', busySeconds: 10 },
  connection: { habit: 'Spend two minutes thinking of someone you trust and something you could share with them.', durationSeconds: 120, busyVersion: 'Think of one trusted person for fifteen seconds.', busySeconds: 15 },
} as const;
const anchors = { after_waking: 'After waking up', after_school: 'After school or your usual daytime activity', before_bed: 'Before getting ready for bed' } as const;
const places = { quiet_space: 'In a quiet space you choose', desk: 'At your desk or usual seat', shared_space: 'In a comfortable shared space' } as const;
function hasKey<T extends object>(obj: T, key: unknown): key is keyof T { return typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key); }
export function suggestHabit(value: unknown): Habit | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (input.consent !== true || input.source !== 'self_report' || !hasKey(habits, input.need) || !hasKey(anchors, input.anchor) || !hasKey(places, input.place)) return null;
  return Object.freeze({id: input.need, ...habits[input.need], when: anchors[input.anchor], where: places[input.place], source: 'self_report'});
}
