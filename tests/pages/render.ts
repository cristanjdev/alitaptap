import { createElement, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { vi } from 'vitest';

/**
 * Pages drawn to HTML without a browser: what a visitor sees first, before any data arrives.
 * It catches a page that crashes, and words that are missing. Effects don't run.
 */
vi.stubGlobal('window', { location: { pathname: '/' }, matchMedia: () => ({ matches: false }) });
vi.stubGlobal('document', { cookie: '', getElementById: () => null });

export const signedIn = (on: boolean): void => {
  (document as { cookie: string }).cookie = on ? 'alt_in=1' : '';
};

export function draw(page: ComponentType, path = '/', pattern = '*'): string {
  const router = createMemoryRouter([{ path: pattern, element: createElement(page) }], { initialEntries: [path] });
  return renderToString(createElement(RouterProvider, { router }))
    .replaceAll('<!-- -->', '')
    .replaceAll('&#x27;', "'")
    .replaceAll('&amp;', '&');
}
