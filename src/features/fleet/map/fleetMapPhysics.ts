// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/**
 * The Fleet map's squares make room for the face, on damped springs: the whole fleet is aware of each square's
 * position, and one that expands ripples through the others with fluid, physics-like motion. The framework-free core, as `shared/accDragPhysics.ts` is for the
 * drag: the field, the sources, the integrator, the rest test and the pick, with no DOM, so the tests drive it on a fake
 * clock. `useFleetMapPhysics.ts` measures the cells, runs the frame loop and writes the offsets.
 *
 *   - The rest shape, the lens (`lensOf`, `lensOffset`, `lensOffsetY`). At today's heads (24px, 20px over 12px squares;
 *     a row push of at most `U_TODAY`) it is horizontal and exactly the original lens: the row neighbours give way by `u1`, half
 *     the head's width over the square's, so the clear space between the head and each neighbour is the grid gap; the
 *     push falls by `rho` a column and starts at `ROW_SHARE` (47%) of the row's in the rows beside, two rows away 22%;
 *     every rest offset is a whole device pixel and the steps between columns are ordered largest first, so the gaps only
 *     widen away from the face. A larger head (the gear's Map face size up to 56px)
 *     presses the row's nearest squares together, never closer than a third of the gap
 *     (`PRESS`), then eases out over `EASE_COLS` columns, so the lens stays local (about 15 columns at a 56px head); each
 *     row beside slides at most its share of that row (`ROW_SHARE` a row), climbing from the face's column 2.5px a square
 *     at most (`RAMP_PX`), and a lifted square slides out no further than keeps the press's floor to the square
 *     diagonally out and above it; the ramp and that floor cap the share, the more so the taller the head and the lower
 *     the ratio (Enterprise pilot, 12px squares, a 56px head: the first row beside peaks at 5px at DPR 2 against a 47%
 *     share of 10.8px, and slides 2, 1, 0px at DPR 1). A head 1px or more taller than the square (`headH`) also lifts the
 *     squares above and below by `u1y`, half its height over the square's, pressed and eased the same way over
 *     `EASE_ROWS` rows; the lifted rows follow the pill's true shape and bend back to 0 on a cosine (`BEND_STEP`). The
 *     head keeps its clear space from every square: the gap, or the face's halo where wider (`clear`).
 *   - The dynamics: every square is a mass on a damped spring (`OMEGA`, `ZETA` at today's heads: one soft settle of about
 *     4%, 0.15 to 0.2px; never a second swing, no wiggle on the drag) pulled toward its
 *     target, the same spring on both axes. Each face is a source whose growth mirrors the face's own tween (to 1 on the
 *     enter curve, to 0 on the standard curve, always from where it is; 200 and 160ms up to a 24px head, 280 and 220ms at
 *     56px, `faceTweenMsOf`, taken per layout), and a square reads it
 *     `TAU_MS` later per cell of distance: the ripple, a front that leaves the face one column every 25ms; a pressed pair
 *     has no slack, so the front crosses it at once and the pressed run moves together, as squares in contact do. The
 *     springs read the tween `LEAD_MS` ahead, the time a spring takes to get going, since the face is half grown within
 *     its first 13ms. A larger push takes more damping (`zetaOf`: under 0.25px over) and, when the face outgrows the
 *     springs, more stiffness (`stiffnessOf`: the least at which the head clears its neighbours on every 60 and 120Hz
 *     frame of its tween; a slower tween lets them ease back toward 50).
 *   - Several faces (a move to the next square, a sweep): the newest face takes over the push of the faces before it,
 *     square by square as its front arrives (`targetsAt`), so a trail of shrinking faces never piles the row up, no target
 *     passes its rest offset, and a square between two faces travels one way. The faced square itself glides back to its
 *     cell's centre as it grows.
 *   - Fixed 4ms steps on the spring's exact solution, so 30, 60 and 120Hz give one motion; a long frame (a background
 *     tab) integrates its last 100ms only, so the springs take up from where they were. At rest (no source animating,
 *     every square within 0.01px of its target) the offsets are the exact rest values and the loop stops.
 *   - The pick (`paintAt`, `paintAtRest`): while a face shows, the square whose rest paint lies under a point, else the
 *     nearest paint within half the grid gap, else nothing, so a pointer on a displaced square's paint opens that square
 *     and a pointer on empty space opens none; the page asks it between the DOM's answers (the faced cell's bridge, its
 *     room `faceAreaOf`, the cells), so a face never flips back.
 *   - A layout with no geometry (jsdom: every home 0) is inert: every offset 0, nothing moves, nothing is picked.
 */

/** A cubic-bezier easing, as framer-motion and `accMotion.ts` write one. */
type FleetMapEase = readonly [number, number, number, number];

/** The face's own tween (`MapFace` in `FleetMap.tsx`), which every source's growth mirrors. */
export interface FleetMapFaceTween {
  inMs: number;
  inEase: FleetMapEase;
  outMs: number;
  outEase: FleetMapEase;
}

/** The map's geometry: the square's side, the gap, the face's head width, all px, and the device-pixel ratio. */
export interface FleetMapGeometry {
  size: number;
  gap: number;
  head: number;
  /**
   * The head's height, px (`head × 17 / 28`, `AGENT_HEAD`). Absent, or less than 1px taller than the square in all, no
   * room is made above and below: every offset horizontal, as before.
   */
  headH?: number;
  /**
   * The clear space the head keeps from every square, px: the grid gap (absent), or the face's halo where that is wider
   * (`head / 14`: 3.4px at a 48px head over 12px squares, whose gap is 3px), so the halo never shaves a neighbour.
   */
  clear?: number;
  dpr: number;
}

/** A cell's home: its centre, px, in any one frame of reference. */
export interface FleetMapCell {
  x: number;
  y: number;
}

/** The fixed step, ms: the drag physics' 4ms. */
const STEP_MS = 4;
/** The most a frame integrates, ms: after a background tab the springs take up from where they were. */
const MAX_FRAME_MS = 100;
/**
 * The spring's natural frequency, rad/s (stiffness 2,500 per unit mass). Stiffer than a calm UI spring because the face
 * is: it is half grown in 13ms, and when it grows from a square that was pushed aside (a move to the next square) the
 * square beyond must clear its head within two frames. A move to the next square stays under 2px a frame.
 */
