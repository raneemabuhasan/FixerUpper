import { CheckIcon, HammerIcon, HardHatIcon } from './ActivityIcons';
import { LocalTime } from './LocalTime';
import { activityStatus, ACTIVITY_STATUS_LABELS } from '../../shared/activity';
import { Link } from 'react-router-dom';
import type { ActivityEvent, Ticket } from '../../shared/types';

function eventTone(event: ActivityEvent) {
  return activityStatus(event) ?? (event.kind === 'worker' ? 'maintenance' : 'neutral');
}

function eventLabel(event: ActivityEvent) {
  const status = activityStatus(event);
  if (status) return ACTIVITY_STATUS_LABELS[status];
  if (event.type === 'created') return 'Request submitted';
  if (event.type === 'repair_rated') return 'Repair rated';
  if (event.kind === 'worker') return 'Maintenance update';
  if (event.kind === 'system') return 'Request update';
  return event.text === 'Resident confirmed the repair.' ? 'Repair confirmed' : 'Resident update';
}

function EventIcon({ event }: { event: ActivityEvent }) {
  const status = activityStatus(event);
  if (status === 'completed') return <CheckIcon />;
  if (!status && event.type === 'created') return <HammerIcon />;
  if (!status && event.kind === 'worker' && event.type !== 'repair_rated') return <HardHatIcon />;
  const path = status === 'cancelled' ? 'M6 6l12 12M18 6 6 18'
      : status === 'confirmation' ? 'M20 7v5h-5M20 12a8 8 0 1 0-2.3 5.7M20 12a8 8 0 0 0-2.3-5.7'
      : event.type === 'repair_rated' ? 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3l-5.5 2.9 1-6.2L3 9.6l6.2-.9Z'
      : 'M20 21v-2a7 7 0 0 0-14 0v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z';
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

export function ActivityTimeline({ tickets }: { tickets: Ticket[] }) {
  const items = tickets.flatMap(ticket => ticket.events.map((event, index) => ({ ticket, event, index })))
    // Confirming the same issue keeps the original request without another dashboard entry.
    .filter(({ event }) => event.type !== 'duplicate_linked' && (event.kind !== 'system' || activityStatus(event) !== null || ['created', 'repair_rated'].includes(event.type ?? '')))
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
            {activityStatus(event) && <><span className={`activity-status-label status-${activityStatus(event)}`}>{ACTIVITY_STATUS_LABELS[activityStatus(event)!]}</span><span aria-hidden="true"> · </span></>}
            <LocalTime at={event.at} relative />
          </span>
        </summary>
        <div className="activity-timeline-expanded">
          {!activityStatus(event) && <p className="activity-timeline-label">{eventLabel(event)}</p>}
          <p>{event.text}</p>
          <Link to={`/app/requests/${ticket.id}`}>Open request</Link>
        </div>
      </details>
    </li>)}
  </ol>;
}
