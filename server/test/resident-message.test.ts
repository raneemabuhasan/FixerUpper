import { expect, test } from 'vitest';
import { residentMessage } from '../../web/src/residentMessage';

test('hides references in confirmations while preserving request titles', () => {
  expect(residentMessage('Filed request RES-112, "Kitchen cabinet hanging loose". Separate from your hallway request (RES-103).'))
    .toBe('Filed request "Kitchen cabinet hanging loose". Separate from your hallway request.');
});

test('preserves grouped status lists without reference prefixes', () => {
  expect(residentMessage('Submitted\n- RES-112: Kitchen cabinet\n- RES-113: Hallway light'))
    .toBe('Submitted\n- Kitchen cabinet\n- Hallway light');
});

test('leaves ordinary resident-facing copy unchanged', () => {
  expect(residentMessage('Assigned\n- Kitchen cabinet in Unit 204')).toBe('Assigned\n- Kitchen cabinet in Unit 204');
});