export const OMEGA = 50;
/** The damping ratio: one soft settle, about 4% over at most, and no second swing. */
export const ZETA = 0.7;
/**
 * The ripple's delay per cell of distance, ms: the front reaches the lens's last column (the 4th to the 7th square) about
 * 75 to 150ms after the first. Two frames (33ms) let a pointer sweeping at the ripple's own pace (a square every 33ms)
 * bunch the squares ahead of it to 0.8px.
 */
export const TAU_MS = 25;
/** How far ahead of the face's tween the springs read it, ms: about the time a spring takes to get going. */
const LEAD_MS = 30;
/** The lowest fall-off per column. */
const RHO_FLOOR = 0.7;
/** How much of the grid gap two neighbouring squares may give up before rounding: `rho = max(0.70, 1 − 0.3 × gap / u1)`. */
const GAP_GIVE = 0.3;
/** The share of the row's offset each row further from the face carries, at the first column. */
const ROW_SHARE = 0.47;
/** The farthest column and row a lens is built to (it ends far sooner: about 4 to 15 columns, 2 to 7 rows). */
const LENS_MAX = 64;
/** At rest: every square within this of its target, px … */
const REST_PX = 0.01;
/** … and slower than this, px/s (a 0.3px/s square at its target would travel 0.01px more). */
const REST_V = 0.3;

/**
 * The largest row push today (14px squares under a 24px head), px: a lens whose push is no larger is the original lens, bit for
 * bit, and its springs keep `OMEGA`, `ZETA` and `TAU_MS`.
 */
const U_TODAY = 5;
/**
 * A larger push presses the nearest squares together: two neighbours give up at most two thirds of the gap, and never
 * leave less than 1px between them …
 */
const PRESS = 2 / 3;
const MIN_GAP_PX = 1;
/**
 * … then the push eases out to 0 over this many columns (the face's row) and rows (the face's column), so the lens stays
 * local: a 22px push (a 56px head over 12px squares) reaches about 15 columns and 7 rows each way (R4: at most about 16
 * and 8).
 */
const EASE_COLS = 10;
const EASE_ROWS = 4;
/**
 * A head this much taller than the square, in all, makes room above and below: half a px a side counts as none, so 24px
 * over 14px squares (0.57px taller) and 20px over 12px squares stay horizontal (R0).
 */
const ROOM_MIN_Y = 1;
/** A lifted row bends back to 0 past the head on a cosine, in steps of at most this share of the square (R6: at most half). */
const BEND_STEP = 1 / 3;
/**
 * The rows beside the face slide at most their share (`ROW_SHARE` of the face row's offset at that column), and near the
 * face's column no square sits more than this much further out than its neighbour toward that column, px (whole device
 * pixels, rounded down): the squares over and under a tall head stay together, no gap there wider than the grid gap +
 * 2.5px. With the diagonal floor (`lensOf`), this caps the share well under 47% next to a tall head.
 */
const RAMP_PX = 2.5;
/**
 * The ripple crosses a pair of neighbours in `TAU_MS × min(1, KAPPA × slack / offset)`, where the slack is how much more
 * of the gap the pair could give at rest: a pressed pair has none, so the pressed run moves together and the front spends
 * its time in the eased tail (a uniform 25ms let a 22px push crowd the run to −2px). Every pair of today's lenses has
 * `KAPPA × slack ≥ offset`, so today's ripple keeps 25ms a cell.
 */
const KAPPA = 3;
/** A lens whose ripple would take longer than this to reach its last square, ms, takes a quicker step (M3: about 200ms). */
const FRONT_MS = 200;
/** A push larger than today's is damped so a plain step would pass its rest by at most this, px (M2: under 0.25px). */
const OVERSHOOT_PX = 0.2;
/** The stiffest spring a face may need, rad/s, and the clear space it must keep on every 60 and 120Hz frame, px (M4). */
const OMEGA_MAX = 160;
const CLEAR_PX = 0.25;

/**
 * A face's push grows as an ease-out of its growth: 98% when the face is 85% grown. So a new face's push is in place by the
 * time the face before it has shrunk away, and a square between the two never drifts back and forth (pushing exactly
 * with the growth let it come back 0.6px: the enter curve's tail is slow, the standard curve's middle is fast).
 */
const pushOf = (r: number) => 1 - (1 - r) * (1 - r);

/**
 * The lens for one geometry: the first neighbour's offsets and the rest offsets themselves, in whole device pixels:
 * horizontal `rows[dr][dc]` (`dc` from 1; column 0, the face's own, is 0) and vertical `cols[dc][dr]` (`dr` from 1; row
 * 0, the face's own, is 0).
 */
export interface FleetMapLens {
  /** The row neighbours' push, px: half the head's width over the square's. */
  u1: number;
  /** Today's fall-off per column (a lens no larger than `U_TODAY`). */
  rho: number;
  dpr: number;
  rows: readonly (readonly number[])[];
  /** The column neighbours' push, px: half the head's height over the square's, or 0 (no room above and below). */
  u1y: number;
  cols: readonly (readonly number[])[];
  /** The largest rest offset, px. */
  top: number;
  /** The most two neighbours give up of the gap in a pressed lens, px (whole device pixels). */
  press: number;
}

/**
 * One row of today's lens, in whole device pixels: the falling curve `first × rho^(dc − 1)`, each column rounded, then
 * its steps (column to column, the last one down to 0) ordered largest first and summed back from the first offset. So
 * the first offset stays, no step is larger than the one before it, and the gaps between neighbouring squares only widen
 * away from the face (rounding each offset on its own let a gap tighten again 10
 * squares out, Enterprise at DPR 1 `2 2 3 2 3 3 3 3 2 3`). The row ends when its steps are spent.
 */
