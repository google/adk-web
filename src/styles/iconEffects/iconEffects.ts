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
 * Icon effects: what a Material Symbols Rounded glyph plays when the pointer settles on its row.
 * No shimmer: the SVG animation draws the icon on its own, animating what the icon means to tell a story. The icon
 * never bounces or moves around, and the design scales to other items.
 *
 * A glyph either has a STORY authored for it (`stories/<glyph>.ts`; the format is `iconStrokes.ts`) or it holds still.
 * There is no generic effect: no wipe, no ghost, no dimming. A story animates only the glyph layer's `clip-path` (its
 * meaningful part redrawn along its strokes while the rest holds, punches opening and closing) and its extras'
 * `stroke-dashoffset` and `opacity` (`LiveIcon`); or, for an object whose action is turning, the glyph layer's
 * `transform: rotate()` about a fixed point (`turn`), landing on its own picture; or, for a glyph whose pieces move as physical
 * objects, each piece's clipped copy's `translate() rotate()` (`parts`). Those are the only transforms a story may use:
 * a piece turns about its centre and shifts under 1.5px, the icon's centre stays within 0.5px; nothing ever changes
 * size. A story has two tellings: on the
 * outlined form (its own fields) and on the selected form (`selected`: the same, its own, or none).
 *
 * CLOCKS & OPTICAL BALANCE. Every story runs in one coherent speed band so sibling
 * icons animate at a similar pace: the default one-shot clock (`ICON_FX_STORY_MS`) is 680ms (active draw 25–530ms,
 * landing at 612ms); held-mark stories (`holds: true`) arrive in 520–540ms; multi-beat and physical one-shots run in
 * 720–860ms, up to `ICON_FX_MAX_MS` (1500ms). PACE (`ICON_FX_PACE`, 1 today) scales every story's clock at once.
 */
import { drawClipPath, drawEase, drawStateAt, prepareStory, REST_STATE, type PreparedStory } from './iconDraw.ts';
import { isCover, type IconDrawnExtra, type IconExtra, type IconStory, type IconTurn } from './iconStrokes.ts';
import { ICON_STORIES, MARK_STORY } from './stories/index.ts';

/** `story`: the glyph's authored story plays. `none`: it holds still. */
export type IconEffectName = 'story' | 'none';

/** What a live element plays: its story, or nothing. */
export interface IconEffectSpec {
  effect: IconEffectName;
  story?: IconStory;
}

/** The layers a story animates: the glyph layer (its clip, or its turn), each extra path and each part's copy (by `index`). */
type IconFxLayer = 'glyph' | 'extra' | 'part';

/** One layer's animation: keyframes played with linear easing between them. */
export interface IconFxTrack {
  layer: IconFxLayer;
  /** For an extra: its index in the story's `extras`. */
  index?: number;
  keyframes: Keyframe[];
  duration: number;
  /** A holding telling's track: its last keyframe is the held state, kept until the pointer leaves (`IconTelling.holds`). */
  holds?: boolean;
}

// ---------------------------------------------------------------------------------------------------------------------
// Clocks: a UI animation lands under about 300ms, on an ease-out; nothing eases in. Keyframes are
// sampled from the curves and played linearly between samples, so no CSS easing curve is involved.
// ---------------------------------------------------------------------------------------------------------------------

/** The pace of every story: every clock below is multiplied by it. 1 is the tuned pace. */
export const ICON_FX_PACE = 1;
/**
 * How long the pointer must stay on a hover host before its icons play: a pointer that only crosses plays nothing.
 * Hover intent, not motion: the pace leaves it alone.
 */
export const ICON_FX_INTENT_MS = 50;
/**
 * The default one-shot story clock: 680ms at pace 1. Balanced across the icon set so
 * default redraws (active 25–530ms, landing at 612ms), held-mark arrivals (520–540ms) and physical/turning stories
 * (720–860ms) share a similar perceived speed without whip-fast 200ms snaps or 1.1s outliers.
 */
export const ICON_FX_STORY_MS = 680 * ICON_FX_PACE;
/**
 * The ceiling no story may pass at pace 1 (guarded by `iconEffects.test.ts`, × the pace): 1500ms, room for a story whose
 * beats must each be seen. The default clock stays 680ms for every one-shot story that sets no `duration`.
 */
