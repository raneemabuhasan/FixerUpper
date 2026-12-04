import type { VisitPreference } from './visits.ts';
import type { JobRating } from './ratings.ts';

export type Status = 'submitted' | 'assigned' | 'awaiting update' | 'awaiting resident confirmation' | 'resolved' | 'cancelled';

export interface Resident {
  id: string;
  name: string;
  unit: string;
}

export interface ActivityEvent {
  // Backend event identity drives history icons, independently of the current ticket status.
  type?: string;
  at: string;
  text: string;
  kind: 'resident' | 'worker' | 'system';
}

export interface Ticket {
  id: string;
  residentId: string;
  title: string;
  category: string;
  location: string;
  description: string;
  status: Status;
  updatedAt: string;
  nextAction: string;
  events: ActivityEvent[];
  // Dev 3: set once the resident rated the finished repair.
  rating?: JobRating | null;
  visitPreference?: VisitPreference | null;
  visitPriority?: 'routine' | 'asap';
}

export interface Message {
  role: 'resident' | 'assistant';
  text: string;
}

export interface ToolOutcome {
  name: string;
  success: boolean;
  explanation: string;
}

// Archived resident-facing messages; historical controls are never replayed.
export interface ReportingConversation {
  id: string;
  createdAt: string;
  messages: { role: 'resident' | 'assistant'; text: string; at: string }[];
}
