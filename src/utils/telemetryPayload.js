/** @param {unknown} eventName @param {unknown} payload */
export function normalizeFunnelPayload(eventName, payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const record = /** @type {Record<string, unknown>} */ (payload);
  const keys = Object.keys(record);
  if (eventName === 'signup_attempted') {
    if (keys.length !== 2 || !Object.hasOwn(record, 'side') || !Object.hasOwn(record, 'age_band')) return null;
    if ((record.side !== 'teen' && record.side !== 'parent') || record.age_band !== null) return null;
    return { side: record.side, age_band: null };
  }
  if (eventName === 'teen_age_selected') {
    if (keys.length !== 1 || !Object.hasOwn(record, 'age_band')) return null;
    const band = record.age_band;
    if (band !== 'under-13' && band !== '13-15' && band !== '16-17' && band !== '18-19' && band !== 'parent') return null;
    return { age_band: band };
  }
  return null;
}
