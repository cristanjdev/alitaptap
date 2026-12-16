import { isWalkable, type ParkLayout, type Vec2 } from './layout.ts';

/**
 * A walkable grid over the park with A* paths, standing in for a navigation mesh until the
 * real park models (and their baked navmesh) arrive. Half-metre cells; paths are smoothed so
 * walking follows straight lines wherever nothing is in the way.
 */
export class NavGrid {
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  readonly originX: number;
  readonly originZ: number;
  readonly walkable: Uint8Array;

  constructor(layout: ParkLayout, cell = 0.5) {
    this.cell = cell;
    this.originX = layout.bounds.minX;
    this.originZ = layout.bounds.minZ;
    this.cols = Math.ceil((layout.bounds.maxX - layout.bounds.minX) / cell);
    this.rows = Math.ceil((layout.bounds.maxZ - layout.bounds.minZ) / cell);
    this.walkable = new Uint8Array(this.cols * this.rows);
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        const center = this.center(col, row);
        this.walkable[row * this.cols + col] = isWalkable(layout, center) ? 1 : 0;
      }
    }
  }

  private center(col: number, row: number): Vec2 {
    return { x: this.originX + (col + 0.5) * this.cell, z: this.originZ + (row + 0.5) * this.cell };
  }

  private cellOf(p: Vec2): [number, number] {
    return [Math.floor((p.x - this.originX) / this.cell), Math.floor((p.z - this.originZ) / this.cell)];
  }

  isOpen(col: number, row: number): boolean {
    return col >= 0 && row >= 0 && col < this.cols && row < this.rows && this.walkable[row * this.cols + col] === 1;
  }

  canStand(p: Vec2): boolean {
    const [col, row] = this.cellOf(p);
    return this.isOpen(col, row);
  }

  /** The closest open point within `radius` metres, searching outward ring by ring. */
  nearestOpen(p: Vec2, radius = 6): Vec2 | null {
    const [col, row] = this.cellOf(p);
    if (this.isOpen(col, row)) return p;
    const maxRing = Math.ceil(radius / this.cell);
    for (let ring = 1; ring <= maxRing; ring++) {
      let best: Vec2 | null = null;
      let bestDistance = Infinity;
      for (let dr = -ring; dr <= ring; dr++) {
        for (let dc = -ring; dc <= ring; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring || !this.isOpen(col + dc, row + dr)) continue;
          const c = this.center(col + dc, row + dr);
          const d = Math.hypot(c.x - p.x, c.z - p.z);
          if (d < bestDistance) {
            best = c;
            bestDistance = d;
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  /** True when a straight walk from a to b stays on open ground. */
  clearLine(a: Vec2, b: Vec2): boolean {
    const distance = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(distance / (this.cell * 0.5)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (!this.canStand({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })) return false;
    }
    return true;
  }

  /** Waypoints from `from` to `to` (not including `from`), or null when unreachable. */
  findPath(from: Vec2, to: Vec2): Vec2[] | null {
    const start = this.nearestOpen(from, 2);
    const goal = this.nearestOpen(to, 4);
    if (!start || !goal) return null;
    if (this.clearLine(start, goal)) return [goal];

    const [sc, sr] = this.cellOf(start);
    const [gc, gr] = this.cellOf(goal);
    const size = this.cols * this.rows;
    const startIndex = sr * this.cols + sc;
    const goalIndex = gr * this.cols + gc;
    const g = new Float32Array(size).fill(Infinity);
    const came = new Int32Array(size).fill(-1);
    const closed = new Uint8Array(size);
    const heap = new MinHeap();
    const octile = (c: number, r: number) => {
      const dx = Math.abs(c - gc);
      const dz = Math.abs(r - gr);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };

    g[startIndex] = 0;
    heap.push(startIndex, octile(sc, sr));
    while (heap.size > 0) {
      const current = heap.pop();
      if (current === goalIndex) break;
      if (closed[current]) continue;
      closed[current] = 1;
      const cc = current % this.cols;
      const cr = Math.floor(current / this.cols);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nc = cc + dc;
          const nr = cr + dr;
          if (!this.isOpen(nc, nr)) continue;
          // No cutting corners past a trunk.
          if (dr && dc && (!this.isOpen(cc + dc, cr) || !this.isOpen(cc, cr + dr))) continue;
          const index = nr * this.cols + nc;
          const cost = g[current]! + (dr && dc ? Math.SQRT2 : 1);
          if (cost < g[index]!) {
            g[index] = cost;
            came[index] = current;
            heap.push(index, cost + octile(nc, nr));
          }
        }
      }
    }
    if (came[goalIndex] === -1 && goalIndex !== startIndex) return null;

    const cells: Vec2[] = [];
    for (let at = goalIndex; at !== -1 && at !== startIndex; at = came[at]!) {
      cells.push(this.center(at % this.cols, Math.floor(at / this.cols)));
    }
    cells.reverse();
    cells[cells.length - 1] = goal;

    // String-pull: keep only the corners we can't see past.
    const path: Vec2[] = [];
    let anchor = start;
    for (let i = 0; i < cells.length; i++) {
      const nextCell = cells[i + 1];
      if (!nextCell || !this.clearLine(anchor, nextCell)) {
        path.push(cells[i]!);
        anchor = cells[i]!;
      }
    }
    return path;
  }
}

class MinHeap {
  private readonly items: number[] = [];
  private readonly priorities: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, priority: number): void {
    this.items.push(item);
    this.priorities.push(priority);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.priorities[parent]! <= this.priorities[i]!) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const top = this.items[0]!;
    const lastItem = this.items.pop()!;
    const lastPriority = this.priorities.pop()!;
    if (this.items.length > 0) {
      this.items[0] = lastItem;
      this.priorities[0] = lastPriority;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let smallest = i;
        if (left < this.items.length && this.priorities[left]! < this.priorities[smallest]!) smallest = left;
        if (right < this.items.length && this.priorities[right]! < this.priorities[smallest]!) smallest = right;
        if (smallest === i) break;
        this.swap(i, smallest);
        i = smallest;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    [this.items[a], this.items[b]] = [this.items[b]!, this.items[a]!];
    [this.priorities[a], this.priorities[b]] = [this.priorities[b]!, this.priorities[a]!];
  }
}
