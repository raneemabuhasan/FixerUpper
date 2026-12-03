import type { AssistantInput, AssistantPartial, ResidentChat, ResidentChatSummary } from '../../../shared/assistant.ts';
import type { ReportingConversation } from '../../../shared/types.ts';
import { transaction, type DB } from '../db/connection.ts';
import { getNow } from '../db/clock.ts';
import { requireResident, requireResidentTicket } from '../workflow/scope.ts';
import { WorkflowError } from '../workflow/errors.ts';
import { getResidentTicket } from '../workflow/tickets.service.ts';
import type { Conversation } from './conversations.ts';
import { TOOL_NAMES } from './tools.ts';

// Store only what the resident saw. Never persist prompts, provider responses, or tool arguments here.
export function saveReportingTurn(db: DB, residentId: string, input: AssistantInput,
  result: Partial<AssistantPartial> & { conversationId: string }, assistantText: string, residentAlreadySaved = false): void {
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
    if (residentText && !residentAlreadySaved) insert.run(result.conversationId, 'resident', residentText, at);
    insert.run(result.conversationId, 'assistant', assistantText, at);
    refreshChatSummary(db, result.conversationId);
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

function shortTitle(text: string): string {
  const title = text.replace(/\s+/g, ' ').trim();
  return title.length > 60 ? `${title.slice(0, 57).trimEnd()}…` : title || 'Maintenance conversation';
}

export function refreshChatSummary(db: DB, chatId: string): void {
  const ticket = db.prepare(`SELECT t.title FROM reporting_chat_tickets ct JOIN tickets t ON t.id = ct.ticket_id
    WHERE ct.chat_id = ? ORDER BY ct.rowid LIMIT 1`).get(chatId) as { title: string } | undefined;
  const first = db.prepare("SELECT text FROM reporting_chat_messages WHERE chat_id = ? AND role = 'resident' ORDER BY id LIMIT 1")
    .get(chatId) as { text: string } | undefined;
  db.prepare('UPDATE reporting_chats SET title = ?, updated_at = ? WHERE id = ?')
    .run(shortTitle(ticket?.title ?? first?.text ?? ''), getNow(db), chatId);
}

// Commit the resident's message before waiting on the model. Empty drafts never create rows.
export function beginReportingTurn(db: DB, residentId: string, chatId: string, input: AssistantInput, demo: boolean): void {
  transaction(db, () => {
    requireResident(db, residentId);
    const at = getNow(db);
    db.prepare('INSERT OR IGNORE INTO reporting_chats (id, resident_id, created_at, updated_at, title, demo) VALUES (?, ?, ?, ?, ?, ?)')
      .run(chatId, residentId, at, at, shortTitle(input.text ?? ''), Number(demo));
    getChatSummary(db, residentId, chatId);
    const text = input.text?.trim() || (input.decision?.type === 'confirm_duplicate' ? 'Yes, same issue' : 'No, different issue');
    db.prepare("INSERT INTO reporting_chat_messages (chat_id, role, text, at) VALUES (?, 'resident', ?, ?)").run(chatId, text, at);
    db.prepare('INSERT INTO reporting_chat_turns (chat_id, request_id) VALUES (?, ?)').run(chatId, input.requestId!);
    refreshChatSummary(db, chatId);
  });
}

export function finishReportingTurn(db: DB, chatId: string, requestId: string, status: number, response: unknown): void {
  const safeResponse = response && typeof response === 'object' && 'toolCalls' in response
    ? { ...response, toolCalls: (response.toolCalls as AssistantPartial['toolCalls']).map(call => ({ ...call, args: {} })) } : response;
  db.prepare('UPDATE reporting_chat_turns SET status = ?, response = ? WHERE chat_id = ? AND request_id = ?')
    .run(status, JSON.stringify(safeResponse), chatId, requestId);
}

export function getChatSummary(db: DB, residentId: string, chatId: string) {
  requireResident(db, residentId);
  const chat = db.prepare(`SELECT id, title, created_at AS createdAt, COALESCE(updated_at, created_at) AS updatedAt, demo
    FROM reporting_chats WHERE id = ? AND resident_id = ?`).get(chatId, residentId) as Omit<ResidentChatSummary, 'demo'> & { demo: number } | undefined;
  if (!chat) throw new WorkflowError('NOT_FOUND', 'Conversation not found.');
  return { ...chat, demo: !!chat.demo };
}

export function listResidentChats(db: DB, residentId: string): ResidentChatSummary[] {
  requireResident(db, residentId);
  const chats = db.prepare(`SELECT id, title, created_at AS createdAt, COALESCE(updated_at, created_at) AS updatedAt, demo
    FROM reporting_chats WHERE resident_id = ? ORDER BY updatedAt DESC, rowid DESC`).all(residentId) as (Omit<ResidentChatSummary, 'demo'> & { demo: number })[];
  return chats.map(chat => ({ ...chat, demo: !!chat.demo }));
}

export function getResidentChat(db: DB, residentId: string, chatId: string, convo: Conversation): ResidentChat {
  const chat = getChatSummary(db, residentId, chatId);
  const messages = db.prepare('SELECT role, text, at FROM reporting_chat_messages WHERE chat_id = ? ORDER BY id')
    .all(chatId) as ResidentChat['messages'];
  const ids = db.prepare('SELECT ticket_id FROM reporting_chat_tickets WHERE chat_id = ? ORDER BY rowid').all(chatId) as { ticket_id: string }[];
  const tickets = ids.map(row => getResidentTicket(db, residentId, row.ticket_id));
  let proposedDuplicate: ResidentChat['proposedDuplicate'] = null;
  if (convo.pendingDuplicate) {
    const ticket = getResidentTicket(db, residentId, convo.pendingDuplicate.ticketId);
    if (ticket.status !== 'resolved' && ticket.status !== 'cancelled')
      proposedDuplicate = { ticketId: ticket.id, title: ticket.title, status: ticket.status, location: ticket.location };
  }
  // The "No, still an issue" button comes back only while that request still waits for the resident.
  let repairCheck: ResidentChat['repairCheck'] = null;
  if (convo.repairCheck) {
    const ticket = getResidentTicket(db, residentId, convo.repairCheck);
    if (ticket.status === 'awaiting resident confirmation') repairCheck = { ticketId: ticket.id, title: ticket.title, location: ticket.location };
  }
  const latestTurn = db.prepare('SELECT status FROM reporting_chat_turns WHERE chat_id = ? ORDER BY rowid DESC LIMIT 1').get(chatId) as { status: number | null } | undefined;
  const interrupted = latestTurn?.status === null;
  return { ...chat, messages, tickets, proposedDuplicate, repairCheck, interrupted,
    safetyNotice: convo.presentation?.safetyNotice ?? null,
    selfHelp: (convo.presentation?.selfHelp ?? []).filter(guide => !guide.ticketId || tickets.some(t => t.id === guide.ticketId && t.status !== 'resolved' && t.status !== 'cancelled')) };
}
