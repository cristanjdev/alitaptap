import { useT } from '../i18n.ts';
import { Logo } from './Header.tsx';

/**
 * The one loading state of the site: the sleeping cat, with a firefly circling it. Its styles are
 * in index.html, which shows the same picture before any script or stylesheet has arrived.
 *
 * `small` is for inside a card, `fill` covers the box around it.
 */
export function Loading({ label, size }: { label?: string; size?: 'small' | 'fill' }) {
  const { t } = useT();
  return (
    <div className={size ? `loading loading-${size}` : 'loading'} role="status">
      <span className="loading-mark" aria-hidden="true">
        <Logo dark size={64} />
      </span>
      <span className="loading-label">{label ?? t('loading')}</span>
    </div>
  );
}

/** A whole page that is on its way. */
export function LoadingPage() {
  return (
    <main id="main" className="page-narrow">
      <Loading />
    </main>
  );
}
