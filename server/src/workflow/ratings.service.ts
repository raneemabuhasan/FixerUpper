// Dev 3: residents rate a finished repair (1 to 5 stars) and can add written feedback. Staff see a summary.
import { z } from 'zod';
import type { RatingSummary } from '../../../shared/ratings.ts';
import { getNow } from '../db/clock.ts';
import { transaction, type DB } from '../db/connection.ts';
import { getTicket } from '../db/tickets.ts';
import { appendEvent } from './events.ts';
import { WorkflowError, parseInput } from './errors.ts';
import { requireResidentTicket } from './scope.ts';
import { readRating, toView, type TicketView } from './view.ts';

export const RECENT_RATINGS = 20;

export const ratingInput = z.object({
  stars: z.number().int().min(1).max(5),
  // Blank feedback is treated as none.
  feedback: z.string().trim().max(1000).optional().transform(f => f || undefined),
});


const starsText = (n: number) => `${n} out of 5 star${n === 1 ? '' : 's'}`;

// Only the resident who reported it can rate, and only once they confirmed the repair worked ("resolved").
// Rating again replaces the earlier rating; both stay on the timeline.
export function rateJob(db: DB, residentId: string, ticketId: string, raw: unknown): TicketView {
  const input = parseInput(ratingInput, raw, 'rating');
  return transaction(db, () => {
    const ticket = requireResidentTicket(db, ticketId, residentId);
    if (ticket.status !== 'resolved')
      throw new WorkflowError('INVALID_TRANSITION', 'You can rate a repair once you have confirmed it is fixed.');
    const at = getNow(db);
    const before = readRating(db, ticketId);
    db.prepare(
      `INSERT INTO job_ratings (ticket_id, resident_id, technician_id, stars, feedback, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (ticket_id) DO UPDATE SET stars = excluded.stars, feedback = excluded.feedback, updated_at = excluded.updated_at`,
    ).run(ticketId, residentId, ticket.assigneeId, input.stars, input.feedback ?? null, at, at);
    appendEvent(db, {
      ticketId, at, kind: 'resident', actorType: 'resident', actorId: residentId, type: 'repair_rated',
      text: `${before ? 'Resident updated their rating' : 'Resident rated the repair'}: ${starsText(input.stars)}.`
        + (input.feedback ? ` Feedback: ${input.feedback}` : ''),
      data: { stars: input.stars, feedback: input.feedback ?? null },
    });
    return toView(db, getTicket(db, ticketId)!);
  });
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function ratingSummary(db: DB): RatingSummary {
  const totals = db.prepare('SELECT COUNT(*) AS count, AVG(stars) AS average FROM job_ratings').get() as { count: number; average: number | null };
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const row of db.prepare('SELECT stars, COUNT(*) AS n FROM job_ratings GROUP BY stars').all() as { stars: 1 | 2 | 3 | 4 | 5; n: number }[])
    distribution[row.stars] = row.n;
  const byTechnician = (db.prepare(
    `SELECT r.technician_id AS technicianId, COALESCE(s.name, 'Not assigned') AS name, COUNT(*) AS count, AVG(r.stars) AS average
     FROM job_ratings r LEFT JOIN staff s ON s.id = r.technician_id
     GROUP BY r.technician_id ORDER BY average DESC, count DESC, name`,
  ).all() as RatingSummary['byTechnician']).map(t => ({ ...t, average: round1(t.average) }));
  const recent = db.prepare(
    `SELECT r.ticket_id AS ticketId, t.title, p.name AS residentName, p.unit AS residentUnit, s.name AS technicianName,
            r.stars, r.feedback, r.updated_at AS ratedAt
     FROM job_ratings r JOIN tickets t ON t.id = r.ticket_id JOIN residents p ON p.id = r.resident_id
     LEFT JOIN staff s ON s.id = r.technician_id
     ORDER BY r.updated_at DESC, r.rowid DESC LIMIT ?`,
  ).all(RECENT_RATINGS) as RatingSummary['recent'];
  return { count: totals.count, average: totals.average === null ? null : round1(totals.average), distribution, byTechnician, recent };
}
