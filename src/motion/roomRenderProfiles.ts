/** Scene-only grades. Never applied to companion art, controls or text. */
export const ROOM_RENDER_PROFILES = [
  { id: 'canon', label: 'Original room', hint: 'the original artwork and lighting', tint: 'transparent' },
  { id: 'moonlit', label: 'Moonlit cinema', hint: 'a gentle violet atmosphere', tint: 'rgba(31,17,67,0.08)' },
  { id: 'golden', label: 'Golden story', hint: 'a soft warm atmosphere', tint: 'rgba(167,99,45,0.06)' },
] as const;

export type RoomRenderProfileId = typeof ROOM_RENDER_PROFILES[number]['id'];

export function resolveRoomRenderProfile(value: unknown) {
  return ROOM_RENDER_PROFILES.find(profile => profile.id === value) ?? ROOM_RENDER_PROFILES[0];
}
