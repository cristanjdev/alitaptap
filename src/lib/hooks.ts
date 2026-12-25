import { useEffect, useState, useSyncExternalStore } from 'react';

function mediaQuery(query: string) {
  return {
    subscribe(callback: () => void) {
      const list = window.matchMedia(query);
      list.addEventListener('change', callback);
      return () => list.removeEventListener('change', callback);
    },
    get: () => window.matchMedia(query).matches,
  };
}

const reduced = mediaQuery('(prefers-reduced-motion: reduce)');
const coarse = mediaQuery('(pointer: coarse)');
const narrow = mediaQuery('(max-width: 899px)');

// Drawn without a browser (the page tests), every one of these is off.
const off = () => false;

export const useReducedMotion = (): boolean => useSyncExternalStore(reduced.subscribe, reduced.get, off);
export const useCoarsePointer = (): boolean => useSyncExternalStore(coarse.subscribe, coarse.get, off);
export const useNarrow = (): boolean => useSyncExternalStore(narrow.subscribe, narrow.get, off);

/**
 * Keeps an overlay, popover, menu, or dialog mounted during its closing animation so both
 * opening and closing transitions play smoothly, while unmounting immediately when the
 * visitor prefers reduced motion.
 */
export function usePresence(open: boolean, exitMs = 170): { present: boolean; state: 'open' | 'closing' } {
  const reducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    if (reducedMotion) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.clearTimeout(timer);
  }, [open, mounted, reducedMotion, exitMs]);

  const present = open || (!reducedMotion && mounted);
  return { present, state: open ? 'open' : 'closing' };
}

export function useTitle(title: string | null): void {
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}

/** Loads data for a key, ignoring answers that arrive after the key has changed. */
export function useAsync<T>(load: () => Promise<T>, deps: readonly unknown[]) {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; data?: T; error?: unknown }>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ status: 'loading' });
    load().then(
      (data) => live && setState({ status: 'ready', data }),
      (error: unknown) => live && setState({ status: 'error', error }),
    );
    return () => {
      live = false;
    };
  }, [...deps, attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}
