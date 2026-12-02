// Vetted "while you wait" guides. The server picks them by matching the issue text; the model never writes
// repair steps. Steps are low-risk things a tenant can safely do; the actual repair stays with maintenance.
import { detectHazards } from './hazards.ts';
import type { SelfHelpGuide } from '../../../shared/assistant.ts';

interface GuideRule {
  guide: SelfHelpGuide;
  matches(text: string): boolean;
  // Generic guides only apply when nothing more specific matched.
  onlyIfNoOther?: boolean;
}

const GET_HELP = [
  'Track this request under Requests. You will see each update there.',
  'If it gets worse, tell the assistant. It can flag your request to a manager.',
  'In an emergency, such as gas, smoke, sparks, or flooding, leave the area and call 911.',
];

// Most specific first: a dishwasher that won't drain should get the dishwasher guide, not the drain one.
const RULES: GuideRule[] = [
  {
    matches: t => /\bdishwasher\b/.test(t) && /\b(not draining|won't drain|will not drain|doesn't drain|standing water|full of water)\b/.test(t),
    guide: {
      id: 'dishwasher-not-draining',
      title: 'Dishwasher not draining',
      steps: [
        "Don't run another cycle. It adds more water.",
        'Take out the bottom rack and sponge or scoop the standing water into a bowl.',
        'If there is a removable filter at the bottom, twist it out, rinse off food bits in the sink, and put it back.',
        'If your sink has a garbage disposal, run it for a few seconds. The dishwasher often drains through it.',
        'Hand-wash dishes until it is fixed.',
      ],
      stopIf: 'Water is leaking onto the floor, or you smell burning. Stop using it and tell the assistant.',
      getHelp: GET_HELP,
    },
  },
  {
    matches: t => /\btoilets?\b/.test(t) && /\b(clogged|blocked|keeps running|constantly running|running continuously|won't stop running)\b/.test(t),
    guide: {
      id: 'toilet',
      title: 'Toilet clogged or running',
      steps: [
        "If it's clogged, don't flush again. Use a plunger with a few slow, firm pushes.",
        "If it's about to overflow, turn the valve on the wall behind the toilet clockwise to stop the water.",
        "If it keeps running, lift the tank lid and check that the chain isn't tangled and the flapper is sitting flat.",
        'Avoid chemical drain cleaners. They can damage the toilet and burn whoever does the repair.',
      ],
      stopIf: 'Water is overflowing onto the floor, or sewage is coming up in a tub or sink. Stop using it and tell the assistant right away.',
      getHelp: GET_HELP,
    },
  },
  {
    matches: t => /\b(faucets?|taps?|spouts?)\b/.test(t) && /\b(drip\w*|leak\w*)\b/.test(t),
    guide: {
      id: 'dripping-faucet',
      title: 'Dripping faucet',
      steps: [
        "Make sure the handle is turned all the way off. Don't force it.",
        'Put a towel or small bowl under the drip to catch the water and quiet the noise.',
        'Wipe up any standing water so no one slips and the cabinet stays dry.',
        'If the drip gets heavier, close the shutoff valve under the sink by turning it clockwise, but only if it turns easily.',
      ],
      stopIf: 'Water is spraying, pooling under the sink, or reaching the floor or ceiling below. Tell the assistant right away.',
      getHelp: GET_HELP,
    },
  },
  {
    matches: t => /\b(clogged|blocked|not draining|won't drain|will not drain|doesn't drain|drain\w* (really |very )?slow\w*|slow\w* drain\w*)\b/.test(t) && /\b(sink|tub|shower|bath|bathtub)\b/.test(t),
    guide: {
      id: 'slow-drain',
      title: 'Slow or clogged drain',
      steps: [
        'Pull out the stopper or drain cover and clear any hair or debris you can reach.',
        'Run hot tap water for a minute to loosen buildup.',
        'If you have a plunger, a few firm plunges with some water in the basin can help.',
        'Avoid chemical drain cleaners. They can damage pipes and burn whoever does the repair.',
      ],
      stopIf: 'Water backs up into another fixture, or the basin overflows. Stop using that drain and tell the assistant.',
      getHelp: GET_HELP,
    },
  },
  {
    matches: t => /\b(leak|leaks|leaking|leaky)\b/.test(t) && /\b(small|minor|slight|slow)\b/.test(t) && /\b(sink|pipe|toilet)\b/.test(t),
    onlyIfNoOther: true,
    guide: {
      id: 'water-leak',
      title: 'Water leak',
      steps: [
        'Put a bucket or towels under the leak and move belongings, rugs, and electronics out of the way.',
        "If it's coming from a sink or toilet, close the shutoff valve for that fixture by turning it clockwise, if it turns easily.",
        'Take a photo of the leak and any damage. It helps maintenance and keeps a record.',
        "Keep water away from outlets and cords. Don't touch anything electrical that's wet.",
      ],
      stopIf: 'Water is spreading fast, coming through a light fixture, or near outlets. Leave the area and tell the assistant right away.',
      getHelp: GET_HELP,
    },
  },
  {
    matches: t => /\b(cabinets?|cupboards?)\b/.test(t) && /\b(stick\w*|stuck|hard to open|hard to close)\b/.test(t),
    guide: {
      id: 'sticking-cabinet-door',
      title: 'Sticking cabinet door',
      steps: [
        "Don't force it. Pulling hard can tear the hinge out of the frame.",
        'Check inside for anything blocking it, like a box or a shifted shelf.',
        'If a hinge screw is visibly loose, you can gently snug it with a screwdriver. Do not overtighten.',
        'Wipe the edges if something sticky is holding it shut.',
      ],
      stopIf: 'The door is hanging loose or could fall. Leave it closed and keep children away from it.',
      getHelp: GET_HELP,
    },
  },
  {
    matches: t => /\bthermostat\b/.test(t) && /\b(blank|batter(y|ies)|wrong (mode|setting))\b/.test(t),
    guide: {
      id: 'heat-or-ac',
      title: 'Heat or air conditioning not working',
      steps: [
        'Check that the thermostat is set to the right mode (heat or cool) and a few degrees past the room temperature.',
        'If the thermostat screen is blank, replace its batteries if it uses them.',
        "Make sure vents and radiators aren't blocked by furniture or curtains.",
        "In cold weather, layer up and keep interior doors open so warm air can move. Don't use the oven or stove to heat your home.",
      ],
      stopIf: 'You smell gas or burning, or the unit is making loud banging noises. Turn it off, leave the area if you smell gas, and tell the assistant.',
      getHelp: GET_HELP,
    },
  },
];

export const MAX_GUIDES = 2;

export const GUIDES: readonly SelfHelpGuide[] = RULES.map(r => r.guide);
export const GUIDE_IDS: ReadonlySet<string> = new Set(GUIDES.map(g => g.id));

// Conservative eligibility gate: serious, structural, service-wide, and specialist work stays with maintenance.
// Negated severity phrases are removed so "not overflowing" can still receive minor clog tips.
export function suppressSelfHelp(texts: string[]): boolean {
  const text = texts.join(' ').toLowerCase().replace(/[’]/g, "'");
  const context = text.replace(/\b(?:no|not|without) (?:any )?(?:overflow(?:ing)?|flood(?:ing)?|sparks?|smoke|gas smell|sewage)\b/g, ' ');
  return detectHazards(context).length > 0 || [
    /\b(overflow\w*|sewage|wastewater|electrical|wiring|breaker|short circuit|mold|mould)\b/,
    /\b(ceiling|wall)\b[^.!?]*\b(leak\w*|stain\w*|wet|water|crack\w*)\b|\b(leak\w*|water stain|wet spot)\b[^.!?]*\b(ceiling|wall)\b/,
    /\b(crack\w*|shatter\w*|detach\w*|fell|fallen|hanging loose|coming off|falling off|broken hinge|burst)\b/,
    /\b(water|leak)\b[^.!?]*\b(floor|outlet|electric|rapid\w*|spread\w*|heavy|severe)\b/,
    /\b(no heat|no hot water|no water|power outage|whole building|entire building|multiple (drains|fixtures)|only toilet)\b/,
    /\b(heat|heating|furnace|air conditioning|ac)\b[^.!?]*\b(not working|isn't working|stopped working|broken|won't (work|start|turn on))\b/,
    /\b(can't|cannot|unable to|not comfortable|don't feel safe)\b[^.!?]*\b(reach|try|repair|fix|do (it|this)|access)\b/,
    /\b(already|tried)\b[^.!?]*\b(plung\w*|filter|steps|tips|thermostat|batteries)\b/,
  ].some(pattern => pattern.test(context));
}

// Guides require both a supported fixture and a matching minor symptom.
// The coordinator never calls this for hazards: those get only the fixed safety message.
export function findSelfHelp(texts: string[]): SelfHelpGuide[] {
  if (suppressSelfHelp(texts)) return [];
  const found: SelfHelpGuide[] = [];
  for (const text of texts) {
    const t = text.toLowerCase().replace(/[’]/g, "'");
    for (const rule of RULES) {
      if (found.length >= MAX_GUIDES) return found;
      if (rule.onlyIfNoOther && found.length > 0) continue;
      if (!found.some(g => g.id === rule.guide.id) && rule.matches(t)) found.push(rule.guide);
    }
  }
  return found;
}
