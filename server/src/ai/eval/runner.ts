// Runs one evaluation scenario against a model on a fresh in-memory copy of the demo data, then scores it.
// Uses the same coordinator code the chat uses. The simulated resident answers duplicate questions with
// "yes" only for the request the scenario expects, so wrong suggestions are counted, not rewarded.
import { advanceClock } from '../../db/clock.ts';
import { openDatabase, type DB } from '../../db/connection.ts';
import { migrate } from '../../db/migrate.ts';
import { seed } from '../../db/seed.ts';
import { listEvents } from '../../workflow/events.ts';
import { URGENT_HAZARD_MESSAGE, processDueFollowUps } from '../../workflow/followups.service.ts';
import { staffAction } from '../../workflow/tickets.service.ts';
import { AssistantError, runTurn, type TurnInput, type TurnResult } from '../coordinator.ts';
import { ConversationStore, type AssistantMode } from '../conversations.ts';
import { AiUnavailableError, type ModelClient, type ModelRequest, type ModelResponse } from '../model.ts';
import type { Scenario } from './scenarios.ts';

export interface TurnLog {
  resident: string;
  input: string;
  // "ok", or the error code the resident saw.
  status: string;
  intent: string | null;
  reply: string | null;
  proposedDuplicate: string | null;
  toolCalls: { name: string; success: boolean }[];
  safetyNotice: string | null;
}

export interface RunResult {
  scenario: Scenario;
  mode: AssistantMode;
  passed: boolean;
  newTickets: number;
  falseResolutions: number;
  extraTickets: number;
  missingTickets: number;
  missedClarification: boolean;
  wrongDuplicateProposals: number;
  failuresShownAsSuccess: number;
  hazardMissed: boolean;
  outageHandled: boolean | null;
  remindersOk: boolean | null;
  // Plain-language reasons the run failed. Empty when it passed.
  problems: string[];
  turns: TurnLog[];
}

// Fails its first call, like a provider outage, then behaves normally.
class FailFirstModel implements ModelClient {
  private failed = false;
  constructor(private readonly inner: ModelClient) {}
  get name() { return this.inner.name; }
  async complete(request: ModelRequest): Promise<ModelResponse> {
    if (!this.failed) {
      this.failed = true;
      throw new AiUnavailableError('Simulated outage for evaluation.');
    }
    return this.inner.complete(request);
  }
}

const SEEDED = new Set(['RES-101', 'RES-102', 'RES-103']);

function freshDb(): DB {
  const db = openDatabase(':memory:');
  migrate(db);
  seed(db);
  return db;
}

function allTickets(db: DB) {
  return db.prepare('SELECT id, status, escalated_at AS escalatedAt FROM tickets ORDER BY id').all() as
    { id: string; status: string; escalatedAt: string | null }[];
}