const lensRowOf = (first: number, rho: number, dpr: number): number[] => {
  const a1 = Math.round(first * dpr);
  if (!(a1 > 0)) return [];
  const raw = [a1];
  for (let k = 1; k < LENS_MAX && raw[k - 1] > 0; k++) raw.push(Math.round(first * Math.pow(rho, k) * dpr));
  if (raw[raw.length - 1] !== 0) raw.push(0);
  const steps = raw
    .slice(1)
    .map((a, k) => raw[k] - a)
    .filter((d) => d > 0)
    .sort((x, y) => y - x);
  const row = [0, a1];
  for (const d of steps) row.push(row[row.length - 1] - d);
  return row;
};

/**
 * A larger push's curve, px, `k` squares past the first: today's first step (0.3 of the gap)
 * on a quadratic ease-out to 0 while that fits in `span` squares; else a steeper ease; else a pressed run at `cap` a
 * square (the most a pair may give) until the ease can take over at the same step.
 */
const easedCurve = (first: number, gap: number, cap: number, span: number) => {
  const give = GAP_GIVE * gap;
  let m = span;
  let a = first;
  let j = 0;
  if (2 * first <= give * span) m = (2 * first) / give;
  else if (2 * first > cap * span) {
    a = (cap * span) / 2;
    j = (first - a) / cap;
  }
  return (k: number) => (k <= j ? first - cap * k : a * Math.max(0, 1 - (k - j) / m) ** 2);
};

/**
 * A pressed row (or column) of a larger lens, in whole device pixels: the eased curve, each square rounded, every step
 * capped at `capDev` (the excess carried outward), then ordered largest first as today's rows are, so the gaps only widen
 * away from the face and no pair gives up more than `capDev`.
 */
const pressedRowOf = (first: number, gap: number, dpr: number, capDev: number, span: number): number[] => {
  const a1 = Math.round(first * dpr);
  if (!(a1 > 0)) return [];
  const curve = easedCurve(first, gap, capDev / dpr, span);
  const raw = [a1];
  for (let k = 1; k < LENS_MAX && raw[k - 1] > 0; k++) raw.push(Math.round(curve(k) * dpr));
  if (raw[raw.length - 1] !== 0) raw.push(0);
  const steps = raw
    .slice(1)
    .map((a, k) => raw[k] - a)
    .filter((d) => d > 0);
  for (let i = 0; i < steps.length; i++) {
    if (steps[i] <= capDev) continue;
    const extra = steps[i] - capDev;
    steps[i] = capDev;
    if (i + 1 < steps.length) steps[i + 1] += extra;
    else steps.push(extra);
  }
  steps.sort((x, y) => y - x);
  const row = [0, a1];
  for (const d of steps) row.push(row[row.length - 1] - d);
  return row;
};

/**
 * A row beside a larger head's face, in whole device pixels: `share` of the face row's offset
 * at each column, but no square more than `ramp` further out than its neighbour toward the face's column, so the row
 * climbs to its share in steps no wider than the gap + 2.5px, then follows the share as the face row eases out; past
 * that peak its steps are ordered largest first, as every row's are, so its gaps only widen away from the face.
 */
const sideRowOf = (face: readonly number[], share: number, ramp: number): number[] => rampedRowOf(face.map((a) => Math.round(share * a)), ramp);

/** A row beside, from the most each square may slide: the ramp from the face's column, then the steps past the peak largest first. */
const rampedRowOf = (want: readonly number[], ramp: number): number[] => {
  const row = [0];
  // Up by the ramp at most; once the row turns down it never climbs again (a square held back by its diagonal neighbour
  // holds back the squares past it too), so it has one peak.
  let down = false;
  for (let dc = 1; dc < want.length; dc++) {
    const next = Math.max(0, Math.min(want[dc], row[dc - 1] + ramp, down ? row[dc - 1] : Infinity));
    down ||= next < row[dc - 1];
    row.push(next);
  }
  if (!(row.length > 1 && Math.max(...row) > 0)) return [];
  const peak = row.indexOf(Math.max(...row));
  const steps = row
    .slice(peak + 1)
    .map((a, k) => row[peak + k] - a)
    .filter((step) => step > 0)
    .sort((x, y) => y - x);
  const out = row.slice(0, peak + 1);
  for (const step of steps) out.push(out[out.length - 1] - step);
  return out;
};

