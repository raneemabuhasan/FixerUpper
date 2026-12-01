import type { Ticket } from './types.ts';

export interface AssistantDecision {
  type: 'confirm_duplicate' | 'reject_duplicate';
  ticketId: string;
}

export interface AssistantInput {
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

export interface AssistantTurn extends AssistantPartial {
  mode: 'coordinator' | 'baseline';
  model: string;
  reply: {
    message: string;
    intent: 'clarify' | 'propose_duplicate' | 'ticket_created' | 'duplicate_linked' | 'escalated' | 'info' | 'out_of_scope';
    missing: ('what' | 'where')[];
  };
  proposedDuplicate: { ticketId: string; title: string; status: string; location: string } | null;
  // Empty for hazards, for baseline mode, and when the issue isn't one with a guide.
  selfHelp: SelfHelpGuide[];
}

export interface AssistantStatus {
  available: boolean;
  model: string | null;
}
