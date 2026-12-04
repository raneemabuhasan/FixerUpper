import { VisitPreferenceCard, VisitPreferenceDetails } from './VisitPreference';
import { SignInMenu } from './SignInMenu';
import { submissionTime } from './timeFormatting';
import { LocalDate, LocalTime } from './LocalTime';
import { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Link, useNavigate, useParams, useSearchParams, useLocation, Navigate } from 'react-router-dom';
import { api, residents } from './api';
import { ChatWorkspace } from './ChatWorkspace';
import { ResidentSidebar, SidebarIcon } from './ResidentSidebar';
import type { Ticket } from '../../shared/types';
import './style.css';
import { CaretSwap } from './components/ui/caret-swap';
import { SunwashBackground } from './components/ui/sunwash-background';
import { BarChart } from './components/ui/bar-chart';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from './components/ui/accordion';
import { Flag, RouteIcon, UserCheckCorner } from './components/StepIcons';
import type { ChartPoint, ChartSeries } from './components/ui/chart';
import { RepairRating, Stars } from './RepairRating';
import { RequestProgress } from './RequestProgress';
import { RequestList } from './RequestList';
import { RequestTabs } from './RequestTabs';
import { Signin } from './Signin';
import { StaffTipsPage } from './StaffTipsPage';
import { StaffDashboard } from './StaffDashboard';
import { StaffSignin } from './StaffSignin';
import { ActivityTimeline } from './ActivityTimeline';
import { getSavedTheme } from './ThemeToggle';
import type { Theme } from './ThemeToggle';

const heroSubtitle = 'Home maintenance, with follow-through. A little more peace of mind.';
// Memory lasts for this document only; a reload starts a fresh introduction.
let heroIntroShown = false;
const stepIcons = [Flag, RouteIcon, UserCheckCorner];

// Buildium's 2026 Renters' Survey: selected online portal priorities.
// https://www.buildium.com/resource/2026-renters-report/
const portalPriorities: ChartPoint[] = [
  { label: 'Communication', fullLabel: 'Easy communication with their manager', renters: 36 },
  { label: 'Everything together', fullLabel: 'Having everything in one place', renters: 36 },
  { label: 'Request tracking', fullLabel: 'Submitting and tracking work orders', renters: 31 },
];
const portalSeries: ChartSeries[] = [{ key: 'renters', label: 'Renters', color: 'blue' }];

function HeroSubtitle({ animate }: { animate: boolean }) {
  const [ready, setReady] = useState(!animate);

  useEffect(() => {
    if (!animate) return;
    const timer = setTimeout(() => setReady(true), 1100);
    return () => clearTimeout(timer);
  }, [animate]);

  if (!animate) return <p className="hero-subtitle is-ready">{heroSubtitle}</p>;

  return <CaretSwap
    className={`hero-subtitle${ready ? ' is-ready' : ''}`}
    fromText=""
    toText={heroSubtitle}
    paused={!ready}
    duration={3200}
    size="sm"
  />;
}