export const ICON_FX_MAX_MS = 1500;
/** Glyph-layer samples per story at the default clock: one per 10ms, so a stroke's tip follows a curve smoothly. */
const ICON_FX_STEPS = 68;
/**
 * Every story lands at this share of its clock and the keyframes after it are the rest pose exactly, so the last frames
 * painted before the animation ends are the rest frame, never a residue that snaps when the animation lets go.
 */
export const ICON_FX_LAND = 0.9;
/** An extra's dash pattern (`pathLength` 1): one dash, a gap twice as long, so an offset past ±1 shows none of it. */
export const EXTRA_DASHARRAY = '1 2';
/** An extra's dash offset when hidden before it is drawn (and, negated, after it has retracted). */
export const EXTRA_HIDDEN_OFFSET = 1.001;
/** Samples across an extra's draw and leave windows. */
const EXTRA_STEPS = 6;
/** Samples across a cover's un-draw: more, so a written path's tip follows its ease closely. */
const COVER_STEPS = 12;

const round = (n: number, d = 4) => {
  const v = Math.round(n * 10 ** d) / 10 ** d;
  return Object.is(v, -0) ? 0 : v;
};

/** How much faster a held telling's marks leave than they came, running its arrival backward. */
export const ICON_FX_LEAVE_RATE = 1.4;

/** A holding telling's arrival (ms at pace 1): the end of its last draw window or punch's open window. */
export const arrivalOf = (story: IconStory): number =>
  Math.max(1, ...(story.extras ?? []).map((x) => (isCover(x) ? x.leave[1] : x.draw[1])), ...(story.punches ?? []).map((u) => u.open[1]));

/** A story's clock at the current pace: its `duration` or the default; a holding telling's is its arrival. */
const clockOf = (story: IconStory) => (story.holds ? arrivalOf(story) : story.duration ?? ICON_FX_STORY_MS / ICON_FX_PACE) * ICON_FX_PACE;

/** A hair after 0: the story's start, so the redrawn part is erased from the first frame. */
const START = 0.001;

const prepared = new WeakMap<IconStory, PreparedStory>();
/** The prepared geometry of a story, once. */
export const preparedStoryOf = (story: IconStory): PreparedStory => {
  const hit = prepared.get(story);
  if (hit) return hit;
  const p = prepareStory(story);
  prepared.set(story, p);
  return p;
};

/**
 * A holding telling's glyph-layer keyframes (punches only): rest at 0, then a sample every 10ms of its punches opening,
 * the last its held state (every punch open). No bloom, no landing: it leaves by running backward.
 */
const holdingGlyphKeyframes = (story: IconStory): Keyframe[] => {
  const p = preparedStoryOf(story), authored = clockOf(story) / ICON_FX_PACE;
  const steps = Math.max(2, Math.round(authored / 10));
  const frames: Keyframe[] = [{ offset: 0, clipPath: drawClipPath(p, REST_STATE) }];
  for (let i = 0; i <= steps; i++) frames.push({ offset: Math.max(START, round(i / steps)), clipPath: drawClipPath(p, { ms: (authored * i) / steps, bloom: 0 }) });
  return frames;
};

/**
 * The glyph layer's keyframes: no clip at 0, the erased start, a sample every 10ms, the redraw's end, the rest polygon at
 * the landing, then no clip to the end. The rest polygon (every shape bridged through one anchor) shows the whole box,
 * but its zero-area bridges and seams can shade a solid area's antialiasing by a few levels (measured on the selected
 * art: Δ6 on solid columns), so the frames at rest carry no clip at all: `none` flips to and from the polygon within half
 * a keyframe step (a fraction of a millisecond), as a discrete value interpolates.
 */
const glyphKeyframes = (story: IconStory): Keyframe[] => {
  const p = preparedStoryOf(story);
  const authored = clockOf(story) / ICON_FX_PACE, landMs = authored * ICON_FX_LAND;
  // A telling that lands when its redraw completes (`landAtComplete`) carries no clip from just after that.
  const landAt = story.landAtComplete ? round(p.complete / authored) : ICON_FX_LAND;
  const offsets = new Set<number>([0, START, round(p.complete / authored), landAt, round(landAt + 0.0005), ICON_FX_LAND, 1]);
  // The erase-in's end: the first state with the redrawn part wholly taken away.
  if (p.eraseIn > 0) offsets.add(round(p.eraseIn / authored));
  // One sample per 10ms on any clock (45 on the default one).
  const steps = Math.max(ICON_FX_STEPS, Math.round(authored / 10));
  for (let i = 1; i < steps; i++) offsets.add(round(i / steps));
  const rest = drawClipPath(p, REST_STATE);
  return [...offsets].sort((a, b) => a - b).filter((o) => o === landAt || o <= landAt || o > landAt).map((offset) => {
    if (offset === 0 || offset > landAt) return { offset, clipPath: 'none' };
    const ms = offset <= START ? 0 : offset * authored;
    return { offset, clipPath: offset === ICON_FX_LAND ? rest : drawClipPath(p, drawStateAt(p, ms, landMs)) };
  });
};

