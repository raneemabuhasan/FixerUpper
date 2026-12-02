import type { AssistantInput, AssistantPartial } from '../../../shared/assistant.ts';
import type { ReportingConversation } from '../../../shared/types.ts';
import { transaction, type DB } from '../db/connection.ts';
import { getNow } from '../db/clock.ts';
import { requireResident, requireResidentTicket } from '../workflow/scope.ts';
import { TOOL_NAMES } from './tools.ts';

// Store only what the resident saw. Never persist prompts, provider responses, or tool arguments here.
export function saveReportingTurn(db: DB, residentId: string, input: AssistantInput,
  result: Partial<AssistantPartial> & { conversationId: string }, assistantText: string): void {
  transaction(db, () => {
    requireResident(db, residentId);
    const at = getNow(db);
    db.prepare('INSERT OR IGNORE INTO reporting_chats (id, resident_id, created_at) VALUES (?, ?, ?)')
      .run(result.conversationId, residentId, at);
    const owner = db.prepare('SELECT resident_id FROM reporting_chats WHERE id = ?').get(result.conversationId) as { resident_id: string };
    if (owner.resident_id !== residentId) throw new Error('Reporting conversation resident mismatch.');
    const residentText = input.text?.trim() || (input.decision?.type === 'confirm_duplicate' ? 'Yes, same issue'
      : input.decision?.type === 'reject_duplicate' ? 'No, different issue' : '');
    const insert = db.prepare('INSERT INTO reporting_chat_messages (chat_id, role, text, at) VALUES (?, ?, ?, ?)');
    if (residentText) insert.run(result.conversationId, 'resident', residentText, at);
    insert.run(result.conversationId, 'assistant', assistantText, at);
    // Merely viewing or proposing a duplicate never associates its private conversation with a request.
    for (const call of result.toolCalls ?? []) {
      if (!call.success || !call.ticketId || ![TOOL_NAMES.createTicket, TOOL_NAMES.linkConfirmedDuplicate].includes(call.name)) continue;
      requireResidentTicket(db, call.ticketId, residentId);
      db.prepare('INSERT OR IGNORE INTO reporting_chat_tickets (chat_id, ticket_id) VALUES (?, ?)')
        .run(result.conversationId, call.ticketId);
    }
  });
}

export function getReportingHistory(db: DB, residentId: string, ticketId: string): ReportingConversation[] {
  requireResidentTicket(db, ticketId, residentId);
  const chats = db.prepare(`SELECT c.id, c.created_at AS createdAt FROM reporting_chats c
    JOIN reporting_chat_tickets t ON t.chat_id = c.id
    WHERE t.ticket_id = ? AND c.resident_id = ? ORDER BY c.created_at, c.rowid`)
    .all(ticketId, residentId) as { id: string; createdAt: string }[];
  return chats.map(chat => ({
    ...chat,
    messages: db.prepare('SELECT role, text, at FROM reporting_chat_messages WHERE chat_id = ? ORDER BY id')
      .all(chat.id) as ReportingConversation['messages'],
  }));
}
