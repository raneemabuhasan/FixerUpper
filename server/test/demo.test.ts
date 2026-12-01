import { expect, test } from 'vitest';
import { freshDb } from './helpers.ts';
import { DemoModel } from '../src/ai/demo-model.ts';
import { ConversationStore } from '../src/ai/conversations.ts';
import { runTurn } from '../src/ai/coordinator.ts';
import { listTicketsForResidentView } from '../src/workflow/tickets.service.ts';

test('scripted demo clarifies then saves a real resident-scoped ticket', async () => {
  const db = freshDb();
  try {
    const model = new DemoModel();
    const store = new ConversationStore();
    const first = await runTurn(db, model, store, 'alex', { text: 'Dishwasher is blocked' });
    expect(first.reply.intent).toBe('clarify');
    expect(listTicketsForResidentView(db, 'alex')).toHaveLength(0);
    const saved = await runTurn(db, model, store, 'alex', { conversationId: first.conversationId, text: 'Kitchen' });
    expect(saved.tickets).toHaveLength(1);
    expect(saved.tickets[0].status).toBe('submitted');
    await runTurn(db, model, store, 'alex', { conversationId: first.conversationId, text: 'Kitchen' });
    expect(listTicketsForResidentView(db, 'alex')).toHaveLength(1);
    expect(listTicketsForResidentView(db, 'alex')[0].id).toBe(saved.tickets[0].id);
    expect(listTicketsForResidentView(db, 'mina')).toHaveLength(3);
  } finally { db.close(); }
});

import request from 'supertest';
import { createApp } from '../src/app.ts';

test('demo endpoint works without a key and isolates residents and resets', async () => {
  const db = freshDb();
  try {
    const app = createApp(db, { model: null });
    const say = (resident: string, body: object) => request(app).post(`/api/residents/${resident}/assistant/messages`).send({ demo: true, ...body });
    const first = await say('alex', { text: 'Dishwasher blocked' });
    expect(first.status).toBe(200);
    const foreign = await say('mina', { conversationId: first.body.conversationId, text: 'Kitchen' });
    expect(foreign.body.conversationId).not.toBe(first.body.conversationId);
    expect(foreign.body.reply.intent).toBe('clarify');
    const invalid = await say('alex', { conversationId: first.body.conversationId, text: 'x'.repeat(201) });
    expect(invalid.body.reply.intent).toBe('clarify');
    const saved = await say('alex', { conversationId: first.body.conversationId, text: 'Kitchen' });
    expect(saved.body.tickets).toHaveLength(1);
    const live = await request(app).post('/api/residents/alex/assistant/messages').send({ text: 'Blocked sink' });
    expect(live.status).toBe(503);
    await request(app).post('/api/demo/reset').send({});
    const reset = await say('alex', { conversationId: first.body.conversationId, text: 'Another problem' });
    expect(reset.body.conversationId).not.toBe(first.body.conversationId);
    expect(reset.body.reply.intent).toBe('clarify');
  } finally { db.close(); }
});
