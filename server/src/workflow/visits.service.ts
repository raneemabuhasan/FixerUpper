import { z } from 'zod';
import type { DB } from '../db/connection.ts';
import { transaction } from '../db/connection.ts';
import { getNow } from '../db/clock.ts';
import { detectHazards } from '../ai/hazards.ts';
import { availableWindows, zonedDay } from '../../../shared/visits.ts';
import type { VisitOptions, VisitPreference } from '../../../shared/visits.ts';
import { requireResidentTicket, requireOpen } from './scope.ts';
import { parseInput, WorkflowError } from './errors.ts';
import { appendEvent, listEvents } from './events.ts';

export function needsPromptReview(text: string): boolean {
  const service = '(?:heat|heating|hot water)';
  const loss = `(?:no ${service}\\b(?! (?:issues?|problems?))|without ${service}|${service}(?: is| system is)? (?:not working|out|broken|off)|${service} (?:isn['’]?t|doesn['’]?t) (?:work|working)|${service}(?: has)? stopped working)`;
  return new RegExp(`\\b${loss}\\b`, 'i').test(text);
}

export function readVisitPreference(db: DB, ticketId: string): VisitPreference | null {
  return db.prepare('SELECT preferred_date AS date, preferred_window AS window, time_zone AS timeZone, saved_at AS savedAt FROM visit_preferences WHERE ticket_id = ?')
    .get(ticketId) as unknown as VisitPreference | undefined ?? null;
}

export function visitPriority(db: DB, ticketId: string, description: string): 'routine' | 'asap' {
  const events = listEvents(db, ticketId);
  const text = [description, ...events.map(event => event.text)].join('\n');
  const urgentEscalation = events.some(event => event.type === 'escalated' && !!(event.data as { urgent?: boolean } | null)?.urgent);
  return urgentEscalation || detectHazards(text).length || needsPromptReview(text) ? 'asap' : 'routine';
}

const zoneSchema = z.string().min(1).max(100).refine(value => {
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true; } catch { return false; }
}, 'Choose a valid timezone.');
export const visitInput = z.object({ date: z.string(), window: z.enum(['morning', 'afternoon']), timeZone: zoneSchema });

export function getVisitOptions(db: DB, residentId: string, ticketId: string, zone: unknown): VisitOptions {
  const ticket = requireResidentTicket(db, ticketId, residentId);
  const timeZone = parseInput(zoneSchema, zone, 'timezone');
  const now = getNow(db);
  return { now, today: zonedDay(new Date(now), timeZone), timeZone, priority: visitPriority(db, ticketId, ticket.description), preference: readVisitPreference(db, ticketId) };
}

export function saveVisitPreference(db: DB, residentId: string, ticketId: string, input: unknown): VisitPreference {
  const ticket = requireResidentTicket(db, ticketId, residentId);
  requireOpen(ticket, 'a visit preference cannot be changed');
  if (ticket.status === 'awaiting resident confirmation') throw new WorkflowError('INVALID_TRANSITION', 'Review the completed repair before choosing a visit time.');
  const data = parseInput(visitInput, input, 'visit preference');
  const options = getVisitOptions(db, residentId, ticketId, data.timeZone);
  if (options.priority === 'asap') throw new WorkflowError('INVALID_TRANSITION', 'This request needs prompt maintenance review; do not delay it to choose a future visit.');
  if (!availableWindows(data.date, new Date(options.now), data.timeZone).includes(data.window))
    throw new WorkflowError('INVALID_INPUT', 'Choose a future weekday window within maintenance hours.');
  transaction(db, () => {
    const previous = readVisitPreference(db, ticketId);
    if (previous?.date === data.date && previous.window === data.window && previous.timeZone === data.timeZone) return;
    db.prepare(`INSERT INTO visit_preferences (ticket_id, preferred_date, preferred_window, time_zone, saved_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(ticket_id) DO UPDATE SET preferred_date = excluded.preferred_date, preferred_window = excluded.preferred_window, time_zone = excluded.time_zone, saved_at = excluded.saved_at`)
      .run(ticketId, data.date, data.window, data.timeZone, options.now);
    appendEvent(db, { ticketId, at: options.now, kind: 'resident', actorType: 'resident', actorId: residentId, type: 'visit_preference_saved',
      text: `Preferred visit: ${data.date}, ${data.window} (${data.timeZone}). Maintenance will confirm the visit.`, data });
  });
  return readVisitPreference(db, ticketId)!;
}
