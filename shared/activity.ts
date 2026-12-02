import type { ActivityEvent } from './types.ts';

export function activityStatus(event: ActivityEvent): 'cancelled' | 'completed' | 'confirmation' | null {
  if (event.type === 'cancelled') return 'cancelled';
  if (event.type === 'resident_confirmed') return 'completed';
  if (event.type === 'confirmation_requested') return 'confirmation';
  return null;
}

export const ACTIVITY_STATUS_LABELS = {
  cancelled: 'Cancelled',
  completed: 'Completed',
  confirmation: 'Needs your confirmation',
};
