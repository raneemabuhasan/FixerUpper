import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { Resident } from '../../shared/types';
import { ProfileMenu } from './ProfileMenu';
import type { ResidentChatSummary } from '../../shared/assistant';
import { api } from './api';
import { chatDay } from './chatDates';
import { LocalTime } from './LocalTime';
import { ResidentNavLinks } from './ResidentNavLinks';
import { ThemeToggle } from './ThemeToggle';
import type { Theme } from './ThemeToggle';

type Props = {
  resident: Resident;
  onSignOut: () => void;
  open: boolean;
  mobileOpen: boolean;
  onCollapse: () => void;
  onMobileClose: () => void;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  revision: number;
  disabled: boolean;
};

export function SidebarIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></svg>;
}

export function ResidentSidebar({ resident, onSignOut, open, mobileOpen, onCollapse, onMobileClose, theme, onThemeChange, revision, disabled }: Props) {
  const residentId = resident.id;
  const location = useLocation();
  const selectedId = location.pathname === '/app/new' ? new URLSearchParams(location.search).get('chat') : null;
  const [chats, setChats] = useState<ResidentChatSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [historyExpanded, setHistoryExpanded] = useState(true);
  const [now, setNow] = useState(() => new Date());
  const drawer = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let active = true;
    api.chats(residentId).then(result => {
      if (active) { setChats(result); setError(''); }
    }).catch(e => {
      if (active) setError(e instanceof Error ? e.message : 'Could not load recent chats.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [residentId, revision, retry]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (mobileOpen && !drawer.current?.open) drawer.current?.showModal();
    else if (!mobileOpen && drawer.current?.open) drawer.current.close();
  }, [mobileOpen]);

  function contents(mobile: boolean) {
    const historyId = mobile ? 'mobile-recent-chats' : 'sidebar-recent-chats';
    return <>
      <div className="resident-sidebar-heading">
        <Link to="/app" className="resident-brand" aria-label="Resolve resident dashboard" onClick={onMobileClose}><span className="resident-brand-mark" aria-hidden="true">◈</span><span>Resolve</span></Link>
        <button type="button" className="resident-sidebar-close" aria-label={mobile ? 'Close navigation' : 'Collapse navigation'} onClick={mobile ? onMobileClose : onCollapse}><SidebarIcon /></button>
      </div>
      <div className="resident-sidebar-scroll">
        <section className="resident-sidebar-account" aria-label="Resident workspace">
          <ProfileMenu resident={resident} onSignOut={onSignOut} />
        </section>
        <ResidentNavLinks onNavigate={onMobileClose} />
        <Link to="/app/new" className="resident-sidebar-new" onClick={event => { if (disabled) event.preventDefault(); else onMobileClose(); }} aria-disabled={disabled || undefined}><span aria-hidden="true">＋</span> New request</Link>
        <section className="resident-sidebar-history" aria-label="Recent chats">
          <button type="button" className="resident-history-trigger" aria-expanded={historyExpanded} aria-controls={historyId} onClick={() => setHistoryExpanded(value => !value)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" /></svg>
            <span>Recent chats</span><svg className="resident-history-chevron" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d={historyExpanded ? 'm5 12 5-5 5 5' : 'm5 8 5 5 5-5'} /></svg>
          </button>
          <div id={historyId} hidden={!historyExpanded}>
            {loading ? <p role="status" className="resident-sidebar-message">Loading chats…</p> : error ? <div role="alert" className="resident-sidebar-message"><p>{error}</p><button type="button" className="link-button" onClick={() => setRetry(value => value + 1)}>Try again</button></div>
              : chats.length === 0 ? <p className="resident-sidebar-message">Your conversations will appear here after your first message.</p>
                : <nav aria-label="Recent maintenance chats">{['Today', 'Yesterday', 'Earlier'].map(group => {
                  const items = chats.filter(chat => chatDay(chat.updatedAt, now) === group);
                  return items.length ? <div className="resident-chat-group" key={group}><h3>{group}</h3>{items.map(chat => <Link key={chat.id} to={`/app/new?chat=${encodeURIComponent(chat.id)}`} state={{ reopenChat: true }} className={`resident-chat-link${selectedId === chat.id ? ' is-selected' : ''}`} aria-current={selectedId === chat.id ? 'page' : undefined} aria-disabled={disabled || undefined} onClick={event => { if (disabled) event.preventDefault(); else onMobileClose(); }}>
                    <span className="resident-chat-title">{chat.title}</span><span className="resident-chat-time"><LocalTime at={chat.updatedAt} relative />{chat.demo && ' · Demo'}</span>
                  </Link>)}</div> : null;
                })}</nav>}
          </div>
        </section>
      </div>
      <section className="resident-sidebar-footer" aria-label="Resident workspace">
        <div className="resident-appearance"><div><span>Appearance</span><span className="resident-appearance-value">{theme === 'light' ? 'Light mode' : 'Dark mode'}</span></div><ThemeToggle theme={theme} onChange={onThemeChange} /></div>
      </section>
    </>;
  }

  return <>
    <aside id="resident-navigation" className="resident-sidebar" hidden={!open} aria-label="Resident workspace navigation">{contents(false)}</aside>
    <dialog id="resident-mobile-navigation" className="resident-sidebar-drawer" ref={drawer} aria-label="Resident workspace navigation" onClose={onMobileClose} onClick={event => { if (event.target === event.currentTarget) onMobileClose(); }}><div className="resident-sidebar-drawer-content">{contents(true)}</div></dialog>
  </>;
}
