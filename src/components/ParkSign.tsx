import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router';
import { withLang } from '../../shared/paths.ts';
import type { DatesTodayItem } from '../../shared/types.ts';
import { useT } from '../i18n.ts';
import { Icon } from './Icon.tsx';
import { PetPortrait } from './PetPortrait.tsx';

interface ParkSignProps {
  id: string;
  title: string;
  /** What to say, and offer, in a park without lanterns. Null when it has some. */
  empty: string | null;
  /** The pets with a marked date today. Null until known. */
  today: DatesTodayItem[] | null;
  onWalk: (pet: DatesTodayItem) => void;
  onList: () => void;
  /** The groves of this park, if it has more than one. */
  children: ReactNode;
}

/** As many photos as the sign has room for. */
const SHOWN = 3;

/** What the photos under the title are. Keeps its line while it isn't known yet, so nothing moves. */
function TodayLine({ today }: { today: DatesTodayItem[] | null }) {
  const { t } = useT();
  return <p className="park-sign-today">{today ? t(today.length > 0 ? 'park.datesToday' : 'park.noDatesToday') : '\u00a0'}</p>;
}

function Empty({ text }: { text: string }) {
  const { t, lang } = useT();
  return (
    <div className="park-sign-empty">
      <p>{text}</p>
      <Link to={withLang('/make', lang)} className="btn btn-gold">{t('header.makeMemorial')}</Link>
    </div>
  );
}

function SeeAll({ onList }: { onList: () => void }) {
  const { t } = useT();
  return (
    <button type="button" className="park-sign-all" aria-label={t('park.showList')} onClick={onList}>
      <Icon name="list" size={18} />
      {t('park.seeAll')}
    </button>
  );
}

/** The park's wooden sign, with the photos of the pets remembered today hanging under it on a rope. */
export function ParkSign({ id, title, empty, today, onWalk, onList, children, away, onPoint }: ParkSignProps & {
  /** Out of the way, while a lantern is open. */
  away: boolean;
  onPoint: (pointed: boolean) => void;
}) {
  const { t } = useT();
  const shown = today?.slice(0, SHOWN) ?? [];

  return (
    <aside
      id={id}
      className={away ? 'park-sign away' : 'park-sign'}
      aria-label={t('park.aside')}
      inert={away || undefined}
      onPointerEnter={() => onPoint(true)}
      onPointerLeave={() => onPoint(false)}
    >
      <div className="park-sign-board">
        <div>
          <h1>{title}</h1>
          {empty === null && <TodayLine today={today} />}
        </div>
      </div>
      {empty !== null ? (
        <Empty text={empty} />
      ) : (
        <>
          <ul className="park-sign-pets" aria-hidden={shown.length === 0 || undefined} style={{ '--n': shown.length } as CSSProperties}>
            {shown.map((pet, i) => (
              <li key={pet.slug} data-place={i + 1} style={{ '--i': i } as CSSProperties}>
                <button type="button" className="park-sign-pet" aria-label={t('park.walkThereTo', { name: pet.name })} onClick={() => onWalk(pet)}>
                  <span className="park-sign-photo">
                    <PetPortrait slug={pet.slug} species={pet.species} photo={pet.photo} alt="" size={74} />
                  </span>
                  <span className="park-sign-name">
                    <span className="park-sign-plate">
                      <strong>{pet.name}</strong>
                      <span className="park-sign-go">
                        {t('park.walkThere')}
                        <Icon name="forward" size={17} />
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <SeeAll onList={onList} />
        </>
      )}
      <div className="park-sign-more">{children}</div>
    </aside>
  );
}

/** The same sign on a phone: a wooden sheet from below, with the photos side by side. */
export function ParkSheet({ id, title, empty, today, onWalk, onList, children, hint, open, onClose }: ParkSignProps & {
  hint: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useT();
  const shown = today?.slice(0, SHOWN) ?? [];
  return (
    <aside id={id} className={open ? 'park-sheet open' : 'park-sheet'} aria-label={t('park.aside')} aria-hidden={!open} inert={!open || undefined}>
      <div className="park-sheet-face">
        <button type="button" className="park-sheet-close" aria-label={t('park.closePanel')} title={t('park.closePanel')} onClick={onClose}>
          <Icon name="chevron-down" size={24} />
        </button>
        <h1>{title}</h1>
        {hint && <p className="park-sheet-hint">{hint}</p>}
        {empty !== null ? (
          <Empty text={empty} />
        ) : (
          <>
            <TodayLine today={today} />
            <ul className="park-sheet-pets" aria-hidden={shown.length === 0 || undefined}>
              {shown.map((pet) => (
                <li key={pet.slug}>
                  <button type="button" aria-label={t('park.walkThereTo', { name: pet.name })} onClick={() => onWalk(pet)}>
                    <span className="park-sign-photo">
                      <PetPortrait slug={pet.slug} species={pet.species} photo={pet.photo} alt="" size={74} />
                    </span>
                    <strong>{pet.name}</strong>
                    <span className="park-sheet-kind">{pet.kinds[0] && t(`dates.${pet.kinds[0]}`)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <SeeAll onList={onList} />
          </>
        )}
        <div className="park-sign-more">{children}</div>
      </div>
    </aside>
  );
}

const KEYS = ['Walk', 'Run', 'Jump', 'Look', 'Zoom', 'Go'] as const;

/** How to move, in one line. It leaves once the visitor has walked. */
export function ParkKeys({ shown, touch }: { shown: boolean; touch: boolean }) {
  const { t } = useT();
  return (
    <p className={shown ? 'park-keys' : 'park-keys away'} aria-hidden={!shown}>
      {touch
        ? t('park.touchHint')
        : KEYS.map((key) => (
            <span key={key}>
              <kbd>{t(`park.key${key}`)}</kbd>
              {t(`park.do${key}`)}
            </span>
          ))}
    </p>
  );
}
