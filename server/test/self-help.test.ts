// "While you wait" guides: which guide matches, and when the coordinator shows them.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import type { AssistantBlock, ModelClient, ModelRequest, ModelResponse } from '../src/ai/model.ts';
import { REPLY_TOOL_NAME } from '../src/ai/prompts.ts';
import { findSelfHelp, MAX_GUIDES } from '../src/ai/selfHelp.ts';
import type { DB } from '../src/db/connection.ts';
import { CHECK_IN_HOURS, CHECK_IN_SOURCE, FIXED_BY_RESIDENT_REASON } from '../src/ai/selfHelpFeedback.ts';
import { getNow } from '../src/db/clock.ts';
import { staffAction } from '../src/workflow/tickets.service.ts';
import { listEvents } from '../src/workflow/events.ts';
import { freshDb } from './helpers.ts';
import { mergeSelfHelp, selfHelpKey } from '../../shared/selfHelp.ts';

const ids = (texts: string[]) => findSelfHelp(texts).map(g => g.id);

describe('findSelfHelp', () => {
  it('matches each supported issue to its guide', () => {
    expect(ids(['The dishwasher is full of water and not draining'])).toEqual(['dishwasher-not-draining']);
    expect(ids(['Kitchen faucet dripping'])).toEqual(['dripping-faucet']);
    expect(ids(['Bathroom sink draining slowly'])).toEqual(['slow-drain']);
    expect(ids(['Sticking cabinet door in the hallway'])).toEqual(['sticking-cabinet-door']);
    expect(ids(['The toilet keeps running'])).toEqual(['toilet']);
    expect(ids(['A small leak from the pipe under the sink'])).toEqual(['water-leak']);
    expect(ids(['The thermostat screen is blank'])).toEqual(['heat-or-ac']);
  });

  it('prefers the specific guide over the generic leak one', () => {
    expect(ids(['The kitchen faucet is leaking'])).toEqual(['dripping-faucet']);
    expect(ids(['Dishwasher is leaking onto the floor'])).toEqual([]);
  });

  it('needs a sink, tub or shower for the drain guide, so a dishwasher drain is not a sink drain', () => {
    expect(ids(['The dishwasher will not drain'])).toEqual(['dishwasher-not-draining']);
    expect(ids(['The drain smells'])).toEqual([]);
  });

  it('returns nothing for issues without a guide', () => {
    expect(ids(['The bedroom closet door came off its track'])).toEqual([]);
    expect(ids(['Something is broken'])).toEqual([]);
  });

  it.each([
    'The dishwasher stopped working', 'The toilet is broken', 'The faucet has no water',
    'The cabinet hinge is broken', 'The drain smells', 'The furnace stopped working',
    'The thermostat is on but there is no heat', 'There is a water stain spreading on my ceiling',
    'The toilet is clogged and overflowing', 'The cabinet is sticking and hanging loose',
    'The dishwasher is not draining and the breaker keeps tripping',
    'The toilet is clogged and sewage is coming up in the shower',
    'The sink is draining slowly but I cannot reach the drain',
    'The toilet is clogged and I already tried plunging',
  ])('withholds tips for unclear, serious, or unsuitable reports: %s', text => {
    expect(ids([text])).toEqual([]);
  });

  it('uses severity across follow-up messages', () => {
    expect(ids(['The toilet is clogged', 'Now it is overflowing'])).toEqual([]);
    expect(ids(['The dishwasher is not draining', 'There are sparks underneath'])).toEqual([]);
    expect(ids(['The toilet is clogged but not overflowing'])).toEqual(['toilet']);
  });

  it('caps the number of guides', () => {
    expect(findSelfHelp(['dishwasher not draining', 'toilet keeps running', 'faucet dripping']).length).toBe(MAX_GUIDES);
  });

  it('only gives low-risk steps: no chemicals, no electrical or gas work', () => {
    for (const text of ['dishwasher not draining', 'toilet clogged', 'faucet dripping', 'sink draining slowly', 'small pipe leak', 'cabinet sticking', 'thermostat screen blank']) {
      for (const guide of findSelfHelp([text])) {
        const steps = guide.steps.join(' ').toLowerCase();
        expect(steps).not.toMatch(/\b(bleach|reset the breaker|circuit breaker|gas valve|pilot light|unscrew the outlet)\b/);
        expect(guide.stopIf.length).toBeGreaterThan(0);
        expect(guide.getHelp.some(line => line.includes('911'))).toBe(true);
      }
    }
  });
});

