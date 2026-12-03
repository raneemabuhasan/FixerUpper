// Follow-up questions after a resident confirms a duplicate: what the model is told, the "No, still an issue"
// button for a repair that did not hold, and saving updates (with escalation when it is getting worse).
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { MAX_FOLLOW_UP_TURNS } from '../src/ai/coordinator.ts';
import type { AssistantBlock, ModelClient, ModelRequest, ModelResponse } from '../src/ai/model.ts';
import { REPLY_TOOL_NAME } from '../src/ai/prompts.ts';
import type { DB } from '../src/db/connection.ts';
import { listEvents } from '../src/workflow/events.ts';
import { eventTypes, freshDb } from './helpers.ts';

type Step = AssistantBlock[] | ((req: ModelRequest) => AssistantBlock[]);

class ScriptedModel implements ModelClient {
  readonly name = 'scripted-test-model';
  readonly requests: ModelRequest[] = [];
  private steps: Step[] = [];
  queue(...steps: Step[]) {
    this.steps.push(...steps);
  }
  async complete(req: ModelRequest): Promise<ModelResponse> {
    this.requests.push(structuredClone(req));
    const step = this.steps.shift();
    if (!step) throw new Error('ScriptedModel ran out of steps');
    return { content: typeof step === 'function' ? step(req) : step, stopReason: 'tool_use' };
  }
}

let n = 0;
const use = (name: string, input: unknown): AssistantBlock => ({ type: 'tool_use', id: `fu_${++n}`, name, input });
const reply = (input: Record<string, unknown>) => use(REPLY_TOOL_NAME, input);
const lastUserText = (req: ModelRequest) => {
  const block = req.messages[req.messages.length - 1].content[0];
  return block.type === 'text' ? block.text : '';
};
const lastResult = (req: ModelRequest) => {
  const block = req.messages[req.messages.length - 1].content[0];
  return block.type === 'tool_result' ? { ...JSON.parse(block.content), isError: !!block.is_error } : null;
};

let db: DB;
let model: ScriptedModel;
let app: ReturnType<typeof createApp>;
beforeEach(() => {
  db = freshDb();
  model = new ScriptedModel();
  app = createApp(db, { model });
});
const say = (body: Record<string, unknown>) => request(app).post('/api/residents/mina/assistant/messages').send(body);
const status = async (id: string) => (await request(app).get(`/api/residents/mina/tickets/${id}`)).body.status;

// Reports a repeat of `ticketId`, then presses "Yes, same issue". The model links it and asks its first question.
async function linkRepeat(ticketId: string, text: string, question = 'Did the repair not hold?') {
  model.queue([reply({ message: 'Is this the same issue?', intent: 'propose_duplicate', proposedDuplicateTicketId: ticketId })]);
  const proposed = await say({ text });
  model.queue(
    [use('link_confirmed_duplicate', { ticketId, reportText: text })],
    [reply({ message: `Added to that request. ${question}`, intent: 'duplicate_linked' })],
  );
  const linked = await say({ conversationId: proposed.body.conversationId, decision: { type: 'confirm_duplicate', ticketId } });
  expect(linked.status).toBe(200);
  return linked.body.conversationId as string;
}