/**
 * An extra's keyframes over the whole clock: hidden until its draw window, drawn along its path (eased out), held, then
 * leaving (fading, or retracting toward its end while fading), hidden to the end. A filled extra fades in instead.
 */
export const extraKeyframes = (extra: IconExtra, authored: number, holds = false): Keyframe[] => {
  const at = (ms: number) => round(Math.min(1, Math.max(0, ms / authored)));
  if (isCover(extra)) return coverKeyframes(extra, at);
  if (holds || !extra.leave) return arrivingExtraKeyframes(extra, at);
  const [d0, d1] = extra.draw, [l0, l1] = extra.leave;
  const hidden = EXTRA_HIDDEN_OFFSET, gone = extra.how === 'retract' ? -EXTRA_HIDDEN_OFFSET : 0;
  // `enter: 'fade'` (and a filled extra) comes in whole, fading; `how: 'undraw'` leaves by un-drawing toward its end, whole
  // in opacity until it is gone.
  const fadesIn = extra.fill || extra.enter === 'fade', undraws = extra.how === 'undraw';
  const leaveTo = undraws ? -EXTRA_HIDDEN_OFFSET : gone;
  const frames: Keyframe[] = [{ offset: 0, opacity: 0, strokeDashoffset: fadesIn ? 0 : hidden }];
  for (let i = 0; i <= EXTRA_STEPS; i++) {
    const u = i / EXTRA_STEPS, e = drawEase(u);
    frames.push(fadesIn
      ? { offset: at(d0 + (d1 - d0) * u), opacity: round(e), strokeDashoffset: 0 }
      : { offset: at(d0 + (d1 - d0) * u), opacity: 1, strokeDashoffset: round(hidden * (1 - e)) });
  }
  for (let i = 0; i <= EXTRA_STEPS; i++) {
    const u = i / EXTRA_STEPS, e = drawEase(u);
    frames.push({ offset: at(l0 + (l1 - l0) * u), opacity: undraws ? 1 : round(1 - e), strokeDashoffset: round(leaveTo * e) });
  }
  if (undraws) frames.push({ offset: round(at(l1) + 0.0005), opacity: 0, strokeDashoffset: leaveTo });
  frames.push({ offset: 1, opacity: 0, strokeDashoffset: leaveTo });
  // The step into view at the draw window's start: hidden until the frame before it.
  if (d0 > 0 && !fadesIn) frames.splice(1, 0, { offset: round(Math.max(0, at(d0) - 0.0005)), opacity: 0, strokeDashoffset: hidden });
  return frames;
};

/**
 * A held extra's keyframes (`holds`): hidden at rest, drawn in over its draw window (along its path, or fading in when
 * filled or `enter: 'fade'`), then whole to the end, its held state. No leave: it leaves by running backward.
 */
const arrivingExtraKeyframes = (extra: IconDrawnExtra, at: (ms: number) => number): Keyframe[] => {
  const [d0, d1] = extra.draw, hidden = EXTRA_HIDDEN_OFFSET, fadesIn = extra.fill || extra.enter === 'fade';
  const frames: Keyframe[] = [{ offset: 0, opacity: 0, strokeDashoffset: fadesIn ? 0 : hidden }];
  if (d0 > 0 && !fadesIn) frames.push({ offset: round(Math.max(0, at(d0) - 0.0005)), opacity: 0, strokeDashoffset: hidden });
  for (let i = 0; i <= EXTRA_STEPS; i++) {
    const u = i / EXTRA_STEPS, e = drawEase(u);
    frames.push(fadesIn ? { offset: at(d0 + (d1 - d0) * u), opacity: round(e), strokeDashoffset: 0 } : { offset: at(d0 + (d1 - d0) * u), opacity: 1, strokeDashoffset: round(hidden * (1 - e)) });
  }
  if ((frames[frames.length - 1].offset as number) < 1) frames.push({ offset: 1, opacity: 1, strokeDashoffset: 0 });
  return frames;
};

