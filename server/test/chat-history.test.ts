import request from 'supertest';
import { afterEach, expect, test } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.ts';
import { migrate } from '../src/db/migrate.ts';
import { initDatabase } from '../src/db/init.ts';
import { advanceClock } from '../src/db/clock.ts';
import { saveReportingTurn } from '../src/ai/reportingHistory.ts';
import type { AssistantBlock, ModelClient, ModelRequest } from '../src/ai/model.ts';
import { freshDb, dumpAll } from './helpers.ts';

const dbs: ReturnType<typeof freshDb>[] = [];
afterEach(() => dbs.splice(0).forEach(db => db.close()));
const fresh = () => { const db = freshDb(); dbs.push(db); return db; };
const messages = (resident = 'alex') => `/api/residents/${resident}/assistant/messages`;
const chats = (resident = 'alex', id = '') => `/api/residents/${resident}/chats${id ? `/${id}` : ''}`;
let n = 0;
const tool = (name: string, input: unknown): AssistantBlock => ({ type: 'tool_use', id: `history-${++n}`, name, input });
const reply = (message: string, intent = 'info', extra = {}) => tool('reply_to_resident', { message, intent, ...extra });
function script(...steps: (AssistantBlock[] | Error)[]): ModelClient {
  return { name: 'history-test', async complete() {
    const step = steps.shift();
    if (step instanceof Error) throw step;
    if (!step) throw new Error('No scripted step');
    return { content: step, stopReason: 'end_turn' };
  } };
}

test('lists ticketless chats with automatic titles, updated order, and resident isolation', async () => {
  const db = fresh();
  const app = createApp(db, { model: null });
  expect((await request(app).get(chats())).body).toEqual([]);
  const first = await request(app).post(messages()).send({ demo: true, text: 'My cabinet is sticking' });
  advanceClock(db, 24);
  const second = await request(app).post(messages()).send({ demo: true, text: 'The hallway light is broken' });
  const list = await request(app).get(chats());
  expect(list.status).toBe(200);
  expect(list.body.map((c: { id: string }) => c.id)).toEqual([second.body.conversationId, first.body.conversationId]);
  expect(list.body[1]).toMatchObject({ title: 'My cabinet is sticking', demo: true });
  expect((await request(app).get(chats('mina'))).body).toEqual([]);
  expect((await request(app).get(chats('mina', first.body.conversationId))).status).toBe(404);
  expect((await request(app).get(chats('unknown'))).status).toBe(404);
  const before = dumpAll(db);
  expect((await request(app).post(messages('mina')).send({ conversationId: first.body.conversationId, text: 'Kitchen' })).status).toBe(404);
  expect(dumpAll(db)).toEqual(before);
});

test('reopens and continues ticketless chats across an actual database restart without replaying saves', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'resolve-chat-restart-'));
  const dbPath = join(directory, 'history.db');
  let db = initDatabase(dbPath);
  try {
    const first = await request(createApp(db, { model: null })).post(messages()).send({ demo: true, text: 'My kitchen cabinet is sticking' });
    const id = first.body.conversationId;
    db.close();
    db = initDatabase(dbPath);
    const app = createApp(db, { model: null });
    const before = dumpAll(db);
    const reopened = await request(app).get(chats('alex', id));
    expect(reopened.body.messages.map((m: { role: string }) => m.role)).toEqual(['resident', 'assistant']);
    expect(reopened.body.tickets).toEqual([]);
    expect(dumpAll(db)).toEqual(before);
    const saved = await request(app).post(messages()).send({ demo: true, conversationId: id, text: 'Kitchen' });
    expect(saved.status).toBe(200);
    expect(saved.body.conversationId).toBe(id);
    expect(saved.body.tickets).toHaveLength(1);
    const ticketId = saved.body.tickets[0].id;
    await request(app).post(`/api/residents/alex/tickets/${ticketId}/cancel`).send({});
    const archived = await request(app).get(chats('alex', id));
    expect(archived.body.messages).toHaveLength(4);
    expect(archived.body.tickets[0]).toMatchObject({ id: ticketId, status: 'cancelled' });
    expect((await request(app).get(chats())).body[0].title).toBe(saved.body.tickets[0].title);
    await request(app).get(chats('alex', id));
    expect((db.prepare("SELECT COUNT(*) AS n FROM tickets WHERE resident_id = 'alex'").get() as { n: number }).n).toBe(1);
    await request(app).post('/api/demo/reset').send({});
    expect((await request(app).get(chats())).body).toEqual([]);
    expect((await request(app).get(chats('alex', id))).status).toBe(404);
  } finally {
    db.close(); rmSync(directory, { recursive: true, force: true });
  }
});

