import type { RatingSummary } from '../../shared/ratings';
import { Stars } from './RepairRating';

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

// Dev 3: residents' star ratings and written feedback on finished repairs, for the staff dashboard.
export function StaffRatings({ summary }: { summary: RatingSummary }) {
  const most = Math.max(1, ...Object.values(summary.distribution));
  return <section className="card staff-ratings" aria-labelledby="staff-ratings-title">
    <div className="card-heading">
      <h2 id="staff-ratings-title">Repair ratings</h2>
      <span className="muted">{summary.count} rating{summary.count === 1 ? '' : 's'} from residents</span>
    </div>
    {summary.count === 0 ? <p className="empty">No ratings yet. Residents can rate a repair after they confirm it is fixed.</p> : <>
      <div className="staff-ratings-top">
        <div className="staff-ratings-average">
          <strong>{summary.average!.toFixed(1)}</strong>
          <Stars value={Math.round(summary.average!)} />
          <span className="muted">Average out of 5</span>
        </div>
        <div>
          <h3>Breakdown</h3>
          <div className="staff-ratings-bars">
            {([5, 4, 3, 2, 1] as const).map(n => <div className="staff-ratings-bar" key={n}>
              <span>{n} ★</span>
              <span className="staff-ratings-bar-track" role="img" aria-label={`${summary.distribution[n]} rated ${n} stars`}>
                <span className="staff-ratings-bar-fill" style={{ width: `${(summary.distribution[n] / most) * 100}%` }} />
              </span>
              <span>{summary.distribution[n]}</span>
            </div>)}
          </div>
        </div>
        <div>
          <h3>By technician</h3>
          <ul className="staff-ratings-techs">
            {summary.byTechnician.map(t => <li key={t.technicianId ?? 'none'}>
              <span>{t.name}</span>
              <span><strong>{t.average.toFixed(1)}</strong> <span className="muted">({t.count})</span></span>
            </li>)}
          </ul>
        </div>
      </div>
      <div className="staff-ratings-recent">
        <h3>Latest feedback</h3>
        {summary.recent.map(r => <article className="staff-review" key={r.ticketId}>
          <div className="staff-review-top">
            <Stars value={r.stars} size="sm" />
            <strong>{r.title}</strong>
            <span className="muted">{r.ticketId} · {r.residentName}, Unit {r.residentUnit}{r.technicianName ? ` · ${r.technicianName}` : ''} · {formatDate(r.ratedAt)}</span>
          </div>
          {r.feedback ? <p>{r.feedback}</p> : <p className="muted no-feedback">No written feedback.</p>}
        </article>)}
      </div>
    </>}
  </section>;
}
