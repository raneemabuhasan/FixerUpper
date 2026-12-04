import type { VisitOptions, VisitPreference, VisitWindow } from '../../shared/visits';
import type { ReportingConversation, Ticket } from '../../shared/types';
import type { JobRatingInput, RatingSummary } from '../../shared/ratings';
import type {
  ResidentChat, ResidentChatSummary, AssistantInput, AssistantPartial, AssistantStatus, AssistantTurn, SelfHelpFeedbackInput, SelfHelpFeedbackResult, SelfHelpPreference, SelfHelpSummary,
} from '../../shared/assistant';

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null, readonly partial: Partial<AssistantPartial> = {}) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface StaffMember { id: string; name: string; role: 'manager' | 'technician' }

// Ticket as returned by the staff routes: the shared Ticket plus backend fields.
export interface StaffTicket extends Ticket {
  createdAt: string;
  assigneeId: string | null;
  escalated: boolean;
  nextFollowUpAt: string | null;
  residentName?: string;
  residentUnit?: string;
}

export interface StaffQueues {
  open: StaffTicket[];
  awaitingConfirmation: StaffTicket[];
  overdue: StaffTicket[];
  managerQueue: StaffTicket[];
}

export interface ProcessedFollowUp {
  followUpId: number;
  ticketId: string;
  dueAt: string;
  action: 'reminder' | 'escalate';
  recipientName: string | null;
  text: string;
}

export interface ClockAdvanceResult { clock: string; processed: ProcessedFollowUp[] }

// Synthetic demo identities. The server validates resident scope on every request.
export const residents = [{ id: 'mina', name: 'Mina', unit: '204' }, { id: 'alex', name: 'Alex', unit: '108' }];

async function request<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error('Could not reach maintenance services. Please check your connection and retry.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = data && typeof data === 'object' && 'error' in data ? data.error : null;
    const message = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : null;
    const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : null;
    // Assistant failures can contain work already saved before a provider outage.
    const partial = data && typeof data === 'object' ? data as Partial<AssistantPartial> : {};
    throw new ApiError(message ?? `Maintenance services returned an error (${response.status}). Please retry.`, response.status, code, partial);
  }
  if (data === null) throw new Error('Maintenance services returned an invalid response. Please retry.');
  return data as T;
}

function ticketsPath(residentId: string, id?: string): string {
  return `/residents/${encodeURIComponent(residentId)}/tickets${id === undefined ? '' : `/${encodeURIComponent(id)}`}`;
}

export const api = {
  visitOptions(residentId: string, ticketId: string, timeZone: string) {
    return request<VisitOptions>(`${ticketsPath(residentId, ticketId)}/visit-options?timeZone=${encodeURIComponent(timeZone)}`);
  },
  saveVisitPreference(residentId: string, ticketId: string, preference: { date: string; window: VisitWindow; timeZone: string }) {
    return request<VisitPreference>(`${ticketsPath(residentId, ticketId)}/visit-preference`, preference);
  },
  chats(residentId: string) {
    return request<ResidentChatSummary[]>(`/residents/${encodeURIComponent(residentId)}/chats`);
  },
  chat(residentId: string, chatId: string) {
    return request<ResidentChat>(`/residents/${encodeURIComponent(residentId)}/chats/${encodeURIComponent(chatId)}`);
  },
  reportingHistory(residentId: string, ticketId: string) {
    return request<ReportingConversation[]>(`${ticketsPath(residentId, ticketId)}/reporting-history`);
  },
  assistantStatus() {
    return request<AssistantStatus>('/assistant/status');
  },
  assistantMessage(residentId: string, input: AssistantInput) {
    return request<AssistantTurn>(`/residents/${encodeURIComponent(residentId)}/assistant/messages`, input);
  },
  selfHelpPreference(residentId: string) {
    return request<SelfHelpPreference>(`/residents/${encodeURIComponent(residentId)}/assistant/self-help`);
  },
  setSelfHelpPreference(residentId: string, enabled: boolean) {
    return request<SelfHelpPreference>(`/residents/${encodeURIComponent(residentId)}/assistant/self-help/preference`, { enabled });
  },
  selfHelpFeedback(residentId: string, input: SelfHelpFeedbackInput) {
    return request<SelfHelpFeedbackResult>(`/residents/${encodeURIComponent(residentId)}/assistant/self-help/feedback`, input);
  },
  selfHelpSummary() {
    return request<SelfHelpSummary>('/assistant/self-help/summary');
  },
  list(residentId: string) {
    return request<Ticket[]>(ticketsPath(residentId));
  },
  // Star rating and optional written feedback on a resolved request. Rating again replaces it.
  rate(id: string, residentId: string, input: JobRatingInput) {
    return request<Ticket>(`${ticketsPath(residentId, id)}/rating`, input);
  },
  staffRatings() {
    return request<RatingSummary>('/staff/ratings');
  },
  confirm(id: string, residentId: string, yes: boolean) {
    return request<Ticket>(`${ticketsPath(residentId, id)}/confirm`, { resolved: yes });
  },
  cancel(id: string, residentId: string) {
    return request<Ticket>(`${ticketsPath(residentId, id)}/cancel`, {});
  },
  create(residentId: string, description: string, location: string) {
    return request<Ticket>(ticketsPath(residentId), { description, location });
  },
  link(id: string, residentId: string, reportText: string) {
    return request<Ticket>(`${ticketsPath(residentId, id)}/link`, { reportText });
  },
  // Staff operations. There is deliberately no staff resolve call: only residents resolve tickets.
  staffList() {
    return request<StaffMember[]>('/staff');
  },
  staffQueues() {
    return request<StaffQueues>('/staff/queues');
  },
  staffAssign(id: string, staffId: string, assigneeId: string) {
    return request<StaffTicket>(`/staff/tickets/${encodeURIComponent(id)}/assign`, { staffId, assigneeId });
  },
  staffInspect(id: string, staffId: string, note: string) {
    return request<StaffTicket>(`/staff/tickets/${encodeURIComponent(id)}/inspect`, { staffId, note });
  },
  staffRepair(id: string, staffId: string, note: string) {
    return request<StaffTicket>(`/staff/tickets/${encodeURIComponent(id)}/repair`, { staffId, note });
  },
  staffRequestConfirmation(id: string, staffId: string, note?: string) {
    return request<StaffTicket>(`/staff/tickets/${encodeURIComponent(id)}/request-confirmation`, note ? { staffId, note } : { staffId });
  },
  staffReviewEscalation(id: string, staffId: string, note: string) {
    return request<StaffTicket>(`/staff/tickets/${encodeURIComponent(id)}/escalation/review`, { staffId, note });
  },
  clock() {
    return request<{ clock: string }>('/clock');
  },
  advanceClock(hours: number) {
    return request<ClockAdvanceResult>('/clock/advance', { hours });
  },
  resetDemo() {
    return request<{ ok: boolean; clock: string }>('/demo/reset', {});
  },
};
