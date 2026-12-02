import { saveReportingTurn } from '../ai/reportingHistory.ts';
import { DemoModel } from '../ai/demo-model.ts';
import { Router } from 'express';
import { z } from 'zod';
import type { DB } from '../db/connection.ts';
import { body, params } from '../http.ts';
import { AssistantError, runTurn, type AssistantErrorCode } from '../ai/coordinator.ts';
import { ConversationStore } from '../ai/conversations.ts';
import { isSelfHelpEnabled, recordSelfHelpFeedback, selfHelpFeedbackSummary, setSelfHelpEnabled } from '../ai/selfHelpFeedback.ts';
import { getResident } from '../db/people.ts';
import { WorkflowError } from '../workflow/errors.ts';
import type { ModelClient } from '../ai/model.ts';

const messageBody = z.object({
  conversationId: z.string().trim().max(64).optional(),
  demo: z.boolean().optional(),
  mode: z.enum(['coordinator', 'baseline']).optional(),
  text: z.string().max(2000).optional(),
  decision: z.object({
    type: z.enum(['confirm_duplicate', 'reject_duplicate']),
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

export function assistantRoutes(db: DB, model: ModelClient | null, store = new ConversationStore()) {
  const r = Router();
  const demoStore = new ConversationStore();
  const demoModel = new DemoModel();

  r.get('/assistant/status', (_req, res) => {
    res.json({ available: model !== null, model: model?.name ?? null });
  });

  r.post('/residents/:residentId/assistant/messages', async (req, res, next) => {
    const { residentId } = params(req, 'residentId');
    let input: ReturnType<typeof messageBody.parse> | undefined;
    try {
      input = body(req, messageBody);
      const result = await runTurn(db, input.demo ? demoModel : model, input.demo ? demoStore : store, residentId, input);
      saveReportingTurn(db, residentId, input, result, result.reply.message);
      res.json(result);
    } catch (err) {
      if (err instanceof AssistantError) {
        if (input && err.partial?.conversationId && err.code !== 'BUSY')
          saveReportingTurn(db, residentId, input, err.partial, err.message);
        res.status(STATUS[err.code]).json({ error: { code: err.code, message: err.message }, ...(err.partial ?? {}) });
        return;
      }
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