function Landing() {
  const [playHeroIntro] = useState(() => !heroIntroShown);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState('');
  const menuButton = useRef<HTMLButtonElement>(null);
  const landingRef = useRef<HTMLElement>(null);

  useEffect(() => {
    heroIntroShown = true;
  }, []);

  useEffect(() => {
    const root = landingRef.current;
    if (!root) return;
    const sections = Array.from(root.querySelectorAll<HTMLElement>('section[id]'));
    let frame = 0;
    const updateActiveSection = () => {
      frame = 0;
      const headerHeight = root.querySelector('header')?.getBoundingClientRect().height ?? 0;
      const readingLine = headerHeight + (window.innerHeight - headerHeight) * 0.25;
      let current = '';
      sections.forEach(section => {
        if (section.getBoundingClientRect().top <= readingLine) current = section.id;
      });
      if (window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
        current = sections.at(-1)?.id ?? current;
      }
      setActiveSection(current);
    };
    const scheduleUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(updateActiveSection);
    };
    updateActiveSection();
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
    };
  }, []);

  useEffect(() => {
    const root = landingRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;

    const targets = Array.from(root.querySelectorAll<HTMLElement>(
      'section[id] > small, section[id] > h2, .steps > article, .landing-info > p, .help-accordion > [data-slot="accordion-item"], .about-copy > *, .about-chart-panel'
    ));
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.1 });

    targets.forEach(target => {
      const index = Array.from(target.parentElement?.children ?? []).indexOf(target);
      target.style.setProperty('--reveal-delay', `${Math.min(index, 3) * 80}ms`);
      target.classList.add('landing-reveal');
      observer.observe(target);
    });

    return () => {
      observer.disconnect();
      targets.forEach(target => {
        target.classList.remove('landing-reveal', 'is-visible');
        target.style.removeProperty('--reveal-delay');
      });
    };
  }, []);

  return (<main ref={landingRef} className="landing">
    <header onKeyDown={event => {
      if (event.key === 'Escape' && menuOpen) {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    }}>
      <Link to="/" className="brand">◈ resolve</Link>
      <button
        ref={menuButton}
        className="landing-menu-toggle"
        type="button"
        aria-expanded={menuOpen}
        aria-controls="landing-navigation"
        onClick={() => setMenuOpen(open => !open)}
      >
        <span aria-hidden="true">{menuOpen ? '✕' : '☰'}</span>
        {menuOpen ? 'Close' : 'Menu'}
      </button>
      <nav id="landing-navigation" className={`landing-nav${menuOpen ? ' is-open' : ''}`} aria-label="Main navigation" onClick={event => { if ((event.target as Element).closest('a')) setMenuOpen(false); }}>
        <a href="#how" aria-current={activeSection === 'how' ? 'location' : undefined}>How it works</a>
        <a href="#about" aria-current={activeSection === 'about' ? 'location' : undefined}>About</a>
        <a href="#help" aria-current={activeSection === 'help' ? 'location' : undefined}>Help</a>
        <SignInMenu />
      </nav>
    </header>
    <section className={`hero${playHeroIntro ? '' : ' hero--still'}`}>
      <h1>
        {['Report.', 'Track.', 'Resolve.'].map((w, i) => <span key={w} style={{ animationDelay: `${i * .45}s` }}>
          {w}</span>)}</h1>
      <HeroSubtitle animate={playHeroIntro} />
    </section>

    <section id="how">
      <small>A CLEARER PATH TO FIXED</small>
      <h2>From the first report
        <br />
        to the final “all good.”</h2>
      <div className="steps">
        {['Report your issue', 'Track every update', 'Resolve your request'].map((s, i) => {
          const StepIcon = stepIcons[i];
          return <article key={s}>
          <div className="step-card">
          <div className="step-card-heading">
            <h3>{s}</h3>
            <StepIcon className="step-card-icon" aria-hidden="true" focusable="false" />
          </div>
          <p>
            {['Tell us what’s happening and where it needs attention. Resolve helps gather the details so your maintenance request starts with a clear picture of the problem.', 'Follow your request from the first report through the repair. See status changes, visit notes, and next steps together, so you know where things stand.', 'Once maintenance reports the work complete, you make the final check. Confirm the repair worked, or let us know what’s still wrong so your request stays open for follow-up.'][i]}</p>
          </div>
        </article>;
        })}</div>
    </section>
    <section id="about" className="landing-info about-section" aria-labelledby="about-heading">
      <SunwashBackground spacing={80} opacity={0.22} color="#5288ec" />
      <small>ABOUT RESOLVE</small>
      <h2 id="about-heading">Fixed means it works for you.</h2>
      <div className="about-layout">
        <div className="about-copy">
          <p>Reporting a problem should be the start of a solution. Waiting without updates, repeating the details, and wondering whether a repair is really finished can make a simple request feel like a full-time job.</p>
          <p>Resolve gives residents one place to report an issue, follow its progress, and see what happens next. The details, visit notes, and activity stay with the request, so there’s a clear thread from the first report to the final check.</p>
          <p>A worker’s completion report starts that final check. You confirm the repair worked before the request closes. If something’s still wrong, it stays open for follow-up.</p>
        </div>
        <div className="about-chart-panel">
          <BarChart
            data={portalPriorities}
            series={portalSeries}
            variant="grouped"
            domain={[0, 100]}
            caption="What residents want from their portal"
            yAxisLabel="Renters who selected this feature (%)"
            legendLabel="Share of renters"
          />
          <p className="about-chart-note">Selected survey responses shown. Renters could choose more than one feature.</p>
          <p className="about-chart-source">Source: <a href="https://www.buildium.com/resource/2026-renters-report/" target="_blank" rel="noreferrer">Buildium’s 2026 Renters’ Report</a> · Survey of 1,500 U.S. renters, spring 2026.</p>
        </div>
      </div>
    </section>
    <section id="help" className="landing-info">
      <small>HELP &amp; FAQ</small>
      <h2>Your questions, answered.</h2>
      <Accordion className="help-accordion" type="single" collapsible appearance="faq">
        <AccordionItem value="report">
          <AccordionTrigger><span className="v-acc__summary">How do I report an issue?</span></AccordionTrigger>
          <AccordionContent><div className="v-acc__detail"><p>Sign in to the resident demo, choose New request, and describe the issue. Answer any follow-up questions, and the assistant will submit your request.</p></div></AccordionContent>
        </AccordionItem>
        <AccordionItem value="repair">
          <AccordionTrigger><span className="v-acc__summary">What if the repair didn’t work?</span></AccordionTrigger>
          <AccordionContent><div className="v-acc__detail"><p>Open the request awaiting your confirmation and choose “No, still an issue.” It stays open, and the next step is for maintenance to review your feedback.</p></div></AccordionContent>
        </AccordionItem>
        <AccordionItem value="track">
          <AccordionTrigger><span className="v-acc__summary">Where can I track my request?</span></AccordionTrigger>
          <AccordionContent><div className="v-acc__detail"><p>Go to My requests in your resident workspace. Open a request to see its status, activity timeline, and what happens next.</p></div></AccordionContent>
        </AccordionItem>
        <AccordionItem value="demo">
          <AccordionTrigger><span className="v-acc__summary">Is this connected to my building?</span></AccordionTrigger>
          <AccordionContent><div className="v-acc__detail"><p>This is a demo with sample residents and requests stored in the demo database. It does not send reports to a real maintenance team.</p></div></AccordionContent>
        </AccordionItem>
      </Accordion>
    </section>
  </main>);
}

