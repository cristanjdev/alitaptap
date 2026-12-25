/**
 * Where the islands sit in the map's box, on any screen: as large as fits and in the middle of the
 * open water. On a wide screen that is beside the title, under the header and left of the zoom
 * buttons; on a phone it is the whole box, under a strip of sky. The horizon is placed apart from
 * the islands, so there is always water between them.
 */
export interface MapBox {
  w: number;
  h: number;
  /** How far the site's header reaches over the map. */
  header: number;
}

/** The islands with the MINDANAO label below them, in the map's own units. */
export const LAND = { minX: 323, maxX: 662, minY: 157, maxY: 738 };
/** On a phone the boats, the compass and the VISAYAS label must fit beside the islands too. */
export const SEA = { minX: 250, maxX: 745 };
/** Where the horizon is drawn before it is moved. */
export const HORIZON = 134;
/**
 * On a wide screen the sky is this much taller than the header, so the header's row has room above
 * and below it. The styles move the row down by half of the difference (.site-header.is-overlay).
 */
export const SKY = 1.25;
/** The islands never get larger than this, however large the screen. */
const LARGEST = 1.25;
const WIDE = 900;

const between = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export interface MapFrame {
  /** Pixels to one unit of the map. */
  scale: number;
  /** The place on the map that is in the middle of the box. */
  x: number;
  y: number;
  /** How far the sky and its horizon are moved up (negative) or down. */
  sky: number;
}

export function frameMap({ w, h, header }: MapBox): MapFrame {
  const wide = w >= WIDE;
  const horizon = wide ? header * SKY : h * 0.09;
  const [left, right] = wide ? [w * 0.41, w - 90] : [0, w];
  const top = horizon + (wide ? between(h * 0.06, 14, 56) : 16);
  const bottom = h - (wide ? between(h * 0.055, 12, 52) : 28);
  const across = wide ? LAND : SEA;
  const scale = Math.max(0.1, Math.min((right - left) / (across.maxX - across.minX), (bottom - top) / (LAND.maxY - LAND.minY), LARGEST));
  const x = (across.minX + across.maxX) / 2 - ((left + right) / 2 - w / 2) / scale;
  const y = (LAND.minY + LAND.maxY) / 2 - ((top + bottom) / 2 - h / 2) / scale;
  return { scale, x, y, sky: y - h / 2 / scale + horizon / scale - HORIZON };
}
