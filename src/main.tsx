import '@fontsource-variable/fraunces';
import '@fontsource-variable/fraunces/wght-italic.css';
import '@fontsource-variable/plus-jakarta-sans';
import './styles.css';
import './i18n.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Link, useRouteError, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { withLang } from '../shared/paths.ts';
import { Layout } from './components/Layout.tsx';
import { LoadingPage, LoadingScreen } from './components/Loading.tsx';
import { PageScrollbar } from './components/PageScrollbar.tsx';
import { useT } from './i18n.ts';
import HomePage from './pages/HomePage.tsx';
import DatesTodayPage from './pages/DatesTodayPage.tsx';
import HowPage from './pages/HowPage.tsx';
import InfoPage, { NotFoundPage } from './pages/InfoPage.tsx';
import MemorialPage from './pages/MemorialPage.tsx';
import ParkPage from './pages/ParkPage.tsx';
import SearchPage from './pages/SearchPage.tsx';

/** Shown if a page crashes, instead of a blank screen. */
function CrashPage() {
  const { t, lang } = useT();
  console.error(useRouteError());
  return (
    <main id="main" className="page-narrow">
      <div className="notice">
        <h1>{t('errors.generic')}</h1>
        <p>
          <button type="button" className="btn btn-dark" onClick={() => window.location.reload()}>
            {t('errors.retry')}
          </button>
        </p>
        <Link to={withLang('/', lang)}>{t('pages.back')}</Link>
      </div>
    </main>
  );
}

/** The same pages in English at the main address and in Filipino under /fil. */
const pages = (): RouteObject[] => [
  { index: true, element: <HomePage /> },
  { path: 'dates-today', element: <DatesTodayPage /> },
  { path: 'm/:slug', element: <MemorialPage /> },
  { path: 'park/:place', element: <ParkPage /> },
  { path: 'search', element: <SearchPage /> },
  { path: 'about', element: <InfoPage page="about" /> },
  { path: 'how-it-works', element: <HowPage /> },
  { path: 'privacy', element: <InfoPage page="privacy" /> },
  { path: 'terms', element: <InfoPage page="terms" /> },
  // Loaded on demand: most visitors only open memorials and walk the parks.
  { path: 'make', HydrateFallback: LoadingPage, lazy: async () => ({ Component: (await import('./pages/MakePage.tsx')).default }) },
  { path: 'sign-in', HydrateFallback: LoadingPage, lazy: async () => ({ Component: (await import('./pages/AccountPage.tsx')).default }) },
  { path: 'edit/:slug', HydrateFallback: LoadingPage, lazy: async () => ({ Component: (await import('./pages/EditPage.tsx')).default }) },
  { path: 'family/:slug', HydrateFallback: LoadingPage, lazy: async () => ({ Component: (await import('./pages/FamilyPage.tsx')).default }) },
  { path: 'reminders/off/:id', HydrateFallback: LoadingPage, lazy: async () => ({ Component: (await import('./pages/RemindersOffPage.tsx')).default }) },
  { path: 'invite/:token', HydrateFallback: LoadingPage, lazy: async () => ({ Component: (await import('./pages/InvitePage.tsx')).default }) },
  { path: '*', element: <NotFoundPage /> },
];

const router = createBrowserRouter([
  { path: '/fil', element: <Layout />, errorElement: <CrashPage />, children: pages() },
  { path: '/', element: <Layout />, errorElement: <CrashPage />, children: pages() },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
    <PageScrollbar />
    <LoadingScreen />
  </StrictMode>,
);
