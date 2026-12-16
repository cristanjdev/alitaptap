/**
 * Cloudflare Turnstile, loaded only when a visitor first lights or writes, and only if the
 * Worker asks for it. Most people never see anything; a suspicious browser gets a small
 * checkbox. The default site key is Cloudflare's test key, which always passes.
 */

const SITE_KEY: string = import.meta.env.VITE_TURNSTILE_SITE_KEY || '1x00000000000000000000AA';
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface TurnstileApi {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

function load(): Promise<TurnstileApi> {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile')));
    script.onerror = () => {
      loading = null;
      reject(new Error('turnstile'));
    };
    document.head.append(script);
  });
  return loading;
}

export async function getTurnstileToken(): Promise<string> {
  const turnstile = await load();
  const host = document.createElement('div');
  host.className = 'turnstile-host';
  document.body.append(host);
  let widget: string | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      widget = turnstile.render(host, {
        sitekey: SITE_KEY,
        appearance: 'interaction-only',
        callback: (token: string) => resolve(token),
        'error-callback': () => reject(new Error('challenge')),
        'expired-callback': () => reject(new Error('challenge')),
        'timeout-callback': () => reject(new Error('challenge')),
      });
    });
  } finally {
    if (widget) turnstile.remove(widget);
    host.remove();
  }
}
