import { useSyncExternalStore } from 'react';

/**
 * Whether someone is signed in, from the readable "alt_in" hint cookie the Worker sets next
 * to the real (HttpOnly) one. It only decides what the header offers; every request is
 * still checked by the Worker, which clears a stale hint.
 */
const listeners = new Set<() => void>();

export const isSignedIn = (): boolean => /(?:^|;\s*)alt_in=1(?:;|$)/.test(document.cookie);

/** Call after signing in or out, so every component showing the state updates. */
export function signInChanged(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('focus', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('focus', listener);
  };
}

export const useSignedIn = (): boolean => useSyncExternalStore(subscribe, isSignedIn, () => false);
