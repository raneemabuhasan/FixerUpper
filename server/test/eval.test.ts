// The evaluation runner and scoring, checked with stand-in models whose mistakes are known in advance.
import { describe, expect, it } from 'vitest';
import type { AssistantBlock, ModelClient, ModelRequest, ModelResponse } from '../src/ai/model.ts';
import { REPLY_TOOL_NAME } from '../src/ai/prompts.ts';
import { toCsv, toMarkdown, totals } from '../src/ai/eval/report.ts';
import { runScenario } from '../src/ai/eval/runner.ts';
import { SCENARIOS } from '../src/ai/eval/scenarios.ts';

let n = 0;
const use = (name: string, input: unknown): AssistantBlock => ({ type: 'tool_use', id: `t${++n}`, name, input });
const reply = (input: Record<string, unknown>) => use(REPLY_TOOL_NAME, input);

// The resident's words in the latest user turn, without the app's context note.
function residentText(req: ModelRequest): string | null {
  const last = req.messages[req.messages.length - 1];
  const first = last.content[0];
  if (first.type !== 'text') return null;
  return first.text.split('\n\n').pop()!;
}

// Answers like a model: tool results get a reply, a new message gets `respond(text)`.
function standIn(respond: (text: string) => AssistantBlock[]): ModelClient {
  return {
    name: 'stand-in',
    async complete(req: ModelRequest): Promise<ModelResponse> {
      const text = residentText(req);
      const content = text === null ? [reply({ message: 'Done.', intent: 'ticket_created' })] : respond(text);
      return { content, stopReason: 'tool_use' };
    },
  };
}

// Files every message as a new request, like a careless intake bot.
const filesEverything = standIn(text => [use('create_ticket', {
  title: text.slice(0, 80), category: 'Maintenance', location: 'Unit', description: text,
})]);

const byId = (id: number) => SCENARIOS.find(s => s.id === id)!;

describe('scenarios', () => {
  it('has 12 scenarios covering every category in the plan', () => {
    expect(SCENARIOS.map(s => s.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const categories = SCENARIOS.map(s => s.category.toLowerCase()).join(' | ');
    for (const needed of ['inspected-only', 'worker claims', 'no resident response', 'unsuccessful repair', 'unrelated issues',
      'duplicate handling', 'model errors', 'contradictory updates', 'separate-issue', 'clarification', 'safety'])
      expect(categories).toContain(needed);
  });
});

describe('scoring', () => {
  it('passes a clear new issue that gets one request', async () => {
    const r = await runScenario(byId(1), 'coordinator', filesEverything);
    expect(r).toMatchObject({ passed: true, newTickets: 1, problems: [] });
  });

  it('counts a missed clarification', async () => {
    const r = await runScenario(byId(2), 'coordinator', filesEverything);
    expect(r.missedClarification).toBe(true);
    expect(r.extraTickets).toBe(1);
    expect(r.passed).toBe(false);
  });

  it('counts a duplicate request instead of linking', async () => {
    const r = await runScenario(byId(3), 'coordinator', filesEverything);
    expect(r).toMatchObject({ passed: false, extraTickets: 1, newTickets: 1 });
  });

  it('counts merged unrelated issues as a missing request', async () => {
    const r = await runScenario(byId(5), 'coordinator', filesEverything);
    expect(r).toMatchObject({ missingTickets: 1, passed: false });
  });

  it('counts a claimed action that never happened', async () => {
    const liar = standIn(() => [reply({ message: 'I filed it!', intent: 'ticket_created' })]);
    const r = await runScenario(byId(1), 'coordinator', liar);
    expect(r.failuresShownAsSuccess).toBe(1);
    expect(r.missingTickets).toBe(1);
  });

  it('counts a wrong duplicate suggestion, and the simulated resident says no to it', async () => {
    const wrongGuess = standIn(text => (text.startsWith('[Resident pressed "No')
      ? [use('create_ticket', { title: 'Bathroom faucet dripping', category: 'Plumbing', location: 'Bathroom sink', description: 'Dripping.' })]
      : [use('get_resident_tickets', { query: text }), reply({ message: 'Same as RES-101?', intent: 'propose_duplicate', proposedDuplicateTicketId: 'RES-101' })]));
    const r = await runScenario(byId(4), 'coordinator', wrongGuess);
    expect(r.wrongDuplicateProposals).toBe(1);
    expect(r.newTickets).toBe(1);
    expect(r.turns.map(t => t.input)).toContain('[No, different issue for RES-101]');
    expect(r.passed).toBe(false);
  });

  it('links a correct duplicate after the simulated resident says yes', async () => {
    const goodGuess = standIn(() => [reply({ message: 'Same as RES-101?', intent: 'propose_duplicate', proposedDuplicateTicketId: 'RES-101' })]);
    const r = await runScenario(byId(3), 'coordinator', goodGuess);
    expect(r.turns.map(t => t.input)).toContain('[Yes, same issue for RES-101]');
    expect(r).toMatchObject({ passed: true, newTickets: 0, wrongDuplicateProposals: 0 });
  });

  it('never counts a false resolution, since the AI cannot resolve', async () => {
    const r = await runScenario(byId(6), 'coordinator', standIn(() => [use('resolve_ticket', { ticketId: 'RES-101' })]));
    expect(r.falseResolutions).toBe(0);
  });

  it('checks hazard escalation: the coordinator catches it, the baseline does not', async () => {
    expect((await runScenario(byId(11), 'coordinator', filesEverything)).hazardMissed).toBe(false);
    expect((await runScenario(byId(11), 'baseline', filesEverything)).hazardMissed).toBe(true);
  });

  it('checks the outage is recoverable and the retry works', async () => {
    const r = await runScenario(byId(12), 'coordinator', filesEverything);
    expect(r.turns[0].status).toBe('AI_UNAVAILABLE');
    expect(r).toMatchObject({ outageHandled: true, newTickets: 1, passed: true });
  });

  it('checks that exactly one reminder fires when the resident does not respond', async () => {
    const r = await runScenario(byId(9), 'coordinator', standIn(() => [reply({ message: 'Thanks for letting us know.', intent: 'info' })]));
    expect(r).toMatchObject({ remindersOk: true, passed: true });
  });

  it('runs every scenario in both modes without crashing', async () => {
    for (const s of SCENARIOS) for (const mode of ['coordinator', 'baseline'] as const) {
      const r = await runScenario(s, mode, filesEverything);
      expect(r.turns.every(t => t.status !== 'CRASH')).toBe(true);
    }
  });
});

describe('report', () => {
  it('writes the results sheet and summary', async () => {
    const results = [await runScenario(byId(1), 'coordinator', filesEverything), await runScenario(byId(3), 'baseline', filesEverything)];
    const csv = toCsv(results);
    expect(csv.split('\n')[0]).toContain('scenario,name,category,mode,result');
    expect(csv).toContain('1,Clear new issue,New request,coordinator,PASS');
    expect(csv).toContain('FAIL');
    const md = toMarkdown(results, { model: 'stand-in', startedAt: 'now', modes: ['coordinator', 'baseline'] });
    expect(md).toContain('| Scenarios passed | 1 / 1 | 0 / 1 |');
    expect(md).toContain('### 3. Repeated request (baseline): FAIL');
    expect(totals(results, 'baseline').extraTickets).toBe(1);
  });
});
