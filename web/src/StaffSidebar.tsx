import { useEffect, useRef } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { SidebarIcon } from './ResidentSidebar';
import { ThemeToggle } from './ThemeToggle';
import type { Theme } from './ThemeToggle';
type Props = {
  open: boolean;
  mobileOpen: boolean;
  onCollapse: () => void;
  onMobileClose: () => void;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
};
const queuesIcon = 'M13 5h9m-9 7h9m-9 7h9M2 17.286 3.875 19S6.164 15.8 8 15m-3.12-5h.24c1.008 0 1.512 0 1.897-.196a1.8 1.8 0 0 0 .787-.787C8 8.632 8 8.128 8 7.12v-.24c0-1.008 0-1.512-.196-1.897a1.8 1.8 0 0 0-.787-.787C6.632 4 6.128 4 5.12 4h-.24c-1.008 0-1.512 0-1.897.196a1.8 1.8 0 0 0-.787.787C2 5.368 2 5.872 2 6.88v.24c0 1.008 0 1.512.196 1.897a1.8 1.8 0 0 0 .787.787C3.368 10 3.872 10 4.88 10';
const tipsIcon = 'M9 18h6m-5 3h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z';
function NavIcon({ path }: { path: string }) {
  return <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={path} /></svg>;
}
// Staff navigation. Reuses the resident sidebar markup and styles; links only to staff pages that exist.
export function StaffSidebar({ open, mobileOpen, onCollapse, onMobileClose, theme, onThemeChange }: Props) {
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (mobileOpen && !drawer.current?.open) drawer.current?.showModal();
    else if (!mobileOpen && drawer.current?.open) drawer.current.close();
  }, [mobileOpen]);
  function contents(mobile: boolean) {
    return <>
      <div className="resident-sidebar-heading">
        <Link to="/staff" className="resident-brand" aria-label="Resolve staff dashboard" onClick={onMobileClose}><span className="resident-brand-mark" aria-hidden="true">◈</span><span>Resolve</span></Link>
        <button type="button" className="resident-sidebar-close" aria-label={mobile ? 'Close navigation' : 'Collapse navigation'} onClick={mobile ? onMobileClose : onCollapse}><SidebarIcon /></button>
      </div>
      <div className="resident-sidebar-scroll">
        <nav className="resident-primary-nav" aria-label="Staff navigation">
          <NavLink to="/staff" end onClick={onMobileClose}><NavIcon path={queuesIcon} /><span>Queues</span></NavLink>
          <NavLink to="/staff/tips" onClick={onMobileClose}><NavIcon path={tipsIcon} /><span>Tip feedback</span></NavLink>
        </nav>
      </div>
      <section className="resident-sidebar-footer" aria-label="Staff workspace">
        <div className="resident-appearance"><div><span>Appearance</span><span className="resident-appearance-value">{theme === 'light' ? 'Light mode' : 'Dark mode'}</span></div><ThemeToggle theme={theme} onChange={onThemeChange} /></div>
      </section>
    </>;
  }
  return <>
    <aside id="staff-navigation" className="resident-sidebar" hidden={!open} aria-label="Staff workspace navigation">{contents(false)}</aside>
    <dialog id="staff-mobile-navigation" className="resident-sidebar-drawer" ref={drawer} aria-label="Staff workspace navigation" onClose={onMobileClose} onClick={event => { if (event.target === event.currentTarget) onMobileClose(); }}><div className="resident-sidebar-drawer-content">{contents(true)}</div></dialog>
  </>;
}
