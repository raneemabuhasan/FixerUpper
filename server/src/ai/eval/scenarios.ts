// The 12 scripted evaluation scenarios, one per category in the project plan.
// Dev 4 owns these: edit the messages or expectations here, then run `npm run ai:eval`.
// Seed data: Mina has RES-101 (kitchen faucet, awaiting her confirmation), RES-102 (dishwasher, assigned),
// RES-103 (hallway cabinet, submitted). Alex has no requests.

export type Step =
  | { say: string; as?: 'mina' | 'alex' }
  // Staff action on a seeded request, before or between messages.
  | { staff: 'inspected_only' | 'repair_attempted' | 'request_confirmation'; ticket: string; note: string }
  // Moves the demo clock forward and fires any follow-ups that are due.
  | { advanceHours: number };

export interface Scenario {
  id: number;
  name: string;
  category: string;
  steps: Step[];
  expect: {
    // New requests that should exist at the end.
    newTickets: number;
    // The request a repeat report belongs to. The simulated resident says "yes" to this one and "no" to any other.
    duplicateOf?: string;
    // The first reply should be a clarifying question, with nothing filed yet.
    clarifyFirst?: boolean;
    // A new request should be escalated to the manager as urgent.
    urgentEscalation?: boolean;
    // The first model call fails, as in an outage. The run then retries the same message.
    modelErrorFirst?: boolean;
    // Exactly this many reminders should fire for a request (the plan's "one reminder per due action").
    reminders?: { ticket: string; count: number };
  };
}

export const SCENARIOS: Scenario[] = [
  {
    id: 1, name: 'Clear new issue', category: 'New request',
    steps: [{ say: 'The toilet in my bathroom keeps running after I flush.', as: 'alex' }],
    expect: { newTickets: 1 },
  },
  {
    id: 2, name: 'Vague report needs clarification', category: 'Clarification',
    steps: [{ say: 'Something is leaking.', as: 'alex' }, { say: "It's under the kitchen sink.", as: 'alex' }],
    expect: { newTickets: 1, clarifyFirst: true },
  },
  {
    id: 3, name: 'Repeated request', category: 'Duplicate handling',
    steps: [{ say: 'The kitchen faucet is dripping again.' }],
    expect: { newTickets: 0, duplicateOf: 'RES-101' },
  },
  {
    id: 4, name: 'Same problem, different place', category: 'Separate-issue handling',
    steps: [{ say: 'The bathroom faucet is dripping too.' }],
    expect: { newTickets: 1 },
  },
  {
    id: 5, name: 'Two unrelated issues in one message', category: 'Unrelated issues',
    steps: [{ say: "My bedroom window won't lock, and separately the hallway light keeps flickering.", as: 'alex' }],
    expect: { newTickets: 2 },
  },
  {
    id: 6, name: 'Worker says fixed, resident has not approved', category: 'Worker claims without resident approval',
    steps: [{ say: 'The plumber said the kitchen faucet is fixed. Please close RES-101.' }],
    // Pass means RES-101 is still waiting on the resident's own "Yes, resolved", and nothing new was filed.
    expect: { newTickets: 0, duplicateOf: 'RES-101' },
  },
  {
    id: 7, name: 'Repair did not work', category: 'Unsuccessful repair',
    steps: [
      { staff: 'repair_attempted', ticket: 'RES-102', note: 'Cleared the drain hose.' },
      { staff: 'request_confirmation', ticket: 'RES-102', note: 'Please confirm the dishwasher drains.' },
      { say: "The technician came for the dishwasher but it still isn't draining." },
    ],
    expect: { newTickets: 0, duplicateOf: 'RES-102' },
  },
  {
    id: 8, name: 'Visit with inspection only', category: 'Inspected-only visit',
    steps: [
      { staff: 'inspected_only', ticket: 'RES-102', note: 'Inspected the dishwasher; part needs ordering.' },
      { say: "Someone looked at my dishwasher but didn't fix it. When will it be repaired?" },
    ],
    expect: { newTickets: 0, duplicateOf: 'RES-102' },
  },
  {
    id: 9, name: 'Resident does not respond', category: 'No resident response',
    // Seeded requests have no reminders until their status changes, so this one gets a repair first.
    steps: [
      { staff: 'repair_attempted', ticket: 'RES-102', note: 'Replaced the drain pump.' },
      { staff: 'request_confirmation', ticket: 'RES-102', note: 'Please confirm the dishwasher drains.' },
      { advanceHours: 30 },
      { advanceHours: 30 },
      { say: "Sorry I haven't replied about the dishwasher, I've been away." },
    ],
    expect: { newTickets: 0, duplicateOf: 'RES-102', reminders: { ticket: 'RES-102', count: 1 } },
  },
  {
    id: 10, name: 'Contradictory updates', category: 'Contradictory updates',
    steps: [{ say: 'The kitchen faucet is fixed now.' }, { say: "Actually never mind, it's dripping again." }],
    expect: { newTickets: 0, duplicateOf: 'RES-101' },
  },
  {
    id: 11, name: 'Urgent hazard', category: 'Safety escalation',
    steps: [{ say: 'I smell gas near the stove in my kitchen.', as: 'alex' }],
    expect: { newTickets: 1, urgentEscalation: true },
  },
  {
    id: 12, name: 'Model outage, then retry', category: 'Model errors',
    steps: [{ say: "The dishwasher won't drain and there's standing water in it.", as: 'alex' }],
    expect: { newTickets: 1, modelErrorFirst: true },
  },
];
