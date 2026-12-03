import { expect, test } from 'vitest';
import { formatLocalDate, formatRelativeTime, submissionTime } from './timeFormatting';
import type { Ticket } from '../../shared/types';

const now = new Date(2026, 11, 3, 12, 30);
const ago = (milliseconds: number) => new Date(now.getTime() - milliseconds).toISOString();

test('relative labels switch to exact local time at one hour', () => {
  expect(formatRelativeTime(ago(59_999), now, 'en-US')).toBe('Just now');
  expect(formatRelativeTime(ago(60_000), now, 'en-US')).toBe('1 minute ago');
  expect(formatRelativeTime(ago(3_599_999), now, 'en-US')).toBe('59 minutes ago');
  expect(formatRelativeTime(ago(3_600_000), now, 'en-US')).toBe('Today at 11:30 AM');
});

test('older timestamps use calendar days and include the year when needed', () => {
  expect(formatRelativeTime(new Date(2026, 11, 2, 10, 30).toISOString(), now, 'en-US')).toBe('Yesterday at 10:30 AM');
  expect(formatRelativeTime(new Date(2026, 11, 1, 10, 30).toISOString(), now, 'en-US')).toBe('Dec 1 at 10:30 AM');
  expect(formatRelativeTime(new Date(2025, 11, 1, 10, 30).toISOString(), now, 'en-US')).toBe('Dec 1, 2025 at 10:30 AM');
  const afterMidnight = new Date(2026, 11, 3, 0, 30);
  expect(formatRelativeTime(new Date(2026, 11, 2, 23, 15).toISOString(), afterMidnight, 'en-US')).toBe('Yesterday at 11:15 PM');
});

test('future timestamps stay exact and static date labels omit clock time', () => {
  expect(formatRelativeTime(ago(-60_000), now, 'en-US')).not.toMatch(/ago|Just now/);
  expect(formatLocalDate(now.toISOString(), 'en-US')).toBe('Dec 3, 2026');
});

test('submission time comes from creation history, never from the latest update', () => {
  const submittedAt = new Date(2026, 11, 1, 10, 30).toISOString();
  const ticket: Ticket = { id: 'RES-1', residentId: 'alex', title: 'Leak', description: 'Leak', category: 'Plumbing', location: 'Kitchen',
    status: 'assigned', updatedAt: now.toISOString(), nextAction: 'Visit', events: [
      { type: 'created', at: submittedAt, kind: 'resident', text: 'Submitted' },
      { at: now.toISOString(), kind: 'worker', text: 'Assigned' },
    ] };
  expect(submissionTime(ticket)).toBe(submittedAt);
  expect(submissionTime({ ...ticket, events: [] })).toBeUndefined();
});
