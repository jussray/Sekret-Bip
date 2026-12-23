// Only direct admissions at the start of a statement: do not infer guilt from
// reported speech, question-led statements, hypotheticals, denials, or ambiguous mentions.
const DIRECT_PHYSICAL_HARM_ADMISSION = /^\s*(?:i|we)\s+(?:hit|punched|kicked|slapped|shoved|threatened|bullied)\s+(?:(?:my|our|his|her|their|the|a)\s+)?(?:brother|sister|friend|parent|mom|dad|mother|father|teacher|kid|boy|girl|person|someone|him|her|them)\b/i;
const DIRECT_DISHONEST_CONDUCT_ADMISSION = /^\s*(?:i|we)\s+(?:lied\s+to\b|cheated\s+on\b|stole\s+\S)/i;

export function getFallbackAccountability(userText: string): { kind: 'physical' | 'dishonesty'; reply: string } | null {
  return DIRECT_PHYSICAL_HARM_ADMISSION.test(userText)
    ? { kind: 'physical', reply: "If you mean someone was physically hurt or threatened, strong feelings can help explain what happened, but they don't make hurting or threatening someone okay. If anyone was hurt or isn't safe, get a trusted adult's help. When it's safe, take responsibility and consider a small step to repair the impact. If you meant a game or something else, tell me what happened." }
    : DIRECT_DISHONEST_CONDUCT_ADMISSION.test(userText)
      ? { kind: 'dishonesty', reply: "There may be a reason for what happened, but the impact still matters. If your choice hurt someone's trust, you can take responsibility without beating yourself up. Think of one honest, safe way to make things right." }
      : null;
}
