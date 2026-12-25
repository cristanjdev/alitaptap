import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useT } from '../i18n.ts';
import { usePresence } from '../lib/hooks.ts';
import { Logo } from './Header.tsx';

/**
 * The one loading state of the site: the sleeping cat, with a firefly circling it. Its styles are
 * in index.html, which shows the same picture before any script or stylesheet has arrived.
 *
 * This one sits inside a page, where its content will be; `small` is for inside a card. A whole
 * page on its way uses PageLoading below.
 */
export function Loading({ label, note, size }: { label?: string; note?: string; size?: 'small' }) {
  const { t } = useT();
  return (
    <div className={size ? `loading loading-${size}` : 'loading'} role="status">
      <span className="loading-mark" aria-hidden="true">
        <Logo dark size={64} />
      </span>
      <span className="loading-label">
        {label ?? t('loading')}
        {note && <span className="loading-note">{note}</span>}
      </span>
    </div>
  );
}

/**
 * Opening a page can take several steps (its code, its data, the 3D park), each in a component of
 * its own. They all ask for the same screen, drawn once by the layout, so it stays put and keeps
 * turning from the first step to the last instead of starting again at each one.
 */
interface Step {
  label: string;
  /** A second line under the label. It may arrive later; the label doesn't move for it. */
  note?: string;
}
const waiting: Step[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const currentStep = (): Step | null => waiting.at(-1) ?? null;

/** Shows the loading screen for as long as it is mounted. */
export function PageLoading({ label, note }: Partial<Step>) {
  const { t } = useT();
  const text = label ?? t('loading');
  useLayoutEffect(() => {
    const step = { label: text, note };
    waiting.push(step);
    changed();
    return () => {
      waiting.splice(waiting.indexOf(step), 1);
      changed();
    };
  }, [text, note]);
  return <div className="loading-space" />;
}

/** When the firefly in index.html set off, so ours carries on from the same place. */
const turnStart = globalThis.document
  ?.querySelector?.('.loading-screen .loading-mark')
  ?.getAnimations({ subtree: true })[0]?.startTime;

function Screen({ step, state, instant }: { step: Step; state: string; instant: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // Decided once: replacing the screen index.html drew, it must not fade in a second time.
  const [still] = useState(instant);
  useLayoutEffect(() => {
    if (!still || turnStart === undefined) return;
    for (const turn of ref.current?.getAnimations({ subtree: true }) ?? []) {
      if ((turn as CSSAnimation).animationName === 'loading-turn') turn.startTime = turnStart;
    }
  }, [still]);
  return (
    <div ref={ref} className={still ? 'loading-cover is-still' : 'loading-cover'} data-state={state}>
      <Loading {...step} />
    </div>
  );
}

/** The loading screen itself, once, in the layout. */
export function LoadingScreen() {
  const step = useSyncExternalStore(subscribe, currentStep, () => null);
  const { present, state } = usePresence(step !== null, 260);
  const [startedAt] = useState(() => performance.now());
  // Its words stay while it fades out.
  const last = useRef<Step>({ label: '' });
  if (step !== null) last.current = step;
  if (!present) return null;
  return <Screen step={last.current} state={state} instant={performance.now() - startedAt < 100} />;
}

/** A whole page that is on its way. */
export function LoadingPage() {
  return (
    <main id="main" className="page-narrow">
      <PageLoading />
    </main>
  );
}
