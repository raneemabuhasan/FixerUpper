import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { createApp } from '../src/app.ts';
import { freshDb } from './helpers.ts';
import { api, ApiError } from '../../web/src/api.ts';
import type { AssistantBlock, ModelClient } from '../src/ai/model.ts';
import type { DB } from '../src/db/connection.ts';

let db: DB;
let server: Server;
let steps: (AssistantBlock[] | Error)[];
let id = 0;
const tool = (name: string, input: unknown): AssistantBlock => ({ type: 'tool_use', id: `chat-${++id}`, name, input });
const reply = (message: string, intent = 'info', extra = {}) => tool('reply_to_resident', { message, intent, ...extra });
const create = tool('create_ticket', { title: 'Bathroom sink blocked', description: 'The bathroom sink is blocked.', category: 'Plumbing', location: 'Bathroom sink' });

beforeEach(async () => {
  steps = [];
  db = freshDb();
  const model: ModelClient = { name: 'chat-adapter-script', async complete() {
    const next = steps.shift();
    if (next instanceof Error) throw next;
    if (!next) throw new Error('No scripted response');
    return { content: next, stopReason: 'end_turn' };
  } };
  server = createApp(db, { model }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP server');
  const base = `http://127.0.0.1:${address.port}`;
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => realFetch(new URL(path, base), init));
});

afterEach(async () => {
  vi.unstubAllGlobals();
  if (server?.listening) await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  db?.close();
});

test('availability and multi-turn clarification create a ticket visible to the resident adapter', async () => {
  expect(await api.assistantStatus()).toEqual({ available: true, model: 'chat-adapter-script' });
  steps.push([reply('Which room?', 'clarify', { missing: ['where'] })], [create], [reply('Filed.', 'ticket_created')]);
  const first = await api.assistantMessage('alex', { text: 'My sink is blocked' });
  const next = await api.assistantMessage('alex', { conversationId: first.conversationId, text: 'Bathroom sink' });
  expect(next.conversationId).toBe(first.conversationId);
  expect(next.tickets[0].status).toBe('submitted');
  expect((await api.list('alex'))[0].id).toBe(next.tickets[0].id);
  expect((await api.list('mina')).some(t => t.id === next.tickets[0].id)).toBe(false);
});

test('duplicate decisions through the browser adapter link exactly once using the full report', async () => {
  steps.push([reply('Which faucet?', 'clarify')], [reply('Same request?', 'propose_duplicate', { proposedDuplicateTicketId: 'RES-101' })], [reply('Okay.')]);
  const first = await api.assistantMessage('mina', { text: 'The faucet is dripping again' });
  const proposed = await api.assistantMessage('mina', { conversationId: first.conversationId, text: 'Kitchen sink' });
  const linked = await api.assistantMessage('mina', { conversationId: proposed.conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-101' } });
  expect(linked.reply.intent).toBe('duplicate_linked');
  expect(linked.proposedDuplicate).toBeNull();
  expect(await api.list('mina')).toHaveLength(3);
  expect(db.prepare('SELECT linked_report_text AS text FROM duplicate_links').get()).toMatchObject({ text: 'The faucet is dripping again\nKitchen sink' });
});

test('provider failure preserves saved tickets, safety notices and tool outcomes for the UI', async () => {
  steps.push([tool('create_ticket', { title: 'Gas smell', description: 'Gas smell near stove.', category: 'Maintenance', location: 'Kitchen' })], new Error('provider unavailable'));
  const error = await api.assistantMessage('alex', { text: 'I smell gas near the stove' }).catch(e => e as ApiError);
  expect(error).toBeInstanceOf(ApiError);
  if (!(error instanceof ApiError)) throw new Error('Expected ApiError');
  expect(error.code).toBe('AI_UNAVAILABLE');
  expect(error.partial.conversationId).toBeTruthy();
  expect(error.partial.tickets).toHaveLength(1);
  expect(error.partial.safetyNotice).toContain('manager has been notified');
  expect(error.partial.toolCalls?.some(c => c.name === 'route_to_manager' && c.success)).toBe(true);
  expect(await api.list('alex')).toHaveLength(1);
});

test('cancelled duplicate errors preserve the conversation ID and never claim success', async () => {
  steps.push([reply('Same request?', 'propose_duplicate', { proposedDuplicateTicketId: 'RES-101' })]);
  const first = await api.assistantMessage('mina', { text: 'Kitchen faucet dripping' });
  await api.cancel('RES-101', 'mina');
  const error = await api.assistantMessage('mina', { conversationId: first.conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-101' } }).catch(e => e as ApiError);
  expect(error).toBeInstanceOf(ApiError);
  if (!(error instanceof ApiError)) throw new Error('Expected ApiError');
  expect(error.code).toBe('INVALID_DECISION');
  expect(error.partial.conversationId).toBe(first.conversationId);
  expect(error.message).toContain('not linked');
});

test('resident switching and demo reset cannot reuse another resident or stale conversation', async () => {
  steps.push([reply('Hello')], [reply('Hello Alex')], [reply('New chat')]);
  const mina = await api.assistantMessage('mina', { text: 'Hello' });
  const alex = await api.assistantMessage('alex', { conversationId: mina.conversationId, text: 'Hello' });
  expect(alex.conversationId).not.toBe(mina.conversationId);
  await fetch('/api/demo/reset', { method: 'POST' });
  const reset = await api.assistantMessage('mina', { conversationId: mina.conversationId, text: 'Hello again' });
  expect(reset.conversationId).not.toBe(mina.conversationId);
});
