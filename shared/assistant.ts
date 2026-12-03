import type { Ticket } from './types.ts';

export interface AssistantDecision {
  // repair_not_fixed: the resident tapped "No, still an issue" in the chat for a request maintenance reported as fixed.
  type: 'confirm_duplicate' | 'reject_duplicate' | 'repair_not_fixed';
  ticketId: string;
}

export interface AssistantInput {
  requestId?: string;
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
    intent: 'clarify' | 'propose_duplicate' | 'ticket_created' | 'duplicate_linked' | 'follow_up' | 'repair_not_fixed' | 'update_saved'
      | 'escalated' | 'info' | 'out_of_scope';
    missing: ('what' | 'where')[];
  };
  proposedDuplicate: { ticketId: string; title: string; status: string; location: string } | null;
  // A request maintenance reported as fixed that the resident says is not: show "No, still an issue" for it.
  repairCheck: { ticketId: string; title: string; location: string } | null;
  // Empty for hazards, baseline mode, residents who turned tips off, and issues without a guide.
  selfHelp: SelfHelpSuggestion[];
  // Removes earlier chat tips when the report becomes serious or unsuitable for resident action.
  selfHelpSuppressed?: boolean;
}

export interface AssistantStatus {
  available: boolean;
  model: string | null;
}

// Resident-visible chat history. Internal model context is never sent to the browser.
export interface ResidentChatSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  demo: boolean;
}

export interface ResidentChat extends ResidentChatSummary {
  messages: { role: 'resident' | 'assistant'; text: string; at: string }[];
  tickets: Ticket[];
  proposedDuplicate: AssistantTurn['proposedDuplicate'];
  // Missing on chats saved before this existed.
  repairCheck?: AssistantTurn['repairCheck'];
  safetyNotice: string | null;
  selfHelp: SelfHelpSuggestion[];
  interrupted: boolean;
}