test('duplicate approval survives a new server instance and links the full report exactly once', async () => {
  const db = fresh();
  const firstApp = createApp(db, { model: script(
    [reply('Which faucet?', 'clarify')],
    [reply('Same issue?', 'propose_duplicate', { proposedDuplicateTicketId: 'RES-101' })],
  ) });
  const first = await request(firstApp).post(messages('mina')).send({ text: 'The faucet is dripping again' });
  const id = first.body.conversationId;
  await request(firstApp).post(messages('mina')).send({ conversationId: id, text: 'Kitchen sink' });
  const app = createApp(db, { model: script([reply('Okay.')]) });
  const opened = await request(app).get(chats('mina', id));
  expect(opened.body.proposedDuplicate.ticketId).toBe('RES-101');
  const input = { requestId: 'approve-once', conversationId: id, decision: { type: 'confirm_duplicate', ticketId: 'RES-101' } };
  const approved = await request(app).post(messages('mina')).send(input);
  expect(approved.status).toBe(200);
  expect(approved.body.reply.intent).toBe('duplicate_linked');
  const retried = await request(app).post(messages('mina')).send(input);
  expect(retried.status).toBe(200);
  const links = db.prepare('SELECT linked_report_text FROM duplicate_links').all();
  expect(links).toHaveLength(1);
  expect(links[0]).toMatchObject({ linked_report_text: 'The faucet is dripping again\nKitchen sink' });
  expect((await request(app).get(chats('mina', id))).body.messages).toHaveLength(6);
});

test('a cancelled duplicate reopens without actionable confirmation buttons', async () => {
  const db = fresh();
  const app = createApp(db, { model: script([reply('Same issue?', 'propose_duplicate', { proposedDuplicateTicketId: 'RES-101' })]) });
  const first = await request(app).post(messages('mina')).send({ text: 'Kitchen faucet dripping' });
  await request(app).post('/api/residents/mina/tickets/RES-101/cancel').send({});
  const reopened = await request(createApp(db, { model: null })).get(chats('mina', first.body.conversationId));
  expect(reopened.status).toBe(200);
  expect(reopened.body.proposedDuplicate).toBeNull();
});

test('saves the resident message before a model reply, prevents concurrent turns, and deduplicates lost first responses', async () => {
  const db = fresh();
  let release!: () => void;
  let entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const wait = new Promise<void>(resolve => { release = resolve; });
  const app = createApp(db, { model: { name: 'delayed', async complete() {
    entered(); await wait;
    return { content: [reply('Which room?', 'clarify')], stopReason: 'end_turn' };
  } } });
  const first = request(app).post(messages()).send({ requestId: 'first-message', text: 'The cabinet is loose' }).then(result => result);
  await started;
  const list = (await request(app).get(chats())).body;
  const id = list[0].id;
  const beforeReply = (await request(app).get(chats('alex', id))).body;
  expect(beforeReply.messages).toHaveLength(1);
  expect(beforeReply.messages[0].text).toBe('The cabinet is loose');
  expect(beforeReply.interrupted).toBe(true);
  const concurrent = await request(app).post(messages()).send({ conversationId: id, text: 'Kitchen' });
  expect(concurrent.status).toBe(409);
  release();
  expect((await first).status).toBe(200);
  const cached = await request(app).post(messages()).send({ requestId: 'first-message', text: 'The cabinet is loose' });
  expect(cached.status).toBe(200);
  expect(cached.body.conversationId).toBe(id);
  const saved = (await request(app).get(chats('alex', id))).body;
  expect(saved.messages).toHaveLength(2);
  expect(saved.interrupted).toBe(false);
});