/**
 * A cover's keyframes: hidden at rest (offset 0), whole from the first animated frame (`START`), un-drawn from its
 * first point toward its last over `leave` (eased out; opacity stays 1, nothing fades), hidden to the end. A filled
 * cover goes in one step at `leave[0]`.
 */
const coverKeyframes = (extra: IconExtra & { leave: readonly [number, number] }, at: (ms: number) => number): Keyframe[] => {
  const [l0, l1] = extra.leave, gone = -EXTRA_HIDDEN_OFFSET;
  const frames: Keyframe[] = [{ offset: 0, opacity: 0, strokeDashoffset: 0 }, { offset: START, opacity: 1, strokeDashoffset: 0 }];
  const from = Math.max(START, at(l0));
  if (extra.fill) {
    frames.push({ offset: from, opacity: 1, strokeDashoffset: 0 }, { offset: round(from + 0.0005), opacity: 0, strokeDashoffset: 0 }, { offset: 1, opacity: 0, strokeDashoffset: 0 });
    return frames;
  }
  for (let i = 0; i <= COVER_STEPS; i++) {
    const u = i / COVER_STEPS;
    frames.push({ offset: Math.max(from, at(l0 + (l1 - l0) * u)), opacity: 1, strokeDashoffset: round(gone * drawEase(u)) });
  }
  frames.push({ offset: round(Math.max(from, at(l1)) + 0.0005), opacity: 0, strokeDashoffset: gone }, { offset: 1, opacity: 0, strokeDashoffset: gone });
  return frames;
};

/** The default share of a turn at one speed before it slows. */
const TURN_CRUISE = 0.6;
/** A turn holds the exact identity for its last ms (as the physical parts do): a hair of turn left re-rasters edges. */
const TURN_REST_HOLD_MS = 20;

/**
 * A turn's angle (degrees, clockwise, from -360·by to 0) at `ms` within its window: at one speed for the cruise share,
 * then slowing linearly to a stop (its speed never jumps; the angle eases out), so it lands on 0 exactly.
 */
export const turnAngleAt = (turn: IconTurn, window: readonly [number, number], ms: number): number => {
  const [w0, w1] = window, T = w1 - w0, c = turn.cruise ?? TURN_CRUISE, total = 360 * turn.by;
  const u = Math.min(1, Math.max(0, (ms - w0) / T));
  if (u >= 1) return 0;
  // Distance covered: speed v for c of the time, then v down to 0 over the rest (half of v times it): v (c + (1 - c) / 2).
  const v = 1 / (c + (1 - c) / 2);
  const d = u <= c ? v * u : v * c + v * (u - c) - (v * (u - c) ** 2) / (2 * (1 - c));
  return -total + total * Math.min(1, d);
};

/**
 * The glyph layer's keyframes for a turn: `rotate()` about the turn's point (`transform-origin`, constant), sampled every
 * 10ms over its window and played linearly between samples; rest (`rotate(0deg)`'s raster, from `-360·by`) at both ends.
 */
const turnKeyframes = (story: IconStory, turn: IconTurn): Keyframe[] => {
  const authored = clockOf(story) / ICON_FX_PACE;
  const window = turn.window ?? [0, authored * ICON_FX_LAND];
  const [ox, oy] = turn.about ?? [50, 50];
  const origin = `${ox}% ${oy}%`;
  const steps = Math.max(2, Math.round((window[1] - window[0]) / 10));
  const at = (ms: number) => round(Math.min(1, Math.max(0, ms / authored)));
  const frames: Keyframe[] = [{ offset: 0, transform: `rotate(${-360 * turn.by}deg)`, transformOrigin: origin }];
  for (let i = 0; i <= steps; i++) {
    const ms = window[0] + ((window[1] - window[0]) * i) / steps;
    // The last 20ms hold the exact identity: any turn left (under 0.3° there) re-rasters the glyph's edges.
    const deg = ms >= window[1] - TURN_REST_HOLD_MS ? 0 : round(turnAngleAt(turn, window, ms), 3);
    frames.push({ offset: Math.max(at(ms), i ? START : 0), transform: `rotate(${deg}deg)`, transformOrigin: origin });
  }
  if (at(window[1]) < 1) frames.push({ offset: 1, transform: 'rotate(0deg)', transformOrigin: origin });
  return frames.filter((f, i) => i === 0 || (f.offset as number) > 0);
};

const tracksOf = new WeakMap<IconStory, Map<number, IconFxTrack[]>>();

