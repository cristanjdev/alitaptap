import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ACTIONS_AT,
  ENVELOPE_WIDTH,
  envelopeLayout,
  envelopePose,
  FLAP_LENGTH,
  flapShape,
  LOWER_FROM,
  NOTCH,
  OPENING_MS,
  type FlapFace,
} from '../lib/envelope.ts';
import { useReducedMotion } from '../lib/hooks.ts';
import { Icon } from './Icon.tsx';

const OUTSIDE = [250, 232, 193] as const;
const INSIDE = [214, 173, 112] as const;
/** Paper in its own shade turns brown, not grey. */
const SHADE = [104, 62, 28] as const;
const paper = (base: readonly [number, number, number], lit: number): string =>
  `rgb(${base.map((part, i) => Math.round(SHADE[i]! + (part - SHADE[i]!) * lit)).join(' ')})`;

const screenSize = () => ({ w: document.documentElement.clientWidth, h: window.innerHeight });

/**
 * A sealed envelope that opens by itself: the flap slips out from under
 * its seal and bends back, the envelope lowers, and the card slides up out of it
 * as soon as it is ready.
 */
export function Letter({ open, ready, onOpened, onClose, closeLabel, note, actions, children }: {
  /** The flap may start. */
  open: boolean;
  /** The card may come out. */
  ready: boolean;
  /** The card is out. */
  onOpened: () => void;
  onClose: () => void;
  closeLabel: string;
  note?: string | null;
  actions: ReactNode;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  const [screen, setScreen] = useState(screenSize);
  const [offered, setOffered] = useState(false);
  const layout = useMemo(() => envelopeLayout(screen.w, screen.h), [screen.w, screen.h]);
  const id = useId();
  const envelope = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const flap = useRef<SVGSVGElement>(null);
  const time = useRef(0);
  const held = useRef(0);
  const mayRise = useRef(ready);
  mayRise.current = ready;
  const opened = useRef(onOpened);
  opened.current = onOpened;

  useEffect(() => {
    const measure = () => setScreen(screenSize());
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const place = useRef(() => {});
  place.current = () => {
    const pose = envelopePose(time.current, held.current);
    const box = envelope.current;
    const sheet = card.current;
    const drawing = flap.current;
    if (!box || !sheet || !drawing) return;
    box.style.transform = `translate3d(0, ${(layout.closedTop - layout.openTop) * (1 - pose.lowered)}px, 0)`;
    sheet.style.transform = `translate3d(0, ${-layout.rise * pose.risen}px, 0) rotate(${-0.8 * pose.risen}deg)`;

    const shape = flapShape(pose.turn, pose.curl);
    const [shade, outside, inside] = drawing.querySelectorAll('path');
    const [outsideLight, insideLight] = drawing.querySelectorAll('linearGradient');
    const paint = (path: Element, light: Element, face: FlapFace, base: readonly [number, number, number]) => {
      path.setAttribute('d', face.path);
      light.setAttribute('y1', String(face.from));
      light.setAttribute('y2', String(face.to));
      light.children[0]!.setAttribute('stop-color', paper(base, face.lit[0]));
      light.children[1]!.setAttribute('stop-color', paper(base, face.lit[1]));
    };
    paint(outside!, outsideLight!, shape.outside, OUTSIDE);
    paint(inside!, insideLight!, shape.inside, INSIDE);
    // Its shadow on the envelope spreads and fades as it lifts away.
    const reach = Math.max(0, shape.low);
    const drop = 4 + shape.lift * 0.16;
    shade!.setAttribute('d', reach > 1 ? `M6 0L${ENVELOPE_WIDTH / 2} ${(reach + drop) * 1.03}L${ENVELOPE_WIDTH - 6} 0Z` : '');
    shade!.setAttribute('opacity', String(Math.max(0, 0.3 - shape.lift * 0.0022)));
    // Lying back it is behind the card; until then it is in front of everything but the seal.
    drawing.style.zIndex = reach < 1 ? '1' : '4';
  };

  useLayoutEffect(() => place.current(), [layout]);

  useEffect(() => {
    if (!(reducedMotion ? ready : open)) return;
    if (reducedMotion || time.current - held.current >= OPENING_MS) {
      time.current = OPENING_MS;
      held.current = 0;
      place.current();
      setOffered(true);
      opened.current();
      return;
    }
    let frame = 0;
    let last: number | null = null;
    const step = (now: number) => {
      // A slow frame slows the paper down rather than making it jump.
      if (last !== null) time.current += Math.min(34, now - last);
      last = now;
      if (!mayRise.current) held.current = Math.max(held.current, time.current - LOWER_FROM);
      place.current();
      const went = time.current - held.current;
      if (went >= ACTIONS_AT) setOffered(true);
      if (went < OPENING_MS) frame = requestAnimationFrame(step);
      else opened.current();
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [open, reducedMotion && ready, reducedMotion]);

  const depth = layout.height / layout.scale;
  const middle = ENVELOPE_WIDTH / 2;
  const edge = `M0 4Q0 0 4 0L${middle - 20} ${NOTCH - 3}Q${middle} ${NOTCH + 3} ${middle + 20} ${NOTCH - 3}L${ENVELOPE_WIDTH - 4} 0Q${ENVELOPE_WIDTH} 0 ${ENVELOPE_WIDTH} 4`;

  return (
    <div className="letter">
      <div className="letter-in">
        <div ref={envelope} className="letter-envelope" style={{ top: layout.openTop, width: layout.width, height: layout.height }}>
          <span className="letter-back" />
          <svg ref={flap} className="letter-flap" viewBox={`0 0 ${ENVELOPE_WIDTH} ${FLAP_LENGTH}`} aria-hidden="true">
            <defs>
              <linearGradient id={`${id}o`} gradientUnits="userSpaceOnUse" x1="0" x2="0"><stop offset="0" /><stop offset="1" /></linearGradient>
              <linearGradient id={`${id}i`} gradientUnits="userSpaceOnUse" x1="0" x2="0"><stop offset="0" /><stop offset="1" /></linearGradient>
            </defs>
            <path fill="#4a2a10" />
            <path fill={`url(#${id}o)`} />
            <path fill={`url(#${id}i)`} />
          </svg>
          <div ref={card} className="letter-card" style={{ top: layout.cardInset, width: layout.cardWidth, padding: layout.cardBorder }}>
            <div className="letter-picture">{children}</div>
          </div>
          <svg className="letter-front" viewBox={`0 0 ${ENVELOPE_WIDTH} ${depth}`} aria-hidden="true">
            <defs>
              <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f6e2b4" /><stop offset="1" stopColor="#dfb971" /></linearGradient>
            </defs>
            <path d={`${edge}V${depth - 9}Q${ENVELOPE_WIDTH} ${depth} ${ENVELOPE_WIDTH - 9} ${depth}H9Q0 ${depth} 0 ${depth - 9}Z`} fill={`url(#${id}f)`} />
            <path d={edge} fill="none" stroke="#fff4d6" strokeOpacity="0.75" strokeWidth="1.6" />
          </svg>
          <svg className="letter-seal" viewBox="-28 -28 56 56" style={{ top: layout.sealY, width: layout.sealRadius * 2, height: layout.sealRadius * 2 }} aria-hidden="true">
            <defs>
              <radialGradient id={`${id}w`} cx="0.38" cy="0.3" r="0.75"><stop offset="0" stopColor="#d9604a" /><stop offset="0.6" stopColor="#a83a28" /><stop offset="1" stopColor="#74200f" /></radialGradient>
            </defs>
            <path d="M-26 1C-28-12-18-19-10-24C2-29 13-25 19-19C28-13 27-3 26 6C26 18 16 23 6 26C-6 28-17 24-22 15C-25 11-26 7-26 1Z" fill={`url(#${id}w)`} />
            <circle r="17" fill="none" stroke="#5f180b" strokeOpacity="0.45" strokeWidth="2" />
            <circle r="17" cy="1" fill="none" stroke="#f0957f" strokeOpacity="0.4" strokeWidth="1" />
            <g fill="#f4b9a6" opacity="0.88" transform="translate(0 1)">
              <ellipse cy="4" rx="6.200" ry="5" />
              <circle cx="-7.400" cy="-2" r="2.500" />
              <circle cx="-2.700" cy="-6.600" r="2.500" />
              <circle cx="2.700" cy="-6.600" r="2.500" />
              <circle cx="7.400" cy="-2" r="2.500" />
            </g>
          </svg>
          <div className={`letter-words${layout.stacked ? ' is-stacked' : ''}${offered ? ' is-offered' : ''}`} style={{ top: layout.actionsTop }}>
            <div className="letter-actions">{actions}</div>
            {note && <p>{note}</p>}
          </div>
        </div>
        <button type="button" className="letter-close" style={layout.close} onClick={onClose} aria-label={closeLabel}>
          <Icon name="close" size={22} />
        </button>
      </div>
    </div>
  );
}