// Answers each call with the next scripted step.
class ScriptedModel implements ModelClient {
  readonly name = 'scripted-test-model';
  private steps: AssistantBlock[][] = [];
  queue(...steps: AssistantBlock[][]) {
    this.steps.push(...steps);
  }
  async complete(_req: ModelRequest): Promise<ModelResponse> {
    const content = this.steps.shift();
    if (!content) throw new Error('out of steps');
    return { content, stopReason: 'tool_use' };
  }
}

let n = 0;
const use = (name: string, input: unknown): AssistantBlock => ({ type: 'tool_use', id: `tu_${++n}`, name, input });
const reply = (input: Record<string, unknown>) => use(REPLY_TOOL_NAME, input);

let model: ScriptedModel;
let db: DB;
let app: ReturnType<typeof createApp>;
beforeEach(() => {
  model = new ScriptedModel();
  db = freshDb();
  app = createApp(db, { model });
});
const say = (body: Record<string, unknown>, residentId = 'alex') =>
  request(app).post(`/api/residents/${residentId}/assistant/messages`).send(body);
const guideIds = (res: { body: { selfHelp: { id: string }[] } }) => res.body.selfHelp.map(g => g.id);

describe('coordinator self-help', () => {
  it('attaches the guide when a ticket is filed', async () => {
    model.queue(
      [use('create_ticket', { title: 'Bathroom sink draining slowly', category: 'Plumbing', location: 'Bathroom sink', description: 'Drains very slowly.' })],
      [reply({ message: 'Filed RES-104.', intent: 'ticket_created' })],
    );
    const res = await say({ text: 'My bathroom sink drains really slowly.' });
    expect(guideIds(res)).toEqual(['slow-drain']);
    expect(res.body.selfHelp[0].steps.length).toBeGreaterThan(0);
  });

  it('offers tips while asking a clarifying question', async () => {
    model.queue([reply({ message: 'Which faucet, kitchen or bathroom?', intent: 'clarify', missing: ['where'] })]);
    expect(guideIds(await say({ text: 'A faucet is dripping.' }))).toEqual(['dripping-faucet']);
  });

  it('shows no tips for a hazard, only the safety message', async () => {
    model.queue(
      [use('create_ticket', { title: 'Gas smell by the dishwasher', category: 'Maintenance', location: 'Kitchen', description: 'Gas smell near the dishwasher.' })],
      [reply({ message: 'Filed.', intent: 'ticket_created' })],
    );
    const res = await say({ text: 'I smell gas near the dishwasher.' });
    expect(res.body.safetyNotice).toBeTruthy();
    expect(res.body.selfHelp).toEqual([]);
  });

  it('preserves serious resident context even when the model saves a mild ticket summary', async () => {
    model.queue(
      [use('create_ticket', { title: 'Toilet clogged', category: 'Plumbing', location: 'Bathroom', description: 'Toilet is clogged.' })],
      [reply({ message: 'Filed.', intent: 'ticket_created' })],
    );
    const res = await say({ text: 'My toilet is clogged and overflowing.' });
    expect(res.status).toBe(200);
    expect(res.body.selfHelp).toEqual([]);
    expect(res.body.selfHelpSuppressed).toBe(true);
  });

  it('signals that earlier tips must be removed when a follow-up becomes serious', async () => {
    model.queue([reply({ message: 'Which bathroom?', intent: 'clarify', missing: ['where'] })]);
    const first = await say({ text: 'The toilet keeps running.' });
    expect(guideIds(first)).toEqual(['toilet']);
    model.queue([reply({ message: 'Maintenance needs to handle that.', intent: 'clarify', missing: ['where'] })]);
    const second = await say({ text: 'Now it is overflowing.', conversationId: first.body.conversationId });
    expect(second.body.selfHelp).toEqual([]);
    expect(second.body.selfHelpSuppressed).toBe(true);
  });

  it('shows no tips when the resident says it is fixed, or in off-topic chat', async () => {
    model.queue([reply({ message: 'Use "Yes, resolved" on RES-101.', intent: 'info' })]);
    expect((await say({ text: 'My faucet is fixed now, close it' }, 'mina')).body.selfHelp).toEqual([]);
    model.queue([reply({ message: 'I can only help with maintenance.', intent: 'out_of_scope' })]);
    expect((await say({ text: 'What faucet brand should I buy for my cabin?' })).body.selfHelp).toEqual([]);
  });

  it('shows no tips in baseline mode', async () => {
    model.queue(
      [use('create_ticket', { title: 'Toilet running', category: 'Plumbing', location: 'Bathroom', description: 'Toilet keeps running.' })],
      [reply({ message: 'Ticket created.', intent: 'ticket_created' })],
    );
    expect((await say({ mode: 'baseline', text: 'toilet keeps running' })).body.selfHelp).toEqual([]);
  });
});

