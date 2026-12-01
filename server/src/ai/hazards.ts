// Deterministic urgent-hazard check. It runs before and independently of the model,
// so the fixed safety message still appears if the model misses a hazard or is down.
// server/test/hazards.test.ts holds the phrasings it must catch and the ones it must not.

// Harmless phrases that contain hazard words. They are removed before matching, so
// "the fire escape window is stuck" is not a fire, but "fire escape window is stuck and I smell smoke" still is.
const BENIGN = [
  /\bfire (escape|exit|door|extinguisher|place|pit|alarm test)s?\b/gi,
  /\bsmoke (detector|alarm)s?\b[^.!?]*\b(chirp\w*|beep\w* once|low battery|batter(y|ies)|replace\w*|install\w*|missing|test\w*)\b/gi,
  /\b(replace|change|install|need|missing)\b[^.!?]*\bsmoke (detector|alarm)s?\b/gi,
  /\bflood ?lights?\b/gi,
  /\bgas (bill|meter reading|station|mileage)\b/gi,
];

const HAZARD_PATTERNS: { label: string; pattern: RegExp }[] = [
  {
    label: 'gas smell',
    pattern: /\b(gas (smell|leak|odou?r)|smell\w* (like |of )?(natural )?gas|rotten eggs?|sulfur smell|gas (is )?(hissing|leaking)|hissing\b[^.!?]*\bgas|hear\w* gas)\b/i,
  },
  { label: 'carbon monoxide', pattern: /\b(carbon monoxide|co (alarm|detector))\b/i },
  {
    label: 'fire or smoke',
    pattern: /\b(fire|flames?|smoke|smoking|burning( smell)?|smell\w* (like )?(something )?(is )?burn\w*|scorch\w*)\b/i,
  },
  {
    label: 'electrical hazard',
    pattern: /\b(sparks?|sparking|exposed wires?|live wires?|shock(ed|ing)?|electrocut\w*|(outlet|switch|plug|panel|breaker)s?\b[^.!?]*\b(hot|melt\w*|scorch\w*|buzz\w*|smok\w*))\b/i,
  },
  {
    label: 'flooding',
    pattern: /\b(flood(ed|ing|s)?|water (is )?(pouring|gushing|spraying|everywhere)|burst pipes?|pipes? (has )?burst|sewage)\b/i,
  },
  { label: 'ceiling collapse', pattern: /\bceiling\b[^.!?]*\b(collaps\w*|falling|caving|sagg\w*|bulg\w*)/i },
];

export function detectHazards(text: string): string[] {
  const cleaned = BENIGN.reduce((t, pattern) => t.replace(pattern, ' '), text);
  return HAZARD_PATTERNS.filter(h => h.pattern.test(cleaned)).map(h => h.label);
}

export const HAZARD_NOT_ROUTED_MESSAGE =
  'This may be an urgent hazard. A manager has not been notified yet. If there is immediate danger, leave the area and call 911, then contact your maintenance office directly.';
