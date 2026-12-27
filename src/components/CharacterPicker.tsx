import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { CHARACTERS, type CharacterId } from '../park/characters.ts';
import { useT } from '../i18n.ts';
import { usePresence, useReducedMotion } from '../lib/hooks.ts';
import type { Quality } from '../park/quality.ts';
import type { TurntableSpinState } from './CharacterTurntable.tsx';
import { Icon } from './Icon.tsx';
import { Loading } from './Loading.tsx';

/** Lazy-load Three.js multi-viewport gallery so the main bundle stays light until opened. */
const loadGallery = () => import('./CharacterTurntable.tsx');
const CharacterGalleryCanvas = lazy(loadGallery);

/** Called when the pointer reaches the button, so the characters are on their way before the click. */
export const preloadPicker = () => void loadGallery().then((gallery) => gallery.preloadCharacters(), () => {});

/** Crisp mini portrait badge for each playable 3D character. */
export function CharacterBadge({ id, size = 28 }: { id: CharacterId; size?: number }) {
  return (
    <svg className="icon character-badge" width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
      {id === 'cat' && (
        <>
          <circle cx="18" cy="18" r="17" fill="#184A5C" />
          <circle cx="18" cy="9.5" r="3" fill="#F4C95D" />
          <path d="M11 26C9.8 24.4 9.8 21.8 11 19.6C12.4 17 15.2 15.8 18.6 15.8C20.2 15.8 21.6 16.2 22.8 17L23.6 14.5C23.8 13.9 24.6 13.9 25 14.4L26.2 16.4L27.8 14.9C28.3 14.5 29.1 14.8 29 15.5L28.8 18.6C29.7 20 30 21.8 29.5 23.5C28.9 25.5 27.1 26.8 24.8 26.8H13.4C12.2 26.8 11.4 26.5 11 26Z" fill="#F3EDE2" />
          <path d="M11.6 25.4C7.8 25.4 5.5 22.6 6.2 19.2C6.6 17 8.5 16 10.2 16.9" stroke="#F3EDE2" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="23.5" cy="21" r="1.1" fill="#143D4C" />
          <circle cx="26.8" cy="21" r="1.1" fill="#143D4C" />
        </>
      )}
      {id === 'aspin' && (
        <>
          <circle cx="18" cy="18" r="17" fill="#184A5C" />
          <path d="M10.5 16L12.5 9.5C13 8.2 14.8 8.4 15.1 9.8L15.6 13.2" fill="#B8844F" />
          <path d="M25.5 16L23.5 9.5C23 8.2 21.2 8.4 20.9 9.8L20.4 13.2" fill="#B8844F" />
          <circle cx="18" cy="18.5" r="7.5" fill="#DCAA72" />
          <ellipse cx="18" cy="21.5" rx="4.2" ry="3.2" fill="#F5ECDC" />
          <circle cx="18" cy="20.4" r="1.5" fill="#2B201A" />
          <circle cx="15" cy="17.5" r="1.15" fill="#2B201A" />
          <circle cx="21" cy="17.5" r="1.15" fill="#2B201A" />
          <path d="M12 24.5L18 28.5L24 24.5Z" fill="#143D4C" />
          <circle cx="18" cy="28" r="2.2" fill="#F4C95D" />
        </>
      )}
      {id === 'keeper' && (
        <>
          <circle cx="18" cy="18" r="17" fill="#184A5C" />
          <path d="M11 31L18 19L25 31H11Z" fill="#143D4C" stroke="#F4C95D" strokeWidth="1.2" />
          <circle cx="18" cy="17.5" r="4.2" fill="#D9A782" />
          <path d="M7.5 16.2L18 10.2L28.5 16.2Z" fill="#D9BA82" />
          <circle cx="18" cy="10" r="1.4" fill="#F4C95D" />
          <circle cx="27.5" cy="23" r="2.6" fill="#F4C95D" />
        </>
      )}
      {id === 'spirit' && (
        <>
          <circle cx="18" cy="18" r="17" fill="#123647" />
          <ellipse cx="18" cy="8.5" rx="6.2" ry="1.8" stroke="#F4C95D" strokeWidth="1.4" />
          <ellipse cx="11.5" cy="21" rx="3.4" ry="6.2" transform="rotate(-18 11.5 21)" fill="#FFE699" fillOpacity="0.45" />
          <ellipse cx="24.5" cy="21" rx="3.4" ry="6.2" transform="rotate(18 24.5 21)" fill="#FFE699" fillOpacity="0.45" />
          <path d="M11.5 29L18 14L24.5 29H11.5Z" fill="#FBF8F2" />
          <circle cx="18" cy="15.5" r="4" fill="#103546" />
          <circle cx="16.7" cy="15.5" r="0.9" fill="#F4C95D" />
          <circle cx="19.3" cy="15.5" r="0.9" fill="#F4C95D" />
          <circle cx="18" cy="23" r="2.4" fill="#F4C95D" />
        </>
      )}
      {id === 'tala' && (
        <>
          <circle cx="18" cy="18" r="17" fill="#184A5C" />
          <path d="M12.5 30L14.5 22H21.5L23.5 30H12.5Z" fill="#E8833A" />
          <circle cx="18" cy="18.2" r="5.6" fill="#D9A782" />
          <path d="M9.5 16L18 10L26.5 16Z" fill="#4F7A5A" />
          <circle cx="16" cy="18.8" r="1" fill="#2B201A" />
          <circle cx="20" cy="18.8" r="1" fill="#2B201A" />
          <circle cx="9.8" cy="26.2" r="3" fill="#FFF3C4" />
        </>
      )}
    </svg>
  );
}