describe('tip feedback, turning tips off, and "This fixed it"', () => {
  const fileSinkTicket = () => {
    model.queue(
      [use('create_ticket', { title: 'Bathroom sink draining slowly', category: 'Plumbing', location: 'Bathroom sink', description: 'Drains very slowly.' })],
      [reply({ message: 'Filed RES-104.', intent: 'ticket_created' })],
    );
    return say({ text: 'My bathroom sink drains really slowly.' });
  };
  const feedback = (input: Record<string, unknown>, residentId = 'alex') =>
    request(app).post(`/api/residents/${residentId}/assistant/self-help/feedback`).send(input);
  const ticket = (id: string, residentId = 'alex') => request(app).get(`/api/residents/${residentId}/tickets/${id}`);

  it('links each tip to the request filed for it in the chat', async () => {
    const res = await fileSinkTicket();
    expect(res.body.selfHelp).toEqual([expect.objectContaining({ id: 'slow-drain', ticketId: 'RES-104' })]);
  });

  it('keeps two faucet requests and their feedback targets separate in one chat', async () => {
    const file = async (location: string, conversationId?: string) => {
      model.queue(
        [use('create_ticket', { title: `${location} faucet dripping`, category: 'Plumbing', location, description: `${location} faucet dripping continuously.` })],
        [reply({ message: 'Filed.', intent: 'ticket_created' })],
      );
      const res = await say({ text: `${location} faucet dripping continuously.`, conversationId });
      expect(res.status).toBe(200);
      return res.body;
    };
    const first = await file('Kitchen');
    const second = await file('Bathroom', first.conversationId);
    expect(first.selfHelp[0].ticketId).toBe('RES-104');
    expect(second.selfHelp[0].ticketId).toBe('RES-105');
    const guides = mergeSelfHelp(first.selfHelp, second.selfHelp);
    expect(guides.map(selfHelpKey)).toEqual(['dripping-faucet:RES-104', 'dripping-faucet:RES-105']);
    const closed = await feedback({ guideId: guides[1].id, rating: 'fixed_it', ticketId: guides[1].ticketId! });
    expect(closed.body.ticket).toMatchObject({ id: 'RES-105', status: 'cancelled' });
    expect((await ticket('RES-104')).body.status).toBe('submitted');
  });

  it('links tips to a resident-confirmed existing request and closes that request', async () => {
    model.queue(
      [reply({ message: 'Same dishwasher issue as RES-102?', intent: 'propose_duplicate', proposedDuplicateTicketId: 'RES-102' })],
    );
    const proposed = await say({ text: 'My kitchen dishwasher is not draining.' }, 'mina');
    expect(proposed.status).toBe(200);
    model.queue(
      [use('link_confirmed_duplicate', { ticketId: 'RES-102', reportText: 'Still not draining.' })],
      [reply({ message: 'Linked.', intent: 'duplicate_linked' })],
    );
    const linked = await say({ conversationId: proposed.body.conversationId,
      decision: { type: 'confirm_duplicate', ticketId: 'RES-102' } }, 'mina');
    expect(linked.status).toBe(200);
    const guides = mergeSelfHelp(proposed.body.selfHelp, linked.body.selfHelp);
    expect(guides).toEqual([expect.objectContaining({ id: 'dishwasher-not-draining', ticketId: 'RES-102' })]);
    const closed = await feedback({ guideId: guides[0].id, rating: 'fixed_it', ticketId: guides[0].ticketId! }, 'mina');
    expect(closed.body.ticket).toMatchObject({ id: 'RES-102', status: 'cancelled' });
  });

  it('records helpful and not-helpful ratings and reports them for evaluation', async () => {
    expect((await feedback({ guideId: 'slow-drain', rating: 'helpful' })).body).toEqual({ recorded: true, ticket: null });
    await feedback({ guideId: 'slow-drain', rating: 'not_helpful' });
    await feedback({ guideId: 'toilet', rating: 'helpful' }, 'mina');
    await fileSinkTicket();
    await feedback({ guideId: 'slow-drain', rating: 'fixed_it', ticketId: 'RES-104' });
    await feedback({ guideId: 'slow-drain', rating: 'fixed_it' });
    const summary = (await request(app).get('/api/assistant/self-help/summary')).body;
    const row = (id: string) => summary.guides.find((g: { guideId: string }) => g.guideId === id);
    expect(row('slow-drain')).toEqual({ guideId: 'slow-drain', title: 'Slow or clogged drain', helpful: 1, notHelpful: 1, fixedIt: 2, requestsClosed: 1 });
    expect(row('toilet')).toMatchObject({ helpful: 1, notHelpful: 0, fixedIt: 0, requestsClosed: 0 });
    expect(row('heat-or-ac')).toMatchObject({ helpful: 0, notHelpful: 0, fixedIt: 0 });
    expect(summary.guides).toHaveLength(7);
    expect(summary.residentsWithTipsOff).toBe(0);
    expect(summary.checkIns).toEqual({ scheduled: 1, sent: 0 });
  });

  it('rejects unknown tips, and a request with anything but "fixed_it"', async () => {
    expect((await feedback({ guideId: 'made-up', rating: 'helpful' })).status).toBe(400);
    expect((await feedback({ guideId: 'slow-drain', rating: 'helpful', ticketId: 'RES-104' })).status).toBe(400);
    expect((await feedback({ guideId: 'slow-drain', rating: 'great' })).status).toBe(400);
  });

  it('"This fixed it" closes the filed request as fixed by the resident, keeping its history', async () => {
    await fileSinkTicket();
    const res = await feedback({ guideId: 'slow-drain', rating: 'fixed_it', ticketId: 'RES-104' });
    expect(res.status).toBe(200);
    expect(res.body.ticket).toMatchObject({ id: 'RES-104', status: 'cancelled' });
    const saved = await ticket('RES-104');
    expect(saved.body.status).toBe('cancelled');
    expect(saved.body.events[0].type).toBe('created');
    expect(saved.body.events.at(-1).text).toBe('Resident cancelled the maintenance request: Fixed it with the while-you-wait tips.');
    const cancelled = listEvents(db, 'RES-104').find(e => e.type === 'cancelled');
    expect(cancelled).toMatchObject({ actorType: 'resident', actorId: 'alex', data: { reason: FIXED_BY_RESIDENT_REASON } });
  });

  it('"This fixed it" without a request just records it', async () => {
    expect((await feedback({ guideId: 'dripping-faucet', rating: 'fixed_it' })).body).toEqual({ recorded: true, ticket: null });
  });

  it('cannot close another resident’s request', async () => {
    const res = await feedback({ guideId: 'dripping-faucet', rating: 'fixed_it', ticketId: 'RES-101' }, 'alex');
    expect(res.status).toBe(404);
    expect((await ticket('RES-101', 'mina')).body.status).toBe('awaiting resident confirmation');
  });

  it('points to "Yes, resolved" when maintenance already worked on it, and refuses closed requests', async () => {
    const worked = await feedback({ guideId: 'dripping-faucet', rating: 'fixed_it', ticketId: 'RES-101' }, 'mina');
    expect(worked.status).toBe(409);
    expect(worked.body.error.message).toMatch(/Yes, resolved/);
    expect((await ticket('RES-101', 'mina')).body.status).toBe('awaiting resident confirmation');

    await fileSinkTicket();
    await feedback({ guideId: 'slow-drain', rating: 'fixed_it', ticketId: 'RES-104' });
    expect((await feedback({ guideId: 'slow-drain', rating: 'fixed_it', ticketId: 'RES-104' })).status).toBe(409);
  });

  it('stops tips for a resident who turns them off, until they turn them back on', async () => {
    const pref = (enabled: boolean) => request(app).post('/api/residents/alex/assistant/self-help/preference').send({ enabled });
    expect((await request(app).get('/api/residents/alex/assistant/self-help')).body).toEqual({ enabled: true });
    expect((await pref(false)).body).toEqual({ enabled: false });
    expect((await request(app).get('/api/residents/alex/assistant/self-help')).body).toEqual({ enabled: false });
    expect((await fileSinkTicket()).body.selfHelp).toEqual([]);
    expect((await request(app).get('/api/assistant/self-help/summary')).body.residentsWithTipsOff).toBe(1);

    await pref(true);
    model.queue([reply({ message: 'Which faucet?', intent: 'clarify', missing: ['where'] })]);
    expect(guideIds(await say({ text: 'A faucet is dripping.' }))).toEqual(['dripping-faucet']);
  });

  it('only affects the resident who turned tips off, and a demo reset turns them back on', async () => {
    await request(app).post('/api/residents/alex/assistant/self-help/preference').send({ enabled: false });
    expect((await request(app).get('/api/residents/mina/assistant/self-help')).body).toEqual({ enabled: true });
    await request(app).post('/api/demo/reset');
    expect((await request(app).get('/api/residents/alex/assistant/self-help')).body).toEqual({ enabled: true });
  });

  it('404s for an unknown resident', async () => {
    expect((await request(app).get('/api/residents/nobody/assistant/self-help')).status).toBe(404);
    expect((await feedback({ guideId: 'toilet', rating: 'helpful' }, 'nobody')).status).toBe(404);
  });
});