/** A story's tracks: the glyph layer's clip (when it redraws anything) and one per extra. Built once per story and pace. */
const buildStory = (story: IconStory): IconFxTrack[] => {
  const duration = clockOf(story);
  const byClock = tracksOf.get(story) ?? new Map<number, IconFxTrack[]>();
  tracksOf.set(story, byClock);
  const hit = byClock.get(duration);
  if (hit) return hit;
  const authored = duration / ICON_FX_PACE;
  const tracks: IconFxTrack[] = [];
  const holds = story.holds ? { holds: true } : {};
  if (story.parts?.length) story.parts.forEach((part, index) => tracks.push({ layer: 'part', index, keyframes: [...part.keyframes], duration }));
  else if (story.turn) tracks.push({ layer: 'glyph', keyframes: turnKeyframes(story, story.turn), duration });
  else if (story.holds && story.punches?.length) tracks.push({ layer: 'glyph', keyframes: holdingGlyphKeyframes(story), duration, ...holds });
  else if (story.redraw?.length || story.punches?.length) tracks.push({ layer: 'glyph', keyframes: glyphKeyframes(story), duration });
  (story.extras ?? []).forEach((extra, index) => tracks.push({ layer: 'extra', index, keyframes: extraKeyframes(extra, authored, !!story.holds), duration, ...holds }));
  byClock.set(duration, tracks);
  return tracks;
};

/** The tracks one play of `spec` runs: none for a glyph that holds still. */
export const buildIconEffect = (spec: IconEffectSpec): IconFxTrack[] => (spec.effect === 'story' && spec.story ? buildStory(spec.story) : []);

/** The extras a spec draws over its glyph (none when it holds still). */
export const effectExtras = (spec: IconEffectSpec): readonly IconExtra[] => (spec.effect === 'story' ? spec.story?.extras ?? [] : []);

// ---------------------------------------------------------------------------------------------------------------------
// The registry: each left-panel glyph's entry, from `stories/index.ts`. A glyph with no line holds still.
// ---------------------------------------------------------------------------------------------------------------------

const STILL: IconEffectSpec = { effect: 'none' };

const selectedTellings = new WeakMap<IconStory, IconStory>();
/**
 * A story's telling on the SELECTED form, as a story the engine plays: the story itself for `selected: true`; for a
 * telling of its own, that telling with the story's `says` and `pen` (built once, so its tracks are memoized); `null`
 * when it has none (a selected icon holds still).
 */
export const selectedTellingOf = (story: IconStory): IconStory | null => {
  const sel = story.selected;
  if (!sel) return null;
  if (sel === true) return story;
  const hit = selectedTellings.get(story);
  if (hit) return hit;
  const telling: IconStory = { means: story.means, says: story.says, pen: story.pen, ...sel };
  selectedTellings.set(story, telling);
  return telling;
};
const specOf = (story: IconStory | null): IconEffectSpec => (story ? { effect: 'story', story } : STILL);

export const ICON_FX_REGISTRY: Readonly<Record<string, IconEffectSpec>> = Object.fromEntries(Object.entries(ICON_STORIES).map(([glyph, story]) => [glyph, specOf(story)]));

/** What a glyph with no story plays: nothing. */
export const ICON_FX_DEFAULT: IconEffectSpec = STILL;

/** What the account mark plays: its ring drawn once round while its face holds (`stories/mark.ts`). */
export const ICON_FX_MARK: IconEffectSpec = specOf(MARK_STORY);

const selectedSpecs = new WeakMap<IconStory, IconEffectSpec>();

/**
 * The spec a live element plays. `effect: 'none'` holds it still. A SELECTED icon plays its story's selected telling
 * (`selectedTellingOf`), or holds still when the story has none.
 */
export const resolveIconEffect = (glyph: string | undefined, effect?: IconEffectName, mark = false, selected = false): IconEffectSpec => {
  const own = mark ? ICON_FX_MARK : (glyph && ICON_FX_REGISTRY[glyph]) || ICON_FX_DEFAULT;
  if (effect === 'none' || own.effect === 'none' || !own.story) return STILL;
  if (!selected) return own;
  const telling = selectedTellingOf(own.story);
  if (!telling) return STILL;
  if (telling === own.story) return own;
  const hit = selectedSpecs.get(own.story);
  if (hit) return hit;
  const spec: IconEffectSpec = { effect: 'story', story: telling };
  selectedSpecs.set(own.story, spec);
  return spec;
};
