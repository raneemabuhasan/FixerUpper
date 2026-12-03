import { NavLink } from 'react-router-dom';

export function ResidentNavLinks({ onNavigate }: { onNavigate: () => void }) {
  return <nav className="resident-primary-nav" aria-label="Resident navigation">
      <NavLink to="/app" end onClick={onNavigate}>
        <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <path d="M5 2h2c.465 0 .697 0 .891.03A2.5 2.5 0 0 1 9.97 4.11c.03.193.03.425.03.89s0 .697-.03.891A2.5 2.5 0 0 1 7.89 7.97C7.697 8 7.465 8 7 8H5c-.465 0-.697 0-.891-.03A2.5 2.5 0 0 1 2.03 5.89C2 5.697 2 5.465 2 5s0-.697.03-.891A2.5 2.5 0 0 1 4.11 2.03C4.303 2 4.535 2 5 2m1 10c1.4 0 2.1 0 2.635.273a2.5 2.5 0 0 1 1.092 1.092C10 13.9 10 14.6 10 16v2c0 1.4 0 2.1-.273 2.635a2.5 2.5 0 0 1-1.092 1.092C8.1 22 7.4 22 6 22s-2.1 0-2.635-.273a2.5 2.5 0 0 1-1.093-1.092C2 20.1 2 19.4 2 18v-2c0-1.4 0-2.1.272-2.635a2.5 2.5 0 0 1 1.093-1.092C3.9 12 4.6 12 6 12M18 2c1.4 0 2.1 0 2.635.272a2.5 2.5 0 0 1 1.092 1.093C22 3.9 22 4.6 22 6v2c0 1.4 0 2.1-.273 2.635a2.5 2.5 0 0 1-1.092 1.092C20.1 12 19.4 12 18 12s-2.1 0-2.635-.273a2.5 2.5 0 0 1-1.092-1.092C14 10.1 14 9.4 14 8V6c0-1.4 0-2.1.273-2.635a2.5 2.5 0 0 1 1.092-1.093C15.9 2 16.6 2 18 2m-1 14h2c.465 0 .697 0 .891.03a2.5 2.5 0 0 1 2.078 2.079c.031.194.031.426.031.891s0 .697-.03.891a2.5 2.5 0 0 1-2.079 2.078C19.697 22 19.465 22 19 22h-2c-.465 0-.697 0-.891-.03a2.5 2.5 0 0 1-2.078-2.079C14 19.697 14 19.465 14 19s0-.697.03-.891a2.5 2.5 0 0 1 2.079-2.078C16.303 16 16.535 16 17 16" />
        </svg>
        <span>Dashboard</span>
      </NavLink>
      <NavLink to="/app/requests" onClick={onNavigate}>
        <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <path d="M13 5h9m-9 7h9m-9 7h9M2 17.286 3.875 19S6.164 15.8 8 15m-3.12-5h.24c1.008 0 1.512 0 1.897-.196a1.8 1.8 0 0 0 .787-.787C8 8.632 8 8.128 8 7.12v-.24c0-1.008 0-1.512-.196-1.897a1.8 1.8 0 0 0-.787-.787C6.632 4 6.128 4 5.12 4h-.24c-1.008 0-1.512 0-1.897.196a1.8 1.8 0 0 0-.787.787C2 5.368 2 5.872 2 6.88v.24c0 1.008 0 1.512.196 1.897a1.8 1.8 0 0 0 .787.787C3.368 10 3.872 10 4.88 10" />
        </svg>
        <span>My requests</span>
      </NavLink>
  </nav>;
}