function Workspace() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestView = searchParams.get('view') === 'history' ? 'history' : 'current';
  const [theme, setTheme] = useState<Theme>(getSavedTheme);
  function changeTheme(next: Theme) {
    setTheme(next);
    try { localStorage.setItem('resolve-theme', next); } catch { /* Keep the current session usable. */ }
  }
  const nav = useNavigate();
  const { id } = useParams();
  const residentId = sessionStorage.getItem('resident');
  const resident = residents.find(r => r.id === residentId);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const loadVersion = useRef(0);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isMobileNav, setIsMobileNav] = useState(() => window.matchMedia('(max-width: 850px)').matches);
  const [chatRevision, setChatRevision] = useState(0);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 850px)');
    const update = () => { setIsMobileNav(media.matches); if (!media.matches) setMobileNavOpen(false); };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const { pathname: path } = useLocation();
  async function load() {
    if (!residentId) return;
    const version = ++loadVersion.current;
    try {
      const next = await api.list(residentId);
      if (version !== loadVersion.current) return;
      setTickets(next);
      setError('');
    }
    catch (e) {
      if (version === loadVersion.current)
        setError(e instanceof Error ? e.message : 'Could not load requests. Please retry.');
    }
    finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }
  useEffect(() => {
    setTickets([]);
    setLoading(true);
    load();
    const timer = setInterval(load, 5000);
    return () => { clearInterval(timer); ++loadVersion.current; };
  }, [residentId]);
  if (!resident)
    return <Navigate to="/signin" />;
  const selected = tickets.find(t => t.id === id);
  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setActionError('');
    try {
      await fn();
      await load();
    }
    catch (e) {
      setActionError(e instanceof Error ? e.message : 'Something went wrong. Please retry.');
    }
    finally {
      setBusy(false);
    }
  }
  const sorted = [...tickets].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const current = sorted.filter(t => t.status !== 'resolved' && t.status !== 'cancelled');
  const history = sorted.filter(t => t.status === 'resolved' || t.status === 'cancelled');
  const viewTickets = requestView === 'current' ? current : history;
  const list = viewTickets.filter(t => `${t.title} ${t.id}`.toLowerCase().includes(query.trim().toLowerCase()));
  const ticketRows = (items: Ticket[], emptyMessage = 'No current requests.', dashboard = false) => items.length ? items.map(t => <Link className="ticket" key={t.id} to={`/app/requests/${t.id}`}>
    <div>
      <h3>
        {t.title}</h3>
      {!dashboard && <p className="ticket-report-summary"><span>Reported:</span> {t.description}</p>}
      {dashboard && <p>{t.location}</p>}
      <p className="muted">Updated <LocalTime at={t.updatedAt} /></p>
      {t.rating && <Stars value={t.rating.stars} size="sm" />}
    </div>
    <span className={'badge ' + (t.status === 'resolved' ? 'green status-resolved' : t.status === 'submitted' ? 'status-submitted' : t.status === 'cancelled' ? 'status-cancelled' : '')}>
      {t.status}</span>
  </Link>) :
    <p className="empty">{emptyMessage}</p>;
  return (<div className={`workspace${sidebarOpen ? ' sidebar-open' : ' sidebar-collapsed'}`} data-theme={theme}>
    <ResidentSidebar key={resident.id} resident={resident} onSignOut={() => { setMobileNavOpen(false); sessionStorage.removeItem('resident'); nav('/', { replace: true }); }} open={sidebarOpen} mobileOpen={mobileNavOpen} onCollapse={() => setSidebarOpen(false)} onMobileClose={() => setMobileNavOpen(false)} theme={theme} onThemeChange={changeTheme} revision={chatRevision} disabled={busy} />
    <div className="workspace-body">
      <header className={path === '/app/new' ? 'chat-header' : undefined}>
        {(isMobileNav || !sidebarOpen) && <button type="button" className="resident-nav-toggle" aria-label="Toggle navigation" aria-expanded={isMobileNav ? mobileNavOpen : sidebarOpen} aria-controls={isMobileNav ? 'resident-mobile-navigation' : 'resident-navigation'} onClick={() => isMobileNav ? setMobileNavOpen(true) : setSidebarOpen(value => !value)}><SidebarIcon /></button>}
        <div className="overview-meta workspace-date">
          <LocalDate />
          <span className="unit-badge">Unit {resident.unit}</span>
        </div>
        <div className="search-field">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M18.144 18.15 22 22m-1.218-10.625c0 2.486-.99 4.871-2.75 6.63a9.4 9.4 0 0 1-13.281 0 9.367 9.367 0 0 1 0-13.26 9.4 9.4 0 0 1 13.28 0 9.37 9.37 0 0 1 2.75 6.63" />
          </svg>
        <input aria-label="Search requests" placeholder="Search your requests…" value={query} onChange={e => {
          setQuery(e.target.value);
          if (path !== '/app/requests')
            nav('/app/requests');
        }} />
        </div>
        {path !== '/app/new' && <Link className="button" to="/app/new">＋ New request</Link>}

      </header>
      <main className={`content${path === '/app' ? ' overview-content' : path === '/app/new' ? ' chat-content' : ''}`}>
        {actionError && <div role="alert" className="notice">{actionError}<button onClick={() => setActionError('')}>Dismiss</button></div>}
        {error &&
          <div role="alert" className="notice">
            {error}
            <button onClick={load}>Retry</button>
          </div>}
        {loading ?
          <p>Loading your workspace…</p>
          : path === '/app/new' ?
            <ChatWorkspace key={residentId} residentId={residentId!} onSaved={async () => { await load(); setChatRevision(value => value + 1); }} onBusyChange={setBusy} disabled={busy} />
            : id ? selected ?
              <>
                <div className="request-detail-header">
                  <Link className="request-back" to="/app/requests">← My requests</Link>
                  <h1>{selected.title}</h1>
                  <div className="request-detail-meta">
                    <span>Updated <LocalTime at={selected.updatedAt} /></span>
                    {submissionTime(selected) && <span>Submitted <LocalTime at={submissionTime(selected)!} relative /></span>}
                  </div>
                </div>
                <section className="card request-detail-card" aria-label="Request progress and details">
                  <RequestProgress status={selected.status} />
                  {selected.visitPreference && ['resolved', 'cancelled', 'awaiting resident confirmation'].includes(selected.status) && <VisitPreferenceDetails preference={selected.visitPreference} />}
                  <VisitPreferenceCard key={selected.id} ticket={selected} residentId={residentId!} disabled={busy} onSaved={load} />
                  <section className="request-detail-section">
                    <h3>Report details</h3>
                    <div className="request-report-description">
                      <span className="request-field-label">Issue summary</span>
                      <p className="request-report-text">{selected.description}</p>
                    </div>
                    <dl className="request-report-meta"><div><dt>Location</dt><dd>{selected.location}</dd></div><div><dt>Category</dt><dd>{selected.category}</dd></div><div><dt>Reference number</dt><dd>{selected.id}</dd></div></dl>
                  </section>
                  {selected.events.some(event => event.kind === 'worker') && <section className="request-detail-section maintenance-updates">
                    <h3>Maintenance updates</h3>
                    {selected.events.filter(event => event.kind === 'worker').slice().reverse().map((event, index) => <article className="maintenance-update" key={index}>
                      <LocalTime at={event.at} />
                      <p>{event.text}</p>
                    </article>)}
                  </section>}
                  {selected.status === 'cancelled' && <section className="request-detail-section">
                    <h3>Request closed</h3>
                    <p className="request-closure-note">{selected.events.filter(event => event.kind === 'resident').at(-1)?.text ?? 'This request was cancelled.'}</p>
                  </section>}
                  {selected.status === 'resolved' &&
                    <RepairRating key={selected.id} ticket={selected} residentId={residentId!} disabled={busy} onSaved={load} />}
                  {selected.status === 'awaiting resident confirmation' &&
                    <div className="notice request-confirmation">
                      <h2>Did the repair work?</h2>
                      <p>A worker report is an update. Your confirmation closes the request.</p>
                      <button disabled={busy} onClick={() => act(() => api.confirm(selected.id, residentId!, true))}>Yes, resolved</button>
                      <button className="secondary" disabled={busy} onClick={() => act(() => api.confirm(selected.id, residentId!, false))}>No, still an issue</button>
                    </div>}
                  {(selected.status === 'submitted' || selected.status === 'assigned') &&
                    <div className="request-detail-footer"><button className="cancel-request" disabled={busy} onClick={() => {
                      if (window.confirm('Cancel this maintenance request? Your request will be closed and kept in your history.'))
                        act(() => api.cancel(selected.id, residentId!));
                    }}>Cancel request</button></div>}
                </section>
              </>
              :
              <h1>Request not found</h1>
              : path === '/app/requests' ?
                <div className="my-requests-content">
                  <h1>My requests</h1>
                  <RequestTabs value={requestView} counts={{ current: current.length, history: history.length }} onChange={view => {
                    const next = new URLSearchParams(searchParams);
                    if (view === 'history') next.set('view', 'history');
                    else next.delete('view');
                    setSearchParams(next, { replace: true });
                  }} />
                  <section className="requests-list-section">
                    <div role="tabpanel" id={`panel-${requestView}`} aria-labelledby={`tab-${requestView}`} tabIndex={0} key={requestView}>
                      <RequestList itemKey={list.map(t => t.id).join(',')}>{ticketRows(list, query.trim() ? 'No requests match your search.' : requestView === 'history' ? 'No request history yet.' : 'No current requests.')}</RequestList>
                    </div>
                  </section>
                </div>
                :
                <>
                  <h1>Welcome Back, {resident.name}</h1>
                  <div className="dashboard-grid">
                    <section className="card">
                      <div className="card-heading requests-heading">
                        <div className="requests-heading-copy">
                        <h2>Your requests</h2>
                        <Link to="/app/requests">View all
                          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                            <path d="M2 12h20m-4.5 5s1.385-2.833 4.5-5c-3.115-2.167-4.5-5-4.5-5" />
                          </svg>
                        </Link>
                        </div>
                      <div className="count">
                        {current.length}
                        <span>{current.length === 1 ? 'open request' : 'open requests'}</span>
                      </div>
                      </div>
                      <RequestList itemKey={current.map(t => t.id).join(',')}>{ticketRows(current, 'No current requests.', true)}</RequestList></section>
                    <section className="card activity">
                      <div className="card-heading">
                        <h2>Recent activity</h2>
                        <span className="muted">Latest updates</span>
                      </div>
                      <div className="activity-list">
                        <ActivityTimeline tickets={tickets} />
                      </div></section>
                  </div>
                </>}</main>
    </div>
  </div>);
}
createRoot(document.getElementById('root')!).render(<BrowserRouter>
  <Routes>
    <Route path="/" element={<Landing />} />
    <Route path="/signin" element={<Signin />} />
    <Route path="/app" element={<Workspace />} />
    <Route path="/app/requests" element={<Workspace />} />
    <Route path="/app/new" element={<Workspace />} />
    <Route path="/app/requests/:id" element={<Workspace />} />
    <Route path="/staff/signin" element={<StaffSignin />} />
    <Route path="/staff" element={<StaffDashboard />} />
    <Route path="/staff/tips" element={<StaffTipsPage />} />
    <Route path="*" element={<Navigate to="/" />} />
  </Routes>
</BrowserRouter>);
