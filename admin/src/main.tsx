import '@fontsource-variable/plus-jakarta-sans';
import './admin.css';
import { StrictMode, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Link, Navigate, NavLink, Outlet, useLocation, useNavigationType, useRouteError } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { can, type Area, type StaffSession } from '../../shared/admin.ts';
import { PageScrollbar } from '../../src/components/PageScrollbar.tsx';
import { api, whenSignedOut } from './api.ts';
import { ErrorNote, HeaderSlot, PageHeader, RefreshWaiting, SessionContext, useSession } from './lib.tsx';
import AccountPage from './pages/AccountPage.tsx';
import AccountsPage from './pages/AccountsPage.tsx';
import ActivityPage from './pages/ActivityPage.tsx';
import MemorialPage from './pages/MemorialPage.tsx';
import MemorialsPage from './pages/MemorialsPage.tsx';
import OverviewPage from './pages/OverviewPage.tsx';
import ParksPage from './pages/ParksPage.tsx';
import ReviewPage from './pages/ReviewPage.tsx';
import SignInPage from './pages/SignInPage.tsx';

const NAV: { to: string; label: string; area: Area; icon: ReactNode }[] = [
  {
    to: '/',
    label: 'Overview',
    area: 'overview',
    icon: (
      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="7" height="9" rx="1.5" />
        <rect x="14" y="3" width="7" height="5" rx="1.5" />
        <rect x="14" y="12" width="7" height="9" rx="1.5" />
        <rect x="3" y="16" width="7" height="5" rx="1.5" />
      </svg>
    ),
  },
  {
    to: '/review',
    label: 'Review queue',
    area: 'review',
    icon: (
      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 11l3 3L22 4" />
        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </svg>
    ),
  },
  {
    to: '/memorials',
    label: 'Memorials',
    area: 'memorials',
    icon: (
      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" />
      </svg>
    ),
  },
  {
    to: '/accounts',
    label: 'Accounts',
    area: 'accounts',
    icon: (
      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
  {
    to: '/parks',
    label: 'Parks',
    area: 'parks',
    icon: (
      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z" />
        <path d="M9 4v14M15 6v14" />
      </svg>
    ),
  },
  {
    to: '/activity',
    label: 'Activity log',
    area: 'activity',
    icon: (
      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    ),
  },
];

const WAITING_EVERY = 2 * 60_000;

/** How many items wait for review: asked on every new page, after a decision, and every two minutes. */
function useWaiting(pathname: string): [number, () => void] {
  const [waiting, setWaiting] = useState(0);
  const refresh = useCallback(() => {
    // Only a number in the menu: if it cannot load, keep the last one.
    api.waiting().then((answer) => setWaiting(answer.waiting), () => undefined);
  }, []);
  useEffect(refresh, [refresh, pathname]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, WAITING_EVERY);
    return () => clearInterval(timer);
  }, [refresh]);
  return [waiting, refresh];
}

function Shell() {
  const { staff, signOut } = useSession();
  const roleLabel = staff.role === 'superadmin' ? 'Superadmin' : 'Moderator';
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const nav = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const how = useNavigationType();
  const [waiting, refreshWaiting] = useWaiting(pathname);

  useEffect(() => {
    // A new page starts at its top; going back keeps the place.
    if (how !== 'POP') window.scrollTo(0, 0);
    // On phones the menu is one row that scrolls sideways: keep the open page's link in view.
    const active = nav.current?.querySelector<HTMLElement>('a.active');
    if (nav.current && active) nav.current.scrollLeft = active.offsetLeft - (nav.current.clientWidth - active.offsetWidth) / 2;
  }, [pathname, how]);

  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="brand">
          <img src="/favicon.svg" alt="" width={32} height={32} />
          <span>
            Alitaptap <strong>admin</strong>
          </span>
        </div>
        <div className="topbar-page" ref={setSlot} />
        <button type="button" className="btn btn-small topbar-signout" onClick={signOut}>
          Sign out
        </button>
      </header>
      <aside className="sidebar">
        <nav className="sidenav" aria-label="Admin" ref={nav}>
          <ul>
            {NAV.filter((item) => can(staff.role, item.area)).map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === '/'} title={item.label}>
                  {item.icon}
                  <span>{item.label}</span>
                  {item.area === 'review' && waiting > 0 && (
                    <strong className="nav-count">
                      {waiting > 99 ? '99+' : waiting}
                      <span className="sr-only"> waiting</span>
                    </strong>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="me">
          <div className="me-who">
            <span className="me-email" title={staff.email}>{staff.email}</span>
            <span className="me-role">{roleLabel}</span>
          </div>
          <button type="button" className="btn btn-small" onClick={signOut} title="Sign out">
            <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
            </svg>
            <span>Sign out</span>
          </button>
        </div>
      </aside>
      <main id="main" className="content" tabIndex={-1}>
        <HeaderSlot value={slot}>
          <RefreshWaiting value={refreshWaiting}>
            <Outlet />
          </RefreshWaiting>
        </HeaderSlot>
      </main>
    </div>
  );
}

/** A page only some roles may open. The Worker refuses the data anyway; this keeps the page honest. */
function Only({ area, children }: { area: Area; children: ReactNode }) {
  const { staff } = useSession();
  if (can(staff.role, area)) return children;
  return <Navigate to="/review" replace />;
}

function Home() {
  const { staff } = useSession();
  return can(staff.role, 'overview') ? <OverviewPage /> : <Navigate to="/review" replace />;
}

function Crash() {
  console.error(useRouteError());
  return (
    <div className="page">
      <ErrorNote error={null} onRetry={() => window.location.reload()} />
    </div>
  );
}

function NotFound() {
  return (
    <div className="page">
      <PageHeader title="Not found" note="There is no page at this address." />
      <div className="panel empty">
        <Link to="/" className="btn btn-primary">Back to the start</Link>
      </div>
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Shell />,
    errorElement: <Crash />,
    children: [
      { index: true, element: <Home /> },
      { path: 'review', element: <ReviewPage /> },
      { path: 'memorials', element: <Only area="memorials"><MemorialsPage /></Only> },
      { path: 'memorials/:id', element: <Only area="memorials"><MemorialPage /></Only> },
      { path: 'accounts', element: <Only area="accounts"><AccountsPage /></Only> },
      { path: 'accounts/:id', element: <Only area="accounts"><AccountPage /></Only> },
      { path: 'parks', element: <Only area="parks"><ParksPage /></Only> },
      { path: 'activity', element: <Only area="activity"><ActivityPage /></Only> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

function App() {
  const [session, setSession] = useState<StaffSession | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = () => {
    setError(null);
    api.session().then(setSession, setError);
  };

  useEffect(() => {
    load();
    // A request that finds the session over (12 hours, or taken off the list) goes back to sign-in.
    whenSignedOut(() => setSession((s) => (s ? { ...s, staff: null } : s)));
  }, []);

  if (error) {
    return (
      <div className="center">
        <ErrorNote error={error} onRetry={load} />
      </div>
    );
  }
  if (!session) return <p className="center muted" role="status">Loading…</p>;
  if (!session.staff) return <SignInPage onSignedIn={(staff) => setSession({ ...session, staff })} />;

  const signOut = () => {
    void api.signOut().finally(() => setSession({ ...session, staff: null }));
  };
  return (
    <SessionContext.Provider value={{ staff: session.staff, siteUrl: session.siteUrl, signOut }}>
      <RouterProvider router={router} />
    </SessionContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <PageScrollbar />
  </StrictMode>,
);
