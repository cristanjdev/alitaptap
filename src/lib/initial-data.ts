import type { Memorial } from '../../shared/types.ts';

/**
 * The Worker inlines a shared memorial's data into the page (see worker/share.ts), so the
 * first render needs no API call. It is used once, for the slug it was made for.
 */
interface InitialData {
  slug: string;
  memorial: Memorial | null;
  private: boolean;
}

let initial: InitialData | null | undefined;

export function takeInitialMemorial(slug: string): { memorial: Memorial | null; private: boolean } | null {
  if (initial === undefined) {
    const element = document.getElementById('alitaptap-data');
    try {
      initial = element?.textContent ? (JSON.parse(element.textContent) as InitialData) : null;
    } catch {
      initial = null;
    }
    element?.remove();
  }
  if (!initial || initial.slug !== slug) return null;
  const found = { memorial: initial.memorial, private: initial.private };
  initial = null;
  return found;
}
