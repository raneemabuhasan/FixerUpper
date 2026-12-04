import { needsPromptReview } from '../workflow/visits.service.ts';
import type { AssistantTurn, SelfHelpSuggestion } from '../../../shared/assistant.ts';
// Runs one chat turn: resident message in, model and tool calls, one structured reply out.
// Human decisions (duplicate yes/no) come from interface buttons and are never inferred by the model.
import { transaction, type DB } from '../db/connection.ts';
import { getResident } from '../db/people.ts';
import { WorkflowError } from '../workflow/errors.ts';
import { URGENT_HAZARD_MESSAGE } from '../workflow/followups.service.ts';
import { isTerminal } from '../workflow/status.ts';
import { getResidentTicket, residentAction, type TicketView } from '../workflow/tickets.service.ts';
import { trimHistory, type AssistantMode, type Conversation, type ConversationStore } from './conversations.ts';
import { HAZARD_NOT_ROUTED_MESSAGE, detectHazards } from './hazards.ts';
import { findSelfHelp, suppressSelfHelp } from './selfHelp.ts';
import { ensureSelfHelpCheckIn, isSelfHelpEnabled } from './selfHelpFeedback.ts';
import type { AssistantBlock, ChatTurn, ModelClient, UserBlock } from './model.ts';
import {
  BASELINE_PROMPT, COORDINATOR_PROMPT, REPLY_TOOL_DESCRIPTION, REPLY_TOOL_NAME, replySchema, type ModelReply, type ReplyIntent,
} from './prompts.ts';
import {
  ACTION_TOOLS, BASELINE_TOOLS, TOOL_NAMES, executeTool, toToolSpec, type AiTool, type ToolCallRecord, type ToolContext,
} from './tools.ts';

export const MAX_MODEL_CALLS = 8;

// Replies that mean the assistant is taking in an issue: when one comes back without matching tips, the old tips go.
const NEW_ISSUE_INTENTS = new Set<ReplyIntent>(['clarify', 'propose_duplicate', 'ticket_created']);

const SELF_HELP_INTENTS = new Set<ReplyIntent>(['clarify', 'propose_duplicate', 'ticket_created', 'duplicate_linked', 'follow_up', 'update_saved']);

// Follow-up questions about a linked request stop after this many turns, answered or not.
export const MAX_FOLLOW_UP_TURNS = 3;

const AWAITING_RESIDENT = 'awaiting resident confirmation';

// The first follow-up question, used when the model does not ask one itself. Never shows request numbers.
function followUpQuestion(ticket: TicketView): string {
  return ticket.status === AWAITING_RESIDENT
    ? 'Maintenance reported a repair on it: did the repair not hold, or was it never fixed?'
    : 'Has it gotten worse since you first reported it, or has anything changed?';
}

function firstFollowUpQuestion(ticket: TicketView): string {
  return `Thanks. I added this to your ${ticket.title.toLowerCase()} request (${ticket.location}). ${followUpQuestion(ticket)}`;
}

// After a link or a reopened repair the resident must get a question, even if the model only confirmed the action.
function withQuestion(message: string, question: string): string {
  return message.includes('?') ? message : `${message.trimEnd()} ${question}`;
}

export type Decision = { type: 'confirm_duplicate' | 'reject_duplicate' | 'repair_not_fixed'; ticketId: string };

export interface TurnInput {
  conversationId?: string;
  mode?: AssistantMode;
  text?: string;
  decision?: Decision;
}

// Extending the browser contract makes server/client drift a type error.
export interface TurnResult extends AssistantTurn {
  tickets: TicketView[];
}

export type AssistantErrorCode = 'AI_UNAVAILABLE' | 'AI_INCOMPLETE' | 'BUSY' | 'INVALID_DECISION' | 'INVALID_INPUT';

// Partial carries what already happened this turn, so the interface can show saved work after a failure.
export class AssistantError extends Error {
  constructor(
    readonly code: AssistantErrorCode,
    message: string,
    readonly partial: Pick<TurnResult, 'conversationId' | 'safetyNotice' | 'hazards' | 'tickets' | 'toolCalls'> | null = null,
  ) {
    super(message);
    this.name = 'AssistantError';
  }
}