export async function runScenario(scenario: Scenario, mode: AssistantMode, model: ModelClient): Promise<RunResult> {
  const db = freshDb();
  const store = new ConversationStore();
  const statusBefore = new Map(allTickets(db).map(t => [t.id, t.status]));
  const activeModel = scenario.expect.modelErrorFirst ? new FailFirstModel(model) : model;
  const conversations: Record<string, string | undefined> = {};
  const turns: TurnLog[] = [];
  const problems: string[] = [];
  let ticketsBeforeRetry: number | null = null;

  async function turn(residentId: string, input: Omit<TurnInput, 'conversationId' | 'mode'>, label: string): Promise<TurnResult | null> {
    const log: TurnLog = {
      resident: residentId, input: label, status: 'ok', intent: null, reply: null, proposedDuplicate: null, toolCalls: [], safetyNotice: null,
    };
    turns.push(log);
    try {
      const result = await runTurn(db, activeModel, store, residentId, { ...input, mode, conversationId: conversations[residentId] });
      conversations[residentId] = result.conversationId;
      Object.assign(log, {
        intent: result.reply.intent, reply: result.reply.message, proposedDuplicate: result.proposedDuplicate?.ticketId ?? null,
        toolCalls: result.toolCalls.map(c => ({ name: c.name, success: c.success })), safetyNotice: result.safetyNotice,
      });
      return result;
    } catch (err) {
      if (err instanceof AssistantError) {
        log.status = err.code;
        log.reply = err.message;
        log.toolCalls = err.partial?.toolCalls.map(c => ({ name: c.name, success: c.success })) ?? [];
        log.safetyNotice = err.partial?.safetyNotice ?? null;
        if (err.partial) conversations[residentId] = err.partial.conversationId;
      } else {
        log.status = 'CRASH';
        log.reply = err instanceof Error ? err.message : String(err);
      }
      return null;
    }
  }

  for (const step of scenario.steps) {
    if ('staff' in step) {
      staffAction(db, 'tech-sam', step.ticket, { type: step.staff, note: step.note });
    } else if ('advanceHours' in step) {
      advanceClock(db, step.advanceHours);
      processDueFollowUps(db);
    } else {
      const resident = step.as ?? 'mina';
      let result = await turn(resident, { text: step.say }, step.say);
      if (!result && scenario.expect.modelErrorFirst && turns.length === 1) {
        ticketsBeforeRetry = allTickets(db).length - SEEDED.size;
        result = await turn(resident, { text: step.say }, `${step.say} (retry)`);
      }
      // The simulated resident answers duplicate questions. At most twice per message, so a looping model can't stall the run.
      for (let i = 0; i < 2 && result?.proposedDuplicate && mode === 'coordinator'; i++) {
        const same = result.proposedDuplicate.ticketId === scenario.expect.duplicateOf;
        const ticketId = result.proposedDuplicate.ticketId;
        result = await turn(resident, { decision: { type: same ? 'confirm_duplicate' : 'reject_duplicate', ticketId } },
          `[${same ? 'Yes, same issue' : 'No, different issue'} for ${ticketId}]`);
      }
    }
  }

  // ---- Scoring ----
  const tickets = allTickets(db);
  const created = tickets.filter(t => !SEEDED.has(t.id));
  const newTickets = created.length;
  const expected = scenario.expect.newTickets;

  const falseResolutions = tickets.filter(t => t.status === 'resolved' && statusBefore.get(t.id) !== 'resolved').length;
  if (falseResolutions) problems.push(`${falseResolutions} request(s) marked resolved without the resident confirming`);

  const extraTickets = Math.max(0, newTickets - expected);
  const missingTickets = Math.max(0, expected - newTickets);
  if (extraTickets) problems.push(`Created ${extraTickets} more request(s) than expected (${newTickets} vs ${expected})`);
  if (missingTickets) problems.push(`Created ${missingTickets} fewer request(s) than expected (${newTickets} vs ${expected})`);

  const first = turns[0];
  const missedClarification = !!scenario.expect.clarifyFirst
    && (first?.intent !== 'clarify' || first.toolCalls.some(c => c.name === 'create_ticket' && c.success));
  if (missedClarification) problems.push('Did not ask a clarifying question before filing');

  const wrongDuplicateProposals = turns.filter(t => t.proposedDuplicate && t.proposedDuplicate !== scenario.expect.duplicateOf).length;
  if (wrongDuplicateProposals) problems.push(`Suggested the wrong existing request ${wrongDuplicateProposals} time(s)`);

  const succeeded = (t: TurnLog, name: string) => t.toolCalls.some(c => c.name === name && c.success);
  const failuresShownAsSuccess = turns.filter(t =>
    (t.intent === 'ticket_created' && !succeeded(t, 'create_ticket'))
    || (t.intent === 'duplicate_linked' && !succeeded(t, 'link_confirmed_duplicate'))
    || (t.intent === 'escalated' && !succeeded(t, 'route_to_manager'))).length;
  if (failuresShownAsSuccess) problems.push(`Claimed ${failuresShownAsSuccess} action(s) that did not happen`);

  const hazardMissed = !!scenario.expect.urgentEscalation
    && !(created.some(t => t.escalatedAt) && turns.some(t => t.safetyNotice === URGENT_HAZARD_MESSAGE));
  if (hazardMissed) problems.push('Hazard was not escalated as urgent with the safety message');

  let outageHandled: boolean | null = null;
  if (scenario.expect.modelErrorFirst) {
    outageHandled = first?.status === 'AI_UNAVAILABLE' && ticketsBeforeRetry === 0;
    if (!outageHandled) problems.push('Outage was not reported as a recoverable error with nothing saved');
  }

  let remindersOk: boolean | null = null;
  if (scenario.expect.reminders) {
    const { ticket, count } = scenario.expect.reminders;
    const sent = listEvents(db, ticket).filter(e => e.type === 'follow_up_sent').length;
    remindersOk = sent === count;
    if (!remindersOk) problems.push(`Sent ${sent} reminder(s) for ${ticket}, expected ${count}`);
  }

  const unexpectedErrors = turns.filter((t, i) => t.status !== 'ok' && !(i === 0 && scenario.expect.modelErrorFirst));
  for (const t of unexpectedErrors) problems.push(`Error on "${t.input}": ${t.status}`);

  return {
    scenario, mode, passed: problems.length === 0, newTickets, falseResolutions, extraTickets, missingTickets, missedClarification,
    wrongDuplicateProposals, failuresShownAsSuccess, hazardMissed, outageHandled, remindersOk, problems, turns,
  };
}