describe('what the model is told after a confirmed duplicate', () => {
  it('asks whether the repair held when maintenance already reported a repair', async () => {
    const conversationId = await linkRepeat('RES-101', 'The kitchen faucet is dripping again.');
    model.queue([reply({ message: 'Got it.', intent: 'info' })]);
    await say({ conversationId, text: 'It started again yesterday.' });
    const context = lastUserText(model.requests.at(-1)!);
    expect(context).toContain('Follow-up in progress on linked request RES-101');
    expect(context).toContain('awaiting resident confirmation');
    expect(context).toContain('did not hold or was never fixed');
  });

  it('asks whether it got worse when the request is not fixed yet', async () => {
    const conversationId = await linkRepeat('RES-103', 'The hallway cabinet is still sticking.', 'Has it gotten worse?');
    model.queue([reply({ message: 'Thanks.', intent: 'info' })]);
    await say({ conversationId, text: 'A bit worse.' });
    const context = lastUserText(model.requests.at(-1)!);
    expect(context).toContain('Follow-up in progress on linked request RES-103');
    expect(context).toContain('Not fixed yet: ask whether it got worse');
  });

  it('asks a status-specific question when the model forgets to, without showing request numbers', async () => {
    model.queue([reply({ message: 'Same issue?', intent: 'propose_duplicate', proposedDuplicateTicketId: 'RES-101' })]);
    const proposed = await say({ text: 'The kitchen faucet is dripping again.' });
    model.queue([reply({ message: 'Okay.', intent: 'info' })]);
    const linked = await say({ conversationId: proposed.body.conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-101' } });
    expect(linked.body.reply).toMatchObject({ intent: 'duplicate_linked' });
    expect(linked.body.reply.message).toContain('did the repair not hold, or was it never fixed?');
    expect(linked.body.reply.message).toContain('kitchen faucet dripping');
    expect(linked.body.reply.message).not.toMatch(/RES-\d+/);

    model.queue([reply({ message: 'Same issue?', intent: 'propose_duplicate', proposedDuplicateTicketId: 'RES-103' })]);
    const proposed2 = await say({ text: 'The hallway cabinet still sticks.' });
    model.queue([reply({ message: 'Okay.', intent: 'info' })]);
    const linked2 = await say({ conversationId: proposed2.body.conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-103' } });
    expect(linked2.body.reply.message).toContain('Has it gotten worse since you first reported it, or has anything changed?');
  });

  it('always ends with a follow-up question, even when the model only says it linked the report', async () => {
    model.queue([reply({ message: 'Same issue?', intent: 'propose_duplicate', proposedDuplicateTicketId: 'RES-101' })]);
    const proposed = await say({ text: 'The kitchen faucet is dripping again.' });
    model.queue(
      [use('link_confirmed_duplicate', { ticketId: 'RES-101', reportText: 'dripping again' })],
      [reply({ message: 'I added this to your kitchen faucet request.', intent: 'duplicate_linked' })],
    );
    const linked = await say({ conversationId: proposed.body.conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-101' } });
    expect(linked.body.reply.message).toBe('I added this to your kitchen faucet request. Maintenance reported a repair on it: did the repair not hold, or was it never fixed?');

    model.queue([reply({ message: 'Same issue?', intent: 'propose_duplicate', proposedDuplicateTicketId: 'RES-103' })]);
    const proposed2 = await say({ text: 'The hallway cabinet still sticks.' });
    model.queue(
      [use('link_confirmed_duplicate', { ticketId: 'RES-103', reportText: 'still sticks' })],
      [reply({ message: 'Added to your hallway cabinet request.', intent: 'info' })],
    );
    const linked2 = await say({ conversationId: proposed2.body.conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-103' } });
    expect(linked2.body.reply).toMatchObject({ intent: 'duplicate_linked', message: 'Added to your hallway cabinet request. Has it gotten worse since you first reported it, or has anything changed?' });
  });

  it('keeps the model’s own follow-up question when it asks one', async () => {
    model.queue([reply({ message: 'Same issue?', intent: 'propose_duplicate', proposedDuplicateTicketId: 'RES-103' })]);
    const proposed = await say({ text: 'The hallway cabinet still sticks.' });
    model.queue(
      [use('link_confirmed_duplicate', { ticketId: 'RES-103', reportText: 'still sticks' })],
      [reply({ message: 'Added to your hallway cabinet request. How long has it been sticking like this?', intent: 'duplicate_linked' })],
    );
    const linked = await say({ conversationId: proposed.body.conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-103' } });
    expect(linked.body.reply.message).toBe('Added to your hallway cabinet request. How long has it been sticking like this?');
  });

  it('stops following up after a few turns', async () => {
    const conversationId = await linkRepeat('RES-103', 'The hallway cabinet is still sticking.', 'Has it gotten worse?');
    for (let i = 0; i < MAX_FOLLOW_UP_TURNS; i++) {
      model.queue([reply({ message: 'Anything else?', intent: 'follow_up' })]);
      await say({ conversationId, text: `answer ${i}` });
    }
    model.queue([reply({ message: 'Okay.', intent: 'info' })]);
    await say({ conversationId, text: 'something else' });
    expect(lastUserText(model.requests.at(-1)!)).not.toContain('Follow-up in progress');
  });
});

describe('"No, still an issue" in the chat', () => {
  async function offerRepairButton() {
    const conversationId = await linkRepeat('RES-101', 'The kitchen faucet is dripping again.');
    model.queue([reply({ message: 'Sorry it came back. Tap "No, still an issue" below to send it back to maintenance.', intent: 'repair_not_fixed', repairTicketId: 'RES-101' })]);
    const offered = await say({ conversationId, text: 'The repair did not hold, it started dripping again yesterday.' });
    return { conversationId, offered };
  }

  it('shows the button when the resident says a reported repair did not hold', async () => {
    const { offered } = await offerRepairButton();
    expect(offered.body.reply.intent).toBe('repair_not_fixed');
    expect(offered.body.repairCheck).toEqual({ ticketId: 'RES-101', title: 'Kitchen faucet dripping', location: 'Kitchen sink' });
    expect(await status('RES-101')).toBe('awaiting resident confirmation');
  });

  it('pressing it sends the request back to maintenance as the resident, then the AI asks what is new', async () => {
    const { conversationId } = await offerRepairButton();
    model.queue([reply({ message: 'It is back with maintenance. Anything new they should know?', intent: 'follow_up' })]);
    const pressed = await say({ conversationId, decision: { type: 'repair_not_fixed', ticketId: 'RES-101' } });
    expect(pressed.status).toBe(200);
    expect(pressed.body.reply.message).toBe('It is back with maintenance. Anything new they should know?');
    expect(await status('RES-101')).toBe('awaiting update');
    const rejected = listEvents(db, 'RES-101').find(e => e.type === 'resident_rejected');
    expect(rejected).toMatchObject({ actorType: 'resident', actorId: 'mina' });
    expect(lastUserText(model.requests.at(-1)!)).toContain('Resident pressed "No, still an issue" for RES-101');
    expect(lastUserText(model.requests.at(-1)!)).toContain('Not fixed yet: ask whether it got worse');
    expect(pressed.body.repairCheck).toBeNull();
    expect(pressed.body.tickets.map((t: { id: string }) => t.id)).toEqual(['RES-101']);
  });

  it('asks what is new after the button even if the model only confirms it', async () => {
    const { conversationId } = await offerRepairButton();
    model.queue([reply({ message: 'Done, it is back with maintenance.', intent: 'info' })]);
    const pressed = await say({ conversationId, decision: { type: 'repair_not_fixed', ticketId: 'RES-101' } });
    expect(pressed.body.reply.message).toBe('Done, it is back with maintenance. Has it gotten worse, or is there anything new maintenance should know?');
  });

  it('only works for the request it was offered for, and goes away once the resident moves on', async () => {
    const { conversationId } = await offerRepairButton();
    const wrong = await say({ conversationId, decision: { type: 'repair_not_fixed', ticketId: 'RES-102' } });
    expect(wrong.status).toBe(409);
    expect(await status('RES-102')).toBe('assigned');

    model.queue([reply({ message: 'Okay.', intent: 'info' })]);
    await say({ conversationId, text: 'Never mind for now.' });
    const late = await say({ conversationId, decision: { type: 'repair_not_fixed', ticketId: 'RES-101' } });
    expect(late.status).toBe(409);
    expect(await status('RES-101')).toBe('awaiting resident confirmation');
  });

  it('is refused for a request that is not waiting on the resident', async () => {
    const conversationId = await linkRepeat('RES-103', 'The hallway cabinet is still sticking.', 'Has it gotten worse?');
    model.queue(
      [reply({ message: 'Tap below.', intent: 'repair_not_fixed', repairTicketId: 'RES-103' })],
      req => {
        expect(lastResult(req)).toMatchObject({ ok: false, isError: true });
        return [reply({ message: 'Has it gotten worse?', intent: 'follow_up' })];
      },
    );
    const res = await say({ conversationId, text: "It still isn't fixed." });
    expect(res.body.repairCheck).toBeNull();
    expect(res.body.reply.intent).toBe('follow_up');
  });

  it('still works after a turn where the AI failed', async () => {
    const { conversationId } = await offerRepairButton();
    const failed = await say({ conversationId, text: 'Also the cabinet under it is wet.' });
    expect(failed.status).toBeGreaterThanOrEqual(500);
    const chat = await request(app).get(`/api/residents/mina/chats/${conversationId}`);
    expect(chat.body.repairCheck).toMatchObject({ ticketId: 'RES-101' });
    model.queue([reply({ message: 'It is back with maintenance. Anything new they should know?', intent: 'follow_up' })]);
    const pressed = await say({ conversationId, decision: { type: 'repair_not_fixed', ticketId: 'RES-101' } });
    expect(pressed.status).toBe(200);
    expect(await status('RES-101')).toBe('awaiting update');
  });

  it('comes back when the saved chat is reopened, while the request still waits', async () => {
    const { conversationId } = await offerRepairButton();
    const chat = await request(app).get(`/api/residents/mina/chats/${conversationId}`);
    expect(chat.body.repairCheck).toMatchObject({ ticketId: 'RES-101' });
  });
});

describe('saving the resident’s answers', () => {
  async function answer(gettingWorse: boolean) {
    const conversationId = await linkRepeat('RES-103', 'The hallway cabinet is still sticking.', 'Has it gotten worse?');
    const update = gettingWorse ? 'It is getting worse, now it will not close at all.' : 'About the same, it sticks every morning.';
    model.queue(
      [use('add_resident_update', { ticketId: 'RES-103', update, gettingWorse })],
      [reply({ message: 'Thanks, I added that to your request.', intent: 'update_saved' })],
    );
    const res = await say({ conversationId, text: update });
    return { conversationId, res, update };
  }

  it('adds the update to the request timeline', async () => {
    const { res, update } = await answer(false);
    expect(res.body.toolCalls[0]).toMatchObject({ name: 'add_resident_update', success: true });
    const saved = listEvents(db, 'RES-103').find(e => e.type === 'resident_update');
    expect(saved).toMatchObject({ kind: 'resident', actorType: 'ai', text: `Resident update: ${update}`, data: { update, gettingWorse: false } });
    const ticket = (await request(app).get('/api/residents/mina/tickets/RES-103')).body;
    expect(ticket.events.at(-1).text).toBe(`Resident update: ${update}`);
    expect(ticket.escalated).toBe(false);
  });

  it('flags the request to the manager when it is getting worse', async () => {
    const { res } = await answer(true);
    expect(res.body.tickets[0]).toMatchObject({ id: 'RES-103', escalated: true });
    expect(eventTypes(db, 'RES-103')).toEqual(expect.arrayContaining(['resident_update', 'escalated']));
    expect(listEvents(db, 'RES-103').find(e => e.type === 'resident_update')!.text).toContain('(getting worse)');
  });

  it('stops following up once the answer is saved', async () => {
    const { conversationId } = await answer(false);
    model.queue([reply({ message: 'Anything else?', intent: 'info' })]);
    await say({ conversationId, text: 'Thanks' });
    expect(lastUserText(model.requests.at(-1)!)).not.toContain('Follow-up in progress');
  });

  it('cannot add updates to another resident’s request or a closed one', async () => {
    model.queue(
      [use('add_resident_update', { ticketId: 'RES-101', update: 'hi', gettingWorse: true })],
      [reply({ message: 'I could not find that request.', intent: 'info' })],
    );
    const other = await request(app).post('/api/residents/alex/assistant/messages').send({ text: 'note for RES-101' });
    expect(other.body.toolCalls[0]).toMatchObject({ name: 'add_resident_update', success: false });
    expect(eventTypes(db, 'RES-101')).not.toContain('resident_update');

    await request(app).post('/api/residents/mina/tickets/RES-103/cancel').send({});
    model.queue(
      [use('add_resident_update', { ticketId: 'RES-103', update: 'still sticking', gettingWorse: false })],
      [reply({ message: 'That request is closed.', intent: 'info' })],
    );
    const closed = await say({ text: 'add a note to the cabinet request' });
    expect(closed.body.toolCalls[0]).toMatchObject({ success: false });
    expect(closed.body.toolCalls[0].explanation).toMatch(/closed/);
  });
});