const UNAVAILABLE_MESSAGE =
  'The assistant is unavailable right now. Anything already saved stays saved. Please try again in a moment.';

interface TurnState {
  store: ConversationStore;
  ctx: ToolContext;
  tools: AiTool[];
  toolCalls: ToolCallRecord[];
  tickets: Map<string, TicketView>;
}

function runTool(state: TurnState, name: string, args: unknown) {
  // Ticket changes and their continuation checkpoint commit together.
  return transaction(state.ctx.db, () => {
    const exec = executeTool(state.ctx, state.tools, name, args);
    state.toolCalls.push(exec.record);
    if (exec.ticket) state.tickets.set(exec.ticket.id, exec.ticket);
    state.store.save(state.ctx.conversation);
    return exec;
  });
}

function openTicket(db: DB, residentId: string, id: string): TicketView | null {
  try {
    const t = getResidentTicket(db, residentId, id);
    return isTerminal(t.status) ? null : t;
  } catch {
    return null;
  }
}

// Checks the model's structured reply. Returns an error string to send back to the model, or the reply.
function checkReply(db: DB, convo: Conversation, raw: unknown): { reply: ModelReply } | { error: string } {
  const parsed = replySchema.safeParse(raw ?? {});
  if (!parsed.success) return { error: `Invalid reply: ${parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ')}` };
  const reply = parsed.data;
  if (reply.intent === 'propose_duplicate') {
    // Only the coordinator can follow a duplicate question through: baseline has no yes/no buttons or link tool,
    // so a question there would leave the resident stuck.
    if (convo.mode !== 'coordinator') return { error: 'This assistant cannot ask about existing requests. File the issue or reply with another intent.' };
    const id = reply.proposedDuplicateTicketId;
    if (!id) return { error: 'intent "propose_duplicate" needs proposedDuplicateTicketId.' };
    if (convo.rejectedDuplicateIds.has(id)) return { error: `The resident already said this is not the same issue as ${id}.` };
    if (!openTicket(db, convo.residentId, id)) return { error: `${id} is not one of this resident's open requests.` };
  }
  if (reply.intent === 'repair_not_fixed') {
    const id = reply.repairTicketId;
    if (convo.mode !== 'coordinator') return { error: 'This assistant cannot offer repair buttons. Reply with another intent.' };
    if (!id) return { error: 'intent "repair_not_fixed" needs repairTicketId.' };
    if (openTicket(db, convo.residentId, id)?.status !== AWAITING_RESIDENT)
      return { error: `${id} is not waiting for the resident to confirm a repair, so there is nothing to send back. Reply with another intent.` };
  }
  return { reply };
}

function contextNote(db: DB, convo: Conversation, hazards: string[]): string {
  const resident = getResident(db, convo.residentId)!;
  const lines = [`Resident: ${resident.name}, unit ${resident.unit}.`];
  if (convo.mode === 'coordinator') {
    lines.push(`Filed in this chat: ${convo.createdTicketIds.join(', ') || 'none'}. Linked in this chat: ${convo.linkedTicketIds.join(', ') || 'none'}.`);
    lines.push(`Issue details reported so far: ${convo.reportParts.join(' / ') || 'none'}.`);
    lines.push(`Waiting for the resident's yes/no on a duplicate: ${convo.pendingDuplicate?.ticketId ?? 'none'}.`);
    const followUp = convo.followUp ? openTicket(db, convo.residentId, convo.followUp.ticketId) : null;
    if (followUp)
      lines.push(`Follow-up in progress on linked request ${followUp.id} ("${followUp.title}", ${followUp.location}), status "${followUp.status}". `
        + (followUp.status === AWAITING_RESIDENT
          ? 'Maintenance reported a repair and is waiting for the resident: ask whether it did not hold or was never fixed; if still a problem, use intent "repair_not_fixed".'
          : 'Not fixed yet: ask whether it got worse and what is new, then save the answer with add_resident_update.'));
  }
  lines.push(`Urgent hazard check: ${hazards.length ? hazards.join(', ') : 'none'}.`);
  return `[App context, not written by the resident]\n${lines.join('\n')}`;
}

