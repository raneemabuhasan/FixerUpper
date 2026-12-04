import { VisitPreferenceDetails } from './VisitPreference';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api } from './api';
import type { ClockAdvanceResult, StaffMember, StaffQueues, StaffTicket } from './api';
import type { RatingSummary } from '../../shared/ratings';
import { SidebarIcon } from './ResidentSidebar';
import { StaffSidebar } from './StaffSidebar';
import { StaffProfileMenu } from './StaffProfileMenu';
import { StaffRatings } from './StaffRatings';
import { RequestList } from './RequestList';
import { getSavedTheme } from './ThemeToggle';
import type { Theme } from './ThemeToggle';
import './StaffDashboard.css';

type QueueKey = keyof StaffQueues;

const queueTabs: { key: QueueKey; label: string; empty: string }[] = [
  { key: 'open', label: 'Open', empty: 'No open tickets.' },
  { key: 'overdue', label: 'Overdue', empty: 'Nothing is overdue.' },
  { key: 'awaitingConfirmation', label: 'Awaiting resident', empty: 'No tickets are waiting for a resident to confirm.' },
  { key: 'managerQueue', label: 'Escalations', empty: 'No escalations need review.' },
];

const advanceChoices = [24, 48, 72];

function errorText(e: unknown, fallback: string): string {
  return e instanceof Error ? e.message : fallback;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function savedStaffId(): string {
  try { return sessionStorage.getItem('staff') ?? ''; } catch { return ''; }
}

// Staff view of the maintenance queues, built on the resident workspace layout and styles.
// Staff can assign, add visit notes, record repair attempts and request resident confirmation.
// There is no resolve action: only the resident can confirm a repair worked.
export function StaffDashboard() {
  const nav = useNavigate();
  const [theme, setTheme] = useState<Theme>(getSavedTheme);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [staffId, setStaffId] = useState(savedStaffId);
  const [queues, setQueues] = useState<StaffQueues | null>(null);
  const [ratings, setRatings] = useState<RatingSummary | null>(null);
  const [clock, setClock] = useState('');
  const [tab, setTab] = useState<QueueKey>('open');
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [fired, setFired] = useState<ClockAdvanceResult | null>(null);
  const [assigneeId, setAssigneeId] = useState('');
  const [note, setNote] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [askResident, setAskResident] = useState(true);
  const [customHours, setCustomHours] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isMobileNav, setIsMobileNav] = useState(() => window.matchMedia('(max-width: 850px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 850px)');
    const update = () => { setIsMobileNav(media.matches); if (!media.matches) setMobileNavOpen(false); };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  function changeTheme(next: Theme) {
    setTheme(next);
    try { localStorage.setItem('resolve-theme', next); } catch { /* Keep the current session usable. */ }
  }

  const refresh = useCallback(async () => {
    setLoadError('');
    try {
      // Ratings load on their own, so a ratings failure only hides that panel and never blocks the queues.
      const ratingsLoad = api.staffRatings().then(setRatings, () => setRatings(null));
      const [people, q, c] = await Promise.all([api.staffList(), api.staffQueues(), api.clock()]);
      setStaff(people);
      setQueues(q);
      setClock(c.clock);
      setStaffId(current => people.some(p => p.id === current) ? current : (people.find(p => p.role === 'technician') ?? people[0])?.id ?? '');
      await ratingsLoad;
    } catch (e) {
      setLoadError(errorText(e, 'Could not load staff data.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const technicians = staff.filter(s => s.role === 'technician');
  const actor = staff.find(s => s.id === staffId);
  const assignee = technicians.some(s => s.id === assigneeId) ? assigneeId : technicians[0]?.id ?? '';
  const list = queues?.[tab] ?? [];
  const selected = queues?.open.concat(queues.managerQueue).find(t => t.id === selectedId) ?? null;

  function select(id: string) {
    setSelectedId(id);
    setNote('');
    setReviewNote('');
    setActionError('');
    setMessage('');
  }

  // Runs one action, then reloads queues so every list reflects the new state.
  async function run(done: string, action: () => Promise<unknown>) {
    setBusy(true);
    setActionError('');
    setMessage('');
    try {
      await action();
      setNote('');
      setMessage(done);
    } catch (e) {
      setActionError(errorText(e, 'That action failed.'));
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  const noteReady = note.trim().length > 0;

  function submitNote(e: FormEvent, kind: 'inspect' | 'repair') {
    e.preventDefault();
    if (!selected || !staffId || !noteReady) return;
    const id = selected.id;
    if (kind === 'inspect') return run('"Inspected only" recorded.', () => api.staffInspect(id, staffId, note.trim()));
    return run(
      askResident ? 'Repair attempted recorded. Awaiting resident confirmation.' : 'Repair attempted recorded. Use "Request resident confirmation" next.',
      async () => {
        await api.staffRepair(id, staffId, note.trim());
        if (askResident) await api.staffRequestConfirmation(id, staffId);
      },
    );
  }

  async function advance(hours: number) {
    if (!Number.isFinite(hours) || hours <= 0) { setActionError('Enter a positive number of hours.'); return; }
    setBusy(true);
    setActionError('');
    setMessage('');
    try {
      setFired(await api.advanceClock(hours));
      setMessage(`Clock advanced ${hours} hours.`);
    } catch (e) {
      setActionError(errorText(e, 'Could not advance the clock.'));
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  async function reset() {
    if (!window.confirm('Reset the demo? This deletes all ticket changes and restores the seeded data.')) return;
    setBusy(true);
    setActionError('');
    setMessage('');
    setFired(null);
    setSelectedId('');
    try {
      await api.resetDemo();
      setMessage('Demo data reset to the seeded state.');
    } catch (e) {
      setActionError(errorText(e, 'Could not reset the demo.'));
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  const canInspect = selected && (selected.status === 'assigned' || selected.status === 'awaiting update');
  const hasRepair = selected?.events.some(e => e.type === 'repair_attempted') ?? false;
  const assigneeName = (id: string | null) => id ? staff.find(s => s.id === id)?.name ?? id : 'Not assigned yet';
  const activeTab = queueTabs.findIndex(t => t.key === tab);

  // Demo sign-in: staff must pick a staff member on the staff sign-in page first.
  if (!savedStaffId()) return <Navigate to="/staff/signin" replace />;

  return <div className={`workspace staff-workspace${sidebarOpen ? ' sidebar-open' : ' sidebar-collapsed'}`} data-theme={theme}>
    <StaffSidebar open={sidebarOpen} mobileOpen={mobileNavOpen} onCollapse={() => setSidebarOpen(false)} onMobileClose={() => setMobileNavOpen(false)} theme={theme} onThemeChange={changeTheme} />
    <div className="workspace-body">
      <header>
        {(isMobileNav || !sidebarOpen) && <button type="button" className="resident-nav-toggle" aria-label="Toggle navigation" aria-expanded={isMobileNav ? mobileNavOpen : sidebarOpen} aria-controls={isMobileNav ? 'staff-mobile-navigation' : 'staff-navigation'} onClick={() => isMobileNav ? setMobileNavOpen(true) : setSidebarOpen(true)}><SidebarIcon /></button>}
        <div className="overview-meta workspace-date">
          <time dateTime={new Date().toLocaleDateString('en-CA')}>
            {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
          </time>
          <span className="unit-badge">Staff</span>
        </div>
        <StaffProfileMenu staff={actor ?? null} theme={theme} onThemeChange={changeTheme} onSignOut={() => {
          try { sessionStorage.removeItem('staff'); } catch { /* Nothing to clear. */ }
          nav('/', { replace: true });
        }} />
      </header>
      <main className="content">
        <h1 className="staff-title">Staff operations</h1>

        {message && <div role="status" className="notice staff-notice">{message}<button type="button" onClick={() => setMessage('')}>Dismiss</button></div>}
        {actionError && <div role="alert" className="notice staff-notice staff-notice-error">{actionError}<button type="button" onClick={() => setActionError('')}>Dismiss</button></div>}
        {loadError && <div role="alert" className="notice staff-notice staff-notice-error">{loadError}<button type="button" onClick={refresh}>Retry</button></div>}

        <section className="card staff-demo" aria-labelledby="staff-demo-title">
          <div className="staff-demo-row">
            <div className="staff-demo-clock">
              <h2 id="staff-demo-title">Demo controls</h2>
              <p className="muted">Simulated time: <strong>{clock ? formatTime(clock) : 'loading…'}</strong></p>
            </div>
            <div className="staff-demo-buttons">
              {advanceChoices.map(h => <button key={h} type="button" className="secondary" disabled={busy} onClick={() => advance(h)}>+{h} hours</button>)}
              <form onSubmit={e => { e.preventDefault(); advance(Number(customHours)); }}>
                <input id="staff-hours" aria-label="Hours to advance" type="number" min="1" max="8760" placeholder="Hours" value={customHours} onChange={e => setCustomHours(e.target.value)} />
                <button type="submit" className="secondary" disabled={busy || !customHours}>Advance</button>
              </form>
              <button type="button" className="cancel-request" disabled={busy} onClick={reset}>Reset demo data</button>
            </div>
          </div>
          {fired && <div className="staff-fired" role="status">
            <strong>{fired.processed.length ? `${fired.processed.length} reminder${fired.processed.length === 1 ? '' : 's'} or escalation${fired.processed.length === 1 ? '' : 's'} fired` : 'Nothing fired in that time.'}</strong>
            {fired.processed.length > 0 && <div className="staff-fired-list">{fired.processed.map(p => <article className="maintenance-update" key={p.followUpId}>
              <time dateTime={p.dueAt}>{p.action === 'escalate' ? 'Escalation' : 'Reminder'} · {p.ticketId}</time>
              <p>{p.text}</p>
            </article>)}</div>}
          </div>}
        </section>

        {loading && <p>Loading tickets…</p>}

        {queues && <div className="dashboard-grid staff-grid">
          <section className="card" aria-labelledby="staff-queues-title">
            <div className="card-heading requests-heading">
              <h2 id="staff-queues-title">Queues</h2>
              <button type="button" className="secondary" disabled={busy} onClick={refresh}>Refresh</button>
            </div>
            <div className="request-tabs queue-tabs" role="tablist" aria-label="Ticket queues">
              {queueTabs.map(t => <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}>
                {t.label} <span>{queues[t.key].length}</span>
              </button>)}
            </div>
            <RequestList itemKey={`${tab}:${list.map(t => t.id).join(',')}`}>
              {list.length === 0
                ? <p className="empty">{queueTabs[activeTab].empty}</p>
                : list.map(t => <button type="button" key={t.id} className="ticket staff-ticket" aria-pressed={t.id === selectedId} onClick={() => select(t.id)}>
                  <div>
                    <h3>{t.title}</h3>
                    <p>{t.id} · {t.residentName ?? t.residentId}{t.residentUnit ? `, Unit ${t.residentUnit}` : ''} · {t.location}</p>
                  </div>
                  {t.escalated && <span className="badge alert">escalated</span>}
                  <span className="badge">{t.status}</span>
                </button>)}
            </RequestList>
          </section>

          <section className="card request-detail-card staff-detail" aria-labelledby="staff-detail-title">
            {!selected && <>
              <h2 id="staff-detail-title">Ticket</h2>
              <p className="empty">{selectedId ? `${selectedId} is no longer open.` : 'Choose a ticket from a queue to see its details and actions.'}</p>
            </>}
            {selected && <>
              <div className="card-heading">
                <h2 id="staff-detail-title">{selected.title}</h2>
                <span className={'badge' + (selected.status === 'resolved' ? ' green' : '')}>{selected.status}</span>
              </div>
              <p className="muted staff-detail-sub">{selected.id} · {selected.category}{selected.escalated ? ' · Escalated to a manager' : ''}</p>

              <section className="request-detail-section">
                <h3>Report details</h3>
                <div className="request-report-description">
                  <span className="request-field-label">Issue summary</span>
                  <p className="request-report-text">{selected.description}</p>
                </div>
                <dl className="request-report-meta">
                  <div><dt>Resident</dt><dd>{selected.residentName ?? selected.residentId}{selected.residentUnit ? `, Unit ${selected.residentUnit}` : ''}</dd></div>
                  <div><dt>Location</dt><dd>{selected.location}</dd></div>
                  <div><dt>Assigned to</dt><dd>{assigneeName(selected.assigneeId)}</dd></div>
                </dl>
                {selected.visitPriority === 'asap' && <p className="visit-priority-notice">ASAP — prompt maintenance review needed</p>}
                {selected.visitPreference && <VisitPreferenceDetails preference={selected.visitPreference} />}
                <p className="muted">Next action: {selected.nextAction}.{selected.nextFollowUpAt ? ` Next follow-up: ${formatTime(selected.nextFollowUpAt)}.` : ''}</p>
              </section>

              {selected.status === 'awaiting resident confirmation' && <div className="notice request-confirmation">
                <h2>Awaiting resident confirmation</h2>
                <p>A repair appears complete, but the request is not resolved. Only the resident can confirm it worked. If they say it did not, the request reopens with its history.</p>
              </div>}

              {actor && <section className="request-detail-section staff-actions">
                <h3>Actions</h3>
                {selected.status === 'submitted' && <form className="staff-form" onSubmit={e => { e.preventDefault(); run('Technician assigned.', () => api.staffAssign(selected.id, staffId, assignee)); }}>
                  <label>Assign technician
                    <select value={assignee} onChange={e => setAssigneeId(e.target.value)}>
                      {technicians.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                  <div className="staff-form-buttons"><button type="submit" disabled={busy || !assignee}>Assign</button></div>
                </form>}

                {canInspect && <form className="staff-form" onSubmit={e => submitNote(e, 'repair')}>
                  <label>Visit note
                    <textarea value={note} maxLength={2000} onChange={e => setNote(e.target.value)} placeholder="What did you find or do?" />
                  </label>
                  <label className="staff-check"><input type="checkbox" checked={askResident} onChange={e => setAskResident(e.target.checked)} /> After a repair, request resident confirmation</label>
                  <div className="staff-form-buttons">
                    <button type="button" className="secondary" disabled={busy || !noteReady} onClick={e => submitNote(e, 'inspect')}>Inspected only</button>
                    <button type="submit" disabled={busy || !noteReady}>Repair attempted</button>
                  </div>
                </form>}

                {selected.status === 'awaiting update' && <div className="staff-form">
                  <div className="staff-form-buttons">
                    <button type="button" disabled={busy || !hasRepair} onClick={() => run('Awaiting resident confirmation.', () => api.staffRequestConfirmation(selected.id, staffId))}>Request resident confirmation</button>
                  </div>
                  {!hasRepair && <p className="muted">Mark "Repair attempted" first.</p>}
                </div>}

                {selected.escalated && <form className="staff-form" onSubmit={e => { e.preventDefault(); run('Escalation reviewed.', async () => { await api.staffReviewEscalation(selected.id, staffId, reviewNote.trim()); setReviewNote(''); }); }}>
                  <label>Escalation review note
                    <textarea value={reviewNote} maxLength={2000} onChange={e => setReviewNote(e.target.value)} placeholder="What did the manager decide?" disabled={actor.role !== 'manager'} />
                  </label>
                  {actor.role !== 'manager' && <p className="muted">Only a manager can review escalations. Switch the staff member in the header to a manager.</p>}
                  <div className="staff-form-buttons"><button type="submit" className="secondary" disabled={busy || !reviewNote.trim() || actor.role !== 'manager'}>Mark escalation reviewed</button></div>
                </form>}

                {selected.status === 'awaiting resident confirmation' && !selected.escalated && <p className="muted">No staff action is needed until the resident responds.</p>}
              </section>}

              <section className="request-detail-section maintenance-updates">
                <h3>History</h3>
                {selected.events.slice().reverse().map((ev, i) => <article className="maintenance-update" key={i}>
                  <time dateTime={ev.at}>{formatTime(ev.at)}</time>
                  <p>{ev.text}</p>
                </article>)}
              </section>
            </>}
          </section>
        </div>}

        {ratings && <StaffRatings summary={ratings} />}
      </main>
    </div>
  </div>;
}
