import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { stripLang, withLang } from '../../shared/paths.ts';
import type { Lang } from '../../shared/types.ts';
import { rememberLang, useT } from '../i18n.ts';
import { useSignedIn } from '../lib/account.ts';
import { usePresence } from '../lib/hooks.ts';
import { Icon } from './Icon.tsx';

export function Logo({ dark, size = 32 }: { dark: boolean; size?: number }) {
  const uid = useId();
  const glowId = `${uid}-ff`;
  const eyeId = `${uid}-eye`;
  const catFill = dark ? '#F3EDE2' : '#143D4C';
  const starFill = dark ? '#F4C95D' : '#E0A82E';
  return (
    <svg className="icon brand-mark" width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFF6CE" />
          <stop offset="43%" stopColor="#F4C95D" stopOpacity={dark ? 0.62 : 0.54} />
          <stop offset="100%" stopColor="#F4C95D" stopOpacity="0" />
        </radialGradient>
        <mask id={eyeId}>
          <rect width="64" height="64" fill="white" />
          <path d="M44.8 39C46.2 40.5 48.4 40.5 49.8 39" stroke="black" strokeWidth="2.1" strokeLinecap="round" />
        </mask>
      </defs>
      <circle cx="30.5" cy="18" r="15" fill={`url(#${glowId})`} />
      <path d="M30.5 9.4C31.6 15.1 33.4 16.9 39.1 18C33.4 19.1 31.6 20.9 30.5 26.6C29.4 20.9 27.6 19.1 21.9 18C27.6 16.9 29.4 15.1 30.5 9.4Z" fill={starFill} />
      <circle cx="30.5" cy="18" r="2.4" fill="#FFFDF2" />
      <circle cx="42" cy="16.2" r="1.3" fill={starFill} opacity={dark ? 0.78 : 0.72} />
      <g transform="translate(2.2, 5)" mask={`url(#${eyeId})`}>
        <path
          d="M16.5 47.5C15 45.2 14.8 41.6 15.8 38C17.6 31.2 24.4 27 32.5 27C36.1 27 39.3 28 41.9 29.8L43.5 25.3C43.9 24.2 45.4 24.1 46 25.1L48.4 29L51.8 26.1C52.6 25.4 54 26 53.9 27.1L53.5 33C55.4 35.4 56.2 38.6 55.4 42C54.5 46 50.8 48.5 46 48.5H20.5C18.5 48.5 17.3 48.2 16.5 47.5Z"
          fill={catFill}
        />
        <path
          d="M18.2 46.2C10.5 46.2 5.2 40.5 6.4 33C7.2 27.8 11.6 25.2 15.2 27.2C17.2 28.3 17.2 31 15.3 31.8"
          stroke={catFill}
          strokeWidth="4.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

export function LanguageSwitch() {
  const { t, lang } = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const choose = (next: Lang) => {
    rememberLang(next);
    if (next !== lang) navigate(withLang(location.pathname, next) + location.search + location.hash);
  };
  return (
    <div role="group" aria-label={t('header.language')} className="lang-switch">
      <button type="button" aria-pressed={lang === 'en'} lang="en" onClick={() => choose('en')}>EN</button>
      <button type="button" aria-pressed={lang === 'fil'} lang="fil" onClick={() => choose('fil')}>FIL</button>
    </div>
  );
}

/**
 * Desktop: logo, links, search box, language, sign in and "Make a memorial" in one row.
 * Phone (design: Phone-Home): one 60 px row with the logo, a search button and the language
 * switch; the links move into a menu so a visitor can still reach every page.
 */
export function Header({ dark }: { dark: boolean }) {
  const { t, lang } = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuPresence = usePresence(menuOpen, 170);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const path = stripLang(location.pathname);
  const isHome = path === '/';
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const el = headerRef.current;
    if (!isHome) {
      setScrolled(false);
      el?.style.removeProperty('--header-scroll');
      return;
    }
    let raf = 0;
    const apply = () => {
      raf = 0;
      const range = Math.min(110, Math.max(64, window.innerHeight * 0.13));
      const p = Math.min(1, Math.max(0, window.scrollY / range));
      // Smoothstep curve for a gentle start and graceful settle.
      const eased = p * p * (3 - 2 * p);
      headerRef.current?.style.setProperty('--header-scroll', eased.toFixed(3));
      setScrolled((prev) => (p > 0.35 ? true : p < 0.2 ? false : prev));
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [isHome]);

  // Going to another page closes the menu.
  useEffect(() => setMenuOpen(false), [location.pathname, location.hash]);

  // Escape or a tap outside closes it; Escape also puts focus back on the button.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      menuButton.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !menuButton.current?.contains(target)) setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [menuOpen]);

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    const q = query.trim();
    if (q.length >= 2) navigate(withLang(`/search?q=${encodeURIComponent(q)}`, lang));
  };
  const link = (to: string) => withLang(to, lang);
  const onIslands = path === '/' || path.startsWith('/park') ? 'page' : undefined;
  const on = (to: string) => (path === to ? 'page' : undefined);
  const accountLabel = useSignedIn() ? t('header.yourMemorials') : t('header.signIn');

  const headerClass = [
    'site-header',
    dark && 'dark',
    isHome && 'is-overlay',
    isHome && scrolled && 'is-scrolled',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <header ref={headerRef} className={headerClass}>
      <Link to={link('/')} className="brand">
        <Logo dark={dark} />
        <span>{t('brand')}</span>
      </Link>
      <nav aria-label={t('nav.main')} className="main-nav">
        <Link to={link('/')} aria-current={onIslands}>{t('nav.islands')}</Link>
        <Link to={link('/dates-today')} aria-current={on('/dates-today')}>{t('nav.datesToday')}</Link>
        <Link to={link('/how-it-works')} aria-current={on('/how-it-works')}>{t('nav.howItWorks')}</Link>
      </nav>
      <div className="header-spacer" />
      <form role="search" className="header-search" onSubmit={onSearch}>
        <Icon name="search" />
        <label htmlFor="header-find" className="visually-hidden">{t('header.findPet')}</label>
        <input
          id="header-find"
          type="search"
          placeholder={t('header.findPet')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={40}
        />
      </form>
      <Link to={link('/search')} className="header-round header-find-link" aria-label={t('header.findPet')}>
        <Icon name="search" />
      </Link>
      <LanguageSwitch />
      <Link to={link('/sign-in')} className="header-link" aria-current={on('/sign-in')}>{accountLabel}</Link>
      <Link to={link('/make')} className="btn btn-gold header-cta">{t('header.makeMemorial')}</Link>
      <button
        ref={menuButton}
        type="button"
        className="header-round menu-button"
        aria-expanded={menuOpen}
        aria-controls="phone-menu"
        aria-label={t('header.menu')}
        onClick={() => setMenuOpen((open) => !open)}
      >
        <Icon name={menuOpen ? 'close' : 'menu'} />
      </button>
      {menuPresence.present && (
        <nav
          id="phone-menu"
          ref={menu}
          className="phone-menu"
          data-state={menuPresence.state}
          aria-label={t('nav.main')}
        >
          <Link to={link('/')} aria-current={onIslands}>{t('nav.islands')}</Link>
          <Link to={link('/dates-today')} aria-current={on('/dates-today')}>{t('nav.datesToday')}</Link>
          <Link to={link('/how-it-works')} aria-current={on('/how-it-works')}>{t('nav.howItWorks')}</Link>
          <Link to={link('/sign-in')} aria-current={on('/sign-in')}>{accountLabel}</Link>
          <Link to={link('/make')} className="btn btn-gold">{t('header.makeMemorial')}</Link>
        </nav>
      )}
    </header>
  );
}

export function Footer({ onReport }: { onReport?: () => void }) {
  const { t, lang } = useT();
  return (
    <footer className="site-footer">
      <span>{t('tagline')}</span>
      <nav aria-label={t('nav.footer')}>
        <Link to={withLang('/about', lang)}>{t('footer.about')}</Link>
        <Link to={withLang('/privacy', lang)}>{t('footer.privacy')}</Link>
        <Link to={withLang('/terms', lang)}>{t('footer.terms')}</Link>
        {onReport && (
          <button type="button" className="link-button" onClick={onReport}>{t('footer.reportMemorial')}</button>
        )}
      </nav>
    </footer>
  );
}
