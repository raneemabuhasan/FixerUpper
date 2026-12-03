// Runtime locks stay in memory; resident-visible context can be restored from SQLite.
import { randomUUID } from 'node:crypto';
import type { DB } from '../db/connection.ts';
import { WorkflowError } from '../workflow/errors.ts';
import type { AssistantTurn, SelfHelpSuggestion } from '../../../shared/assistant.ts';
import { transaction } from '../db/connection.ts';
import type { ChatTurn } from './model.ts';

export type AssistantMode = 'coordinator' | 'baseline';

export interface PendingDuplicate {
  ticketId: string;
  // What the resident said that looks like a repeat, kept so a confirmed link records their own words.
  reportText: string;
}

export interface Conversation {
  id: string;
  residentId: string;
  mode: AssistantMode;
  // Only resident text and the assistant's resident-facing replies. Tool traffic is not replayed.
  history: ChatTurn[];
  // Resident-authored issue details retained across clarification and retry turns.
  reportParts: string[];
  pendingDuplicate: PendingDuplicate | null;
  // Set only by the resident pressing "Yes, same issue" for this turn. The link tool requires it.
  confirmedDuplicate: PendingDuplicate | null;
  rejectedDuplicateIds: Set<string>;
  createdTicketIds: string[];
  linkedTicketIds: string[];
  // A request the resident just confirmed as a repeat. The assistant asks follow-up questions about it for a few turns.
  followUp: { ticketId: string; turns: number } | null;
  // A request maintenance reported as fixed that the resident says is not. The chat shows "No, still an issue" for it.
  repairCheck: string | null;
  busy: boolean;
  presentation?: { safetyNotice: string | null; selfHelp: SelfHelpSuggestion[] };

}

const MAX_HISTORY_TURNS = 20;

export class ConversationStore {
  private readonly items = new Map<string, Conversation>();

  constructor(private readonly db?: DB, readonly demo = false) {}

  // Persistent IDs must belong to this resident. Missing/stale IDs never silently start another chat.
  getOrCreate(residentId: string, id: string | undefined, mode: AssistantMode): Conversation {
    if (id && this.db) {
      const owner = this.db.prepare('SELECT resident_id, demo FROM reporting_chats WHERE id = ?').get(id) as { resident_id: string; demo: number } | undefined;
      if (!owner || owner.resident_id !== residentId || !!owner.demo !== this.demo)
        throw new WorkflowError('NOT_FOUND', 'Conversation not found.');
    }
    let existing = id ? this.items.get(id) : undefined;
    if (!existing && id && this.db) {
      const row = this.db.prepare('SELECT state FROM reporting_chat_state WHERE chat_id = ?').get(id) as { state: string } | undefined;
      if (row) {
        const saved = JSON.parse(row.state);
        existing = { followUp: null, repairCheck: null, ...saved, id, residentId, busy: false, confirmedDuplicate: null,
          rejectedDuplicateIds: new Set<string>(saved.rejectedDuplicateIds) };
      } else {
        // Legacy chats have a transcript but no continuation snapshot. Recheck current requests through tools.
        const messages = this.db.prepare('SELECT role, text FROM reporting_chat_messages WHERE chat_id = ? ORDER BY id').all(id) as { role: string; text: string }[];
        const linked = this.db.prepare('SELECT ticket_id FROM reporting_chat_tickets WHERE chat_id = ?').all(id) as { ticket_id: string }[];
        existing = { id, residentId, mode, busy: false, pendingDuplicate: null, confirmedDuplicate: null,
          rejectedDuplicateIds: new Set(), reportParts: [], createdTicketIds: linked.map(t => t.ticket_id), linkedTicketIds: [],
          followUp: null, repairCheck: null,
          history: trimHistory(messages.map(m => ({ role: m.role === 'resident' ? 'user' as const : 'assistant' as const,
            content: [{ type: 'text' as const, text: m.text }] }))) };
      }
      this.items.set(id, existing!);
    }
    if (existing && existing.residentId === residentId && existing.mode === mode) return existing;
    if (id && this.db) throw new WorkflowError('INVALID_TRANSITION', 'Continue this chat in its original assistant mode.');
    const created: Conversation = {
      id: randomUUID(), residentId, mode, history: [], reportParts: [], pendingDuplicate: null, confirmedDuplicate: null,
      rejectedDuplicateIds: new Set(), createdTicketIds: [], linkedTicketIds: [], followUp: null, repairCheck: null, busy: false,
    };
    this.items.set(created.id, created);
    return created;
  }

  save(convo: Conversation, result?: Pick<AssistantTurn, 'safetyNotice' | 'selfHelp' | 'selfHelpSuppressed'>): void {
    if (!this.db) return;
    const db = this.db;
    if (!db.prepare('SELECT 1 FROM reporting_chats WHERE id = ? AND resident_id = ?').get(convo.id, convo.residentId)) return;
    if (result) {
      const prior = result.selfHelpSuppressed ? [] : convo.presentation?.selfHelp ?? [];
      const guides = [...prior];
      for (const guide of result.selfHelp) {
        const index = guides.findIndex(g => g.id === guide.id && (!g.ticketId || g.ticketId === guide.ticketId));
        if (index < 0) guides.push(guide); else guides[index] = guide;
      }
      convo.presentation = { safetyNotice: result.safetyNotice, selfHelp: guides };
    }
    transaction(db, () => {
      // Explicit allowlist excludes provider requests, action arguments, and transient approvals/locks.
      const state = { mode: convo.mode, history: convo.history, reportParts: convo.reportParts,
        pendingDuplicate: convo.pendingDuplicate, rejectedDuplicateIds: [...convo.rejectedDuplicateIds],
        createdTicketIds: convo.createdTicketIds, linkedTicketIds: convo.linkedTicketIds, presentation: convo.presentation,
        followUp: convo.followUp, repairCheck: convo.repairCheck };
      db.prepare('INSERT INTO reporting_chat_state (chat_id, state) VALUES (?, ?) ON CONFLICT(chat_id) DO UPDATE SET state = excluded.state')
        .run(convo.id, JSON.stringify(state));
      for (const ticketId of new Set([...convo.createdTicketIds, ...convo.linkedTicketIds])) {
        db.prepare(`INSERT OR IGNORE INTO reporting_chat_tickets (chat_id, ticket_id)
          SELECT ?, id FROM tickets WHERE id = ? AND resident_id = ?`).run(convo.id, ticketId, convo.residentId);
      }
    });
  }

  clear(): void {
    this.items.clear();
  }
}

export function trimHistory(history: ChatTurn[]): ChatTurn[] {
  const trimmed = history.slice(-MAX_HISTORY_TURNS);
  // The model API requires the first turn to be the user's.
  while (trimmed.length && trimmed[0].role !== 'user') trimmed.shift();
  return trimmed;
}