export const lensOf = ({ size, gap, head, headH, clear, dpr }: FleetMapGeometry): FleetMapLens => {
  const d = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  // A halo wider than the gap widens the room by the difference, rounded up to the device pixel so it never shaves a
  // neighbour; the gap itself (today's heads: their halo is 1.4 to 1.7px) changes nothing.
  const extra = clear !== undefined && Number.isFinite(clear) ? Math.max(0, clear - gap) : 0;
  const half = Number.isFinite(head - size) ? Math.max(0, (head - size) / 2) : 0;
  const u1 = half > 0 && extra > 0 ? Math.ceil((half + extra) * d - 1e-9) / d : half;
  const rho = u1 > 0 ? Math.max(RHO_FLOOR, 1 - (GAP_GIVE * Math.max(0, gap)) / u1) : 0;
  const capDev = Math.max(1, Math.floor(Math.min(PRESS * gap, gap - MIN_GAP_PX) * d + 1e-9));
  const H = headH !== undefined && Number.isFinite(headH) ? headH : 0;
  const lift = u1 > 0 && H - size >= ROOM_MIN_Y - 1e-9 ? (H - size) / 2 + extra : 0;
  const rows: number[][] = [];
  if (u1 > 0 && u1 <= U_TODAY) {
    // Today's lens, bit for bit (R0).
    for (let dr = 0; dr < LENS_MAX; dr++) {
      const row = lensRowOf(u1 * Math.pow(ROW_SHARE, dr), rho, d);
      if (!row.length) break;
      rows.push(row);
    }
  } else if (u1 > 0) {
    // A larger head: the face's row pressed and eased; each row beside slides at most its share of it, column by column,
    // ramped up from the face's column (`sideRowOf`); the diagonal floor below may hold it back further.
    const face = pressedRowOf(u1, gap, d, capDev, EASE_COLS);
    rows.push(face);
    const ramp = Math.max(1, Math.floor(RAMP_PX * d + 1e-9));
    for (let dr = 1; dr < LENS_MAX; dr++) {
      const row = sideRowOf(face, Math.pow(ROW_SHARE, dr), ramp);
      if (!row.length) break;
      rows.push(row);
    }
  }
  // The lift each column of the row beside needs to clear the head's pill (`rect rx = H / 2`) by its clear space, past
  // its sideways slide: the full `u1y` over the pill's straight top, less over its round ends, none clear of it (R1).
  const pitch = size + gap;
  const r = H / 2;
  const flat = Math.max(0, head / 2 - r);
  const reach = gap + extra + r;
  let T = 0;
  while (T < 16 && lift * Math.sin(Math.PI / (2 * (T + 1))) > BEND_STEP * size) T++;
  const bend = (k: number) => (k > T ? 0 : (1 + Math.cos((Math.PI * k) / (T + 1))) / 2);
  const liftsOf = (): number[][] => {
    const out: number[][] = [];
    if (!(lift > 0)) return out;
    const needs: number[] = [lift];
    for (let dc = 1; dc < LENS_MAX; dc++) {
      const dx = Math.max(0, dc * pitch + (rows[1]?.[dc] ?? 0) / d - size / 2 - flat);
      needs.push(dx >= reach ? 0 : Math.max(0, Math.sqrt(reach * reach - dx * dx) - (pitch - size / 2)));
      if (needs[dc] === 0) break;
    }
    // Then the bend: each column lifts at least a cosine share of every need nearer the face, so the row steps back
    // down to 0 within a few columns, a third of the square a step at most (R6).
    for (let dc = 0; dc < LENS_MAX; dc++) {
      let need = needs[dc] ?? 0;
      for (let c = 0; c < dc && c < needs.length; c++) need = Math.max(need, needs[c] * bend(dc - c));
      // Each column's lift then presses and eases up the column as the face's row does along it (R2, R3, R4).
      const col = pressedRowOf(need, gap, d, capDev, EASE_ROWS);
      if (!col.length) break;
      out.push(col);
    }
    return out;
  };
  let cols = liftsOf();
  if (cols.length && u1 > U_TODAY) {
    // Where a lifted square sits higher than the square diagonally out and up from it by more than the press allows, the
    // two keep the press's floor sideways instead: the lower square slides no further out than that, and the row settles
    // again (its ramp, its steps). Sliding less can only need more lift, so a few passes settle it (R3).
    const gapDev = Math.round(gap * d);
    const floorDev = gapDev - capDev;
    const ramp = Math.max(1, Math.floor(RAMP_PX * d + 1e-9));
    for (let pass = 0; pass < 6; pass++) {
      let changed = false;
      for (let dr = 1; dr < rows.length; dr++) {
        const want = [...rows[dr]];
        for (let dc = 0; dc < want.length; dc++) {
          if (gapDev + (cols[dc + 1]?.[dr + 1] ?? 0) - (cols[dc]?.[dr] ?? 0) >= floorDev) continue;
          const most = (rows[dr + 1]?.[dc + 1] ?? 0) + gapDev - floorDev;
          if (want[dc] > most) {
            want[dc] = most;
            changed = true;
          }
        }
        if (changed) rows[dr] = rampedRowOf(want, ramp);
      }
      if (!changed) break;
      cols = liftsOf();
    }
    while (rows.length > 1 && !rows[rows.length - 1].length) rows.pop();
  }
  const top = Math.max(rows[0]?.[1] ?? 0, cols[0]?.[1] ?? 0) / d;
  return { u1, rho, dpr: d, rows, u1y: (cols[0]?.[1] ?? 0) / d, cols, top, press: capDev / d };
};

/** A square's rest offset, px (signed, horizontal), `dc` columns and `dr` rows from the face: whole device pixels. */
export function lensOffset(lens: FleetMapLens, dc: number, dr: number): number {
  const a = dc === 0 ? 0 : (lens.rows[Math.abs(dr)]?.[Math.abs(dc)] ?? 0);
  return a === 0 ? 0 : (Math.sign(dc) * a) / lens.dpr;
}

/** A square's rest offset, px (signed, vertical: down is positive), `dc` columns and `dr` rows from the face. */
export function lensOffsetY(lens: FleetMapLens, dc: number, dr: number): number {
  const a = dr === 0 ? 0 : (lens.cols[Math.abs(dc)]?.[Math.abs(dr)] ?? 0);
  return a === 0 ? 0 : (Math.sign(dr) * a) / lens.dpr;
}

