import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate, useNavigation } from 'react-router';
import { stripLang, withLang } from '../../shared/paths.ts';
import { rememberedLang, useT } from '../i18n.ts';
import { Header } from './Header.tsx';
import { LoadingPage, LoadingScreen } from './Loading.tsx';

/** Pages on the dark 3D dusk world (home map, island parks, memorial shrines) use the dark header. */
function isDarkPage(path: string): boolean {
  return path === '/' || path.startsWith('/park/') || path.startsWith('/m/');
}

/** True once the next page has been on its way for a moment; most arrive sooner and need no notice. */
function useSlowNavigation(): boolean {
  const moving = useNavigation().state !== 'idle';
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!moving) return;
    const timer = window.setTimeout(() => setSlow(true), 250);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [moving]);
  return moving && slow;
}

export function Layout() {
  const { t, lang } = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const path = stripLang(location.pathname);
  const waiting = useSlowNavigation();

  useEffect(() => {
    document.documentElement.lang = lang === 'fil' ? 'fil' : 'en';
  }, [lang]);

  // The language switch is remembered: a visitor who chose Filipino gets /fil links in Filipino.
  useEffect(() => {
    const remembered = rememberedLang();
    if (remembered && remembered !== lang) {
      navigate(withLang(location.pathname, remembered) + location.search + location.hash, { replace: true });
    }
    // Only on first load: after that the switch itself navigates.
  }, []);

  useEffect(() => {
    if (location.hash) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
    } else {
      window.scrollTo(0, 0);
    }
  }, [location.pathname, location.hash]);

  return (
    <div className={isDarkPage(path) ? 'app dark-page' : 'app'}>
      <a className="skip-link" href="#main">{t('skip')}</a>
      <Header dark />
      {waiting ? <LoadingPage /> : <Outlet />}
      <LoadingScreen />
    </div>
  );
}
