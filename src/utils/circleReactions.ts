export function normalizeCircleReactionCounts(value: unknown): Record<string, number> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number] => {
      const count = entry[1];
      return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0;
    }),
  );
}
