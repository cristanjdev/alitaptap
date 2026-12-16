import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { compact, formatDate, formatNumber } from './lib.tsx';

/**
 * Charts for the overview, to the data-viz specs: one series per chart in one validated hue
 * (--series, #0b7fa3 on the paper surface), columns at most 24 px with 4 px rounded tops
 * square on the baseline, a 2 px surface gap between neighbours, hairline grid, text in text
 * colours. Every chart has a hover and keyboard tooltip and a table view.
 */

const HEIGHT = 168;
const PAD = { top: 10, right: 8, bottom: 22, left: 40 };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A clean top for the axis and 3–4 round ticks under it. */
function ticks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  const nice = Math.max(1, step < 1 ? 1 : step);
  const out: number[] = [];
  for (let v = 0; v < max + nice; v += nice) out.push(Math.round(v));
  return out;
}

/** A column with a rounded top and a square foot. */
function column(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export function ColumnChart({ title, days, values, unit }: { title: string; days: string[]; values: number[]; unit: string }) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const titleId = useId();
  const total = values.reduce((a, b) => a + b, 0);
  const max = Math.max(...values, 0);
  const axis = ticks(max);
  const top = axis.at(-1)!;

  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const slot = values.length ? plotW / values.length : 0;
  // The column never fills its slot: 2 px of surface between neighbours at the least.
  const barW = Math.max(1, Math.min(24, slot - 2, slot * 0.7));
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const xOf = (i: number) => PAD.left + i * slot + (slot - barW) / 2;
  const labelAt = [0, Math.floor((values.length - 1) / 2), values.length - 1];

  const onKey = (event: KeyboardEvent) => {
    if (!values.length) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const step = event.key === 'ArrowRight' ? 1 : -1;
      setActive((i) => Math.min(values.length - 1, Math.max(0, (i ?? (step > 0 ? -1 : values.length)) + step)));
    } else if (event.key === 'Home') setActive(0);
    else if (event.key === 'End') setActive(values.length - 1);
    else if (event.key === 'Escape') setActive(null);
  };

  return (
    <figure className="chart-card">
      <figcaption>
        <span id={titleId} className="chart-title">{title}</span>
        <span className="chart-total">
          {formatNumber(total)} <span className="muted">in {values.length} days</span>
        </span>
      </figcaption>
      <div className="chart-plot" ref={wrap}>
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-labelledby={titleId}
            aria-describedby={`${titleId}-hint`}
            tabIndex={0}
            onKeyDown={onKey}
            onBlur={() => setActive(null)}
            onPointerLeave={() => setActive(null)}
          >
            {axis.map((t) => (
              <g key={t}>
                <line className="grid" x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
                <text className="tick" x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end">
                  {compact(t)}
                </text>
              </g>
            ))}
            {values.map((v, i) => (
              <path key={days[i]} className={active === i ? 'bar active' : 'bar'} d={column(xOf(i), y(v), barW, y(0) - y(v))} />
            ))}
            {labelAt.map((i, n) =>
              days[i] ? (
                <text key={`${i}-${n}`} className="tick" x={xOf(i) + barW / 2} y={HEIGHT - 6} textAnchor={n === 0 ? 'start' : n === 2 ? 'end' : 'middle'}>
                  {formatDate(days[i]).replace(/, \d{4}$/, '')}
                </text>
              ) : null,
            )}
            {/* Hit areas: the whole slot, full height, bigger than the column. */}
            {values.map((_, i) => (
              <rect
                key={`hit-${days[i]}`}
                x={PAD.left + i * slot}
                y={PAD.top}
                width={slot}
                height={plotH}
                fill="transparent"
                onPointerMove={() => setActive(i)}
              />
            ))}
          </svg>
        )}
        {active !== null && width > 0 && (
          <div
            className="tooltip"
            style={{ left: Math.min(Math.max(xOf(active) + barW / 2, 60), width - 60), top: Math.max(0, y(values[active]!) - 8) }}
            role="status"
          >
            <strong>{formatNumber(values[active]!)}</strong>
            <span>
              {unit} · {formatDate(days[active])}
            </span>
          </div>
        )}
      </div>
      <p id={`${titleId}-hint`} className="sr-only">Use the left and right arrow keys to read each day.</p>
      <details className="table-view">
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col" className="num">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {days.map((day, i) => (
              <tr key={day}>
                <td>{formatDate(day)}</td>
                <td className="num">{formatNumber(values[i] ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** Ranked horizontal bars, one hue, the value at each tip: parts of a whole compared with each other. */
export function BarList({ title, rows }: { title: string; rows: { label: string; value: number }[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  const total = rows.reduce((a, b) => a + b.value, 0);
  return (
    <figure className="chart-card">
      <figcaption>
        <span className="chart-title">{title}</span>
        <span className="chart-total">{formatNumber(total)}</span>
      </figcaption>
      <ul className="bar-list">
        {rows.map((row) => {
          const share = total ? Math.round((row.value / total) * 100) : 0;
          return (
            <li key={row.label} title={`${row.label}: ${formatNumber(row.value)} (${share}%)`}>
              <span className="bar-label">{row.label}</span>
              <span className="bar-track">
                <span className="bar-fill" style={{ width: `${(row.value / max) * 100}%` }} />
              </span>
              <span className="bar-value">{formatNumber(row.value)}</span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
