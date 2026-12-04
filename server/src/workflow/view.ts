import { readVisitPreference, visitPriority } from './visits.service.ts';
import type { VisitPreference } from '../../../shared/visits.ts';
import type { JobRating } from '../../../shared/ratings.ts';
import type { DB } from '../db/connection.ts';
import type { TicketRecord } from '../db/tickets.ts';
import { listEvents, type ActorType, type EventKind, type EventType } from './events.ts';
import type { Status } from './status.ts';

// Superset of shared/types.ts Ticket: the frontend can use it without type changes.
export interface TicketEventView {
  at: string;
  text: string;
  kind: EventKind;
  id: number;
  type: EventType;
  actorType: ActorType;
  actorId: string | null;
}

export interface TicketView {
  id: string;
  residentId: string;
  title: string;
  category: string;
  location: string;
  description: string;
  status: Status;
  updatedAt: string;
  nextAction: string;
  events: TicketEventView[];
  createdAt: string;
  assigneeId: string | null;
  escalated: boolean;
  nextFollowUpAt: string | null;
  // The resident's star rating and feedback, once they rated the finished repair.
  rating: JobRating | null;
  visitPreference: VisitPreference | null;
  visitPriority: 'routine' | 'asap';
}

export interface StaffTicketView extends TicketView {
  residentName: string;
  residentUnit: string;
}

export function toView(db: DB, t: TicketRecord): TicketView {
  return {
    id: t.id, residentId: t.residentId, title: t.title, category: t.category, location: t.location,
    description: t.description, status: t.status, updatedAt: t.updatedAt, nextAction: t.nextAction,
    events: listEvents(db, t.id).map(e => ({
      at: e.at, text: e.text, kind: e.kind, id: e.id, type: e.type, actorType: e.actorType, actorId: e.actorId,
    })),
    createdAt: t.createdAt, assigneeId: t.assigneeId, escalated: t.escalatedAt !== null, nextFollowUpAt: t.nextFollowUpAt,
    rating: readRating(db, t.id),
    visitPreference: readVisitPreference(db, t.id),
    visitPriority: visitPriority(db, t.id, t.description),
  };
}

export function readRating(db: DB, ticketId: string): JobRating | null {
  const row = db.prepare('SELECT stars, feedback, updated_at AS ratedAt FROM job_ratings WHERE ticket_id = ?')
    .get(ticketId) as JobRating | undefined;
  return row ? { stars: row.stars, feedback: row.feedback, ratedAt: row.ratedAt } : null;
}
