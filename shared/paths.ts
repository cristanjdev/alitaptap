import type { Lang } from './types.ts';

/** English lives at the main address, Filipino under /fil (plan: Languages). */

export function langFromPath(pathname: string): Lang {
  return pathname === '/fil' || pathname.startsWith('/fil/') ? 'fil' : 'en';
}

/** The path without its language prefix: "/fil/m/bantay" -> "/m/bantay", "/fil" -> "/". */
export function stripLang(pathname: string): string {
  if (pathname === '/fil') return '/';
  return pathname.startsWith('/fil/') ? pathname.slice(4) : pathname;
}

export function withLang(path: string, lang: Lang): string {
  const bare = stripLang(path);
  if (lang === 'en') return bare;
  return bare === '/' ? '/fil' : `/fil${bare}`;
}

export const memorialPath = (slug: string, lang: Lang): string => withLang(`/m/${slug}`, lang);

export function parkPath(place: string, lang: Lang, lantern?: string): string {
  const base = withLang(`/park/${place}`, lang);
  return lantern ? `${base}?lantern=${encodeURIComponent(lantern)}` : base;
}

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])$/;

export function matchMemorialPath(pathname: string): { slug: string; lang: Lang } | null {
  const match = /^\/(?:(fil)\/)?m\/([^/]+)\/?$/.exec(pathname);
  if (!match || !SLUG_PATTERN.test(match[2]!)) return null;
  return { slug: match[2]!, lang: match[1] ? 'fil' : 'en' };
}

const SLUG_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/**
 * "bantay-k7m2q9xd": the name plus 8 characters from a strong random source, so an unlisted
 * memorial's link can't be guessed. The database makes real slugs (private.new_slug); this
 * copy of its rules serves the tests' in-memory store.
 */
export function newSlug(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  const random = crypto.getRandomValues(new Uint8Array(8));
  const suffix = [...random].map((byte) => SLUG_ALPHABET[byte % SLUG_ALPHABET.length]).join('');
  return `${base || 'pet'}-${suffix}`;
}
