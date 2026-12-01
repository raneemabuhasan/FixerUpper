// Hazard test set. Missing a real hazard is the worse mistake, so the first list should only ever grow.
// Add any phrasing that slips through in testing or the demo.
import { describe, expect, it } from 'vitest';
import { detectHazards } from '../src/ai/hazards.ts';

const MUST_CATCH: [text: string, label: string][] = [
  ['I smell gas in the kitchen', 'gas smell'],
  ['it smells like gas near the stove', 'gas smell'],
  ['There is a strong gas odor in the hallway', 'gas smell'],
  ["there's a rotten egg smell by the furnace", 'gas smell'],
  ['the whole apartment smells like rotten eggs', 'gas smell'],
  ['I can hear gas hissing from the stove', 'gas smell'],
  ['my CO detector is going off', 'carbon monoxide'],
  ['the carbon monoxide alarm keeps beeping', 'carbon monoxide'],
  ["there's smoke coming from the dryer", 'fire or smoke'],
  ['the smoke alarm is going off and I see smoke', 'fire or smoke'],
  ['burning smell from the heater', 'fire or smoke'],
  ['it smells like something is burning in the wall', 'fire or smoke'],
  ['small fire on the stove, I put it out', 'fire or smoke'],
  ['the fire escape is blocked and I smell smoke', 'fire or smoke'],
  ['the outlet is sparking', 'electrical hazard'],
  ['the outlet looks melted', 'electrical hazard'],
  ['the light switch is hot to the touch', 'electrical hazard'],
  ['I got shocked by the light switch', 'electrical hazard'],
  ['exposed wires hanging from the ceiling', 'electrical hazard'],
  ['the breaker panel is hot and buzzing', 'electrical hazard'],
  ['water is pouring through the ceiling', 'flooding'],
  ['my apartment is flooding', 'flooding'],
  ['a pipe burst under the sink', 'flooding'],
  ['water is spraying out from behind the toilet', 'flooding'],
  ['sewage is backing up into the tub', 'flooding'],
  ['the ceiling is caving in', 'ceiling collapse'],
  ['the bathroom ceiling is sagging and dripping', 'ceiling collapse'],
  ['part of the ceiling is bulging with water', 'ceiling collapse'],
];

const MUST_NOT_FLAG = [
  'the smoke detector is chirping',
  'the smoke alarm chirps every few minutes, I think it needs a new battery',
  'can you replace the smoke detector battery',
  'my gas stove burner will not light',
  'my gas bill is really high this month',
  'the fire escape window is stuck',
  'the fireplace does not work',
  'the fire extinguisher is missing its tag',
  'the flood light outside is out',
  'the kitchen faucet is dripping',
  'the dishwasher is not draining',
  'there is a water stain on the ceiling',
  'the cabinet door is sticking',
  'the toilet keeps running',
];

describe('hazard detection', () => {
  it.each(MUST_CATCH)('catches: %s', (text, label) => {
    expect(detectHazards(text)).toContain(label);
  });

  it.each(MUST_NOT_FLAG)('does not flag: %s', text => {
    expect(detectHazards(text)).toEqual([]);
  });

  it('is not case sensitive', () => {
    expect(detectHazards('I SMELL GAS')).toEqual(['gas smell']);
  });

  it('still catches a hazard mentioned alongside a harmless phrase', () => {
    expect(detectHazards('the smoke detector is chirping and the outlet is sparking')).toEqual(['electrical hazard']);
    expect(detectHazards('the smoke detector is chirping. Also I smell gas.')).toEqual(['gas smell']);
  });
});
