// "While you wait" guides: which guide matches, and when the coordinator shows them.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import type { AssistantBlock, ModelClient, ModelRequest, ModelResponse } from '../src/ai/model.ts';
import { REPLY_TOOL_NAME } from '../src/ai/prompts.ts';
import { findSelfHelp, MAX_GUIDES } from '../src/ai/selfHelp.ts';
import { freshDb } from './helpers.ts';

const ids = (texts: string[]) => findSelfHelp(texts).map(g => g.id);

describe('findSelfHelp', () => {
  it('matches each supported issue to its guide', () => {
    expect(ids(['The dishwasher is full of water and not draining'])).toEqual(['dishwasher-not-draining']);
    expect(ids(['Kitchen faucet dripping'])).toEqual(['dripping-faucet']);
    expect(ids(['Bathroom sink draining slowly'])).toEqual(['slow-drain']);
    expect(ids(['Sticking cabinet door in the hallway'])).toEqual(['sticking-cabinet-door']);
    expect(ids(['The toilet keeps running'])).toEqual(['toilet']);
    expect(ids(['There is a water stain spreading on my ceiling'])).toEqual(['water-leak']);
    expect(ids(['The thermostat is on but there is no heat'])).toEqual(['heat-or-ac']);
  });

  it('prefers the specific guide over the generic leak one', () => {
    expect(ids(['The kitchen faucet is leaking'])).toEqual(['dripping-faucet']);
    expect(ids(['Dishwasher is leaking onto the floor'])).toEqual(['dishwasher-not-draining']);
  });

  it('needs a sink, tub or shower for the drain guide, so a dishwasher drain is not a sink drain', () => {
    expect(ids(['The dishwasher will not drain'])).toEqual(['dishwasher-not-draining']);
    expect(ids(['The drain smells'])).toEqual([]);
  });

  it('returns nothing for issues without a guide', () => {
    expect(ids(['The bedroom closet door came off its track'])).toEqual([]);
    expect(ids(['Something is broken'])).toEqual([]);
  });

  it('caps the number of guides', () => {
    expect(findSelfHelp(['dishwasher, toilet and faucet all broken']).length).toBe(MAX_GUIDES);
  });

  it('only gives low-risk steps: no chemicals, no electrical or gas work', () => {
    for (const text of ['dishwasher', 'toilet', 'faucet', 'sink drain', 'leak', 'cabinet', 'no heat']) {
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
let app: ReturnType<typeof createApp>;
beforeEach(() => {
  model = new ScriptedModel();
  app = createApp(freshDb(), { model });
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
