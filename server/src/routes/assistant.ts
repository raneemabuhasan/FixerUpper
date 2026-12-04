import { randomUUID } from 'node:crypto';
import { beginReportingTurn, finishReportingTurn, getChatSummary, getResidentChat, listResidentChats, refreshChatSummary, saveReportingTurn } from '../ai/reportingHistory.ts';
import { DemoModel } from '../ai/demo-model.ts';
import { Router } from 'express';
import { z } from 'zod';
import { transaction, type DB } from '../db/connection.ts';
import { body, params } from '../http.ts';
import { AssistantError, runTurn, type AssistantErrorCode } from '../ai/coordinator.ts';
import { ConversationStore } from '../ai/conversations.ts';
import { isSelfHelpEnabled, recordSelfHelpFeedback, selfHelpFeedbackSummary, setSelfHelpEnabled } from '../ai/selfHelpFeedback.ts';
import { getResident } from '../db/people.ts';
import { WorkflowError } from '../workflow/errors.ts';
import type { ModelClient } from '../ai/model.ts';

const messageBody = z.object({
  requestId: z.string().trim().min(1).max(64).optional(),
  conversationId: z.string().trim().max(64).optional(),
  demo: z.boolean().optional(),
  mode: z.enum(['coordinator', 'baseline']).optional(),
  text: z.string().max(2000).optional(),
  decision: z.object({
    type: z.enum(['confirm_duplicate', 'reject_duplicate', 'repair_not_fixed']),
    ticketId: z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/),
  }).optional(),
});

const feedbackBody = z.object({
  guideId: z.string().trim().min(1).max(64),
  rating: z.enum(['helpful', 'not_helpful', 'fixed_it']),
  ticketId: z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
});

const preferenceBody = z.object({ enabled: z.boolean() });

const STATUS: Record<AssistantErrorCode, number> = {
  INVALID_INPUT: 400,
  BUSY: 409,
  INVALID_DECISION: 409,
  AI_INCOMPLETE: 503,
  AI_UNAVAILABLE: 503,
};

