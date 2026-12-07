// Privacy-minimal onboarding funnel: only enumerated values, without account identifiers.
import { getSupabase } from './supabase';
import { normalizeFunnelPayload } from './telemetryPayload';

export type FunnelEventName = 'signup_attempted' | 'teen_age_selected';

export async function trackAnalyticsEvent(
  eventName: FunnelEventName,
  payload: unknown,
): Promise<boolean> {
  try {
    const approved = normalizeFunnelPayload(eventName, payload);
    if (!approved) return false;
    const sb = getSupabase();
    if (!sb) return false;
    const { error } = await sb.from('analytics_events').insert({
      event_name: eventName,
      payload: approved,
    });
    // Never log the payload or provider response.
    if (error) return false;
    return true;
  } catch {
    return false;
  }
}
