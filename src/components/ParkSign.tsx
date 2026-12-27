import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router';
import { withLang } from '../../shared/paths.ts';
import type { Lantern } from '../../shared/types.ts';
import { useT } from '../i18n.ts';
import { lifeYears } from '../lib/format.ts';
import { Icon } from './Icon.tsx';
import { PetPortrait } from './PetPortrait.tsx';

interface ParkSignProps {
  id: string;
  title: string;
  /** What to say, and offer, in a park without lanterns. */
  empty: string;
  /** The nearest lanterns, nearest first. */
  pets: Lantern[];
  /** Trees in the park, when known. */
  trees: number | null;
  onWalk: (lantern: Lantern) => void;
  onList: () => void;
  /** The groves of this park, if it has more than one. */
  children: ReactNode;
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

function Trees({ count }: { count: number | null }) {
  const { t } = useT();
  return count ? <p className="park-sign-trees">{t('park.trees', { count })}</p> : null;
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

/** The park's wooden sign, with the nearest pets' photos hanging under it on a rope. */
export function ParkSign({ id, title, empty, pets, trees, onWalk, onList, children, away, onPoint }: ParkSignProps & {
  /** Out of the way, while a lantern is open. */
  away: boolean;
  onPoint: (pointed: boolean) => void;
}) {
  const { t } = useT();
  // The nearest change as the visitor walks, but not under the pointer.
  const [held, setHeld] = useState<Lantern[] | null>(null);
  const shown = held ?? pets;
  // In an order that stays, so that a photo slides to its new place instead of being put there anew.
  const hung = shown.map((pet, i) => ({ pet, i })).sort((a, b) => a.pet.slug.localeCompare(b.pet.slug));

  return (
    <aside
      id={id}
      className={away ? 'park-sign away' : 'park-sign'}
      aria-label={t('park.aside')}
      inert={away || undefined}
      onPointerEnter={() => {
        setHeld(pets);
        onPoint(true);
      }}
      onPointerLeave={() => {
        setHeld(null);
        onPoint(false);
      }}
    >
      <div className="park-sign-board">
        <div>
          <h1>{title}</h1>
          <Trees count={trees} />
        </div>
      </div>
      {shown.length === 0 ? (
        <Empty text={empty} />
      ) : (
        <>
          <ul className="park-sign-pets" style={{ '--n': shown.length } as CSSProperties}>
            {hung.map(({ pet, i }) => (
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
export function ParkSheet({ id, title, empty, pets, trees, onWalk, onList, children, hint, open, onClose }: ParkSignProps & {
  hint: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const { t, lang } = useT();
  return (
    <aside id={id} className={open ? 'park-sheet open' : 'park-sheet'} aria-label={t('park.aside')} aria-hidden={!open} inert={!open || undefined}>
      <div className="park-sheet-face">
        <button type="button" className="park-sheet-close" aria-label={t('park.closePanel')} title={t('park.closePanel')} onClick={onClose}>
          <Icon name="chevron-down" size={24} />
        </button>
        <h1>{title}</h1>
        <Trees count={trees} />
        {hint && <p className="park-sheet-hint">{hint}</p>}
        {pets.length === 0 ? (
          <Empty text={empty} />
        ) : (
          <>
            <ul className="park-sheet-pets">
              {pets.map((pet) => (
                <li key={pet.slug}>
                  <button type="button" aria-label={t('park.walkThereTo', { name: pet.name })} onClick={() => onWalk(pet)}>
                    <span className="park-sign-photo">
                      <PetPortrait slug={pet.slug} species={pet.species} photo={pet.photo} alt="" size={74} />
                    </span>
                    <strong>{pet.name}</strong>
                    <span>{lifeYears(pet, lang)}</span>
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
