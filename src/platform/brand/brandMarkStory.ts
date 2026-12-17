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
 * The ADK mark's entrance story: Home's hero draws its mark as the page loads.
 *
 * It is a story in the nav-icon engine's format (`src/styles/iconEffects/iconStrokes.ts`), told by the engine's own
 * redraw: the mark's layer carries one animated `clip-path` polygon, the part of each stroke drawn so far widened into
 * a band (`iconDraw.ts`). So every pixel shown is the asset's own (`images/logos/adk.svg`), and nothing moves, scales,
 * fades or blurs. Only the clock's two ends differ from a hover story: an entrance starts blank (a hover story starts
 * from the icon at rest), and its last stroke's end is its landing, with no bloom: all of the ink shows by then. So
 * `accBrandMarkDrawKeyframes` samples the engine's geometry from 0 to the last key, and from there to the clock's end
 * the layer carries no clip, as an engine story after its landing: the last frames painted are exactly the rest frame.
 *
 * MEANS (written first, as the skill asks): the mark is a sign: an agent's head, a pill with two eyes, over code, a
 * bracket and a pair of angle brackets. A sign is written, so drawing is its action (the skill's ledger, L-12: an
 * outline that draws itself is the story when drawing is the action; and here the designer asked for the drawing).
 * SAYS: it is written in the order it is read, top to bottom: the head from its crown down both sides to the chin, the
 * eyes open, then the code is typed left to right. One idea (L-13), in place (L-05), each stroke from its own start.
 *
 * MEASURED on the asset, in its 32-unit box (`at` and `u` turn units into the story's % of the box). Every stroke is 2
 * units wide (6.25%) with round ends. The head is two hooks about (11.625, 10.625) and (19.75, 10.625), centre-line
 * radius 5.625, the blue over the green; together one pill from x 5 to 26.375, its middle x 15.6875. The eyes are
 * discs of radius 1.125 at (11.875, 10.625) and (19.625, 10.625). The bracket's centre lines are y 19.625, x 6 and
 * y 26.875, its stubs' round ends about x 8.625. An angle bracket's centre line runs (15.5624, 20.2499) → (12, 23.2187)
 * → (15.5624, 26.1875); the other is its mirror about x 18.6875. The head's ink ends at y 17.25; the code's starts at
 * y 18.625.
 *
 * BANDS are 11% (3.52 units): 0.76 units past the ink on each side (1.3px at the hero's 54px), and clear of the next
 * mark (the head's band stops 0.61 units over the code's ink, the code's bands 0.61 under the head's). A band ends flat,
 * so each line runs on past its round end. A mark with a corner is one straight stroke per side, not one bent stroke: a
 * mitred band folds on the inside of a sharp corner while the tip is still near it, and would hide ink already drawn.
 * The straight strokes of one mark share one pen (`pen`): one eased clock over the mark's whole centre line.
 *
 * DOSE. The skill's dose table was called on 20px glyphs; these values are for a 54 to 128px mark, set by the team and
 * not yet called on by the designer: the head 0–440ms, the eyes 280–530, the bracket 360–620, the angle brackets
 * 440–700 and 520–780: each beat 250ms or more (the ledger's L-10), each starting before the last has ended, so it is
 * one movement. The drawing takes 780ms and the clock is 800 (the engine's ceiling is 1500), the first ink shows in the
 * first frame and every stroke eases out. Reduced motion and a page that arrives settled draw nothing (`AccHomeHero`).
 */
import { drawClipPath, prepareStory } from '../../styles/iconEffects/iconDraw.ts';
import { arc, line, path, type IconPt, type IconStory, type IconStroke } from '../../styles/iconEffects/iconStrokes.ts';

/** The asset's box, in its own units (`viewBox="0 0 32 32"`). */
export const ACC_BRAND_MARK_BOX = 32;
/** Asset units as % of the box, the engine's unit. */
const u = (v: number) => (v * 100) / ACC_BRAND_MARK_BOX;
const at = (x: number, y: number): IconPt => [u(x), u(y)];

/** Every band's width, % of the box: the 6.25% stroke and 2.4% past it on each side. */
const BAND = 11;
/** The keyframes' step and every generated key's, ms: the engine's own sampling step. */
const STEP_MS = 10;

type Window = readonly [from: number, to: number];
/** When each mark is drawn, ms on the entrance clock; every bound is a whole number of steps. */
export const ACC_BRAND_MARK_BEATS = {
  head: [0, 440],
  eyes: [280, 530],
  bracket: [360, 620],
  angleLeft: [440, 700],
  angleRight: [520, 780],
} as const satisfies Record<string, Window>;
/** When the drawing completes: the last stroke's end. */
export const ACC_BRAND_MARK_DRAW_MS = ACC_BRAND_MARK_BEATS.angleRight[1];
/** The rest frame held after it, with no clip, as the engine holds a story's last 20ms. */
const REST_MS = 20;
/** The entrance clock: the animation's duration. */
export const ACC_BRAND_MARK_CLOCK_MS = ACC_BRAND_MARK_DRAW_MS + REST_MS;

/** Ease-out (quadratic), the engine's own curve between two keys: nothing eases in. */
const easeOut = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 2;

/** One stroke drawn over a window. */
const over = (pts: IconPt[], [from, to]: Window): IconStroke => ({ line: pts, band: BAND, keys: [[from, 0], [to, 1]] });

/** How a pen's band takes a corner, in asset units. */
interface PenTurn {
  /** How far a stroke's band runs on past the corner, so the corner's round outside is covered before the pen turns. */
  past: number;
  /** How far along the next side its band starts: just inside the last band's edge, so it starts under ink already drawn. */
  lead: number;
}

/**
 * A mark with corners as one movement of the pen along its centre line (`points`, asset units, its two ends already
 * past the ink's round ends), over a window. Each straight side is one stroke; the pen's distance eases out once over
 * the whole line, and a stroke's tip is where the pen is, so the sides follow one another at one speed. At a corner the
 * band of the side that arrives runs on (`past`) and the next side's band starts under it (`lead`): a band that started
 * on the corner itself would show a sliver of the corner ahead of the tip. Each stroke gets one key per step (the
 * keyframes' own times, so the engine's ease between two keys never shows).
 */
const pen = (points: readonly (readonly [number, number])[], [from, to]: Window, turn: PenTurn): IconStroke[] => {
  const sides = points.slice(1).map((b, i) => {
    const a = points[i], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { a, b, length, dx: (b[0] - a[0]) / length, dy: (b[1] - a[1]) / length };
  });
  const total = sides.reduce((sum, s) => sum + s.length, 0);
  let reached = 0;
  return sides.map((s, i) => {
    const lead = i === 0 ? 0 : turn.lead, past = i === sides.length - 1 ? 0 : turn.past;
    // Where the pen is, along the whole line, when this stroke's tip starts and when it stops.
    const startsAt = reached + lead, length = s.length - lead + past;
    reached += s.length;
    const keys: [number, number][] = [];
    for (let ms = from; ms <= to; ms += STEP_MS) {
      const drawn = easeOut((ms - from) / (to - from)) * total;
      const progress = ms >= to ? 1 : Math.min(1, Math.max(0, (drawn - startsAt) / length));
      // One key at 0, the last moment before the pen reaches the stroke; then one per step until it leaves it.
      if (progress === 0 && keys.length) keys[keys.length - 1] = [ms, 0];
      else keys.push([ms, progress]);
      if (progress === 1) break;
    }
    return {
      line: line(at(s.a[0] + s.dx * lead, s.a[1] + s.dy * lead), at(s.b[0] + s.dx * past, s.b[1] + s.dy * past)),
      band: BAND,
      keys,
    };
  });
};

// The head. The hooks' union is one pill outline; its two halves start together on the crown, run down their own side
// and pass each other on the chin, so the colours show as they lie at rest (the blue over the green).
const HEAD = { crown: 15.6875, top: 5, bottom: 16.25, left: 11.625, right: 19.75, middle: 10.625, radius: 5.625, lap: 1 };
const headLeft = path(
  line(at(HEAD.crown, HEAD.top), at(HEAD.left, HEAD.top)),
  arc(u(HEAD.left), u(HEAD.middle), u(HEAD.radius), -90, -270),
  line(at(HEAD.left, HEAD.bottom), at(HEAD.crown + HEAD.lap, HEAD.bottom)),
);
const headRight = path(
  line(at(HEAD.crown, HEAD.top), at(HEAD.right, HEAD.top)),
  arc(u(HEAD.right), u(HEAD.middle), u(HEAD.radius), -90, 90),
  line(at(HEAD.right, HEAD.bottom), at(HEAD.crown - HEAD.lap, HEAD.bottom)),
);

// The eyes open: each from its middle line up and down, past its 1.125 radius.
const EYE = { left: 11.875, right: 19.625, y: HEAD.middle, reach: 1.6 };
const eye = (x: number, window: Window): IconStroke[] => [
  over(line(at(x, EYE.y), at(x, EYE.y - EYE.reach)), window),
  over(line(at(x, EYE.y), at(x, EYE.y + EYE.reach)), window),
];

// The bracket, as it is written: the top stub from its round end, down the stem, out along the bottom stub. At its
// square corners a band (1.76 units to a side) runs 1.3 past, over the corner's round outside, and the next starts 1.4
// along, 0.36 inside the last band's edge.
const BRACKET = { stem: 6, top: 19.625, bottom: 26.875, end: 10 };
const BRACKET_TURN: PenTurn = { past: 1.3, lead: 1.4 };
const bracket = (window: Window): IconStroke[] =>
  pen(
    [
      [BRACKET.end, BRACKET.top],
      [BRACKET.stem, BRACKET.top],
      [BRACKET.stem, BRACKET.bottom],
      [BRACKET.end, BRACKET.bottom],
    ],
    window,
    BRACKET_TURN,
  );

// An angle bracket, as it is written: from its upper end to its point and on to its lower end, each end 1.4 past its
// round end's centre. `side` 1 opens to the right (`<`), -1 to the left (`>`). At the point (a 100° turn) the first
// arm's band runs 1.15 past, over the point's round outside, and the second starts 1.25 along, inside the first's band.
const ANGLE = { left: 12, right: 25.375, y: 23.2187, arm: [3.5624, 2.9688], endPast: 1.4 } as const;
const ANGLE_TURN: PenTurn = { past: 1.15, lead: 1.25 };
const angle = (pointX: number, side: 1 | -1, window: Window): IconStroke[] => {
  const length = Math.hypot(ANGLE.arm[0], ANGLE.arm[1]);
  // From the point to an end, run on past the end's centre.
  const reach = (length + ANGLE.endPast) / length;
  const x = pointX + side * ANGLE.arm[0] * reach, dy = ANGLE.arm[1] * reach;
  return pen(
    [
      [x, ANGLE.y - dy],
      [pointX, ANGLE.y],
      [x, ANGLE.y + dy],
    ],
    window,
    ANGLE_TURN,
  );
};

/** The mark's entrance, as a story the engine's geometry reads. */
export const ACC_BRAND_MARK_STORY: IconStory = {
  means: 'the ADK mark: a sign, an agent’s head over code; a sign is written',
  says: 'it is written top to bottom: the head from its crown, the eyes open, the code is typed',
  redraw: [
    over(headLeft, ACC_BRAND_MARK_BEATS.head),
    over(headRight, ACC_BRAND_MARK_BEATS.head),
    ...eye(EYE.left, ACC_BRAND_MARK_BEATS.eyes),
    ...eye(EYE.right, ACC_BRAND_MARK_BEATS.eyes),
    ...bracket(ACC_BRAND_MARK_BEATS.bracket),
    ...angle(ANGLE.left, 1, ACC_BRAND_MARK_BEATS.angleLeft),
    ...angle(ANGLE.right, -1, ACC_BRAND_MARK_BEATS.angleRight),
  ],
  duration: ACC_BRAND_MARK_DRAW_MS,
  // The engine takes a redrawn part away over a hover story's first 75ms, because that story starts from the icon at
  // rest. An entrance starts blank: nothing to take away.
  eraseIn: 0,
};

let keyframes: Keyframe[] | null = null;

/**
 * The mark layer's keyframes over `ACC_BRAND_MARK_CLOCK_MS`, played linearly: its `clip-path` every 10ms from the first
 * stroke's start (nothing shows) to the last stroke's end (every stroke drawn: all of the mark's ink shows, guarded by
 * `accBrandMarkStory.test.ts`); then no clip to the end, so the last frames painted are the rest frame to the pixel (a
 * clip polygon's inner seams shade ink by a few levels while it lasts) and nothing changes when the animation ends.
 * Built once.
 */
export const brandMarkDrawKeyframes = (): Keyframe[] => {
  if (keyframes) return keyframes;
  const prepared = prepareStory(ACC_BRAND_MARK_STORY);
  const steps = ACC_BRAND_MARK_DRAW_MS / STEP_MS;
  const drawn: Keyframe[] = Array.from({ length: steps + 1 }, (_, i) => ({
    offset: (i * STEP_MS) / ACC_BRAND_MARK_CLOCK_MS,
    clipPath: drawClipPath(prepared, { ms: i * STEP_MS, bloom: 0 }),
  }));
  // A polygon and `none` do not interpolate: the clip goes halfway to the next keyframe, a quarter of a millisecond on.
  const landed = ACC_BRAND_MARK_DRAW_MS / ACC_BRAND_MARK_CLOCK_MS;
  keyframes = [...drawn, { offset: landed + 0.0005, clipPath: 'none' }, { offset: 1, clipPath: 'none' }];
  return keyframes;
};
