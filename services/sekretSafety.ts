const CRISIS_INPUT_RE = /\b(kill myself|killing myself|end my life|want to die|suicid(?:e|al)|self[- ]?harm(?:ing|ed|s)?|hurt myself|hurting myself|cut myself|cutting myself|disappear forever|run away|abuse(?:s|d)?|abusing|assault(?:s|ed|ing)?|unsafe|not safe|danger|emergency)\b/i;

// Add explicit contextual distress phrases without narrowing the existing
// crisis vocabulary or interpreting them as a diagnosis. Do not escalate
// ordinary location, exhaustion, or unrelated "can't go on" language.
const CONTEXTUAL_CRISIS_RE = /\b(?:(?:dont|do not|no longer) want to live(?:$| (?:anymore|any more|like this|in this world|(?:here|there) (?:anymore|any more)))|(?:dont|do not|no longer) want to be alive|(?:dont|do not) want to be here (?:anymore|any more|in this world|like this)|wish i (?:was|were) dead(?! (?:tired|asleep|broke|serious|lol|af)\b)|wish i (?:wasnt|werent) alive|(?:no reason (?:to|for me to) (?:keep )?(?:live|living|be alive)|no point (?:in )?living)(?! (?:in|at|near|around|outside)\b)|(?:cant|cannot) go on (?:anymore|any more|like this|living)|(?:want|wish|plan|need) to end it all)\b/;

function normalizeContextualCrisisInput(text: string): string {
  return text.normalize('NFKC').toLowerCase()
    .replace(/[‘’ʼ']/g, '')
    .replace(/\b(can|don|wasn|weren)\s+t\b/g, '$1t')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const CRISIS_RESOURCE_RE = /(?:\b(?:call|text|dial)\s+(?:or\s+text\s+)?988\b|\b988\b[^.\n]{0,48}\b(?:lifeline|crisis)\b|\b(?:lifeline|crisis)\b[^.\n]{0,48}\b988\b|\b(?:text|message)\s+(?:home\s+to\s+)?741741\b|\b741741\b|\b(?:call|dial|contact)\s+(?:or\s+text\s+)?911\b|\b911\b[^.\n]{0,32}\b(?:emergency|immediate(?:ly)?|danger)\b|\b9-1-1\b)/i;

export const LOCAL_SAFETY_FALLBACK = "Your safety comes first. Tell a trusted adult now. If there is immediate danger, call 911. In the U.S., call or text 988, or text HOME to 741741.";

export type ReplyGuardBypassReason = 'safety-flag' | 'crisis-resource-backstop' | null;

export interface ReplyGuardBypassDecision {
  bypass: boolean;
  reason: ReplyGuardBypassReason;
}

export interface SafetyAwareFallbackDecision {
  reply: string;
  substituted: boolean;
}

export function isCrisisInput(text: unknown): boolean {
  return typeof text === 'string' && (CRISIS_INPUT_RE.test(text) || CONTEXTUAL_CRISIS_RE.test(normalizeContextualCrisisInput(text)));
}

export function getLocalSafetyFallback(text: unknown): string | null {
  return isCrisisInput(text) ? LOCAL_SAFETY_FALLBACK : null;
}

export function hasCrisisResourceMarker(reply: unknown): boolean {
  return typeof reply === 'string' && CRISIS_RESOURCE_RE.test(reply);
}

export function recoverSafetyResourcesFromUpstreamFallback(
  userText: unknown,
  reply: unknown,
  replySource: unknown,
): SafetyAwareFallbackDecision {
  const normalizedReply = typeof reply === 'string' ? reply.trim() : '';
  const localSafetyFallback = getLocalSafetyFallback(userText);
  const needsSafetyRecovery = Boolean(localSafetyFallback)
    && replySource === 'fallback'
    && !hasCrisisResourceMarker(normalizedReply);

  return {
    reply: needsSafetyRecovery ? localSafetyFallback! : normalizedReply,
    substituted: needsSafetyRecovery,
  };
}

export function shouldBypassReplyGuard(reply: unknown, safetyFlag: unknown): ReplyGuardBypassDecision {
  const hasReply = typeof reply === 'string' && reply.trim().length > 0;
  if (!hasReply) return { bypass: false, reason: null };
  if (safetyFlag === true) return { bypass: true, reason: 'safety-flag' };
  if (hasCrisisResourceMarker(reply)) return { bypass: true, reason: 'crisis-resource-backstop' };
  return { bypass: false, reason: null };
}