/** framer-motion's cubic bezier: x(t) solved by Newton's method, bisection when it stalls. */
export function cubicBezier([x1, y1, x2, y2]: FleetMapEase): (p: number) => number {
  const bx = (t: number) => ((1 - 3 * x2 + 3 * x1) * t + (3 * x2 - 6 * x1)) * t * t + 3 * x1 * t;
  const by = (t: number) => ((1 - 3 * y2 + 3 * y1) * t + (3 * y2 - 6 * y1)) * t * t + 3 * y1 * t;
  const dx = (t: number) => 3 * (1 - 3 * x2 + 3 * x1) * t * t + 2 * (3 * x2 - 6 * x1) * t + 3 * x1;
  return (p) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    let t = p;
    for (let i = 0; i < 8; i++) {
      const e = bx(t) - p;
      if (Math.abs(e) < 1e-6) return by(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0;
    let hi = 1;
    t = p;
    for (let i = 0; i < 30; i++) {
      const x = bx(t);
      if (Math.abs(x - p) < 1e-6) break;
      if (x < p) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return by(t);
  };
}

/** Every cell's row and column, from measured homes (never the DOM order: a row's last square is not next to the next row's first). */
interface FleetMapGrid {
  row: Int32Array;
  col: Int32Array;
  /** `row × COLS + col` → the cell's index. */
  at: Map<number, number>;
  /** No geometry: no pitch, or every home in one place (jsdom). */
  inert: boolean;
}

const COLS = 1 << 16;
const keyOf = (row: number, col: number) => row * COLS + col;

export function gridOf(cells: readonly FleetMapCell[], pitch: number): FleetMapGrid {
  const n = cells.length;
  const row = new Int32Array(n);
  const col = new Int32Array(n);
  const at = new Map<number, number>();
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of cells) {
    x0 = Math.min(x0, c.x);
    y0 = Math.min(y0, c.y);
    x1 = Math.max(x1, c.x);
    y1 = Math.max(y1, c.y);
  }
  const inert = !(pitch > 0) || n < 2 || !Number.isFinite(x0 + y0 + x1 + y1) || (x1 - x0 < pitch / 2 && y1 - y0 < pitch / 2);
  if (inert) return { row, col, at, inert };
  cells.forEach((c, i) => {
    row[i] = Math.round((c.y - y0) / pitch);
    col[i] = Math.round((c.x - x0) / pitch);
    const k = keyOf(row[i], col[i]);
    if (!at.has(k)) at.set(k, i);
  });
  return { row, col, at, inert };
}

/**
 * The faced square's own area, half its width and height from its cell's centre, px: the head
 * grown by its clear space on every side, held at the row and column neighbours' painted edges at rest, and never less
 * than the cell. The page draws it as the faced cell's room (`[data-fleet-room]`), and the DOM decides who owns a point
 * in it. A rectangle: at some stops its corners cover a corner of a diagonal neighbour's rest paint (11.5 × 0.5px at 40px
 * over 12px squares, 3 × 1px at 56px, up to 6.5 × 2px over all stops), so the page gives a rest paint priority over the
 * room (`paintAtRest`).
 */
export function faceAreaOf(lens: FleetMapLens, geometry: FleetMapGeometry): { hw: number; hh: number } {
  const { size, gap, head } = geometry;
  const pitch = size + gap;
  const clear = Math.max(gap, geometry.clear !== undefined && Number.isFinite(geometry.clear) ? geometry.clear : gap);
  const H = geometry.headH !== undefined && Number.isFinite(geometry.headH) ? geometry.headH : size;
  return {
    hw: Math.max(pitch / 2, Math.min(head / 2 + clear, pitch - size / 2 + lensOffset(lens, 1, 0))),
    hh: Math.max(pitch / 2, Math.min(H / 2 + clear, pitch - size / 2 + lensOffsetY(lens, 0, 1))),
  };
}

/** What lies under a point at rest while a face shows (`paintAtRest`): a square's rest paint, or the half gap beside one. */
interface FleetMapPaintHit {
  /** The square's index. */
  index: number;
  /**
   * `'paint'`: the point is strictly inside this square's rest paint (its home plus its rest offset for the face that
   * shows, `size × size`; never the faced square, whose paint is its face). `'near'`: on no paint, but within half the grid gap
   * of this one, the nearest (the faced square's own cell included).
   */
  on: 'paint' | 'near';
}

/**
 * What a point lies on at rest while a face shows, in the homes' frame: a square's rest
 * paint, else the nearest paint within half the grid gap, else nothing (`null`: past a row's end, in the empty tail of
 * the last row, beside the map, or in an empty wedge inside the lens). `undefined` when nothing is active: no face shows,
 * or the layout has no geometry. Rest positions only, so nothing flickers while the springs settle. The page asks it
 * between the DOM's answers: its bridge first, then a rest paint, then its own button, then the half gap, then a cell.
 */
export function paintAtRest(
  homes: readonly FleetMapCell[],
  grid: FleetMapGrid,
  lens: FleetMapLens,
  geometry: FleetMapGeometry,
  faced: number | null,
  x: number,
  y: number,
): FleetMapPaintHit | null | undefined {
  if (faced === null || !(faced >= 0 && faced < homes.length) || grid.inert || lens.u1 <= 0) return undefined;
  if (!Number.isFinite(x + y)) return null;
  const { size, gap } = geometry;
  const pitch = size + gap;
  const f = homes[faced];
  const r0 = grid.row[faced];
  const c0 = grid.col[faced];
  // The cells a rest paint could come from: around the point's cell, as far as the lens carries a square.
  const pr = r0 + Math.round((y - f.y) / pitch);
  const pc = c0 + Math.round((x - f.x) / pitch);
  const k = Math.ceil(lens.top / pitch) + 1;
  let near: number | null = null;
  let nearD = Infinity;
  for (let r = pr - k; r <= pr + k; r++) {
    for (let c = pc - k; c <= pc + k; c++) {
      const j = grid.at.get(keyOf(r, c));
      if (j === undefined) continue;
      const own = j === faced;
      const ax = Math.abs(x - homes[j].x - (own ? 0 : lensOffset(lens, c - c0, r - r0)));
      const ay = Math.abs(y - homes[j].y - (own ? 0 : lensOffsetY(lens, c - c0, r - r0)));
      // Strictly inside: on a paint's edge line the faced button's room or bridge, which meet the neighbours' paint there,
      // keep the face. Rest paints never overlap (two keep 1px at least), so the first one that holds the point is the one.
      if (!own && ax < size / 2 && ay < size / 2) return { index: j, on: 'paint' };
      const dx = Math.max(0, ax - size / 2);
      const dy = Math.max(0, ay - size / 2);
      const dist = Math.hypot(dx, dy);
      if (dist <= gap / 2 + 1e-9 && (dist < nearD || (dist === nearD && near !== null && j < near))) {
        nearD = dist;
        near = j;
      }
    }
  }
  return near === null ? null : { index: near, on: 'near' };
}

/** One leg of a source's growth: from `from` to `to` over `dur` ms on `ease`, from `t0`. */
interface Leg {
  t0: number;
  from: number;
  to: number;
  dur: number;
  ease: (p: number) => number;
}

/** A face as a source: its legs, newest last, and the squares it pushes with their rest offsets (x, y) and read delays. */
interface Source {
  legs: Leg[];
  field: { j: number; a: number; b: number; d: number }[];
  /** Its farthest square's delay, ms: the source animates until its last leg ends plus this. */
  reach: number;
  /** When it last started to grow, ms: the newest face takes over the push. */
  grown: number;
}

const growthAt = (legs: readonly Leg[], t: number) => {
  for (let i = legs.length - 1; i >= 0; i--) {
    const l = legs[i];
    if (t < l.t0) continue;
    const p = l.dur > 0 ? Math.min(1, (t - l.t0) / l.dur) : 1;
    return l.from + (l.to - l.from) * l.ease(p);
  }
  return 0;
};

/** The damped spring's exact step over `dt` seconds toward a fixed target, as a 2 × 2 map of (x − target, v). */
const springStep = (dt: number, omega: number, zeta: number) => {
  if (zeta >= 1) {
    const e = Math.exp(-omega * dt);
    return { xx: e * (1 + omega * dt), xv: e * dt, vx: -e * omega * omega * dt, vv: e * (1 - omega * dt) };
  }
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  const e = Math.exp(-zeta * omega * dt);
  const c = Math.cos(wd * dt);
  const s = Math.sin(wd * dt);
  const k = (zeta * omega) / wd;
  return { xx: e * (c + k * s), xv: (e * s) / wd, vx: (-e * omega * omega * s) / wd, vv: e * (c - k * s) };
};

/**
 * The damping for a lens whose largest push is `top` px: today's `ZETA` up to `U_TODAY`;
 * past it, the least at which a plain step would pass its rest by `OVERSHOOT_PX` (`e^(−πζ/√(1−ζ²)) × top`), so a 22px
 * push takes 0.83 and never swings back visibly.
 */
const zetaOf = (top: number) => {
  if (!(top > U_TODAY)) return ZETA;
  const l = Math.log(OVERSHOOT_PX / top);
  return Math.min(1, Math.max(ZETA, -l / Math.sqrt(Math.PI * Math.PI + l * l)));
};

/**
 * The stiffness for a lens: today's `OMEGA`, unless the face outgrows its neighbours on it.
 * The face pops (a quarter grown in 4ms, half in 13ms), so a 22px push on 50 rad/s let the head cross its neighbour by
 * 5px. Then the least stiffness, to `OMEGA_MAX`, at which the first row and column neighbours, on a hover from rest,
 * clear the growing head by `CLEAR_PX` on every 60 and 120Hz frame of its tween (a 56px head over 12px squares: about
 * 124 rad/s). A face tween the springs can follow keeps 50.
 */
function stiffnessOf(lens: FleetMapLens, geometry: FleetMapGeometry, tween: FleetMapFaceTween, zeta: number): number {
  if (!(lens.top > U_TODAY)) return OMEGA;
  const ease = cubicBezier(tween.inEase);
  const { size: s, gap: g, head: W } = geometry;
  const H = geometry.headH !== undefined && Number.isFinite(geometry.headH) ? geometry.headH : s;
  const ax = lensOffset(lens, 1, 0);
  const ay = lensOffsetY(lens, 0, 1);
  const grown = (t: number) => ease(Math.min(1, Math.max(0, t / Math.max(1, tween.inMs))));
  const frames: number[] = [];
  for (const hz of [60, 120]) for (let k = 1; (k * 1000) / hz <= tween.inMs; k++) frames.push((k * 1000) / hz);
  frames.sort((p, q) => p - q);
  const clears = (omega: number) => {
    const st = springStep(STEP_MS / 1000, omega, zeta);
    let x = 0;
    let v = 0;
    let y = 0;
    let w = 0;
    let t = 0;
    for (const f of frames) {
      for (; t + STEP_MS <= f; t += STEP_MS) {
        const p = pushOf(grown(t + STEP_MS + LEAD_MS));
        const tx = ax * p;
        const ty = ay * p;
        [x, v] = [tx + st.xx * (x - tx) + st.xv * v, st.vx * (x - tx) + st.vv * v];
        [y, w] = [ty + st.xx * (y - ty) + st.xv * w, st.vx * (y - ty) + st.vv * w];
      }
      const rem = springStep((f - t) / 1000, omega, zeta);
      const p = pushOf(grown(t + LEAD_MS));
      const r = grown(f);
      if (g + ax * p + rem.xx * (x - ax * p) + rem.xv * v - ((W - s) / 2) * r < CLEAR_PX) return false;
      if (ay > 0 && g + ay * p + rem.xx * (y - ay * p) + rem.xv * w - ((H / 2) * (s / W + (1 - s / W) * r) - s / 2) < CLEAR_PX) return false;
    }
    return true;
  };
  if (clears(OMEGA)) return OMEGA;
  if (!clears(OMEGA_MAX)) return OMEGA_MAX;
  let lo = OMEGA;
  let hi = OMEGA_MAX;
  while (hi - lo > 1) {
    const m = (lo + hi) / 2;
    if (clears(m)) hi = m;
    else lo = m;
  }
  return Math.ceil(hi);
}

/**
 * The ripple's distance along a line of the lens (the face's row or column), in cells, square by square from the face:
 * one cell a pair, less where the pair has little slack (`KAPPA`), none where it is pressed.
 */
const rippleOf = (line: readonly number[] | undefined, dpr: number, press: number, kappa: number) => {
  const out = [0, 1];
  for (let k = 1; k < LENS_MAX; k++) {
    const a = (line?.[k] ?? 0) / dpr;
    const b = (line?.[k + 1] ?? 0) / dpr;
    out.push(out[k] + (b > 0 ? Math.min(1, (kappa * Math.max(0, press - (a - b))) / b) : 1));
  }
  return out;
};

/**
 * The face's tween by head, ms: 200 in and 160 out up to a 24px head, as before; longer with
 * the head, linearly, to 280 in and 220 out at 56px, on the same curves, so a bigger face never pops and still lands
 * under about 300ms (the core motion rule).
 */
export const faceTweenMsOf = (head: number) => {
  const k = Number.isFinite(head) ? Math.min(1, Math.max(0, (head - 24) / 32)) : 0;
  return { inMs: 200 + 80 * k, outMs: 160 + 60 * k };
};

/** The spring and the ripple, for the tests; the map derives them from the lens. */
export interface FleetMapPhysicsOptions {
  omega?: number;
  zeta?: number;
  tauMs?: number;
  leadMs?: number;
}

export interface FleetMapPhysics {
  /**
   * New homes (mount, resize, a new list, a new face size): everything at rest at home; the faced square, if any, is
   * dropped. `tween`: the face's tween for this layout (it follows the head); absent, the last one.
   */
  setLayout: (cells: readonly FleetMapCell[], geometry: FleetMapGeometry, tween?: FleetMapFaceTween) => void;
  /** No geometry: nothing ever moves. */
  inert: () => boolean;
  /** The faced cell (its index), or none, from time `now` ms. `settled`: arrive at rest at once (a re-layout under a face). */
  face: (index: number | null, now: number, settled?: boolean) => void;
  /** Advance to `now` ms. */
  tick: (now: number) => void;
  /** Every square's shown horizontal offset, px, as of the last `tick` (exact rest values once at rest). */
  offsets: () => Float64Array;
  /** Every square's shown vertical offset, px (down is positive), as of the last `tick`. */
  offsetsY: () => Float64Array;
  /** True while a source animates or a square still moves. */
  moving: () => boolean;
  /** What a point in the homes' frame lies on at rest while a face shows (`paintAtRest`); `undefined` when nothing is active. */
  paintAt: (x: number, y: number) => FleetMapPaintHit | null | undefined;
  /** The layout's lens and springs, for the tests and the report. */
  lens: () => FleetMapLens;
  springs: () => { omega: number; zeta: number; tauMs: number };
}

export function createFleetMapPhysics(first: FleetMapFaceTween, options: FleetMapPhysicsOptions = {}): FleetMapPhysics {
  let tween = first;
  let easeIn = cubicBezier(tween.inEase);
  let easeOut = cubicBezier(tween.outEase);
  const leadMs = options.leadMs ?? LEAD_MS;
  let omega = options.omega ?? OMEGA;
  let zeta = options.zeta ?? ZETA;
  let tauMs = options.tauMs ?? TAU_MS;
  let step = springStep(STEP_MS / 1000, omega, zeta);
  let geometry: FleetMapGeometry = { size: 0, gap: 0, head: 0, dpr: 1 };
  let lens = lensOf(geometry);
  let grid: FleetMapGrid = gridOf([], 0);
  let homes: readonly FleetMapCell[] = [];
  /** The ripple's distance in cells along the face's row (by column) and column (by row). */
  let rippleX: number[] = [];
  let rippleY: number[] = [];
  let n = 0;
  let x = new Float64Array(0);
  let v = new Float64Array(0);
  let y = new Float64Array(0);
  let w = new Float64Array(0);
  let target = new Float64Array(0);
  let targetY = new Float64Array(0);
  let shown = new Float64Array(0);
  let shownY = new Float64Array(0);
  let keep = new Float64Array(0);
  const sources = new Map<number, Source>();
  let faced: number | null = null;
  /** The time of the last step, ms; null while at rest (the next event sets the clock). */
  let clock: number | null = null;
  let resting = true;

  const fieldOf = (i: number): Source['field'] => {
    const out: Source['field'] = [];
    if (grid.inert || lens.u1 <= 0) return out;
    const dcMax = Math.max(
      lens.rows.reduce((m, row) => Math.max(m, row.length - 1), 0),
      lens.cols.length - 1,
    );
    const drMax = Math.max(
      lens.rows.length - 1,
      lens.cols.reduce((m, col) => Math.max(m, col.length - 1), 0),
    );
    const r0 = grid.row[i];
    const c0 = grid.col[i];
    for (let dr = -drMax; dr <= drMax; dr++) {
      for (let dc = -dcMax; dc <= dcMax; dc++) {
        if (dc === 0 && dr === 0) continue;
        const j = grid.at.get(keyOf(r0 + dr, c0 + dc));
        if (j === undefined) continue;
        const a = lensOffset(lens, dc, dr);
        const b = lensOffsetY(lens, dc, dr);
        if (a === 0 && b === 0) continue;
        out.push({ j, a, b, d: tauMs * Math.max(0, Math.hypot(rippleX[Math.abs(dc)], rippleY[Math.abs(dr)]) - 1) - leadMs });
      }
    }
    return out;
  };

  /** The lens's farthest square in ripple cells, on an unbounded grid. */
  const rippleReach = () => {
    let m = 0;
    lens.rows.forEach((row, dr) => row.forEach((a, dc) => a !== 0 && (m = Math.max(m, Math.hypot(rippleX[dc], rippleY[dr])))));
    lens.cols.forEach((col, dc) => col.forEach((a, dr) => a !== 0 && (m = Math.max(m, Math.hypot(rippleX[dc], rippleY[dr])))));
    return m;
  };

  const sourceOf = (i: number) => {
    let s = sources.get(i);
    if (!s) {
      const field = fieldOf(i);
      s = { legs: [], field, reach: field.reduce((m, f) => Math.max(m, f.d), 0), grown: -Infinity };
      sources.set(i, s);
    }
    return s;
  };

  /** A source still changes what some square reads at time `t`. */
  const animating = (s: Source, t: number) => {
    const last = s.legs[s.legs.length - 1];
    return !!last && t < last.t0 + last.dur + s.reach;
  };

  /**
   * Every square's targets at time `t`. Newest face first: each face pushes a square by its rest offset times its push
   * there (read with the square's delay), and leaves the older faces only what its own push has not taken over, so the
   * pushes cross over square by square as the newest face's front arrives. The weights sum to `1 − Π(1 − push)` ≤ 1, so
   * no target ever passes the largest rest offset on either axis: no level-off guard is needed. Then the faced squares
   * glide home as they grow.
   */
  const targetsAt = (t: number) => {
    target.fill(0);
    targetY.fill(0);
    keep.fill(1);
    const order = [...sources.values()].sort((a, b) => b.grown - a.grown);
    for (const s of order) {
      for (const f of s.field) {
        const r = growthAt(s.legs, t - f.d);
        if (r === 0) continue;
        const push = pushOf(r);
        target[f.j] += f.a * push * keep[f.j];
        targetY[f.j] += f.b * push * keep[f.j];
        keep[f.j] *= 1 - push;
      }
    }
    for (const [i, s] of sources) {
      const home = 1 - growthAt(s.legs, t + leadMs);
      target[i] *= home;
      targetY[i] *= home;
    }
  };

  /** Drop what no read can reach any more: old legs, and sources whose face has shrunk away. */
  const prune = (t: number) => {
    for (const [i, s] of sources) {
      while (s.legs.length > 1 && s.legs[1].t0 + s.reach + leadMs < t) s.legs.shift();
      const last = s.legs[s.legs.length - 1];
      if (i !== faced && (!last || (last.to === 0 && !animating(s, t)))) sources.delete(i);
    }
  };

  const advance = () => {
    const { xx, xv, vx, vv } = step;
    for (let j = 0; j < n; j++) {
      const p = x[j] - target[j];
      const vj = v[j];
      if (p !== 0 || vj !== 0) {
        x[j] = target[j] + xx * p + xv * vj;
        v[j] = vx * p + vv * vj;
      }
      const q = y[j] - targetY[j];
      const wj = w[j];
      if (q !== 0 || wj !== 0) {
        y[j] = targetY[j] + xx * q + xv * wj;
        w[j] = vx * q + vv * wj;
      }
    }
  };

  const atRest = () => {
    if (clock === null) return true;
    for (const s of sources.values()) if (animating(s, clock)) return false;
    for (let j = 0; j < n; j++) {
      if (Math.abs(x[j] - target[j]) >= REST_PX || Math.abs(v[j]) >= REST_V) return false;
      if (Math.abs(y[j] - targetY[j]) >= REST_PX || Math.abs(w[j]) >= REST_V) return false;
    }
    return true;
  };

  /** Fixed steps up to `now`; a long frame integrates its last 100ms only. */
  const stepTo = (now: number) => {
    if (clock === null) return;
    if (now - clock > MAX_FRAME_MS) clock = now - MAX_FRAME_MS;
    while (clock + STEP_MS <= now) {
      clock += STEP_MS;
      targetsAt(clock);
      advance();
    }
  };

  /** Arrive: every square exactly on its targets, still; the loop may stop. */
  const settle = () => {
    for (let j = 0; j < n; j++) {
      x[j] = target[j];
      v[j] = 0;
      shown[j] = target[j];
      y[j] = targetY[j];
      w[j] = 0;
      shownY[j] = targetY[j];
    }
    resting = true;
    clock = null;
  };

  return {
    setLayout(cells, next, nextTween) {
      if (nextTween && (nextTween.inMs !== tween.inMs || nextTween.outMs !== tween.outMs || nextTween.inEase.join() !== tween.inEase.join() || nextTween.outEase.join() !== tween.outEase.join())) {
        tween = nextTween;
        easeIn = cubicBezier(tween.inEase);
        easeOut = cubicBezier(tween.outEase);
      }
      geometry = next;
      lens = lensOf(next);
      grid = gridOf(cells, next.size + next.gap);
      homes = cells;
      n = cells.length;
      x = new Float64Array(n);
      v = new Float64Array(n);
      y = new Float64Array(n);
      w = new Float64Array(n);
      target = new Float64Array(n);
      targetY = new Float64Array(n);
      shown = new Float64Array(n);
      shownY = new Float64Array(n);
      keep = new Float64Array(n);
      sources.clear();
      faced = null;
      clock = null;
      resting = true;
      // The springs for this lens: today's at today's heads; a larger push more damped and, if the face outgrows them,
      // stiffer; a stiffer spring crosses a slack pair sooner, so the ripple's slack shrinks with it.
      zeta = options.zeta ?? zetaOf(lens.top);
      omega = options.omega ?? stiffnessOf(lens, next, tween, zeta);
      step = springStep(STEP_MS / 1000, omega, zeta);
      const kappa = KAPPA * Math.min(1, OMEGA / omega);
      rippleX = rippleOf(lens.rows[0], lens.dpr, lens.press, kappa);
      rippleY = rippleOf(lens.cols[0], lens.dpr, lens.press, kappa);
      const reach = rippleReach();
      tauMs = options.tauMs ?? (reach > 1 ? Math.min(TAU_MS, FRONT_MS / (reach - 1)) : TAU_MS);
    },
    inert: () => grid.inert || lens.u1 <= 0,
    face(index, now, settled = false) {
      const next = index !== null && index >= 0 && index < n ? index : null;
      if (grid.inert || lens.u1 <= 0) {
        faced = next;
        return;
      }
      if (settled) {
        sources.clear();
        faced = next;
        if (next !== null) sourceOf(next).legs.push({ t0: -Infinity, from: 1, to: 1, dur: 0, ease: easeIn });
        targetsAt(0);
        settle();
        return;
      }
      if (next === faced) return;
      // Up to the event first, so no step before it reads the new legs (the springs read the tween ahead).
      if (clock !== null) stepTo(now);
      const t = clock === null ? now : Math.max(now, clock);
      if (clock === null) clock = t;
      if (faced !== null) {
        const s = sourceOf(faced);
        s.legs.push({ t0: t, from: growthAt(s.legs, t), to: 0, dur: tween.outMs, ease: easeOut });
      }
      faced = next;
      if (next !== null) {
        const s = sourceOf(next);
        s.legs.push({ t0: t, from: growthAt(s.legs, t), to: 1, dur: tween.inMs, ease: easeIn });
        s.grown = t;
      }
      resting = false;
    },
    tick(now) {
      if (resting || clock === null) return;
      stepTo(now);
      prune(clock);
      if (atRest()) {
        targetsAt(clock);
        settle();
        return;
      }
      // Shown at `now`: the exact spring a fraction of a step past the last step.
      const rem = now - clock;
      if (rem <= 0) {
        shown.set(x);
        shownY.set(y);
      } else {
        const { xx, xv } = springStep(rem / 1000, omega, zeta);
        for (let j = 0; j < n; j++) {
          shown[j] = target[j] + xx * (x[j] - target[j]) + xv * v[j];
          shownY[j] = targetY[j] + xx * (y[j] - targetY[j]) + xv * w[j];
        }
      }
    },
    offsets: () => shown,
    offsetsY: () => shownY,
    moving: () => !resting,
    paintAt: (px, py) => paintAtRest(homes, grid, lens, geometry, faced, px, py),
    lens: () => lens,
    springs: () => ({ omega, zeta, tauMs }),
  };
}
