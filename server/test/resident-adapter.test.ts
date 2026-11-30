import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { createApp } from '../src/app.ts';
import { freshDb } from './helpers.ts';
import { api } from '../../web/src/api.ts';
import { staffAction } from '../src/workflow/tickets.service.ts';
import { advanceClock } from '../src/db/clock.ts';
import { getQueues, processDueFollowUps } from '../src/workflow/followups.service.ts';
import type { DB } from '../src/db/connection.ts';

let db: DB;
let server: Server;

beforeEach(async () => {
  db = freshDb();
  server = createApp(db).listen(0, '127.0.0.1');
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

test('resident adapter completes the staff repair and confirmation flow against the real API', async () => {
  const ticket = await api.create('alex', 'Bathroom drain blocked', 'Bathroom');
  expect((await api.list('mina')).some(t => t.id === ticket.id)).toBe(false);
  expect((await api.list('alex')).map(t => t.id)).toEqual([ticket.id]);
  staffAction(db, 'tech-sam', ticket.id, { type: 'assign', assigneeId: 'tech-sam' });
  staffAction(db, 'tech-sam', ticket.id, { type: 'repair_attempted', note: 'Cleared drain' });
  staffAction(db, 'tech-sam', ticket.id, { type: 'request_confirmation' });
  expect((await api.list('alex'))[0].status).toBe('awaiting resident confirmation');
  const rejected = await api.confirm(ticket.id, 'alex', false);
  expect(rejected).toMatchObject({ id: ticket.id, status: 'awaiting update' });
  expect(rejected.events.some(e => e.text === 'Case reopened.')).toBe(true);
  staffAction(db, 'tech-sam', ticket.id, { type: 'repair_attempted', note: 'Replaced trap' });
  staffAction(db, 'tech-sam', ticket.id, { type: 'request_confirmation' });
  const resolved = await api.confirm(ticket.id, 'alex', true);
  expect(resolved.status).toBe('resolved');
  expect(resolved.events.length).toBeGreaterThan(rejected.events.length);
  await expect(api.cancel(ticket.id, 'alex')).rejects.toThrow('cannot change');
});

test('link sends the report text without creating a second ticket and cancellation is terminal', async () => {
  const before = await api.list('mina');
  const linked = await api.link('RES-101', 'mina', 'The faucet still drips');
  expect(linked.events.at(-1)?.text).toContain('repeated report');
  expect(db.prepare('SELECT linked_report_text AS text FROM duplicate_links').get()).toMatchObject({ text: 'The faucet still drips' });
  expect(await api.list('mina')).toHaveLength(before.length);
  expect((await api.cancel('RES-101', 'mina')).status).toBe('cancelled');
  await expect(api.link('RES-101', 'mina', 'Another drip')).rejects.toThrow();
});

test('server scoping, validation and stale confirmation errors reach the adapter', async () => {
  await expect(api.confirm('RES-101', 'alex', true)).rejects.toThrow('not found');
  await expect(api.create('alex', ' ', 'Kitchen')).rejects.toThrow();
  await expect(api.link('RES-101', 'mina', '')).rejects.toThrow();
  await api.confirm('RES-101', 'mina', true);
  await expect(api.confirm('RES-101', 'mina', true)).rejects.toThrow('cannot change');
  expect(await api.list('alex')).toEqual([]);
});

test('resident polling sees reminders and escalation without silently resolving the request', async () => {
  const ticket = await api.create('alex', 'Leak', 'Bathroom');
  staffAction(db, 'tech-sam', ticket.id, { type: 'assign', assigneeId: 'tech-sam' });
  advanceClock(db, 49);
  expect(processDueFollowUps(db)).toHaveLength(2);
  expect(processDueFollowUps(db)).toHaveLength(0);
  const updated = (await api.list('alex'))[0];
  expect(updated.status).toBe('assigned');
  expect(updated.events.some(e => e.text.includes('Reminder'))).toBe(true);
  expect(getQueues(db).managerQueue.some(t => t.id === ticket.id)).toBe(true);
});

test('network and proxy failures produce useful retry errors', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
  await expect(api.list('mina')).rejects.toThrow('Could not reach maintenance services');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Bad Gateway', { status: 502 })));
  await expect(api.list('mina')).rejects.toThrow('(502)');
});