function makeInitialSpins(): Record<CharacterId, TurntableSpinState> {
  return {
    cat: { yaw: 0.55, velocity: 0, dragging: false },
    aspin: { yaw: 0.35, velocity: 0, dragging: false },
    keeper: { yaw: 0.45, velocity: 0, dragging: false },
    spirit: { yaw: 0.3, velocity: 0, dragging: false },
    tala: { yaw: 0.42, velocity: 0, dragging: false },
  };
}

/** The site's loading state inside a card, until its character has arrived; the two fade across. */
function CardLoading({ show, announce }: { show: boolean; announce: boolean }) {
  const { present, state } = usePresence(show, 260);
  if (!present) return null;
  return (
    // Five cards may be waiting; a screen reader hears about it once.
    <div className="park-char-waiting" data-state={state} aria-hidden={!announce}>
      <Loading size="small" />
    </div>
  );
}

export function CharacterPicker({
  value,
  quality,
  onChange,
  onClose,
  state = 'open',
}: {
  value: CharacterId;
  quality: Quality;
  onChange: (next: CharacterId) => void;
  onClose: () => void;
  state?: 'open' | 'closing';
}) {
  const { t } = useT();
  const reducedMotion = useReducedMotion();
  const [fallback, setFallback] = useState(false);
  const [ready, setReady] = useState<ReadonlySet<CharacterId>>(() => new Set());
  // Usually they are here in less time than this, and a loading state would only blink.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 700);
    return () => window.clearTimeout(timer);
  }, []);
  const [hoveredId, setHoveredId] = useState<CharacterId | null>(null);
  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const spinRef = useRef<Record<CharacterId, TurntableSpinState>>(makeInitialSpins());
  const dragRef = useRef<{ id: CharacterId; pointerId: number; lastX: number; moved: number } | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeBtnRef.current?.focus({ preventScroll: true });
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const step = (delta: -1 | 1) => {
    const idx = CHARACTERS.indexOf(value);
    const next = CHARACTERS[(idx + delta + CHARACTERS.length) % CHARACTERS.length]!;
    onChange(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      step(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      step(-1);
    }
  };

  const onCardPointerDown = (id: CharacterId) => (event: PointerEvent<HTMLButtonElement>) => {
    dragRef.current = { id, pointerId: event.pointerId, lastX: event.clientX, moved: 0 };
    spinRef.current[id].dragging = true;
    spinRef.current[id].velocity = 0;
  };

  const onCardPointerMove = (id: CharacterId) => (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== id || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.lastX;
    drag.lastX = event.clientX;
    drag.moved += Math.abs(dx);
    spinRef.current[id].yaw += dx * 0.014;
    spinRef.current[id].velocity = dx * 0.24;
  };

  const onCardPointerUp = (id: CharacterId) => (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== id || drag.pointerId !== event.pointerId) return;
    spinRef.current[id].dragging = false;
    dragRef.current = null;
    if (drag.moved < 8) {
      onChange(id);
    }
  };

  const onCardPointerCancel = (id: CharacterId) => () => {
    spinRef.current[id].dragging = false;
    dragRef.current = null;
  };

  return (
    <section
      className="park-char-overlay"
      data-state={state}
      role="dialog"
      aria-modal="true"
      aria-label={t('park.chooseCharacter')}
      onKeyDown={onKeyDown}
    >
      <div className="park-char-backdrop-glow" aria-hidden="true" />

      {!fallback && (
        <Suspense fallback={null}>
          <CharacterGalleryCanvas
            slotRefs={slotRefs}
            spinRef={spinRef}
            activeId={value}
            hoveredId={hoveredId}
            quality={quality}
            reducedMotion={reducedMotion}
            onReady={(id) => setReady((before) => new Set(before).add(id))}
            onFallback={() => setFallback(true)}
          />
        </Suspense>
      )}

      <header className="park-char-overlay-head">
        <div>
          <h2>{t('park.chooseCharacter')}</h2>
          <p className="park-char-overlay-sub">{t('park.dragToRotate')}</p>
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          className="park-char-close"
          aria-label={t('park.closeCharacters')}
          onClick={onClose}
        >
          <Icon name="close" size={18} />
        </button>
      </header>

      <div className="park-char-columns" role="radiogroup" aria-label={t('park.chooseCharacter')}>
        {CHARACTERS.map((id, index) => {
          const active = id === value;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              className={active ? 'park-char-column active' : 'park-char-column'}
              onPointerEnter={() => setHoveredId(id)}
              onPointerLeave={() => setHoveredId((cur) => (cur === id ? null : cur))}
              onPointerDown={onCardPointerDown(id)}
              onPointerMove={onCardPointerMove(id)}
              onPointerUp={onCardPointerUp(id)}
              onPointerCancel={onCardPointerCancel(id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onChange(id);
                }
              }}
            >
              <div
                className="park-char-column-stage"
                ref={(el) => {
                  slotRefs.current[index] = el;
                }}
              >
                <CardLoading show={slow && !fallback && !ready.has(id)} announce={active} />
                {fallback && (
                  <div className="park-char-fallback">
                    <CharacterBadge id={id} size={96} />
                  </div>
                )}
              </div>

              <div className="park-char-column-meta">
                <h3 className="park-char-column-name">{t(`park.characters.${id}.name`)}</h3>
                <p className="park-char-column-desc">{t(`park.characters.${id}.desc`)}</p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