test('provider failure preserves saved cards and safety information after restarting without persisting tool arguments', async () => {
  const db = fresh();
  const app = createApp(db, { model: script([
    tool('create_ticket', { title: 'Gas smell', description: 'Gas smell near stove.', category: 'Maintenance', location: 'Kitchen' }),
  ], new Error('provider offline')) });
  const failed = await request(app).post(messages()).send({ text: 'Gas smell near stove' });
  expect(failed.status).toBe(503);
  const reopened = await request(createApp(db, { model: null })).get(chats('alex', failed.body.conversationId));
  expect(reopened.body.tickets).toHaveLength(1);
  expect(reopened.body.safetyNotice).toContain('manager has been notified');
  const state = (db.prepare('SELECT state FROM reporting_chat_state').get() as { state: string }).state;
  expect(state).not.toContain('tool_use');
  expect(state).not.toContain('App context');
  const cached = (db.prepare('SELECT response FROM reporting_chat_turns').get() as { response: string }).response;
  expect(JSON.parse(cached).toolCalls.every((call: { args: object }) => Object.keys(call.args).length === 0)).toBe(true);
});

test('legacy transcript-only chats remain readable and continue with their visible context', async () => {
  const db = fresh();
  saveReportingTurn(db, 'alex', { text: 'My cabinet is sticking' }, { conversationId: 'legacy' }, 'Which room?');
  let received: ModelRequest | undefined;
  const app = createApp(db, { model: { name: 'legacy', async complete(input) {
    received = input;
    return { content: [reply('Thanks.')], stopReason: 'end_turn' };
  } } });
  const opened = await request(app).get(chats('alex', 'legacy'));
  expect(opened.body.messages).toHaveLength(2);
  const continued = await request(app).post(messages()).send({ conversationId: 'legacy', text: 'Kitchen' });
  expect(continued.status).toBe(200);
  expect(JSON.stringify(received?.messages)).toContain('My cabinet is sticking');
});


test('migrates legacy chats in place, backfilling titles and activity times without losing messages', () => {
  const db = fresh();
  // Recreate the previous archive schema in this disposable in-memory database.
  db.exec(`DROP TABLE reporting_chat_turns;
    DROP TABLE reporting_chat_state;
    DROP INDEX reporting_chats_resident_updated_idx;
    ALTER TABLE reporting_chats DROP COLUMN title;
    ALTER TABLE reporting_chats DROP COLUMN updated_at;
    ALTER TABLE reporting_chats DROP COLUMN demo;
    DELETE FROM migrations WHERE name = '005_resident_chat_history.sql';
    INSERT INTO reporting_chats (id, resident_id, created_at) VALUES ('old-chat', 'mina', '2026-01-01T10:00:00.000Z');
    INSERT INTO reporting_chat_messages (chat_id, role, text, at) VALUES ('old-chat', 'resident', 'Faucet drips', '2026-01-02T10:00:00.000Z');
    INSERT INTO reporting_chat_tickets (chat_id, ticket_id) VALUES ('old-chat', 'RES-101');`);
  expect(migrate(db)).toEqual(['005_resident_chat_history.sql']);
  expect(db.prepare('SELECT id, title, updated_at FROM reporting_chats').get()).toMatchObject({
    id: 'old-chat', title: 'Kitchen faucet dripping', updated_at: '2026-01-02T10:00:00.000Z',
  });
  expect(db.prepare('SELECT text FROM reporting_chat_messages').all()).toEqual([{ text: 'Faucet drips' }]);
});
