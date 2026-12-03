import type { Ticket } from '../../shared/types';

export function formatLocalDate(at: string, locale?: string) {
  return new Date(at).toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatLocalTime(at: string, locale?: string) {
  return new Date(at).toLocaleString(locale, {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  });
}

export function formatRelativeTime(at: string, now: Date, locale?: string) {
  const date = new Date(at);
  const elapsed = now.getTime() - date.getTime();
  if (elapsed < 0) return formatLocalTime(at, locale);
  if (elapsed < 60_000) return 'Just now';
  if (elapsed < 3_600_000) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'always' }).format(-Math.floor(elapsed / 60_000), 'minute');
  }
  const time = date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === now.toDateString()) return `Today at ${time}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday at ${time}`;
  const day = date.toLocaleDateString(locale, {
    month: 'short', day: 'numeric', ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' as const } : {}),
  });
  return `${day} at ${time}`;
}

// Submission time never changes when maintenance updates a request.
export function submissionTime(ticket: Ticket): string | undefined {
  return ticket.events.find(event => event.type === 'created')?.at;
}
