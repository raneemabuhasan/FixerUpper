import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from './api';
import type { StaffMember } from './api';

// Demo-only staff sign-in: pick a synthetic staff member. There is no password or real authentication.
export function StaffSignin() {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [staffId, setStaffId] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const nav = useNavigate();

  async function load() {
    setLoading(true);
    setError('');
    try {
      const people = await api.staffList();
      setStaff(people);
      setStaffId(current => current || ((people.find(p => p.role === 'technician') ?? people[0])?.id ?? ''));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load staff.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  return <main className="signin auth-page">
    <Link className="brand" to="/">◈ resolve</Link>
    <div className="auth-layout">
      <article className="auth-shell" aria-labelledby="staff-signin-title">
        <div className="auth-inner">
          <div className="auth-heading">
            <span className="auth-badge">STAFF WORKSPACE</span>
            <h1 id="staff-signin-title">Staff sign in.</h1>
            <p>Manage maintenance requests and follow-ups.</p>
          </div>
          <form className="auth-form" onSubmit={event => event.preventDefault()} aria-describedby="staff-auth-availability">
            <label htmlFor="staff-signin-email">Email address</label>
            <div className="auth-input">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 5h18v14H3ZM3 5l9 8 9-8" /></svg>
              <input id="staff-signin-email" type="email" placeholder="you@example.com" autoComplete="username" disabled />
            </div>
            <div className="auth-label-row"><label htmlFor="staff-signin-password">Password</label></div>
            <div className="auth-input">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="3" /><path d="M8 10V6a4 4 0 0 1 8 0v4" /></svg>
              <input id="staff-signin-password" type="password" placeholder="Enter your password" autoComplete="current-password" disabled />
            </div>
            <button className="auth-submit" type="submit" disabled>Sign in</button>
            <p id="staff-auth-availability" className="auth-availability">Account sign-in is coming soon. Explore the demo below.</p>
          </form>
          <div className="auth-demo">
            <div className="auth-divider"><span>Explore the staff demo</span></div>
            <form onSubmit={event => {
              event.preventDefault();
              if (!staffId) return;
              sessionStorage.setItem('staff', staffId);
              nav('/staff');
            }}>
              <label htmlFor="demo-staff">Demo staff member</label>
              <select id="demo-staff" value={staffId} onChange={event => setStaffId(event.target.value)} disabled={!staff.length}>
                {staff.map(s => <option value={s.id} key={s.id}>{s.name} · {s.role}</option>)}
              </select>
              {error && <p role="alert" className="auth-availability">{error} <button type="button" className="auth-text-button" onClick={load}>Retry</button></p>}
              {loading && !error && <p className="auth-availability" role="status">Loading staff…</p>}
              <button className="auth-demo-submit" type="submit" disabled={!staffId}>Continue to dashboard</button>
            </form>
          </div>
        </div>
        <div className="auth-footer">Are you a resident? <Link to="/signin">Resident sign in</Link></div>
      </article>
      <p className="auth-footnote">Sample staff only. No password required for the demo.</p>
    </div>
  </main>;
}