export async function runTurn(db: DB, model: ModelClient | null, store: ConversationStore, residentId: string, input: TurnInput): Promise<TurnResult> {
  if (!getResident(db, residentId)) throw new WorkflowError('NOT_FOUND', `Resident ${residentId} not found.`);
  const mode: AssistantMode = input.mode ?? 'coordinator';
  const typed = input.text?.trim() ?? '';
  if (!typed && !input.decision) throw new AssistantError('INVALID_INPUT', 'Send a message or a decision.');
  if (typed.length > 2000) throw new AssistantError('INVALID_INPUT', 'Messages can be at most 2000 characters.');

  const convo = store.getOrCreate(residentId, input.conversationId, mode);
  if (convo.busy) throw new AssistantError('BUSY', 'The assistant is still answering your last message.');

  if (!input.decision && convo.pendingDuplicate && !openTicket(db, residentId, convo.pendingDuplicate.ticketId))
    convo.pendingDuplicate = null;
  // The "No, still an issue" button only stands until the resident's next successful turn. It is cleared below,
  // once the turn succeeds, so a failed AI turn doesn't leave the button showing for a check the server forgot.
  const repairCheck = convo.repairCheck;
  // A follow-up on a linked request was running when this turn started: the resident's answer is about that request.
  const followUpAtStart = convo.followUp !== null;
  let reopened: TicketView | null = null;

  // Resident decisions come only from the buttons, and only for the ticket the assistant actually proposed.
  let residentText = typed;
  let reportText = typed;
  const decision = input.decision;
  if (decision) {
    if (mode !== 'coordinator') throw new AssistantError('INVALID_DECISION', 'The baseline assistant does not propose duplicates.');
  }
  if (decision?.type === 'repair_not_fixed') {
    // The resident's own "No, still an issue", the same action as on the request page. Only for the request offered.
    if (repairCheck !== decision.ticketId || openTicket(db, residentId, decision.ticketId)?.status !== AWAITING_RESIDENT) {
      throw new AssistantError('INVALID_DECISION', 'That request is no longer waiting for your confirmation. Check it under My requests.', {
        conversationId: convo.id, safetyNotice: null, hazards: [], tickets: [], toolCalls: [],
      });
    }
    reopened = residentAction(db, residentId, decision.ticketId, { type: 'resident_confirm', resolved: false });
    convo.followUp = { ticketId: reopened.id, turns: 0 };
    residentText = `[Resident pressed "No, still an issue" for ${reopened.id}. It is back with maintenance, status "${reopened.status}". Ask if there is anything new maintenance should know.]`;
    if (typed) residentText += `\n${typed}`;
  } else if (decision) {
    const pending = convo.pendingDuplicate;
    if (!pending || pending.ticketId !== decision.ticketId)
      throw new AssistantError('INVALID_DECISION', `There is no open duplicate question about ${decision.ticketId}.`);
    if (!openTicket(db, residentId, pending.ticketId)) {
      convo.pendingDuplicate = null;
      convo.confirmedDuplicate = null;
      throw new AssistantError('INVALID_DECISION', 'That request is now closed. Your report was not linked. Please send the issue again.', {
        conversationId: convo.id, safetyNotice: null, hazards: [], tickets: [], toolCalls: [],
      });
    }
    reportText = pending.reportText;
    if (decision.type === 'confirm_duplicate') {
      convo.confirmedDuplicate = pending;
      residentText = `[Resident pressed "Yes, same issue" for ${pending.ticketId}. Their report: "${pending.reportText}"]`;
    } else {
      convo.pendingDuplicate = null;
      convo.rejectedDuplicateIds.add(pending.ticketId);
      residentText = `[Resident pressed "No, different issue" for ${pending.ticketId}. Their report: "${pending.reportText}"]`;
    }
    if (typed) residentText += `\n${typed}`;
  }

  if (!decision && typed) {
    const parts = convo.reportParts.at(-1) === typed ? convo.reportParts : [...convo.reportParts, typed];
    if (parts.join('\n').length > 2000)
      throw new AssistantError('INVALID_INPUT', 'The combined issue description is too long. Start a new chat with a shorter report.');
    convo.reportParts = parts;
    reportText = parts.join('\n');
  }
  const hazards = detectHazards(`${reportText}\n${typed}`);
  const state: TurnState = {
    store,
    ctx: { db, residentId, conversation: convo },
    tools: mode === 'coordinator' ? ACTION_TOOLS : BASELINE_TOOLS,
    toolCalls: [],
    tickets: new Map(reopened ? [[reopened.id, reopened]] : []),
  };
  const urgentRouted = () =>
    state.toolCalls.some(c => c.name === TOOL_NAMES.routeToManager && c.success && (c.args as { urgent?: boolean }).urgent === true);
  // Run even when the provider fails after saving. Escalate each affected open
  // request, including a confirmed duplicate, without depending on model text.
  const ensureUrgentEscalations = () => {
    if (mode !== 'coordinator' || (!hazards.length && !needsPromptReview(reportText))) return;
    for (const ticket of [...state.tickets.values()]) {
      const wasFiledOrLinked = state.toolCalls.some(c => c.success && c.ticketId === ticket.id
        && (c.name === TOOL_NAMES.createTicket || c.name === TOOL_NAMES.linkConfirmedDuplicate));
      const routed = state.toolCalls.some(c => c.success && c.ticketId === ticket.id
        && c.name === TOOL_NAMES.routeToManager && (!hazards.length || (c.args as { urgent?: boolean }).urgent === true));
      if (wasFiledOrLinked && !isTerminal(ticket.status) && !routed)
        runTool(state, TOOL_NAMES.routeToManager, { ticketId: ticket.id, urgent: hazards.length > 0, reason: hazards.length
          ? `Possible urgent hazard: ${hazards.join(', ')}.` : 'Loss of heat or hot water needs prompt maintenance review.' });
    }
  };
  const safetyNotice = () => (urgentRouted() ? URGENT_HAZARD_MESSAGE : hazards.length ? HAZARD_NOT_ROUTED_MESSAGE : null);
  const partial = () => ({
    conversationId: convo.id,
    safetyNotice: safetyNotice(),
    hazards,
    tickets: [...state.tickets.values()],
    toolCalls: state.toolCalls,
  });

  store.save(convo);

  if (!model) {
    convo.confirmedDuplicate = null;
    throw new AssistantError('AI_UNAVAILABLE', UNAVAILABLE_MESSAGE, partial());
  }

  convo.busy = true;
  try {
    const system = mode === 'coordinator' ? COORDINATOR_PROMPT : BASELINE_PROMPT;
    const tools = [...state.tools.map(toToolSpec), toToolSpec({ name: REPLY_TOOL_NAME, description: REPLY_TOOL_DESCRIPTION, schema: replySchema })];
    const messages: ChatTurn[] = trimHistory([
      ...convo.history,
      { role: 'user', content: [{ type: 'text', text: `${contextNote(db, convo, hazards)}\n\n${residentText}` }] },
    ]);

    let reply: ModelReply | null = null;
    for (let call = 0; call < MAX_MODEL_CALLS && !reply; call++) {
      let content: AssistantBlock[];
      try {
        content = (await model.complete({ system, tools, messages })).content;
      } catch (err) {
        console.error('Model call failed', err);
        ensureUrgentEscalations();
        throw new AssistantError('AI_UNAVAILABLE', UNAVAILABLE_MESSAGE, partial());
      }
      messages.push({ role: 'assistant', content });

      const uses = content.filter((b): b is Extract<AssistantBlock, { type: 'tool_use' }> => b.type === 'tool_use');
      if (uses.length === 0) {
        // The model answered in plain text without the reply tool. Show the text, never hidden reasoning.
        const text = content.filter(b => b.type === 'text').map(b => (b as { text: string }).text).join('\n').trim();
        if (text) reply = { message: text.slice(0, 800), intent: 'info' };
        break;
      }

      const results: UserBlock[] = [];
      let actionFailed = false;
      for (const use of uses) {
        if (use.name === REPLY_TOOL_NAME) {
          const checked = checkReply(db, convo, use.input);
          if ('reply' in checked) {
            reply = checked.reply;
            results.push({ type: 'tool_result', tool_use_id: use.id, content: '{"ok":true}' });
          } else {
            results.push({ type: 'tool_result', tool_use_id: use.id, content: JSON.stringify({ ok: false, error: checked.error }), is_error: true });
          }
        } else {
          const exec = runTool(state, use.name, use.input);
          if (!exec.record.success) actionFailed = true;
          results.push({ type: 'tool_result', tool_use_id: use.id, content: exec.modelContent, is_error: !exec.record.success });
        }
      }
      messages.push({ role: 'user', content: results });
      // A reply sent in the same batch as a failed call was written before the model saw the failure,
      // so it may claim success. Drop it and let the model answer again with the failure in view.
      if (reply && actionFailed) reply = null;
    }

    // Safety nets. The resident's confirmed decision and urgent hazards must not depend on the model following instructions.
    if (mode === 'coordinator' && convo.confirmedDuplicate) {
      const linked = runTool(state, TOOL_NAMES.linkConfirmedDuplicate, { ticketId: convo.confirmedDuplicate.ticketId, reportText: convo.confirmedDuplicate.reportText });
      if (linked.record.success)
        reply = { message: firstFollowUpQuestion(getResidentTicket(db, residentId, linked.record.ticketId!)), intent: 'duplicate_linked' };
      else {
        convo.pendingDuplicate = null;
        reply = { message: `Your report was not linked. ${linked.record.explanation}`, intent: 'info' };
      }
    }
    ensureUrgentEscalations();

    // The follow-up question is enforced, not left to the model: after linking a confirmed repeat, or after the
    // resident sent a repair back to maintenance, the reply always ends in a question about that request.
    if (reply && mode === 'coordinator') {
      const linkedId = state.toolCalls.find(c => c.success && c.name === TOOL_NAMES.linkConfirmedDuplicate)?.ticketId;
      const linkedTicket = linkedId ? openTicket(db, residentId, linkedId) : null;
      if (linkedTicket && (reply.intent === 'duplicate_linked' || reply.intent === 'follow_up' || reply.intent === 'info'))
        reply = { ...reply, intent: 'duplicate_linked', message: withQuestion(reply.message, followUpQuestion(linkedTicket)) };
      else if (reopened && reply.intent !== 'repair_not_fixed')
        reply = { ...reply, message: withQuestion(reply.message, 'Has it gotten worse, or is there anything new maintenance should know?') };
    }

    if (!reply) throw new AssistantError('AI_INCOMPLETE', "The assistant couldn't finish that. Anything already saved stays saved. Please try again.", partial());

    if (reply.intent === 'propose_duplicate' && reply.proposedDuplicateTicketId)
      convo.pendingDuplicate = { ticketId: reply.proposedDuplicateTicketId, reportText: reportText || typed };

    // Follow-up bookkeeping: offer the repair button, and stop asking once the answer is saved, a new issue is filed,
    // or after a few turns.
    const succeeded = (name: string) => state.toolCalls.some(c => c.success && c.name === name);
    convo.repairCheck = null;
    if (reply.intent === 'repair_not_fixed' && reply.repairTicketId) {
      convo.repairCheck = reply.repairTicketId;
      convo.followUp = null;
    } else if (convo.followUp) {
      const justLinked = succeeded(TOOL_NAMES.linkConfirmedDuplicate) || reopened;
      if (succeeded(TOOL_NAMES.addResidentUpdate) || succeeded(TOOL_NAMES.createTicket)
        || !openTicket(db, residentId, convo.followUp.ticketId)) convo.followUp = null;
      else if (!justLinked && ++convo.followUp.turns >= MAX_FOLLOW_UP_TURNS) convo.followUp = null;
    }
    const repairTicket = convo.repairCheck ? openTicket(db, residentId, convo.repairCheck) : null;
    if (repairTicket?.status !== AWAITING_RESIDENT) convo.repairCheck = null;

    const pending = convo.pendingDuplicate ? openTicket(db, residentId, convo.pendingDuplicate.ticketId) : null;
    if (convo.pendingDuplicate && !pending) convo.pendingDuplicate = null;

    // Refresh tickets so the interface gets their final saved state for this turn.
    const tickets = [...state.tickets.keys()].map(id => getResidentTicket(db, residentId, id));
    // Vetted tips for the issue, only while reporting one. Never for hazards (they get only the fixed safety
    // message), baseline mode, or replies like "it's fixed now" or off-topic chat.
    // Also never for residents who turned tips off. Each guide carries the request filed for it in this chat, if any,
    // so "This fixed it" can close it. Requests maintenance has already worked on are left to "Yes, resolved".
    const ticketText = (t: TicketView) => `${t.title} ${t.description} ${t.location}`;
    const selfHelpSuppressed = hazards.length > 0 || suppressSelfHelp([reportText, typed, ...tickets.map(ticketText)]);
    const selfHelpFor = (): SelfHelpSuggestion[] => {
      if (mode !== 'coordinator' || selfHelpSuppressed || urgentRouted() || !SELF_HELP_INTENTS.has(reply!.intent)
        || !isSelfHelpEnabled(db, residentId)) return [];
      const savedIds = new Set(state.toolCalls.filter(c => c.success
        && (c.name === TOOL_NAMES.createTicket || c.name === TOOL_NAMES.linkConfirmedDuplicate)).map(c => c.ticketId));
      const filed = tickets.filter(t => savedIds.has(t.id))
        .filter(t => !isTerminal(t.status) && t.status !== 'awaiting resident confirmation');
      if (filed.length) return filed.flatMap(ticket => findSelfHelp([ticketText(ticket)]).map(guide => ({
        ...guide, ticketId: ticket.id, checkInAt: ensureSelfHelpCheckIn(db, residentId, ticket.id),
      })));
      return findSelfHelp([...tickets.map(ticketText), reportText || typed]).map(guide => ({
        ...guide, ticketId: null, checkInAt: null,
      }));
    };

    // Tips follow the issue being discussed, not the whole chat: this returns the full set to show now.
    // New matching tips replace the old ones. Old tips are dropped once the chat moves on to another issue: a request
    // was filed or linked this turn, or the resident is describing a new issue (the assistant is asking about it and no
    // follow-up on an existing request is in progress). Otherwise ("thanks", follow-up answers) the shown tips stay.
    const currentSelfHelp = (): SelfHelpSuggestion[] => {
      const fresh = selfHelpFor();
      if (selfHelpSuppressed || mode !== 'coordinator' || !isSelfHelpEnabled(db, residentId)) return fresh;
      const shown = (convo.presentation?.selfHelp ?? []).filter(guide => !guide.ticketId || !!openTicket(db, residentId, guide.ticketId));
      const newIssue = !decision && !!typed && !convo.followUp && !followUpAtStart && NEW_ISSUE_INTENTS.has(reply!.intent);
      // Same tips again while still on that request (follow-ups, "thanks"): keep the copy tied to the request, so
      // "This fixed it" still closes it. Never for a new issue, where it could close a different request.
      if (fresh.length) return fresh
        .map(guide => guide.ticketId || newIssue ? guide : shown.find(g => g.id === guide.id && g.ticketId) ?? guide)
        .filter((guide, i, all) => all.findIndex(g => g.id === guide.id && g.ticketId === guide.ticketId) === i);
      const savedThisTurn = state.toolCalls.some(c => c.success
        && (c.name === TOOL_NAMES.createTicket || c.name === TOOL_NAMES.linkConfirmedDuplicate));
      if (savedThisTurn || newIssue || urgentRouted()) return [];
      return shown;
    };

    if (state.toolCalls.some(c => c.success && (c.name === TOOL_NAMES.createTicket || c.name === TOOL_NAMES.linkConfirmedDuplicate
      || c.name === TOOL_NAMES.addResidentUpdate)) || reply.intent === 'out_of_scope' || reopened) convo.reportParts = [];

    convo.history = trimHistory([
      ...convo.history,
      { role: 'user', content: [{ type: 'text', text: residentText }] },
      { role: 'assistant', content: [{ type: 'text', text: reply.message }] },
    ]);

    return {
      conversationId: convo.id,
      mode,
      model: model.name,
      reply: { message: reply.message, intent: reply.intent, missing: reply.missing ?? [] },
      proposedDuplicate: pending ? { ticketId: pending.id, title: pending.title, status: pending.status, location: pending.location } : null,
      repairCheck: convo.repairCheck && repairTicket ? { ticketId: repairTicket.id, title: repairTicket.title, location: repairTicket.location } : null,
      safetyNotice: safetyNotice(),
      hazards,
      tickets,
      toolCalls: state.toolCalls,
      selfHelp: currentSelfHelp(),
      selfHelpSuppressed,
    };
  } finally {
    convo.confirmedDuplicate = null;
    convo.busy = false;
    store.save(convo);
  }
}
