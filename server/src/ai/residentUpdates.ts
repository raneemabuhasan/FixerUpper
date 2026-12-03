// A resident's follow-up detail on an existing request ("it's getting worse", "it's been dripping for a week"),
// saved by the assistant as a timeline event so maintenance sees it.
import { getNow } from '../db/clock.ts';
import { transaction, type DB } from '../db/connection.ts';
import { touchTicket } from '../db/tickets.ts';
import { WorkflowError } from '../workflow/errors.ts';
import { appendEvent } from '../workflow/events.ts';
import { isTerminal } from '../workflow/status.ts';
import { getResidentTicket, type TicketView } from '../workflow/tickets.service.ts';

// Same actor as the AI tools (AI_ACTOR in tools.ts), kept here so the two files don't import each other.
const ASSISTANT = { type: 'ai', id: 'resolve-assistant' } as const;

export function addUpdate(db: DB, residentId: string, ticketId: string, update: string, gettingWorse: boolean): TicketView {
  return transaction(db, () => {
    const ticket = getResidentTicket(db, residentId, ticketId);
    if (isTerminal(ticket.status)) throw new WorkflowError('INVALID_TRANSITION', `${ticketId} is closed, so it cannot take updates.`);
    const at = getNow(db);
    appendEvent(db, {
      ticketId, at, kind: 'resident', actorType: ASSISTANT.type, actorId: ASSISTANT.id, type: 'resident_update',
      text: `Resident update${gettingWorse ? ' (getting worse)' : ''}: ${update}`,
      data: { update, gettingWorse },
    });
    touchTicket(db, ticketId, at);
    return getResidentTicket(db, residentId, ticketId);
  });
}