describe('"did the tips help?" check-in', () => {
  const fileSinkTicket = (text = 'My bathroom sink drains really slowly.', conversationId?: string) => {
    model.queue(
      [use('create_ticket', { title: 'Bathroom sink draining slowly', category: 'Plumbing', location: 'Bathroom sink', description: 'Drains very slowly.' })],
      [reply({ message: 'Filed RES-104.', intent: 'ticket_created' })],
    );
    return say({ text, conversationId });
  };
  const checkIns = (id = 'RES-104') =>
    db.prepare('SELECT * FROM follow_ups WHERE ticket_id = ? AND created_by_id = ?').all(id, CHECK_IN_SOURCE.id) as { due_at: string }[];
  const advance = (hours: number) => request(app).post('/api/clock/advance').send({ hours });
  const sentEvents = () => listEvents(db, 'RES-104').filter(e => e.type === 'follow_up_sent');

  it('schedules one check-in a day after tips are shown for a filed request', async () => {
    const now = getNow(db);
    const res = await fileSinkTicket();
    const expected = new Date(Date.parse(now) + CHECK_IN_HOURS * 3_600_000).toISOString();
    expect(res.body.selfHelp[0]).toMatchObject({ ticketId: 'RES-104', checkInAt: expected });
    expect(checkIns()).toHaveLength(1);
    expect(listEvents(db, 'RES-104').find(e => e.type === 'follow_up_scheduled'))
      .toMatchObject({ actorType: 'system', actorId: CHECK_IN_SOURCE.id });
  });

  it('never schedules a second check-in for the same request', async () => {
    const first = await fileSinkTicket();
    model.queue([reply({ message: 'Anything else about the sink?', intent: 'clarify', missing: [] })]);
    const again = await say({ conversationId: first.body.conversationId, text: 'the bathroom sink is still draining slowly' });
    // A clarification does not guess which earlier request the resident means.
    expect(again.body.selfHelp[0].ticketId).toBeNull();
    expect(mergeSelfHelp(first.body.selfHelp, again.body.selfHelp)[0].checkInAt).toBe(first.body.selfHelp[0].checkInAt);
    expect(checkIns()).toHaveLength(1);
  });

  it('sends the check-in when it is due, once', async () => {
    await fileSinkTicket();
    await advance(CHECK_IN_HOURS + 1);
    expect(sentEvents()).toHaveLength(1);
    expect(sentEvents()[0].text).toContain('did the while-you-wait tips fix the issue');
    await advance(CHECK_IN_HOURS + 1);
    expect(sentEvents()).toHaveLength(1);
  });

  it('is dropped if "This fixed it" closes the request first', async () => {
    await fileSinkTicket();
    await request(app).post('/api/residents/alex/assistant/self-help/feedback').send({ guideId: 'slow-drain', rating: 'fixed_it', ticketId: 'RES-104' });
    await advance(CHECK_IN_HOURS + 1);
    expect(sentEvents()).toHaveLength(0);
  });

  it('is dropped once maintenance picks the request up', async () => {
    await fileSinkTicket();
    staffAction(db, 'mgr-jordan', 'RES-104', { type: 'assign', assigneeId: 'tech-sam' });
    await advance(CHECK_IN_HOURS + 1);
    expect(sentEvents().filter(e => e.text.includes('while-you-wait'))).toHaveLength(0);
  });

  it('is not scheduled before a request is filed, or when tips are off', async () => {
    model.queue([reply({ message: 'Which faucet?', intent: 'clarify', missing: ['where'] })]);
    const asking = await say({ text: 'A faucet is dripping.' });
    expect(asking.body.selfHelp[0]).toMatchObject({ ticketId: null, checkInAt: null });

    await request(app).post('/api/residents/alex/assistant/self-help/preference').send({ enabled: false });
    await fileSinkTicket();
    expect(checkIns()).toHaveLength(0);
  });
});

