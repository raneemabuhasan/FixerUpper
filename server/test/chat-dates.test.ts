import { expect, test } from 'vitest';
import { chatDay } from '../../web/src/chatDates';

test('groups by local calendar days rather than rolling 24-hour windows', () => {
  const now = new Date(2026, 11, 3, 0, 5);
  expect(chatDay(new Date(2026, 11, 3, 0, 1).toISOString(), now)).toBe('Today');
  expect(chatDay(new Date(2026, 11, 2, 23, 59).toISOString(), now)).toBe('Yesterday');
  expect(chatDay(new Date(2026, 11, 1, 23, 59).toISOString(), now)).toBe('Earlier');
});

test('handles month and year boundaries in local time', () => {
  const now = new Date(2027, 0, 1, 12);
  expect(chatDay(new Date(2026, 11, 31, 1).toISOString(), now)).toBe('Yesterday');
  expect(chatDay(new Date(2026, 11, 30, 23).toISOString(), now)).toBe('Earlier');
});
