import { useEffect, useId, useRef, useState } from 'react';
import type { Ticket } from '../../shared/types';
import { availableWindows, firstVisitDay, VISIT_WINDOWS, visitSummary, zonedDay } from '../../shared/visits';
import type { VisitOptions, VisitPreference, VisitWindow } from '../../shared/visits';
import { api } from './api';

export function VisitPreferenceDetails({ preference }: { preference: VisitPreference }) {
  const date = new Date(`${preference.date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return <div className="visit-preference-details"><strong>Preferred visit time</strong><p>{date} · {preference.window} ({VISIT_WINDOWS.find(window => window.id === preference.window)?.hours})</p><p className="muted">{preference.timeZone} · Maintenance will confirm the visit.</p></div>;
}

export function VisitPreferenceCard({ ticket, residentId, disabled, onSaved, inline = false }: {
  ticket: Ticket; residentId: string; disabled: boolean; onSaved: () => Promise<void>; inline?: boolean;
}) {
  const [preference, setPreference] = useState(ticket.visitPreference ?? null);
  const [options, setOptions] = useState<VisitOptions | null>(null);
  const [date, setDate] = useState('');
  const [window, setWindow] = useState<VisitWindow>('morning');
  const [month, setMonth] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const active = useRef(true);
  const clock = useRef({ serverTime: 0, startedAt: 0 });
  const id = useId();
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { setPreference(ticket.visitPreference ?? null); }, [ticket.visitPreference]);
  useEffect(() => {
    if (!open) return;
    const refresh = () => setNow(new Date(clock.current.serverTime + performance.now() - clock.current.startedAt));
    const timer = globalThis.window.setInterval(refresh, 15_000);
    globalThis.window.addEventListener('focus', refresh);
    modal.current?.showModal();
    return () => { globalThis.window.clearInterval(timer); globalThis.window.removeEventListener('focus', refresh); };
  }, [open]);

  async function chooseTime() {
    setLoading(true); setError('');
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const result = await api.visitOptions(residentId, ticket.id, zone);
      if (!active.current) return;
      setOptions(result); setPreference(result.preference);
      if (result.priority === 'asap') return;
      // Start with today when possible, or the next open weekday after hours/weekends.
      const current = new Date(result.now);
      clock.current = { serverTime: current.getTime(), startedAt: performance.now() };
      const selected = result.preference && availableWindows(result.preference.date, current, zone).includes(result.preference.window)
        ? result.preference.date : firstVisitDay(current, zone);
      setNow(current); setDate(selected); setMonth(selected.slice(0, 7));
      setWindow(result.preference && availableWindows(selected, current, zone).includes(result.preference.window)
        ? result.preference.window : availableWindows(selected, current, zone)[0]);
      setOpen(true);
    } catch (e) { if (active.current) setError(e instanceof Error ? e.message : 'Could not load visit options.'); }
    finally { if (active.current) setLoading(false); }
  }

  function close() {
    if (saving) return;
    modal.current?.close();
    setOpen(false); trigger.current?.focus();
  }

  async function save() {
    if (!options || saving) return;
    setSaving(true); setError('');
    try {
      const saved = await api.saveVisitPreference(residentId, ticket.id, { date, window, timeZone: options.timeZone });
      if (!active.current) return;
      setPreference(saved);
      modal.current?.close(); setOpen(false); trigger.current?.focus();
      await onSaved();
    } catch (e) { if (active.current) setError(e instanceof Error ? e.message : 'Could not save your preference.'); }
    finally { if (active.current) setSaving(false); }
  }

  if (['resolved', 'cancelled', 'awaiting resident confirmation'].includes(ticket.status)) return null;
  if (ticket.visitPriority === 'asap' || options?.priority === 'asap') return <section className={inline ? 'visit-preference-inline' : 'visit-preference-card'} aria-label="Visit priority"><strong>Prompt maintenance review needed</strong><p>Your request has been reported. Do not wait to choose a visit time; maintenance will coordinate access with you.</p></section>;
  const windows = options ? availableWindows(date, now, options.timeZone) : [];
  const first = month ? new Date(`${month}-01T12:00:00Z`) : null;
  const days = first ? new Date(first.getUTCFullYear(), first.getUTCMonth() + 1, 0).getDate() : 0;
  function changeMonth(amount: number) {
    if (!first) return;
    const next = new Date(first); next.setUTCMonth(next.getUTCMonth() + amount); setMonth(next.toISOString().slice(0, 7));
  }

  return <section className={inline ? 'visit-preference-inline' : 'visit-preference-card'} aria-label={inline ? `Preferred visit time for ${ticket.title}` : undefined} aria-labelledby={inline ? undefined : `${id}-heading`}>
    {!inline && <><h3 id={`${id}-heading`}>Preferred visit time</h3><p className="muted">{ticket.title}</p></>}
    {preference ? <><p role="status">{visitSummary(preference)}</p>{!inline && <p className="muted visit-preference-selected">{new Date(`${preference.date}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })} · {VISIT_WINDOWS.find(option => option.id === preference.window)?.hours} · {preference.timeZone}</p>}</>
      : !inline && <p>When would be a good time for maintenance to visit? Your request is already saved; you can choose later.</p>}
    <button ref={trigger} type="button" className="secondary visit-preference-trigger" disabled={disabled || loading} onClick={chooseTime}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7C4 5.89543 4.89543 5 6 5H18C19.10457 5 20 5.89543 20 7V19C20 20.10457 19.10457 21 18 21H6C4.89543 21 4 20.10457 4 19ZM8 3V5M16 3V5M4 9H20M8 13H8.01M8 17H8.01M12 13H12.01M12 17H12.01M16 13H16.01M16 17H16.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <span>{loading ? 'Loading dates…' : preference ? 'Change date and time preference' : 'Please select your date and time preference'}</span>
    </button>
    {error && !open && <p role="alert">{error}</p>}
    <dialog ref={modal} className="visit-dialog" aria-labelledby={`${id}-title`} onCancel={event => { event.preventDefault(); close(); }} onClose={() => { setOpen(false); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="visit-dialog-heading"><h2 id={`${id}-title`}>Preferred visit time</h2><p>Monday–Friday, 9 AM–5 PM</p></div>
      {open && options && first && <>
        <div className="visit-month"><button type="button" className="secondary" aria-label="Previous month" disabled={saving || month <= zonedDay(now, options.timeZone).slice(0, 7)} onClick={() => changeMonth(-1)}>‹</button><strong aria-live="polite">{first.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })}</strong><button type="button" className="secondary" aria-label="Next month" disabled={saving || month >= '2099-12'} onClick={() => changeMonth(1)}>›</button></div>
        <div className="visit-calendar" aria-label="Preferred date">
          {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(day => <span key={day} className="visit-weekday" aria-hidden="true">{day}</span>)}
          {Array.from({ length: first.getUTCDay() }, (_, index) => <span key={`blank-${index}`} />)}
          {Array.from({ length: days }, (_, index) => {
            const value = `${month}-${String(index + 1).padStart(2, '0')}`;
            const available = availableWindows(value, now, options.timeZone);
            const today = value === zonedDay(now, options.timeZone);
            return <button type="button" key={value} className={today ? 'visit-day-today' : undefined} aria-current={today ? 'date' : undefined} disabled={saving || !available.length} aria-pressed={date === value} aria-label={new Date(`${value}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })} onClick={() => { setDate(value); if (!available.includes(window)) setWindow(available[0]); }}>{index + 1}</button>;
          })}
        </div>
        <p className="visit-today-key"><span aria-hidden="true" /> Today</p>
        <fieldset disabled={saving} className="visit-windows"><legend>Preferred window</legend>{VISIT_WINDOWS.map(option => <label key={option.id}><input type="radio" name={`${id}-window`} value={option.id} checked={window === option.id} disabled={!windows.includes(option.id)} onChange={() => setWindow(option.id)} /><span>{option.label}<small>{option.hours}</small></span></label>)}</fieldset>
        {!windows.length && <p role="status">That window has passed. Choose another working day.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="visit-dialog-actions"><button type="button" className="secondary" disabled={saving} onClick={close}>Cancel</button><button type="button" disabled={saving || !windows.includes(window)} onClick={save}>{saving ? 'Saving…' : 'Save'}</button></div>
      </>}
    </dialog>
  </section>;
}