// Tips belong to the issue being discussed: they replace each other as the chat moves from one issue to the next.
describe('tips follow the issue being discussed', () => {
  const chat = async (id: string, residentId = 'alex') => (await request(app).get(`/api/residents/${residentId}/chats/${id}`)).body;
  const keys = (guides: { id: string; ticketId: string | null }[]) => guides.map(g => `${g.id}:${g.ticketId ?? 'unlinked'}`);
  async function fileDishwasher() {
    model.queue(
      [use('create_ticket', { title: 'Dishwasher not draining', category: 'Appliance', location: 'Kitchen', description: 'The kitchen dishwasher is not draining.' })],
      [reply({ message: 'Filed it.', intent: 'ticket_created' })],
    );
    const res = await say({ text: 'The kitchen dishwasher is not draining.' });
    expect(keys(res.body.selfHelp)).toEqual(['dishwasher-not-draining:RES-104']);
    return res.body.conversationId as string;
  }

  it('drops the dishwasher tips once the chat moves on to an issue without tips, and keeps them gone', async () => {
    const conversationId = await fileDishwasher();
    model.queue([reply({ message: 'Which room is the closet in?', intent: 'clarify', missing: ['where'] })]);
    const asking = await say({ conversationId, text: 'Also my closet door came off its track.' });
    expect(asking.body.selfHelp).toEqual([]);
    model.queue(
      [use('create_ticket', { title: 'Closet door off its track', category: 'Carpentry', location: 'Bedroom', description: 'Closet door came off its track.' })],
      [reply({ message: 'Filed the closet door.', intent: 'ticket_created' })],
    );
    const filed = await say({ conversationId, text: 'bedroom' });
    expect(filed.body.tickets.map((t: { title: string }) => t.title)).toEqual(['Closet door off its track']);
    expect(filed.body.selfHelp).toEqual([]);
    expect((await chat(conversationId)).selfHelp).toEqual([]);
  });

  it('drops them when the assistant asks what a new, unclear message is about', async () => {
    const conversationId = await fileDishwasher();
    model.queue([reply({ message: "Sorry, I couldn't make that out. What's the problem?", intent: 'clarify', missing: ['what'] })]);
    const res = await say({ conversationId, text: 'fmnfdehjdenb' });
    expect(res.body.error).toBeUndefined();
    expect(res.body.selfHelp).toEqual([]);
  });

  it('drops them when a request for another issue is filed in a single turn', async () => {
    const conversationId = await fileDishwasher();
    model.queue(
      [use('create_ticket', { title: 'Closet door off its track', category: 'Carpentry', location: 'Bedroom', description: 'Closet door came off its track.' })],
      [reply({ message: 'Filed.', intent: 'ticket_created' })],
    );
    const filed = await say({ conversationId, text: 'My bedroom closet door came off its track.' });
    expect(filed.body.tickets.map((t: { title: string }) => t.title)).toEqual(['Closet door off its track']);
    expect(filed.body.selfHelp).toEqual([]);
  });

  it('replaces them with the new issue’s tips', async () => {
    const conversationId = await fileDishwasher();
    model.queue([reply({ message: 'Which bathroom?', intent: 'clarify', missing: ['where'] })]);
    const res = await say({ conversationId, text: 'The toilet keeps running too.' });
    expect(keys(res.body.selfHelp)).toEqual(['toilet:unlinked']);
    expect(keys((await chat(conversationId)).selfHelp)).toEqual(['toilet:unlinked']);
  });

  it('keeps them while the resident is still on that issue', async () => {
    const conversationId = await fileDishwasher();
    model.queue([reply({ message: 'You are welcome!', intent: 'info' })]);
    expect(keys((await say({ conversationId, text: 'Thanks!' })).body.selfHelp)).toEqual(['dishwasher-not-draining:RES-104']);
  });

  it('shows one set of tips for a confirmed repeat, and keeps them tied to that request through follow-up answers', async () => {
    model.queue([reply({ message: 'Is this the same issue?', intent: 'propose_duplicate', proposedDuplicateTicketId: 'RES-102' })]);
    const proposed = await say({ text: 'My kitchen dishwasher is not draining.' }, 'mina');
    const conversationId = proposed.body.conversationId;
    model.queue(
      [use('link_confirmed_duplicate', { ticketId: 'RES-102', reportText: 'My kitchen dishwasher is not draining.' })],
      [reply({ message: 'Added it. Has it gotten worse?', intent: 'duplicate_linked' })],
    );
    const linked = await say({ conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-102' } }, 'mina');
    expect(keys(linked.body.selfHelp)).toEqual(['dishwasher-not-draining:RES-102']);
    model.queue(
      [use('add_resident_update', { ticketId: 'RES-102', update: 'About the same, it still will not drain.', gettingWorse: false })],
      [reply({ message: 'Saved that for maintenance.', intent: 'update_saved' })],
    );
    const answered = await say({ conversationId, text: 'About the same, it still will not drain.' }, 'mina');
    expect(keys(answered.body.selfHelp)).toEqual(['dishwasher-not-draining:RES-102']);
  });

  it('drops them when a different issue is filed in the middle of a follow-up on the repeat', async () => {
    model.queue([reply({ message: 'Is this the same issue?', intent: 'propose_duplicate', proposedDuplicateTicketId: 'RES-102' })]);
    const proposed = await say({ text: 'My kitchen dishwasher is not draining.' }, 'mina');
    const conversationId = proposed.body.conversationId;
    model.queue(
      [use('link_confirmed_duplicate', { ticketId: 'RES-102', reportText: 'My kitchen dishwasher is not draining.' })],
      [reply({ message: 'Added it. Has it gotten worse?', intent: 'duplicate_linked' })],
    );
    await say({ conversationId, decision: { type: 'confirm_duplicate', ticketId: 'RES-102' } }, 'mina');
    model.queue(
      [use('create_ticket', { title: 'Closet door off its track', category: 'Carpentry', location: 'Bedroom', description: 'Closet door came off its track.' })],
      [reply({ message: 'Filed the closet door separately.', intent: 'ticket_created' })],
    );
    const filed = await say({ conversationId, text: 'Same as before. Separately, my bedroom closet door came off its track.' }, 'mina');
    expect(filed.body.tickets.map((t: { title: string }) => t.title)).toEqual(['Closet door off its track']);
    expect(filed.body.selfHelp).toEqual([]);
  });

  it('never reuses a request’s tips for a new issue of the same kind, so "This fixed it" cannot close the wrong request', async () => {
    model.queue(
      [use('create_ticket', { title: 'Kitchen faucet dripping', category: 'Plumbing', location: 'Kitchen', description: 'Kitchen faucet dripping.' })],
      [reply({ message: 'Filed.', intent: 'ticket_created' })],
    );
    const first = await say({ text: 'The kitchen faucet is dripping.' });
    expect(keys(first.body.selfHelp)).toEqual(['dripping-faucet:RES-104']);
    model.queue([reply({ message: 'Is it the bathroom sink or tub faucet?', intent: 'clarify', missing: ['where'] })]);
    const second = await say({ conversationId: first.body.conversationId, text: 'The bathroom faucet is dripping too.' });
    expect(keys(second.body.selfHelp)).toEqual(['dripping-faucet:unlinked']);
  });

  it('keeps the tips when a turn fails', async () => {
    const conversationId = await fileDishwasher();
    const failed = await say({ conversationId, text: 'It is still full of water.' });
    expect(failed.status).toBeGreaterThanOrEqual(500);
    expect(keys((await chat(conversationId)).selfHelp)).toEqual(['dishwasher-not-draining:RES-104']);
  });
});
