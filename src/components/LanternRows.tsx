import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { ropeOf, type LanternRow } from '../park/lantern-flight.ts';

/** Room at a letter's place for a space, as a part of a letter's width. */
const SPACE = 0.7;

interface LanternRowsProps {
  words: string[];
  /** Beside the big lantern they hang in the 3D park: here is only their place. */
  inScene: boolean;
  onPlace: (rows: LanternRow[] | null) => void;
}

/**
 * Little paper lanterns on a string, a letter on each. Beside the big lantern the park draws them
 * (lantern-rows.ts) and this keeps their place among the words; above it, on narrow screens, they
 * are drawn here, across from edge to edge.
 */
export function LanternRows({ words, inScene, onPlace }: LanternRowsProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const text = words.join('\n');

  useLayoutEffect(() => {
    const root = rootRef.current;
    const block = root?.parentElement;
    if (!root || !block) return;
    let told = '';
    const tell = (rows: LanternRow[] | null) => {
      const next = JSON.stringify(rows);
      if (next === told) return;
      told = next;
      onPlace(rows);
    };

    const measure = () => {
      const view = root.closest('.park-full-shrine')?.getBoundingClientRect();
      const box = root.getBoundingClientRect();
      if (!view || box.width === 0) {
        tell(null);
        return;
      }
      const left = box.left - view.left;
      const top = box.top - view.top;
      const away = inScene && getComputedStyle(block).position === 'absolute';
      root.classList.toggle('is-in-scene', away);
      const placed: LanternRow[] = [];
      root.querySelectorAll<HTMLElement>('.lantern-row').forEach((el, i) => {
        const letters = [...el.querySelectorAll<HTMLElement>('.lantern-letter')];
        const row: LanternRow = {
          letters: letters.map((one) => ({ letter: one.textContent, x: el.offsetLeft + one.offsetLeft + one.offsetWidth / 2 })),
          top: el.offsetTop,
          pitch: letters[0]!.getBoundingClientRect().width,
        };
        if (away) {
          placed.push({ ...row, top: row.top + top, letters: row.letters.map((one) => ({ ...one, x: one.x + left })) });
          return;
        }
        const { at } = ropeOf(row);
        const from = -left - 20;
        const to = view.width - left + 20;
        const line = Array.from({ length: 49 }, (_, k) => from + ((to - from) * k) / 48);
        root.querySelectorAll('path[data-string]')[i]?.setAttribute('d', `M${line.map((x) => `${x.toFixed(1)} ${at(x).toFixed(1)}`).join('L')}`);
        letters.forEach((one, k) => (one.style.transform = `translateY(${(at(row.letters[k]!.x) - row.top).toFixed(1)}px)`));
      });
      tell(away ? placed : null);
    };

    measure();
    const watch = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    watch?.observe(root);
    // "Read More" makes the block taller, which moves the rows.
    watch?.observe(block);
    window.addEventListener('resize', measure);
    return () => {
      watch?.disconnect();
      window.removeEventListener('resize', measure);
      onPlace(null);
    };
  }, [text, inScene, onPlace]);

  const longest = Math.max(...words.map((word) => [...word].reduce((sum, letter) => sum + (letter === ' ' ? SPACE : 1), 0)));
  let nth = 0;
  return (
    <div ref={rootRef} className={words.length > 1 ? 'lantern-rows is-many' : 'lantern-rows'} aria-hidden="true" style={{ '--letters': longest, '--space': SPACE } as CSSProperties}>
      <svg className="lantern-strings">
        <defs>
          <radialGradient id="lantern-paper" cx=".5" cy=".55" r=".75">
            <stop offset="0" stopColor="#fff3cf" />
            <stop offset=".55" stopColor="#f6d58c" />
            <stop offset="1" stopColor="#cf9544" />
          </radialGradient>
        </defs>
        {words.map((word) => (
          <path key={word} data-string="" />
        ))}
      </svg>
      {words.map((word) => (
        <div key={word} className="lantern-row">
          {[...word].map((letter, i) =>
            letter === ' ' ? (
              <span key={i} className="lantern-space" />
            ) : (
              <span key={i} className="lantern-letter" style={{ '--i': nth++ } as CSSProperties}>
                <svg viewBox="-33 0 66 80">
                  <path className="cord" d="M0 0V9" />
                  <rect className="cap" x="-14" y="7" width="28" height="5" rx="1.5" />
                  <path className="paper" d="M-19 12H19Q32 42 19 72H-19Q-32 42-19 12Z" />
                  <path className="rib" d="M-23.5 27H23.5M-23.5 57H23.5" />
                  <rect className="cap" x="-14" y="71" width="28" height="4.5" rx="1.5" />
                  <text y="54">{letter}</text>
                </svg>
              </span>
            ),
          )}
        </div>
      ))}
    </div>
  );
}
