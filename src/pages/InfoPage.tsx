import { Link } from 'react-router';
import { withLang } from '../../shared/paths.ts';
import { Footer } from '../components/Header.tsx';
import { useT } from '../i18n.ts';
import { useTitle } from '../lib/hooks.ts';

export type InfoKey = 'about' | 'how' | 'privacy' | 'terms';

/** Short text pages. Their final wording comes with the copywriter and the lawyer. */
export default function InfoPage({ page }: { page: InfoKey }) {
  const { t } = useT();
  const title = t(`pages.${page}.title`);
  const body = t(`pages.${page}.body`, { returnObjects: true }) as unknown as string[];
  useTitle(`${title} · Alitaptap`);

  return (
    <div className="page-light">
      <main id="main" className="page-shell">
        <header className="page-hero">
          <div className="page-hero-inner">
            <div className="page-hero-title">
              <h1>{title}</h1>
            </div>
          </div>
        </header>
        <div className="page-wide prose">
          <article className="prose-card">
            <div className="prose-body">
              {body.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </article>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export function NotFoundPage() {
  const { t, lang } = useT();
  useTitle(`${t('pages.notFound.title')} · Alitaptap`);
  return (
    <div className="page-light">
      <main id="main" className="page-narrow">
        <div className="notice">
          <h1>{t('pages.notFound.title')}</h1>
          <p>{t('pages.notFound.body')}</p>
          <Link className="btn btn-gold" to={withLang('/', lang)}>{t('pages.back')}</Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
