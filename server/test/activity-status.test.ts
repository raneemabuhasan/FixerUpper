import { expect, it } from 'vitest';
import { activityStatus } from '../../shared/activity.ts';

it('uses event identity even when custom notes or later request statuses differ', () => {
  const event = { kind: 'worker' as const, at: '2026-01-12T09:00:00Z', text: 'A custom note' };
  expect(activityStatus({ ...event, type: 'cancelled' })).toBe('cancelled');
  expect(activityStatus({ ...event, type: 'resident_confirmed' })).toBe('completed');
  expect(activityStatus({ ...event, type: 'confirmation_requested' })).toBe('confirmation');
  expect(activityStatus({ ...event, type: 'repair_attempted' })).toBeNull();
  expect(activityStatus({ ...event, type: 'resident_rejected' })).toBeNull();
  expect(activityStatus(event)).toBeNull();
});
