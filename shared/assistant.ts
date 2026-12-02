import type { Ticket } from './types.ts';

export interface AssistantDecision {
  type: 'confirm_duplicate' | 'reject_duplicate';
  ticketId: string;
}

export interface AssistantInput {
  demo?: boolean;
  conversationId?: string;
  text?: string;
  decision?: AssistantDecision;
}

export interface AssistantToolCall {
  name: string;
  args: unknown;
  success: boolean;
  explanation: string;
  ticketId: string | null;
}

export interface AssistantPartial {
  conversationId: string;
  safetyNotice: string | null;
  hazards: string[];
  tickets: Ticket[];
  toolCalls: AssistantToolCall[];
}

// A vetted "while you wait" guide, picked by the server for the resident's issue. Never written by the model.
export interface SelfHelpGuide {
  id: string;
  title: string;
  steps: string[];
  stopIf: string;
  getHelp: string[];
}

// A guide as sent with a chat turn. ticketId is the request filed or explicitly duplicate-linked this turn, if eligible:
// it is the one "This fixed it" can close.
export interface SelfHelpSuggestion extends SelfHelpGuide {
  ticketId: string | null;
  // When the "did the tips help?" reminder for that request is due on the demo clock, if one is still scheduled.
  checkInAt: string | null;
}

export type SelfHelpRating = 'helpful' | 'not_helpful' | 'fixed_it';

export interface SelfHelpFeedbackInput {
  guideId: string;
  rating: SelfHelpRating;
  // Only with "fixed_it": closes this request as fixed by the resident.
  ticketId?: string;
}

export interface SelfHelpFeedbackResult {
  recorded: true;
  // The closed request, when "This fixed it" closed one.
  ticket: Ticket | null;
}

// GET /api/assistant/self-help/summary, for the staff tips page.
export interface SelfHelpSummary {
  guides: { guideId: string; title: string; helpful: number; notHelpful: number; fixedIt: number; requestsClosed: number }[];
  residentsWithTipsOff: number;
  checkIns: { scheduled: number; sent: number };
}

export interface SelfHelpPreference {
  enabled: boolean;
}

export interface AssistantTurn extends AssistantPartial {
  mode: 'coordinator' | 'baseline';
  model: string;
  reply: {
    message: string;
    intent: 'clarify' | 'propose_duplicate' | 'ticket_created' | 'duplicate_linked' | 'escalated' | 'info' | 'out_of_scope';
    missing: ('what' | 'where')[];
  };
  proposedDuplicate: { ticketId: string; title: string; status: string; location: string } | null;
  // Empty for hazards, baseline mode, residents who turned tips off, and issues without a guide.
  selfHelp: SelfHelpSuggestion[];
  // Removes earlier chat tips when the report becomes serious or unsuitable for resident action.
  selfHelpSuppressed?: boolean;
}

export interface AssistantStatus {
  available: boolean;
  model: string | null;
}
