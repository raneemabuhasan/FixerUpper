// Resident feedback on "while you wait" tips, the per-resident on/off setting, and "This fixed it".
import type { SelfHelpRating, SelfHelpSummary } from '../../../shared/assistant.ts';
import { getNow } from '../db/clock.ts';
import { transaction, type DB } from '../db/connection.ts';
import { getResident } from '../db/people.ts';
import { WorkflowError } from '../workflow/errors.ts';
import { isTerminal } from '../workflow/status.ts';
import { scheduleFollowUp } from '../workflow/followups.service.ts';
import { getResidentTicket, residentAction, type TicketView } from '../workflow/tickets.service.ts';
import { GUIDES, GUIDE_IDS } from './selfHelp.ts';

export const FIXED_BY_RESIDENT_REASON = 'Fixed it with the while-you-wait tips.';

// "Did the tips help?" check-in, sent on the demo clock a day after tips are first shown for a request.
// It is dropped automatically if maintenance picks the request up or it closes first.
export const CHECK_IN_SOURCE = { type: 'system', id: 'self-help-check-in' } as const;
export const CHECK_IN_HOURS = 24;
export const CHECK_IN_MESSAGE =
  'Checking in: did the while-you-wait tips fix the issue? If so, you can cancel this request from its page. '
  + 'If not, there is nothing to do: maintenance still has it.';

// Schedules the check-in the first time tips are shown for a request, and never again for it.
// Returns when it is due, or null if it already fired or was dropped.
export function ensureSelfHelpCheckIn(db: DB, residentId: string, ticketId: string): string | null {
  const find = () => db.prepare(
    'SELECT due_at AS dueAt, processed_at AS processedAt, superseded_at AS supersededAt FROM follow_ups WHERE ticket_id = ? AND created_by_id = ? ORDER BY id LIMIT 1',
  ).get(ticketId, CHECK_IN_SOURCE.id) as { dueAt: string; processedAt: string | null; supersededAt: string | null } | undefined;
  let checkIn = find();
  if (!checkIn) {
    scheduleFollowUp(db, ticketId, residentId, { hoursFromNow: CHECK_IN_HOURS, action: 'reminder', reason: CHECK_IN_MESSAGE }, CHECK_IN_SOURCE);
    checkIn = find();
  }
  return !checkIn || checkIn.processedAt || checkIn.supersededAt ? null : checkIn.dueAt;
}

function requireResident(db: DB, residentId: string) {
  if (!getResident(db, residentId)) throw new WorkflowError('NOT_FOUND', `Resident ${residentId} not found.`);
}

export function isSelfHelpEnabled(db: DB, residentId: string): boolean {
  return !db.prepare('SELECT 1 FROM self_help_opt_outs WHERE resident_id = ?').get(residentId);
}

export function setSelfHelpEnabled(db: DB, residentId: string, enabled: boolean): boolean {
  requireResident(db, residentId);
  if (enabled) db.prepare('DELETE FROM self_help_opt_outs WHERE resident_id = ?').run(residentId);
  else db.prepare('INSERT OR IGNORE INTO self_help_opt_outs (resident_id, created_at) VALUES (?, ?)').run(residentId, getNow(db));
  return enabled;
}

// Records a rating. "fixed_it" with a ticket closes that request as fixed by the resident:
// a cancellation with a reason, so the record and its history stay. It never marks a request "resolved",
// which means a maintenance repair the resident confirmed.
export function recordSelfHelpFeedback(
  db: DB,
  residentId: string,
  input: { guideId: string; rating: SelfHelpRating; ticketId?: string },
): { ticket: TicketView | null } {
  requireResident(db, residentId);
  if (!GUIDE_IDS.has(input.guideId)) throw new WorkflowError('INVALID_INPUT', `Unknown tip ${input.guideId}.`);
  if (input.ticketId && input.rating !== 'fixed_it')
    throw new WorkflowError('INVALID_INPUT', 'A request can only be given with "fixed_it".');

  return transaction(db, () => {
    let ticket: TicketView | null = null;
    if (input.ticketId) {
      const current = getResidentTicket(db, residentId, input.ticketId);
      if (isTerminal(current.status))
        throw new WorkflowError('INVALID_TRANSITION', `${current.id} is already closed.`);
      if (current.status === 'awaiting resident confirmation')
        throw new WorkflowError('INVALID_TRANSITION',
          `Maintenance already worked on ${current.id}. Use "Yes, resolved" on that request to confirm it's fixed.`);
      ticket = residentAction(db, residentId, current.id, { type: 'cancel', reason: FIXED_BY_RESIDENT_REASON });
    }
    db.prepare('INSERT INTO self_help_feedback (resident_id, guide_id, rating, ticket_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(residentId, input.guideId, input.rating, ticket?.id ?? null, getNow(db));
    return { ticket };
  });
}

// Per-tip feedback for the staff page and Dev 4's evaluation. Every tip is listed, including ones nobody rated yet.
export function selfHelpFeedbackSummary(db: DB): SelfHelpSummary {
  const rows = db.prepare(
    'SELECT guide_id AS guideId, rating, COUNT(*) AS count, COUNT(ticket_id) AS closed FROM self_help_feedback GROUP BY guide_id, rating',
  ).all() as { guideId: string; rating: SelfHelpRating; count: number; closed: number }[];
  const count = (id: string, rating: SelfHelpRating) => rows.find(r => r.guideId === id && r.rating === rating)?.count ?? 0;
  const guides = GUIDES.map(g => ({
    guideId: g.id,
    title: g.title,
    helpful: count(g.id, 'helpful'),
    notHelpful: count(g.id, 'not_helpful'),
    fixedIt: count(g.id, 'fixed_it'),
    requestsClosed: rows.find(r => r.guideId === g.id && r.rating === 'fixed_it')?.closed ?? 0,
  }));
  const n = (sql: string, ...args: string[]) => (db.prepare(sql).get(...args) as { n: number }).n;
  return {
    guides,
    residentsWithTipsOff: n('SELECT COUNT(*) AS n FROM self_help_opt_outs'),
    checkIns: {
      scheduled: n('SELECT COUNT(*) AS n FROM follow_ups WHERE created_by_id = ?', CHECK_IN_SOURCE.id),
      sent: n('SELECT COUNT(*) AS n FROM follow_ups WHERE created_by_id = ? AND processed_at IS NOT NULL', CHECK_IN_SOURCE.id),
    },
  };
}
