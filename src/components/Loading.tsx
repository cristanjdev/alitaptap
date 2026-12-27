import { useLayoutEffect } from 'react';
import { useT } from '../i18n.ts';

/**
 * The one loading state of the site: a capiz lantern being lit, with a sleeping cat's shadow on it.
 * Its drawing and styles are in index.html, which shows it before any script has arrived.
 *
 * This one sits inside a page, where its content will be; `small` is for inside a card. A whole
 * page on its way uses PageLoading below.
 */
export function Loading({ size }: { size?: 'small' }) {
  const { t } = useT();
  return (
    <div className={size ? `loading loading-${size}` : 'loading'} role="status">
      <span className="loading-lantern" aria-hidden="true">
        <svg><use href="#loading-unlit" /></svg>
        <span className="loading-glow">
          <svg><use href="#loading-flame" /></svg>
        </span>
      </span>
      <span className="loading-label">{t('loading')}</span>
    </div>
  );
}

/**
 * Opening a page can take several steps (its code, its data, the 3D park), each in a component of
 * its own. They all ask for the same screen, so it stays put from the first step to the last instead of
 * starting again at each one.
 */
const waiting: { label: string }[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** Shows the loading screen for as long as it is mounted. */
export function PageLoading({ label }: { label?: string }) {
  const { t } = useT();
  const text = label ?? t('loading');
  useLayoutEffect(() => {
    const step = { label: text };
    waiting.push(step);
    changed();
    return () => {
      waiting.splice(waiting.indexOf(step), 1);
      changed();
    };
  }, [text]);
  return <div className="loading-space" />;
}

/**
 * Keeps the loading screen in step with the pages asking for it. The screen itself is in index.html,
 * outside the app, and is the same one from the first moment on: nothing replaces it, so its lanterns
 * never start over between two steps.
 */
export function LoadingScreen() {
  useLayoutEffect(() => {
    const screen = document.getElementById('loading-screen')!;
    const text = document.getElementById('loading-text')!;
    let timer = 0;
    const show = () => {
      window.clearTimeout(timer);
      const step = waiting.at(-1);
      if (step) {
        text.textContent = step.label;
        screen.hidden = false;
        screen.dataset.state = 'open';
      } else if (!screen.hidden) {
        // Its words stay while it fades out.
        screen.dataset.state = 'closing';
        timer = window.setTimeout(() => (screen.hidden = true), 260);
      }
    };
    listeners.add(show);
    show();
    return () => {
      window.clearTimeout(timer);
      listeners.delete(show);
    };
  }, []);
  return null;
}

/** A whole page that is on its way. */
export function LoadingPage() {
  return (
    <main id="main" className="page-narrow">
      <PageLoading />
    </main>
  );
}
