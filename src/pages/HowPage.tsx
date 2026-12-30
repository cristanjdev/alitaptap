import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { withLang } from '../../shared/paths.ts';
import { Footer } from '../components/Header.tsx';
import { DrawnLantern, LanternPaint, Rope } from '../components/LanternRopes.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { useT } from '../i18n.ts';
import { useTitle } from '../lib/hooks.ts';

/** A round picture for a lantern's window: evening sky, and what the step is about. */
function Evening({ children }: { children: ReactNode }) {
  return (
    <svg className="portrait" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <linearGradient id="how-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#12364a" />
          <stop offset="1" stopColor="#2b5a58" />
        </linearGradient>
        <radialGradient id="how-light">
          <stop offset="0" stopColor="#ffe9a8" />
          <stop offset="0.25" stopColor="#ffd46b" stopOpacity="0.75" />
          <stop offset="1" stopColor="#ffc454" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="100" height="100" fill="url(#how-sky)" />
      {children}
    </svg>
  );
}

const PETALS = [0, 60, 120, 180, 240, 300];
const FLIES = [[28, 26, 13], [70, 20, 10], [82, 46, 12], [17, 53, 9], [50, 36, 15]] as const;
/** Lanterns in the tree: x, y. */
const HUNG = [[27, 58], [44, 65], [62, 62], [76, 55]] as const;

const PICTURES = [
  <PetPortrait key="pet" slug="pet-a1" species="aspin" alt="" size={150} />,
  <Evening key="gifts">
    {FLIES.map(([x, y, size]) => <circle key={x} cx={x} cy={y} r={size} fill="url(#how-light)" />)}
    <g transform="translate(50 72)">
      {PETALS.map((turn) => (
        <ellipse key={turn} cy="-11" rx="6.5" ry="11" transform={`rotate(${turn})`} fill="#fffdf5" stroke="#d9dcc8" strokeWidth="0.8" />
      ))}
      <circle r="4" fill="#efe3a4" />
    </g>
  </Evening>,
  <Evening key="park">
    <path d="M0 84Q50 74 100 84V100H0Z" fill="#17392f" />
    <path d="M45 86Q48 64 40 48L46 46Q50 56 52 56T60 44L65 47Q55 64 57 86Z" fill="#4a3528" />
    <path d="M14 44Q10 30 26 28Q32 14 50 17Q68 12 75 27Q91 29 87 44Q80 54 66 49Q50 56 35 50Q20 54 14 44Z" fill="#2c6147" />
    {HUNG.map(([x, y]) => (
      <g key={x}>
        <circle cx={x} cy={y + 4} r="11" fill="url(#how-light)" opacity="0.7" />
        <path d={`M${x} ${y - 10}V${y}`} stroke="#caa566" strokeWidth="0.9" />
        <rect x={x - 3.5} y={y} width="7" height="8" rx="1.5" fill="#ffe2a0" stroke="#8a6225" />
      </g>
    ))}
  </Evening>,
];

/** /how-it-works: the three steps, each in a lantern of its own on one rope. */
export default function HowPage() {
  const { t, lang } = useT();
  const steps = t('pages.how.steps', { returnObjects: true }) as unknown as { title: string; text: string }[];
  useTitle(`${t('pages.how.title')} · Alitaptap`);

  return (
    <div className="page-light">
      <main id="main" className="ropes-page">
        <header className="ropes-head">
          <h1>{t('pages.how.title')}</h1>
        </header>
        <LanternPaint />
        <div className="how-hang">
          <Rope />
          <ol className="how-steps">
            {steps.map((step, i) => (
              <li key={step.title}>
                <span className="how-lantern">
                  <DrawnLantern start={i * 2.7}>{PICTURES[i]}</DrawnLantern>
                </span>
                <div>
                  <h2>{step.title}</h2>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <Link to={withLang('/make', lang)} className="btn btn-gold btn-lg how-make">{t('pages.how.make')}</Link>
      </main>
      <Footer />
    </div>
  );
}
