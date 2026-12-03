import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { SelfHelpSummary } from '../../shared/assistant';
import { api } from './api';
import './StaffTipsPage.css';

// Staff view of "while you wait" tip feedback: which tips residents find helpful,
// and how many requests residents closed themselves with them.
export function StaffTipsPage() {
  const [summary, setSummary] = useState<SelfHelpSummary | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    setError('');
    try {
      setSummary(await api.selfHelpSummary());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load tip feedback.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  const totals = summary?.guides.reduce((t, g) => ({
    helpful: t.helpful + g.helpful, notHelpful: t.notHelpful + g.notHelpful, fixedIt: t.fixedIt + g.fixedIt, requestsClosed: t.requestsClosed + g.requestsClosed,
  }), { helpful: 0, notHelpful: 0, fixedIt: 0, requestsClosed: 0 });

  return <main className="staff-tips">
    <header className="staff-tips-header">
      <Link to="/" className="brand">◈ resolve</Link>
      <Link to="/staff" className="muted">← Staff dashboard</Link>
      <span className="staff-tips-badge">STAFF</span>
    </header>
    <section className="card" aria-labelledby="staff-tips-title">
      <div className="staff-tips-title-row">
        <h1 id="staff-tips-title">While-you-wait tips</h1>
        <button type="button" className="secondary" disabled={loading} onClick={load}>{loading ? 'Refreshing…' : 'Refresh'}</button>
      </div>
      <p className="muted">How residents rated each tip, and how many requests they closed themselves after trying it.</p>
      {error && <p role="alert" className="notice">{error}</p>}
      {summary && totals && <>
        <div className="staff-tips-stats">
          <div><strong>{totals.requestsClosed}</strong><span>Requests closed by residents</span></div>
          <div><strong>{totals.helpful + totals.fixedIt}</strong><span>Helpful or fixed it</span></div>
          <div><strong>{totals.notHelpful}</strong><span>Not helpful</span></div>
          <div><strong>{summary.checkIns.sent} / {summary.checkIns.scheduled}</strong><span>Check-ins sent / scheduled</span></div>
          <div><strong>{summary.residentsWithTipsOff}</strong><span>Residents with tips off</span></div>
        </div>
        <div className="staff-tips-table-wrap">
          <table className="staff-tips-table">
            <caption className="visually-hidden">Feedback per tip</caption>
            <thead><tr>
              <th scope="col">Tip</th>
              <th scope="col">Helpful</th>
              <th scope="col">Not helpful</th>
              <th scope="col">Fixed it</th>
              <th scope="col">Requests closed</th>
            </tr></thead>
            <tbody>{summary.guides.map(g => <tr key={g.guideId}>
              <th scope="row">{g.title}</th>
              <td>{g.helpful}</td>
              <td>{g.notHelpful}</td>
              <td>{g.fixedIt}</td>
              <td>{g.requestsClosed}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p className="muted staff-tips-note">"Fixed it" without a closed request means the resident fixed it before a request was filed.</p>
      </>}
    </section>
  </main>;
}
