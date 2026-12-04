import { CheckIcon, HammerIcon, HardHatIcon } from './ActivityIcons';
import { LocalTime } from './LocalTime';
import { activityStatus, ACTIVITY_STATUS_LABELS } from '../../shared/activity';
import { Link } from 'react-router-dom';
import type { ActivityEvent, Ticket } from '../../shared/types';

// Only resident-relevant milestones appear here. Full history remains in My requests.
const milestoneLabels: Record<string, string> = {
  created: 'Request submitted',
  assigned: 'Technician assigned',
  inspected: 'Maintenance inspection',
  repair_attempted: 'Repair update',
  confirmation_requested: 'Needs your confirmation',
  resident_confirmed: 'Resolved',
  resident_rejected: 'Issue still unresolved',
  cancelled: 'Cancelled',
};
const maintenanceEvents = new Set(['assigned', 'inspected', 'repair_attempted']);

function eventTone(event: ActivityEvent) {
  return activityStatus(event) ?? (maintenanceEvents.has(event.type ?? '') ? 'maintenance' : 'neutral');
}

function eventLabel(event: ActivityEvent) {
  const status = activityStatus(event);
  return status ? ACTIVITY_STATUS_LABELS[status] : milestoneLabels[event.type ?? ''];
}

function EventIcon({ event }: { event: ActivityEvent }) {
  const status = activityStatus(event);
  if (status === 'completed') return <CheckIcon />;
  if (!status && event.type === 'created') return <HammerIcon />;
  if (maintenanceEvents.has(event.type ?? '')) return <HardHatIcon />;
  const path = status === 'cancelled' ? 'M6 6l12 12M18 6 6 18'
      : status === 'confirmation' ? 'M20 7v5h-5M20 12a8 8 0 1 0-2.3 5.7M20 12a8 8 0 0 0-2.3-5.7'
      : 'M20 21v-2a7 7 0 0 0-14 0v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z';
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

export function ActivityTimeline({ tickets }: { tickets: Ticket[] }) {
  const items = tickets.flatMap(ticket => ticket.events.map((event, index) => ({ ticket, event, index })))
    .filter(({ event }) => Object.hasOwn(milestoneLabels, event.type ?? ''))
    .sort((a, b) => Date.parse(b.event.at) - Date.parse(a.event.at) || b.index - a.index)
    .slice(0, 4);

  if (!items.length) return <p className="empty">No activity yet. Updates will appear here when a request is submitted.</p>;

  return <ol className="activity-timeline" aria-label="Latest request updates">
    {items.map(({ ticket, event, index }) => <li className="activity-timeline-item" key={`${ticket.id}-${index}`}>
      <div className="activity-timeline-rail" aria-hidden="true"><span className={`activity-timeline-node status-${eventTone(event)}`}><EventIcon event={event} /></span></div>
      <details className="activity-timeline-details">
        <summary>
          <span className="activity-timeline-title">{ticket.title}</span>
          <svg className="activity-timeline-chevron" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m5 8 5 5 5-5" /></svg>
          <span className="activity-timeline-meta">
            <span className={`activity-status-label${activityStatus(event) ? ` status-${activityStatus(event)}` : ''}`}>{eventLabel(event)}</span><span aria-hidden="true"> · </span>
            <LocalTime at={event.at} relative />
          </span>
        </summary>
        <div className="activity-timeline-expanded">
          <p>{event.text}</p>
          <Link to={`/app/requests/${ticket.id}`}>Open request</Link>
        </div>
      </details>
    </li>)}
  </ol>;
}
