import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.ts';
import { initDatabase } from '../src/db/init.ts';
import { resetDatabase } from '../src/db/reset.ts';
import { saveReportingTurn, getReportingHistory } from '../src/ai/reportingHistory.ts';
import { createTicket } from '../src/workflow/tickets.service.ts';
import { freshDb } from './helpers.ts';

const path = (resident: string, ticket: string) => `/api/residents/${resident}/tickets/${ticket}/reporting-history`;

describe('reporting history', () => {
  it('archives clarification turns and the filed reply without internal model context', async () => {
    const db = freshDb();
    const app = createApp(db, { model: null });
    const first = await request(app).post('/api/residents/alex/assistant/messages').send({ demo: true, text: 'My cabinet is sticking' });
    expect(first.status).toBe(200);
    const second = await request(app).post('/api/residents/alex/assistant/messages')
      .send({ demo: true, text: 'Kitchen', conversationId: first.body.conversationId });
    expect(second.status).toBe(200);
    const id = second.body.tickets[0].id;
    const history = await request(app).get(path('alex', id));
    expect(history.status).toBe(200);
    expect(history.body).toHaveLength(1);
    expect(history.body[0].messages.map((m: { text: string }) => m.text)).toEqual([
      'My cabinet is sticking', first.body.reply.message, 'Kitchen', second.body.reply.message,
    ]);
    expect(JSON.stringify(history.body)).not.toContain('App context');
    expect((await request(app).get(path('mina', id))).status).toBe(404);
    expect((await request(app).get(path('unknown', id))).status).toBe(404);
    expect((await request(app).get(path('alex', 'missing'))).status).toBe(404);
  });

  it('links a shared chat to multiple filed requests and only links confirmed duplicates', () => {
    const db = freshDb();
    const first = createTicket(db, 'alex', { description: 'Faucet dripping', location: 'Kitchen' });
    const second = createTicket(db, 'alex', { description: 'Cabinet sticking', location: 'Kitchen' });
    const call = (name: string, ticketId: string, success = true) => ({ name, ticketId, success, args: {}, explanation: 'Saved' });
    saveReportingTurn(db, 'alex', { text: 'Two kitchen issues' }, { conversationId: 'shared', toolCalls: [
      call('create_ticket', first.id), call('create_ticket', second.id),
    ] }, 'Filed both.');
    expect(getReportingHistory(db, 'alex', first.id)[0].id).toBe('shared');
    expect(getReportingHistory(db, 'alex', second.id)[0].id).toBe('shared');
    saveReportingTurn(db, 'alex', { text: 'Faucet dripping again' }, { conversationId: 'repeat', toolCalls: [] }, 'Same issue?');
    expect(getReportingHistory(db, 'alex', first.id)).toHaveLength(1);
    saveReportingTurn(db, 'alex', { decision: { type: 'confirm_duplicate', ticketId: first.id } }, {
      conversationId: 'repeat', toolCalls: [call('link_confirmed_duplicate', first.id)],
    }, 'Linked your report.');
    expect(getReportingHistory(db, 'alex', first.id)).toHaveLength(2);
    expect(getReportingHistory(db, 'alex', first.id)[1].messages[2].text).toBe('Yes, same issue');
  });

  it('retains reporting history across restarts and clears it on demo reset', () => {
    const directory = mkdtempSync(join(tmpdir(), 'resolve-reporting-'));
    try {
      const dbPath = join(directory, 'test.db');
      const first = initDatabase(dbPath);
      saveReportingTurn(first, 'mina', { text: 'The kitchen faucet is dripping' }, { conversationId: 'restart', toolCalls: [
        { name: 'link_confirmed_duplicate', ticketId: 'RES-101', success: true, args: {}, explanation: 'Linked' },
      ] }, 'Added to your existing request.');
      first.close();
      const second = initDatabase(dbPath);
      expect(getReportingHistory(second, 'mina', 'RES-101')[0].messages).toHaveLength(2);
      resetDatabase(second);
      expect(getReportingHistory(second, 'mina', 'RES-101')).toEqual([]);
      second.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
