// Resident feedback on "while you wait" tips, the per-resident on/off setting, and "This fixed it".
import type { SelfHelpRating } from '../../../shared/assistant.ts';
import { getNow } from '../db/clock.ts';
import { transaction, type DB } from '../db/connection.ts';
import { getResident } from '../db/people.ts';
import { WorkflowError } from '../workflow/errors.ts';
import { isTerminal } from '../workflow/status.ts';
import { getResidentTicket, residentAction, type TicketView } from '../workflow/tickets.service.ts';
import { GUIDE_IDS } from './selfHelp.ts';

export const FIXED_BY_RESIDENT_REASON = 'Fixed by the resident using the while-you-wait tips.';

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

// Counts per guide, for Dev 4's evaluation.
export function selfHelpFeedbackSummary(db: DB) {
  const rows = db.prepare(
    'SELECT guide_id AS guideId, rating, COUNT(*) AS count FROM self_help_feedback GROUP BY guide_id, rating ORDER BY guide_id, rating',
  ).all() as { guideId: string; rating: SelfHelpRating; count: number }[];
  const optedOut = (db.prepare('SELECT COUNT(*) AS n FROM self_help_opt_outs').get() as { n: number }).n;
  return { ratings: rows, residentsWithTipsOff: optedOut };
}