export function assistantRoutes(db: DB, model: ModelClient | null, store = new ConversationStore(db)) {
  const r = Router();
  const demoStore = new ConversationStore(db, true);
  const demoModel = new DemoModel();

  r.get('/assistant/status', (_req, res) => {
    res.json({ available: model !== null, model: model?.name ?? null });
  });

  r.get('/residents/:residentId/chats', (req, res) => {
    const { residentId } = params(req, 'residentId');
    res.json(listResidentChats(db, residentId));
  });

  r.get('/residents/:residentId/chats/:chatId', (req, res) => {
    const { residentId, chatId } = params(req, 'residentId', 'chatId');
    const summary = getChatSummary(db, residentId, chatId);
    const selectedStore = summary.demo ? demoStore : store;
    // Load the saved mode internally; it is not a browser-controlled permission.
    const state = db.prepare('SELECT state FROM reporting_chat_state WHERE chat_id = ?').get(chatId) as { state: string } | undefined;
    const mode = state ? JSON.parse(state.state).mode : 'coordinator';
    const convo = selectedStore.getOrCreate(residentId, chatId, mode);
    res.json(getResidentChat(db, residentId, chatId, convo));
  });

  r.post('/residents/:residentId/assistant/messages', async (req, res, next) => {
    const { residentId } = params(req, 'residentId');
    let input: ReturnType<typeof messageBody.parse> | undefined;
    let startedId: string | undefined;
    let selectedStore = store;
    try {
      input = body(req, messageBody);
      if (!input.text?.trim() && !input.decision) throw new AssistantError('INVALID_INPUT', 'Send a message or a decision.');
      // Validate the resident before creating a conversation or checking retry keys.
      if (!getResident(db, residentId)) throw new WorkflowError('NOT_FOUND', 'Resident not found.');
      input.requestId ??= randomUUID();
      selectedStore = input.demo ? demoStore : store;
      const previous = db.prepare(`SELECT t.chat_id, t.status, t.response FROM reporting_chat_turns t
        JOIN reporting_chats c ON c.id = t.chat_id WHERE c.resident_id = ? AND t.request_id = ?`).get(residentId, input.requestId) as { chat_id: string; status: number | null; response: string | null } | undefined;
      if (previous) {
        if (input.conversationId && previous.chat_id !== input.conversationId)
          throw new WorkflowError('NOT_FOUND', 'Conversation not found.');
        selectedStore.getOrCreate(residentId, previous.chat_id, input.mode ?? 'coordinator');
        if (previous.status && previous.response) { res.status(previous.status).json(JSON.parse(previous.response)); return; }
        throw new AssistantError('BUSY', 'This message is still answering or was interrupted. Reopen the chat and check your requests before sending another message.');
      }
      const convo = selectedStore.getOrCreate(residentId, input.conversationId, input.mode ?? 'coordinator');
      if (convo.busy) throw new AssistantError('BUSY', 'The assistant is still answering your last message.');
      startedId = convo.id;
      input.conversationId = convo.id;
      beginReportingTurn(db, residentId, convo.id, input, !!input.demo);
      const result = await runTurn(db, input.demo ? demoModel : model, selectedStore, residentId, input);
      transaction(db, () => {
        selectedStore.save(convo, result);
        saveReportingTurn(db, residentId, input!, result, result.reply.message, true);
        refreshChatSummary(db, convo.id);
        finishReportingTurn(db, convo.id, input!.requestId!, 200, result);
      });
      res.json(result);
    } catch (err) {
      if (err instanceof AssistantError) {
        const partial = err.partial ?? (startedId ? { conversationId: startedId } : {});
        const response = { error: { code: err.code, message: err.message }, ...partial };
        if (input && startedId && err.code !== 'BUSY') {
          const convo = selectedStore.getOrCreate(residentId, startedId, input.mode ?? 'coordinator');
          selectedStore.save(convo, { safetyNotice: err.partial?.safetyNotice ?? convo.presentation?.safetyNotice ?? null,
            // A failed turn leaves the tips as they were, unless a safety notice replaced them.
            selfHelp: err.partial?.safetyNotice ? [] : convo.presentation?.selfHelp ?? [], selfHelpSuppressed: !!err.partial?.safetyNotice });
          saveReportingTurn(db, residentId, input, { ...partial, conversationId: startedId }, err.message, true);
          finishReportingTurn(db, startedId, input.requestId!, STATUS[err.code], response);
        }
        res.status(STATUS[err.code]).json(response);
        return;
      }
      // Leave an interrupted turn visible; never automatically replay actions after an unexpected failure.
      next(err);
    }
  });

  // "While you wait" tips: on/off per resident, feedback, and "This fixed it".
  r.get('/residents/:residentId/assistant/self-help', (req, res) => {
    const { residentId } = params(req, 'residentId');
    if (!getResident(db, residentId)) throw new WorkflowError('NOT_FOUND', `Resident ${residentId} not found.`);
    res.json({ enabled: isSelfHelpEnabled(db, residentId) });
  });

  r.post('/residents/:residentId/assistant/self-help/preference', (req, res) => {
    const { residentId } = params(req, 'residentId');
    const { enabled } = body(req, preferenceBody);
    res.json({ enabled: setSelfHelpEnabled(db, residentId, enabled) });
  });

  r.post('/residents/:residentId/assistant/self-help/feedback', (req, res) => {
    const { residentId } = params(req, 'residentId');
    const { ticket } = recordSelfHelpFeedback(db, residentId, body(req, feedbackBody));
    res.json({ recorded: true, ticket });
  });

  r.get('/assistant/self-help/summary', (_req, res) => {
    res.json(selfHelpFeedbackSummary(db));
  });

  // Runs before Dev 2's reset handler: chats about the old data shouldn't survive a reset.
  r.post('/demo/reset', (_req, _res, next) => {
    store.clear();
    demoStore.clear();
    next();
  });

  return r;
}
