import { useEffect, useId, useRef, useState } from 'react';
import type { StaffMember } from './api';
import type { Theme } from './ThemeToggle';
import { Avatar } from './Avatar';

const icons = {
  profile: 'M20 21v-2a7 7 0 0 0-14 0v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
  logout: 'M9 3H4v18h5m5-14 5 5-5 5m-6-5h13',
};

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>;
}

type Panel = 'profile' | 'settings';

const roleLabel = (role: StaffMember['role']) => role === 'manager' ? 'Manager' : 'Technician';

// Account menu for the staff dashboard. Same behavior and styling as the resident ProfileMenu,
// limited to Profile, Settings and Sign out. Demo only: there is no real account or authentication.
export function StaffProfileMenu({ staff, theme, onThemeChange, onSignOut }: {
  staff: StaffMember | null;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  onSignOut: () => void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const name = staff?.name ?? 'Staff';

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  useEffect(() => {
    if (panel) dialog.current?.showModal();
  }, [panel]);

  function showPanel(next: Panel) {
    setOpen(false);
    setPanel(next);
  }

  return <div className="profile staff-profile" ref={root}>
    <button ref={trigger} type="button" className="avatar" aria-label={`${name}'s account menu`} aria-haspopup="menu" aria-expanded={open} aria-controls={`${id}-menu`} onClick={() => setOpen(!open)} onKeyDown={event => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setOpen(true);
      }
      if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false); }
    }}><Avatar name={name} /></button>
    {open && <div className="account-menu" id={`${id}-menu`} role="menu" aria-label="My account" onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
      if (event.key === 'Tab') setOpen(false);
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }}>
      <div className="account-menu-heading"><b>{name}</b><span>{staff ? roleLabel(staff.role) : 'Staff'} · Staff account</span></div>
      <button type="button" role="menuitem" onClick={() => showPanel('profile')}><Icon name="profile" />Profile</button>
      <button type="button" role="menuitem" onClick={() => showPanel('settings')}><Icon name="settings" />Settings</button>
      <div role="separator" className="account-menu-separator" />
      <button type="button" role="menuitem" onClick={() => { setOpen(false); onSignOut(); }}><Icon name="logout" />Sign out</button>
    </div>}
    <dialog ref={dialog} className="account-dialog" aria-labelledby={`${id}-title`} onClose={() => { setPanel(null); trigger.current?.focus(); }}>
      <div className="account-dialog-heading">
        <h2 id={`${id}-title`}>{panel === 'profile' ? 'Staff profile' : 'Settings'}</h2>
        <button type="button" className="dialog-close" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
      </div>
      {panel === 'profile' && <>
        <div className="profile-identity"><Avatar name={name} /><div><b>{name}</b><p>{staff ? roleLabel(staff.role) : 'Staff'}</p></div></div>
        <dl className="profile-fields"><dt>Staff name</dt><dd>{name}</dd><dt>Role</dt><dd>{staff ? roleLabel(staff.role) : 'Staff'}</dd><dt>Account type</dt><dd>Demo staff</dd></dl>
        <p className="muted">Profile editing will be available when accounts are connected.</p>
      </>}
      {panel === 'settings' && <>
        <label htmlFor={`${id}-theme`}>Appearance</label>
        <select id={`${id}-theme`} value={theme} onChange={event => onThemeChange(event.target.value as Theme)}><option value="light">Light mode</option><option value="dark">Dark mode</option></select>
        <p className="muted">Your appearance preference is saved in this browser.</p>
      </>}
    </dialog>
  </div>;
}
