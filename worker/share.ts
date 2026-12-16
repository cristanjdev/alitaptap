import { lifeSpanYears } from '../shared/dates.ts';
import { memorialPath } from '../shared/paths.ts';
import { placeName } from '../shared/places.ts';
import type { Lang, Memorial, Species } from '../shared/types.ts';
import { withPhotoUrls } from './api.ts';
import type { AppEnv } from './env.ts';
import { escapeHtml, scriptJson } from './http.ts';
import { getStore, type PrivateMemorial } from './store.ts';

/**
 * Memorial pages (/m/:slug and /fil/m/:slug) are the links people share on Messenger and
 * Facebook, whose crawlers don't run JavaScript. The Worker fills in the share tags and
 * inlines the memorial's data, so the page also renders without a second request.
 * Unlisted and family-only memorials get noindex.
 */

const SPECIES_LABEL: Record<Species, string> = {
  aspin: 'Aspin', puspin: 'Puspin', dog: 'Dog', cat: 'Cat', chicken: 'Chicken', bird: 'Bird',
  fish: 'Fish', rabbit: 'Rabbit', hamster: 'Hamster', duck: 'Duck', other: 'Pet',
};

export interface InitialData {
  slug: string;
  memorial: Memorial | null;
  private: boolean;
}

function describe(memorial: Memorial, lang: Lang): string {
  const kind = memorial.breed ?? SPECIES_LABEL[memorial.species];
  const where = placeName(memorial.place);
  const { from, to } = lifeSpanYears(memorial);
  const years = [from, to].filter(Boolean).join(' – ');
  const facts = [kind, where, years].filter(Boolean).join(' · ');
  const invite = lang === 'fil' ? `Sindihan si ${memorial.name}.` : `Light a firefly for ${memorial.name}.`;
  return `${invite} ${facts}`;
}

const meta = (attr: 'name' | 'property', key: string, value: string) =>
  `<meta ${attr}="${key}" content="${escapeHtml(value)}">`;

export async function renderMemorialPage(
  request: Request,
  env: AppEnv,
  route: { slug: string; lang: Lang },
): Promise<Response> {
  const url = new URL(request.url);
  const shell = await env.ASSETS.fetch(new Request(new URL('/', url), { headers: { Accept: 'text/html' } }));
  if (!shell.ok) return shell;

  let found: Memorial | PrivateMemorial | null = null;
  try {
    found = await getStore(env).getMemorial(route.slug);
  } catch (error) {
    // Serve the plain page; the app will try the API itself and show a friendly error.
    console.error('memorial lookup failed', route.slug, error);
    return shell;
  }

  const isPrivate = found !== null && 'private' in found;
  const memorial = found && !isPrivate ? withPhotoUrls(env, found as Memorial) : null;
  const data: InitialData = { slug: route.slug, memorial, private: isPrivate };

  const pageUrl = `${url.origin}${memorialPath(route.slug, route.lang)}`;
  const indexable = memorial?.visibility === 'public';
  const title = memorial ? `${memorial.name} · Alitaptap` : 'Alitaptap';
  const description = memorial ? describe(memorial, route.lang) : 'A free pet memorial website for the Philippines.';
  // The share card drawn when the memorial was saved (1200 x 630, the size Facebook and
  // Messenger use), else the photo itself, else the default picture of the islands.
  const shown = memorial?.photo && !memorial.photo.sensitive && !memorial.photo.pending ? memorial.photo : null;
  const card = shown?.card ?? null;
  const image = new URL(card ?? shown?.large ?? '/og-default.png', url.origin).href;
  const sized = card !== null || !shown;

  const head = [
    meta('name', 'description', description),
    meta('property', 'og:site_name', 'Alitaptap'),
    meta('property', 'og:type', memorial ? 'article' : 'website'),
    meta('property', 'og:title', title),
    meta('property', 'og:description', description),
    meta('property', 'og:image', image),
    ...(sized ? [meta('property', 'og:image:width', '1200'), meta('property', 'og:image:height', '630')] : []),
    meta('property', 'og:image:alt', memorial ? `${memorial.name}'s memorial on Alitaptap` : 'Alitaptap'),
    meta('property', 'og:url', pageUrl),
    meta('property', 'og:locale', route.lang === 'fil' ? 'fil_PH' : 'en_PH'),
    meta('name', 'twitter:card', 'summary_large_image'),
    `<link rel="canonical" href="${escapeHtml(pageUrl)}">`,
    ...(indexable
      ? [
          `<link rel="alternate" hreflang="en" href="${escapeHtml(url.origin + memorialPath(route.slug, 'en'))}">`,
          `<link rel="alternate" hreflang="fil" href="${escapeHtml(url.origin + memorialPath(route.slug, 'fil'))}">`,
          `<link rel="alternate" hreflang="x-default" href="${escapeHtml(url.origin + memorialPath(route.slug, 'en'))}">`,
        ]
      : [meta('name', 'robots', 'noindex, nofollow')]),
    `<script id="alitaptap-data" type="application/json">${scriptJson(data)}</script>`,
  ].join('\n    ');

  const removeElement = { element: (el: Element) => void el.remove() };
  const page = new HTMLRewriter()
    .on('html', { element: (el) => void el.setAttribute('lang', route.lang === 'fil' ? 'fil' : 'en') })
    .on('title', { element: (el) => void el.setInnerContent(title) })
    .on('meta[name="description"]', removeElement)
    .on('meta[property^="og:"]', removeElement)
    .on('meta[name^="twitter:"]', removeElement)
    .on('head', { element: (el) => void el.append(head, { html: true }) })
    .transform(shell);

  const headers = new Headers(page.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Content-Language', route.lang === 'fil' ? 'fil' : 'en');
  headers.set('Cache-Control', indexable ? 'public, max-age=0, s-maxage=15' : 'private, no-store');
  if (!indexable) headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.delete('Content-Length');
  headers.delete('ETag');
  return new Response(page.body, { status: found ? 200 : 404, headers });
}
