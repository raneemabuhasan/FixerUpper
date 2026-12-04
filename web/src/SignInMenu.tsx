import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

const options = [
  { title: 'Resident', description: 'Report an issue and track your requests', to: '/signin', icon: 'M3 10 12 3l9 7M5 9v12h14V9M9 21v-8h6v8' },
  { title: 'Maintenance', description: 'Manage requests and maintenance work', to: '/staff/signin', icon: 'M3 16v-3a9 9 0 0 1 7-8m4 0a9 9 0 0 1 7 8v3M10 11V5a2 2 0 0 1 4 0v6M3 16h18a1 1 0 0 1 1 1v2H2v-2a1 1 0 0 1 1-1Z' },
];

export function SignInMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const focusLast = useRef(false);
  const id = useId();
  const location = useLocation();

  useEffect(() => { setOpen(false); }, [location.key]);
  useEffect(() => {
    if (!open) return;
    const items = root.current?.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]');
    items?.[focusLast.current ? items.length - 1 : 0]?.focus();
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  return <div className="landing-signin" ref={root} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
  }} onKeyDown={event => {
    if (event.key === 'Escape' && open) {
      event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    if (!open) {
      focusLast.current = event.key === 'ArrowUp' || event.key === 'End';
      setOpen(true);
      return;
    }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]'));
    const current = items.indexOf(document.activeElement as HTMLAnchorElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  }}>
    <button ref={trigger} type="button" className="button landing-signin-trigger" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => { focusLast.current = false; setOpen(value => !value); }}>
      Sign in <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    {open && <div id={id} className="landing-signin-menu" role="menu" aria-label="Choose your sign-in role">
      {options.map(option => <Link key={option.to} to={option.to} role="menuitem" tabIndex={-1} className="landing-signin-option" onClick={() => setOpen(false)}>
        <span className="landing-signin-icon" aria-hidden="true"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={option.icon} /></svg></span>
        <span className="landing-signin-copy"><strong>{option.title}</strong><span>{option.description}</span></span>
      </Link>)}
    </div>}
  </div>;
}
