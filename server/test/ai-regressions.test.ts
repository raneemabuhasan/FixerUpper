// Regression coverage for clarification, outages and concurrent resident actions.
import { afterEach, expect, test } from 'vitest';
import { runTurn } from '../src/ai/coordinator.ts';
import { ConversationStore } from '../src/ai/conversations.ts';
import type { AssistantBlock, ModelClient } from '../src/ai/model.ts';
import { freshDb } from './helpers.ts';
import { residentAction } from '../src/workflow/tickets.service.ts';

const dbs: ReturnType<typeof freshDb>[] = [];
afterEach(() => dbs.splice(0).forEach(db => db.close()));
const fresh = () => { const db = freshDb(); dbs.push(db); return db; };
let id = 0;
const use = (name: string, input: unknown): AssistantBlock => ({ type: 'tool_use', id: `review-${++id}`, name, input });
const reply = (message: string, intent = 'info', extra = {}) => use('reply_to_resident', { message, intent, ...extra });
function scripted(...steps: (AssistantBlock[] | Error)[]): ModelClient {
  return { name: 'review-script', async complete() {
    const step = steps.shift();
    if (step instanceof Error) throw step;
    if (!step) throw new Error('No scripted step');
    return { content: step, stopReason: 'end_turn' };
  } };
}
const gasTicket = use('create_ticket', { title: 'Gas smell in kitchen', category: 'Maintenance', location: 'Kitchen', description: 'Strong gas smell near stove.' });

test('urgent ticket saved before a provider failure must still be escalated', async () => {
  const db = fresh();
  const model = scripted([gasTicket], new Error('provider timeout after save'));
  await expect(runTurn(db, model, new ConversationStore(), 'mina', { text: 'I smell gas in the kitchen' })).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
  expect(db.prepare("SELECT escalated_at FROM tickets WHERE id = 'RES-104'").get()).toMatchObject({ escalated_at: expect.any(String) });
});

test('hazard detected before clarification must survive the location answer', async () => {
  const db = fresh(); const store = new ConversationStore();
  const model = scripted([reply('Which room?', 'clarify', { missing: ['where'] })], [gasTicket], [reply('Filed.', 'ticket_created')]);
  const first = await runTurn(db, model, store, 'mina', { text: 'I smell gas' });
  expect(first.hazards).toEqual(['gas smell']);
  const second = await runTurn(db, model, store, 'mina', { conversationId: first.conversationId, text: 'Kitchen' });
  expect(second.tickets[0].escalated).toBe(true);
  expect(second.safetyNotice).not.toBeNull();
});

test('duplicate report after clarification must retain the original issue text', async () => {
  const db = fresh(); const store = new ConversationStore();
  const model = scripted(
    [reply('Which faucet?', 'clarify', { missing: ['where'] })],
    [reply('Same as RES-101?', 'propose_duplicate', { proposedDuplicateTicketId: 'RES-101' })],
    [reply('Okay.')],
  );
  const first = await runTurn(db, model, store, 'mina', { text: 'The faucet is dripping again' });
  const second = await runTurn(db, model, store, 'mina', { conversationId: first.conversationId, text: 'Kitchen sink' });
  await runTurn(db, model, store, 'mina', { conversationId: second.conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-101' } });
  const row = db.prepare('SELECT linked_report_text AS text FROM duplicate_links').get() as { text: string };
  expect(row.text).toContain('faucet is dripping again');
});

test('a duplicate cancelled in the resident UI must not receive a successful link reply', async () => {
  const db = fresh(); const store = new ConversationStore();
  const model = scripted([reply('Same as RES-101?', 'propose_duplicate', { proposedDuplicateTicketId: 'RES-101' })], [reply('Added your report.', 'duplicate_linked')]);
  const first = await runTurn(db, model, store, 'mina', { text: 'Kitchen faucet drips again' });
  residentAction(db, 'mina', 'RES-101', { type: 'cancel' });
  await expect(runTurn(db, model, store, 'mina', { conversationId: first.conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-101' } })).rejects.toMatchObject({ code: 'INVALID_DECISION' });
  expect(db.prepare('SELECT COUNT(*) AS count FROM duplicate_links').get()).toMatchObject({ count: 0 });
});

test('a request cancelled while the model is answering gets a truthful failed-link reply', async () => {
  const db = fresh(); const store = new ConversationStore();
  const first = await runTurn(db, scripted([reply('Same as RES-101?', 'propose_duplicate', { proposedDuplicateTicketId: 'RES-101' })]), store, 'mina', { text: 'Kitchen faucet drips again' });
  const model: ModelClient = { name: 'cancel-during-answer', async complete() {
    residentAction(db, 'mina', 'RES-101', { type: 'cancel' });
    return { content: [reply('Added your report.', 'duplicate_linked')], stopReason: 'end_turn' };
  } };
  const second = await runTurn(db, model, store, 'mina', { conversationId: first.conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-101' } });
  expect(second.reply.intent).toBe('info');
  expect(second.reply.message).toContain('not linked');
  expect(second.proposedDuplicate).toBeNull();
  expect(second.toolCalls[0].success).toBe(false);
});

test('completed hazard intake does not escalate a later unrelated issue', async () => {
  const db = fresh(); const store = new ConversationStore();
  const first = await runTurn(db, scripted([gasTicket], [reply('Filed.', 'ticket_created')]), store, 'mina', { text: 'I smell gas in the kitchen' });
  const model = scripted([use('create_ticket', { title: 'Sticking bedroom window', category: 'Maintenance', location: 'Bedroom', description: 'Window will not open.' })], [reply('Filed.', 'ticket_created')]);
  const second = await runTurn(db, model, store, 'mina', { conversationId: first.conversationId, text: 'The bedroom window is stuck' });
  expect(second.hazards).toEqual([]);
  expect(second.tickets[0].escalated).toBe(false);
});
