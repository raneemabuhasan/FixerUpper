export type VisitWindow = 'morning' | 'afternoon';
export interface VisitPreference { date: string; window: VisitWindow; timeZone: string; savedAt: string }
export interface VisitOptions {
  priority: 'routine' | 'asap';
  now: string;
  today: string;
  timeZone: string;
  preference: VisitPreference | null;
}

export const VISIT_WINDOWS = [
  { id: 'morning' as const, label: 'Morning', hours: '9 AM–12 PM', start: 9, end: 12 },
  { id: 'afternoon' as const, label: 'Afternoon', hours: '12–5 PM', start: 12, end: 17 },
];

export function zonedDay(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const value = (type: string) => parts.find(part => part.type === type)!.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

export function validVisitDay(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date && parsed.getUTCDay() >= 1 && parsed.getUTCDay() <= 5;
}

export function availableWindows(date: string, now: Date, timeZone: string): VisitWindow[] {
  const today = zonedDay(now, timeZone);
  if (!validVisitDay(date) || date < today) return [];
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now));
  return VISIT_WINDOWS.filter(window => date > today || hour < window.end).map(window => window.id);
}

export function firstVisitDay(now: Date, timeZone: string): string {
  let date = zonedDay(now, timeZone);
  while (!availableWindows(date, now, timeZone).length) {
    const next = new Date(`${date}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    date = next.toISOString().slice(0, 10);
  }
  return date;
}

export function visitSummary(preference: VisitPreference): string {
  const date = new Date(`${preference.date}T12:00:00Z`);
  const day = date.toLocaleDateString(undefined, { weekday: 'long', timeZone: 'UTC' });
  return `You prefer ${day} ${preference.window}. Maintenance will confirm the visit.`;
}
