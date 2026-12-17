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

// Icon stories: the SVG animation draws the icon to tell a story, and the icon never bounces or moves around. A glyph with a story animates its meaningful part
// in place while the rest holds; a glyph without one holds still. Nothing but the glyph layer's `clip-path` and the
// extras' `stroke-dashoffset` and `opacity` animates; every story starts and ends at rest. The authored stories are read
// from `stories/index.ts` (every non-null entry), so a newly authored file is held to every invariant here with no edit;
// an extra may paint `ICON_FX_REACH` past the 1em box, no further. Every invariant runs over BOTH tellings of every story:
// the outlined one and the selected one (`selected`: the same, or its own with covers and punches).
import { describe, expect, it } from 'vitest';
import { hasMaterialSymbol } from '../../materialSymbolsSubset.ts';
import {
  DRAW_BLOOM_DISC,
  REST_STATE,
  bandOutline,
  drawEase,
  drawShapes,
  drawStateAt,
  drawVertices,
  drawnLine,
  prepareStory,
  punchOpenAt,
  erasedAt,
  ICON_FX_ERASE_IN_MS,
  signedArea,
  windingAt,
} from '../iconDraw.ts';
import {
  ICON_FX_DEFAULT,
  ICON_FX_INTENT_MS,
  ICON_FX_LAND,
  ICON_FX_MARK,
  ICON_FX_MAX_MS,
  ICON_FX_PACE,
  ICON_FX_REGISTRY,
  ICON_FX_STORY_MS,
  EXTRA_HIDDEN_OFFSET,
  buildIconEffect,
  effectExtras,
  extraKeyframes,
  preparedStoryOf,
  resolveIconEffect,
  selectedTellingOf,
  turnAngleAt,
  arrivalOf,
} from '../iconEffects.ts';
import { ICON_FX_REACH, arc, disc, isCover, line, roundRect, type IconStory } from '../iconStrokes.ts';
import { ICON_STORIES, MARK_STORY } from '../stories/index.ts';

/** The glyphs the left panel and top bar draw (builder and manager modes). */
// Traces draws `view_timeline`; `chat_bubble` keeps its story for any surface still drawing it live.
const PANEL = ['home', 'arrow_back', 'search', 'account_tree', 'forum', 'fact_check', 'dataset', 'rocket_launch', 'view_timeline', 'chat_bubble', 'monitoring', 'lightbulb', 'widgets', 'terminal', 'settings', 'notifications', 'attach_money', 'trending_up'];
/** The stories authored so far: every glyph whose file exports a story (the rest export `null` and hold still). */
const AUTHORED = Object.keys(ICON_STORIES).filter((g) => ICON_STORIES[g]);
/** Every telling to hold to the invariants: each story's outlined telling, its own selected telling, and the mark's. */
const STORIES: [string, IconStory][] = [
  ...AUTHORED.flatMap((g): [string, IconStory][] => {
    const s = ICON_STORIES[g]!, sel = selectedTellingOf(s);
    return [[g, s], ...(sel && sel !== s ? [[`${g} (selected)`, sel] as [string, IconStory]] : [])];
  }),
  ['(mark)', MARK_STORY!],
];
/** A telling's landing, ms at pace 1 (90% of its own clock): from here on it is its rest frame. */
const landOf = (story: IconStory) => (story.duration ?? ICON_FX_STORY_MS) * ICON_FX_LAND;

const verticesOf = (clip: string): [number, number][] => {
  const m = clip.match(/^polygon\(nonzero, (.*)\)$/);
  if (!m) throw new Error(`not a nonzero polygon: ${clip.slice(0, 40)}`);
  return m[1].split(', ').map((pair) => pair.split(' ').map((v) => parseFloat(v)) as [number, number]);
};
/** Area under the nonzero rule, sampled on a grid over the box, in % of the box's area. */
const nonzeroArea = (poly: readonly (readonly [number, number])[], step = 1) => {
  let n = 0;
  for (let y = step / 2; y < 100; y += step) for (let x = step / 2; x < 100; x += step) if (windingAt(poly, [x, y]) !== 0) n++;
  return (n * step * step) / 100;
};
const tracksOf = (story: IconStory) => buildIconEffect({ effect: 'story', story });
/** A telling's glyph-layer clip track (none for a telling that only turns, or only draws extras). */
const clipTrackOf = (story: IconStory) => tracksOf(story).find((t) => t.layer === 'glyph' && 'clipPath' in t.keyframes[0]);
/** A transform a story may use: one `rotate()` in whole degrees' decimals, nothing else. */
const ROTATE_ONLY = /^rotate\(-?\d+(\.\d+)?deg\)$/;
/** A part's transform: a shift in % of the box, then a turn; nothing else. */
const PART_ONLY = /^translate\((-?\d+(?:\.\d+)?)%, (-?\d+(?:\.\d+)?)%\) rotate\((-?\d+(?:\.\d+)?)deg\)$/;
const GRID = Array.from({ length: 33 }, (_, i) => 1.5 + i * 3);

describe('icon stories: the registry', () => {
  it('lists a stories file for every left-panel glyph and the mark; the authored ones tell a story, the rest hold still', () => {
    for (const g of PANEL) {
      expect(Object.prototype.hasOwnProperty.call(ICON_STORIES, g), g).toBe(true);
      expect(hasMaterialSymbol(g), g).toBe(true);
    }
    expect(Object.keys(ICON_STORIES).sort()).toEqual([...PANEL].sort());
    for (const g of AUTHORED) expect(resolveIconEffect(g).effect, g).toBe('story');
    for (const g of PANEL.filter((x) => !AUTHORED.includes(x))) expect(resolveIconEffect(g), g).toEqual({ effect: 'none' });
    expect(ICON_FX_MARK.story).toBe(MARK_STORY);
    expect(Object.keys(ICON_FX_REGISTRY).sort()).toEqual([...PANEL].sort());
    expect(ICON_FX_INTENT_MS).toBe(50);
  });

  it('builds no tracks for a glyph with no story, an unlisted glyph, the default, or `none`', () => {
    for (const g of PANEL.filter((x) => !AUTHORED.includes(x))) expect(buildIconEffect(resolveIconEffect(g)), g).toEqual([]);
    expect(buildIconEffect(resolveIconEffect('bookmark'))).toEqual([]);
    expect(buildIconEffect(resolveIconEffect('bookmark', undefined, false, true))).toEqual([]);
    expect(buildIconEffect(ICON_FX_DEFAULT)).toEqual([]);
    expect(buildIconEffect(resolveIconEffect('rocket_launch', 'none'))).toEqual([]);
    expect(buildIconEffect(resolveIconEffect('rocket_launch', 'none', false, true))).toEqual([]);
  });

  it('tells every panel story on its selected form too (lane 6A: the selected row is a list item as well)', () => {
    for (const g of PANEL) {
      const story = ICON_STORIES[g]!;
      expect(story.selected, g).toBeTruthy();
      const spec = resolveIconEffect(g, undefined, false, true);
      expect(spec.effect, g).toBe('story');
      expect(spec.story, g).toBe(selectedTellingOf(story));
      expect(buildIconEffect(spec).length, g).toBeGreaterThan(0);
    }
  });

  it('`selected: true` builds the very tracks of the outlined telling; an object builds its own; absent builds none', () => {
    for (const g of AUTHORED.filter((x) => ICON_STORIES[x]!.selected === true)) {
      expect(buildIconEffect(resolveIconEffect(g, undefined, false, true)), g).toBe(buildIconEffect(resolveIconEffect(g)));
      expect(effectExtras(resolveIconEffect(g, undefined, false, true)), g).toEqual(ICON_STORIES[g]!.extras ?? []);
    }
    expect(ICON_STORIES.rocket_launch!.selected).toBe(true);
    for (const g of AUTHORED.filter((x) => typeof ICON_STORIES[x]!.selected === 'object')) {
      const story = ICON_STORIES[g]!, own = story.selected as Exclude<IconStory['selected'], true | undefined>;
      const telling = selectedTellingOf(story)!;
      expect(telling, g).not.toBe(story);
      expect(telling.says, g).toBe(story.says);
      expect(telling.redraw, g).toBe(own.redraw);
      expect(telling.extras, g).toBe(own.extras);
      expect(telling.punches, g).toBe(own.punches);
      // Built once (its tracks memoized), and different from the outlined telling's.
      expect(resolveIconEffect(g, undefined, false, true), g).toBe(resolveIconEffect(g, undefined, false, true));
      expect(buildIconEffect(resolveIconEffect(g, undefined, false, true)), g).not.toBe(buildIconEffect(resolveIconEffect(g)));
    }
    const still: IconStory = { means: 'a test: nothing', says: 'test', redraw: [{ line: line([10, 50], [90, 50]) }] };
    expect(selectedTellingOf(still)).toBeNull();
    expect(buildIconEffect({ effect: 'story', story: still }).length).toBe(1);
  });

  it('builds a story once (memoized), not on every play', () => {
    expect(buildIconEffect(resolveIconEffect('rocket_launch'))).toBe(buildIconEffect(resolveIconEffect('rocket_launch')));
  });
});

describe('icon stories: what animates', () => {
  it('animates the glyph layer\'s clip-path, the extras\' stroke-dashoffset and opacity, and the ONE transform allowed: a turn\'s rotate() about a fixed point', () => {
    for (const [name, story] of STORIES) {
      for (const track of tracksOf(story)) {
        const origins = new Set<unknown>();
        for (const k of track.keyframes) {
          const keys = Object.keys(k).filter((key) => key !== 'offset').sort();
          const turns = track.layer === 'glyph' && !!story.turn;
          expect(keys, `${name} ${track.layer}`).toEqual(track.layer === 'extra' ? ['opacity', 'strokeDashoffset'] : track.layer === 'part' ? ['transform'] : turns ? ['transform', 'transformOrigin'] : ['clipPath']);
          if (track.layer === 'part') {
            // A piece: only translate() then rotate() (never a scale, skew or matrix). Multi-piece knocks stay under
            // 7.5% (1.5px at 20px); a whole-object directional act (e.g. `arrow_back`) stays within ICON_FX_REACH (15%).
            const m = PART_ONLY.exec(k.transform as string);
            expect(m, `${name} part ${k.transform}`).not.toBeNull();
            const isWholeAct = story.parts?.length === 1 && story.parts[0].id === 'whole';
            expect(Math.hypot(+m![1], +m![2]), `${name} part shift`).toBeLessThan(isWholeAct ? ICON_FX_REACH : 7.5);
          } else if (turns) {
            // Only rotate(): never a translation, a scale, a skew or a matrix; about one fixed point.
            expect(k.transform as string, name).toMatch(ROTATE_ONLY);
            origins.add(k.transformOrigin);
          } else expect(JSON.stringify(k), name).not.toMatch(/transform|translate|rotate|scale|skew|matrix/i);
        }
        if (story.turn && track.layer === 'glyph') expect(origins.size, name).toBe(1);
      }
    }
  });

  it('turns: clockwise by an amount that lands on its own picture, from -360°·by to 0, at speed from the start, never a backward-looking step', () => {
    let seen = 0;
    for (const [name, story] of STORIES) {
      if (!story.turn) continue;
      seen++;
      // A telling that turns owns its glyph layer: no redraw, no punches, no erase or held parts.
      expect(story.redraw ?? [], name).toEqual([]);
      expect(story.punches ?? [], name).toEqual([]);
      expect(story.erase ?? [], name).toEqual([]);
      // An amount that lands on the glyph's own picture: clean-room `settings` has eight lobes, so a multiple of 1/8 turn.
      expect(Math.abs(story.turn.by * 8 - Math.round(story.turn.by * 8)) < 1e-9 && story.turn.by > 0, name).toBe(true);
      const k = tracksOf(story).find((t) => t.layer === 'glyph')!.keyframes;
      const deg = k.map((f) => parseFloat(/-?[\d.]+/.exec(f.transform as string)![0]));
      expect(deg[0], name).toBeCloseTo(-360 * story.turn.by, 6);
      expect(deg[deg.length - 1], name).toBe(0);
      for (const f of k.filter((x) => (x.offset as number) >= ICON_FX_LAND)) expect(f.transform, name).toBe('rotate(0deg)');
      // The angle only grows (clockwise).
      for (let i = 1; i < deg.length; i++) expect(deg[i], `${name} @${k[i].offset}`).toBeGreaterThanOrEqual(deg[i - 1]);
      // At 60Hz no step between two frames reaches half a tooth pitch (eight lobes: 22.5°).
      const clock = story.duration ?? ICON_FX_STORY_MS, w = story.turn.window ?? [0, clock * ICON_FX_LAND];
      const frame = 1000 / 60;
      let largest = 0;
      for (let t = w[0]; t < w[1]; t += frame) largest = Math.max(largest, turnAngleAt(story.turn, w, t + frame) - turnAngleAt(story.turn, w, t));
      expect(largest, name).toBeLessThan(22.5);
      // It starts at speed: the first frame's step is the largest (nothing eases in).
      expect(turnAngleAt(story.turn, w, w[0] + frame) - turnAngleAt(story.turn, w, w[0]), name).toBeCloseTo(largest, 6);
      expect(turnAngleAt(story.turn, w, w[1]), name).toBe(0);
    }
    expect(seen).toBeGreaterThan(0);
    expect(ICON_STORIES.settings!.turn).toBeTruthy();
    expect(ICON_STORIES.settings!.selected).toBe(true);
  });

  it('holds: arrival only, its last keyframe the held state; adds marks only (no redraw, erase or held parts); no duration', () => {
    const holding = STORIES.filter(([, s]) => s.holds);
    // Hover is a state for the stories that add marks.
    expect(holding.map(([n]) => n).sort()).toEqual(['chat_bubble', 'forum', 'forum (selected)', 'lightbulb', 'notifications']);
    for (const [name, story] of holding) {
      expect(story.redraw ?? [], name).toEqual([]);
      expect(story.erase ?? [], name).toEqual([]);
      expect([...(story.hold ?? []), ...(story.holdAreas ?? [])], name).toEqual([]);
      expect(story.turn, name).toBeUndefined();
      expect(story.duration, name).toBeUndefined();
      const tracks = tracksOf(story);
      expect(tracks.length, name).toBeGreaterThan(0);
      for (const t of tracks) {
        expect(t.holds, name).toBe(true);
        expect(t.duration, name).toBe(arrivalOf(story) * ICON_FX_PACE);
        const last = t.keyframes.at(-1)!;
        expect(last.offset, name).toBe(1);
        if (t.layer === 'extra') expect(last, name).toMatchObject({ opacity: 1, strokeDashoffset: 0 });
      }
    }
    // The one-shots carry no hold.
    for (const [name, story] of STORIES.filter(([, s]) => !s.holds)) for (const t of tracksOf(story)) expect(t.holds, name).toBeUndefined();
  });

  it('undraw: a leaf that comes in whole (fading) and leaves by un-drawing toward its end, never fading, then gone', () => {
    const k = extraKeyframes({ line: line([60, 70], [40, 70]), width: 20, enter: 'fade', draw: [20, 120], leave: [230, 680], how: 'undraw', cap: 'butt' }, 820);
    expect(k[0]).toMatchObject({ offset: 0, opacity: 0, strokeDashoffset: 0 });
    const inLeave = k.filter((f) => (f.offset as number) >= 230 / 820 && (f.offset as number) <= 680 / 820);
    for (const f of inLeave) expect(f.opacity).toBe(1);
    expect(Math.min(...k.map((f) => f.strokeDashoffset as number))).toBeCloseTo(-EXTRA_HIDDEN_OFFSET, 3);
    expect(k.at(-1)).toMatchObject({ offset: 1, opacity: 0 });
    const home = ICON_STORIES.home!;
    expect(home.means).toBe('a house: its door opens (come in)');
    expect(home.extras!.length).toBe(1);
    expect(home.redraw ?? []).toEqual([]);
  });

  it('parts: pieces that turn about their centres and shift under 1.5px, the icon\'s centre within 0.5px, ending on exact rest', () => {
    let seen = 0;
    for (const [name, story] of STORIES) {
      if (!story.parts?.length) continue;
      seen++;
      // A telling with parts owns its glyph layer: no redraw, punches, erase, turn.
      expect([...(story.redraw ?? []), ...(story.punches ?? []), ...(story.erase ?? [])], name).toEqual([]);
      expect(story.turn, name).toBeUndefined();
      const clock = story.duration ?? ICON_FX_STORY_MS;
      const tracks = tracksOf(story).filter((t) => t.layer === 'part');
      expect(tracks.length, name).toBe(story.parts.length);
      const n = tracks[0].keyframes.length;
      for (const t of tracks) {
        const k = t.keyframes;
        expect(k.length, name).toBe(n);
        // It starts unshifted, on a turn that draws the same piece (0 or a quarter turn of a square), and ends on the
        // identity, held for the last 20ms.
        const first = PART_ONLY.exec(k[0].transform as string)!;
        expect([+first[1], +first[2]], name).toEqual([0, 0]);
        expect(Math.abs(+first[3]) % 90, name).toBe(0);
        for (const f of k.filter((x) => (x.offset as number) >= 1 - 20 / clock)) expect(f.transform, name).toBe('translate(0%, 0%) rotate(0deg)');
      }
      // Multi-piece stories keep the whole icon's centre within 0.5px (2.5%) of rest; whole-object directional acts
      // (like `arrow_back`) translate along their pointing axis within ICON_FX_REACH and return to exact rest.
      const isWholeAct = story.parts.length === 1 && story.parts[0].id === 'whole';
      if (!isWholeAct) {
        for (let i = 0; i < n; i++) {
          const shifts = tracks.map((t) => PART_ONLY.exec(t.keyframes[i].transform as string)!).map((m) => [+m[1], +m[2]]);
          const cx = shifts.reduce((a, s) => a + s[0], 0) / shifts.length, cy = shifts.reduce((a, s) => a + s[1], 0) / shifts.length;
          expect(Math.hypot(cx, cy), `${name} centroid @${i}`).toBeLessThan(2.5);
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
    expect(ICON_STORIES.widgets!.parts!.map((p) => p.id)).toEqual(['diamond', 'topLeft', 'bottomLeft', 'bottomRight']);
    expect(ICON_STORIES.widgets!.selected).toBe(true);
    // `arrow_back`: lunges left ~12% on screen (11.11% at optical scale 1.08), dips right <= 2%, returns to exact rest.
    const backPoses = ICON_STORIES.arrow_back!.parts![0].keyframes.map((k) => PART_ONLY.exec(k.transform as string)!);
    const xs = backPoses.map((m) => +m[1]);
    expect(Math.min(...xs)).toBeCloseTo(-12 / 1.08, 1);
    expect(Math.max(...xs)).toBeLessThanOrEqual(2);
    expect(backPoses.every((m) => +m[2] === 0 && +m[3] === 0)).toBe(true);
    expect(ICON_STORIES.arrow_back!.selected).toBe(true);
  });

  it('names what each object does (`means`) before how its story shows it (`says`)', () => {
    for (const [name, story] of [...AUTHORED.map((g) => [g, ICON_STORIES[g]!] as const), ['(mark)', MARK_STORY!] as const]) {
      expect(typeof story.means, name).toBe('string');
      expect(story.means.trim().length, name).toBeGreaterThan(3);
      expect(story.says.trim().length, name).toBeGreaterThan(3);
    }
    expect(ICON_STORIES.settings!.means).toBe('a gear: it turns');
  });

  it('runs on the 680ms default clock, keeping every story in one balanced speed band and optical movement range (`[icon motion balance]`)', () => {
    expect(ICON_FX_PACE).toBe(1);
    expect(ICON_FX_STORY_MS).toBe(680);
    expect(ICON_FX_MAX_MS).toBe(1500);
    const clocks: number[] = [];
    for (const [name, story] of STORIES) {
      // A holding telling's clock is its arrival (the arrival is what the ceiling bounds).
      const clock = (story.holds ? arrivalOf(story) : story.duration ?? ICON_FX_STORY_MS) * ICON_FX_PACE;
      expect(clock, name).toBeGreaterThanOrEqual(500 * ICON_FX_PACE);
      expect(clock, name).toBeLessThanOrEqual(980 * ICON_FX_PACE);
      clocks.push(clock);
      for (const t of tracksOf(story)) expect(t.duration, name).toBe(clock);

      // Active motion completion sits in one coherent 450–960ms band across all tellings (no 200ms snaps or >1s drags).
      const activeEnd = story.holds
        ? arrivalOf(story)
        : story.turn
          ? (story.turn.window ?? [0, (story.duration ?? ICON_FX_STORY_MS) * ICON_FX_LAND])[1]
          : story.parts?.length
            ? (story.duration ?? ICON_FX_STORY_MS) - 20
            : Math.max(
              preparedStoryOf(story).complete,
              ...(story.extras ?? []).map((x) => (isCover(x) ? x.leave[1] : x.leave?.[1] ?? x.draw[1])),
            );
      expect(activeEnd, `${name} active end`).toBeGreaterThanOrEqual(450);
      expect(activeEnd, `${name} active end`).toBeLessThanOrEqual(960);
    }
    // Across the entire set, the slowest story clock is within 1.9x of the fastest (down from 4.23x).
    expect(Math.max(...clocks) / Math.min(...clocks)).toBeLessThanOrEqual(1.9);

    // Optical movement balance between turning (`settings`) and physical parts (`widgets`):
    // - `settings` turns a quarter to three-eighths turn (never a full half-turn 4-tooth spin that swamps neighbours).
    expect(ICON_STORIES.settings!.turn!.by).toBeGreaterThanOrEqual(0.25);
    expect(ICON_STORIES.settings!.turn!.by).toBeLessThanOrEqual(0.375);
    // - `widgets` moves all four blocks visibly: every neighbour shifts >= 4% (0.8px at 20px) and counter-turns >= 9°.
    const widgetsParts = ICON_STORIES.widgets!.parts!;
    for (const part of widgetsParts.filter((p) => p.id !== 'diamond')) {
      const poses = part.keyframes.map((k) => PART_ONLY.exec(k.transform as string)!);
      const maxShiftPct = Math.max(...poses.map((m) => Math.hypot(+m[1], +m[2])));
      const maxRotDeg = Math.max(...poses.map((m) => Math.abs(+m[3])));
      expect(maxShiftPct, `widgets ${part.id} shift`).toBeGreaterThanOrEqual(4);
      expect(maxRotDeg, `widgets ${part.id} turn`).toBeGreaterThanOrEqual(9);
    }

    // The stories with no custom beat clock keep the default 680ms clock.
    for (const g of ['search', 'account_tree', 'fact_check', 'dataset', 'monitoring', 'trending_up', 'attach_money']) {
      expect(ICON_STORIES[g]!.duration, g).toBeUndefined();
    }
    expect(MARK_STORY!.duration).toBeUndefined();
  });

  it('starts and ends at rest: no clip at the first keyframe and after the landing, the whole-box rest polygon at it', () => {
    for (const [name, story] of STORIES) {
      const glyph = clipTrackOf(story);
      if (!glyph) continue;
      const polys = glyph.keyframes.filter((k) => k.clipPath !== 'none');
      // One vertex count in every polygon keyframe, so the browser interpolates.
      expect(new Set(polys.map((k) => verticesOf(k.clipPath as string).length)).size, name).toBe(1);
      // A holding telling ends on its held state instead (guarded in 'holds'), and leaves by running backward to rest.
      if (story.holds) continue;
      // No clip at all at rest: the rest polygon's bridges can shade a solid area's antialiasing (the selected art, Δ6).
      expect(glyph.keyframes[0].clipPath, name).toBe('none');
      // A telling that lands when its redraw completes (`landAtComplete`) carries no clip from just after it.
      const landAt = story.landAtComplete ? preparedStoryOf(story).complete / (story.duration ?? ICON_FX_STORY_MS) : ICON_FX_LAND;
      if (!story.landAtComplete) {
        const land = glyph.keyframes.find((k) => k.offset === ICON_FX_LAND)!;
        expect(nonzeroArea(verticesOf(land.clipPath as string), 2), name).toBe(100);
      }
      const after = glyph.keyframes.filter((k) => (k.offset as number) > landAt + 0.0001);
      expect(after.length, name).toBeGreaterThanOrEqual(2);
      for (const k of after) expect(k.clipPath, name).toBe('none');
    }
  });

  it('hides every extra at rest and after its leave, inside the landing; draws it within its window', () => {
    for (const [name, story] of STORIES) {
      for (const t of tracksOf(story).filter((x) => x.layer === 'extra')) {
        const [first, last] = [t.keyframes[0], t.keyframes[t.keyframes.length - 1]];
        expect(first.opacity, name).toBe(0);
        expect(Math.max(...t.keyframes.map((k) => k.opacity as number)), name).toBe(1);
        // A holding telling's last keyframe is its held state (guarded in 'holds').
        if (story.holds) continue;
        expect(last.opacity, name).toBe(0);
        for (const k of t.keyframes.filter((x) => (x.offset as number) >= ICON_FX_LAND)) expect(k.opacity, name).toBe(0);
        // Offsets never go back.
        const offs = t.keyframes.map((k) => k.offset as number);
        expect(offs, name).toEqual([...offs].sort((a, b) => a - b));
      }
      for (const x of story.extras ?? []) {
        if (story.holds) expect(!isCover(x) && !x.leave && x.draw[0] <= x.draw[1], `${name}: a held extra arrives and has no leave`).toBe(true);
        else if (isCover(x)) expect(x.leave[0] > 0 && x.leave[0] <= x.leave[1], name).toBe(true);
        else expect(!!x.leave && x.draw[0] <= x.draw[1] && x.draw[1] <= x.leave[0] && x.leave[0] <= x.leave[1], name).toBe(true);
        if (x.leave) expect(x.leave[1], name).toBeLessThanOrEqual(landOf(story));
        // Inside the box plus the reach, its round caps included.
        const r = (x.width ?? story.pen ?? 6) / 2, lo = -ICON_FX_REACH, hi = 100 + ICON_FX_REACH;
        for (const [px, py] of x.line) expect(px - r >= lo && px + r <= hi && py - r >= lo && py + r <= hi, `${name} extra at ${px},${py}`).toBe(true);
      }
    }
  });

  it('covers: whole from the first animated frame, un-drawn from start to end with no fade, gone by the drawing\'s completion', () => {
    let seen = 0;
    for (const [name, story] of STORIES) {
      const p = preparedStoryOf(story);
      const tracks = tracksOf(story).filter((t) => t.layer === 'extra');
      (story.extras ?? []).forEach((x, i) => {
        if (!isCover(x)) return;
        seen++;
        const k = tracks.find((t) => t.index === i)!.keyframes;
        // Rest at 0, then whole at the first animated frame.
        expect(k[0], name).toMatchObject({ offset: 0, opacity: 0 });
        expect(k[1], name).toMatchObject({ opacity: 1, strokeDashoffset: 0 });
        expect(k[1].offset as number, name).toBeLessThanOrEqual(0.001);
        // Never a fade: every opacity is 0 or 1; whole (offset 0) until its window, then the dash only moves on.
        for (const f of k) expect([0, 1], name).toContain(f.opacity);
        const at = (o: number) => o * (story.duration ?? ICON_FX_STORY_MS);
        for (const f of k.slice(1)) if (at(f.offset as number) < x.leave[0] - 0.5) expect(f, name).toMatchObject({ opacity: 1, strokeDashoffset: 0 });
        const shown = k.filter((f) => f.opacity === 1).map((f) => f.strokeDashoffset as number);
        expect(shown, name).toEqual([...shown].sort((a, b) => b - a));
        // Gone from the end of its window: un-drawn wholly (or hidden), and hidden from just after it.
        if (!x.fill) expect(Math.min(...shown), name).toBeCloseTo(-EXTRA_HIDDEN_OFFSET, 3);
        for (const f of k) if (at(f.offset as number) > x.leave[1] + 0.5) expect(f.opacity, name).toBe(0);
        // Gone by the time the telling's drawing completes (its clip's redraw or punches, when it has any).
        if (p.strokes.length || p.punches.length) expect(x.leave[1], name).toBeLessThanOrEqual(p.complete);
      });
    }
    expect(seen).toBeGreaterThan(0);
    // A filled cover simply goes at its time.
    const dot = extraKeyframes({ line: disc(50, 50, 5), fill: true, how: 'cover', leave: [136, 136] }, ICON_FX_STORY_MS);
    expect(dot.map((f) => f.opacity)).toEqual([0, 1, 1, 0, 0]);
    expect(dot[2].offset).toBe(0.2);
  });

  it('punches: closed (zero area) at rest and from their close on, open from their own centre in between, one vertex count', () => {
    let seen = 0;
    for (const [name, story] of STORIES) {
      const p = preparedStoryOf(story);
      if (!p.punches.length) continue;
      seen++;
      const land = landOf(story);
      expect(nonzeroArea(drawVertices(p, REST_STATE), 1), name).toBe(100);
      expect(nonzeroArea(drawVertices(p, drawStateAt(p, 0, land)), 1), name).toBe(100);
      if (story.holds) {
        // Held: no close; open from its open window's end, and the track's last keyframe has every punch open.
        for (const u of p.punches) { expect(u.close, name).toBeUndefined(); expect(punchOpenAt(u, u.open[1] + 1)).toBe(1); expect(punchOpenAt(u, Infinity)).toBe(0); }
        const last = verticesOf(clipTrackOf(story)!.keyframes.at(-1)!.clipPath as string);
        for (const u of p.punches) expect(windingAt(last, u.c), `${name} held open`).toBe(0);
        continue;
      }
      const lastClose = Math.max(...p.punches.map((u) => u.close![1]));
      expect(nonzeroArea(drawVertices(p, drawStateAt(p, lastClose, land)), 1), name).toBe(100);
      expect(nonzeroArea(drawVertices(p, drawStateAt(p, 0, land)), 1), name).toBe(100);
      for (const u of p.punches) {
        const mid = (u.open[1] + u.close![0]) / 2;
        const open = drawVertices(p, drawStateAt(p, mid, land));
        expect(windingAt(open, u.c), `${name} punch open at its centre`).toBe(0);
        expect(punchOpenAt(u, 0) + punchOpenAt(u, Infinity) + punchOpenAt(u, u.close![1])).toBe(0);
        expect(punchOpenAt(u, mid)).toBe(1);
      }
      const glyph = clipTrackOf(story)!;
      expect(new Set(glyph.keyframes.map((k) => verticesOf(k.clipPath as string).length)).size, name).toBe(1);
    }
    expect(seen).toBeGreaterThan(0);
    // A synthetic punch: opens from its centre (a quarter way through its open window, only the middle is cut).
    const t = prepareStory({ says: 't', punches: [{ area: roundRect(30, 30, 70, 70, 2), open: [0, 100], close: [200, 300] }] });
    const early = drawVertices(t, { ms: 10, bloom: 0 });
    expect(windingAt(early, [50, 50])).toBe(0);
    expect(windingAt(early, [33, 50])).not.toBe(0);
    expect(nonzeroArea(drawVertices(t, { ms: 150, bloom: 0 }), 1)).toBeCloseTo(84, 0);
  });

  it.each(STORIES)('keeps the held ink in every keyframe, and shows the redrawn part only along its strokes: %s', (name, story) => {
    const p = preparedStoryOf(story);
    const glyph = clipTrackOf(story);
    if (!glyph) return;
    // The erased start: what shows once the erase-in has taken the redrawn part away (`eraseIn: 0` shows it at once).
    const start = drawVertices({ ...p, eraseIn: 0 }, { ms: 0, bloom: 0 });
    // A punch's area opens on purpose: the rest of what shows at the start holds.
    const inPunch = (pt: [number, number]) => p.punches.some((u) => windingAt(u.pts, pt) !== 0);
    const heldPts = GRID.flatMap((y) => GRID.filter((x) => windingAt(start, [x, y]) !== 0).map((x) => [x, y] as [number, number])).filter((pt) => !inPunch(pt));
    const failures: string[] = [];
    for (const k of glyph.keyframes) {
      // `none` shows everything: the held ink with it.
      if (k.clipPath === 'none') continue;
      const poly = verticesOf(k.clipPath as string);
      for (const pt of heldPts) {
        if (windingAt(poly, pt) === 0) {
          failures.push(`${name} @${k.offset} dropped held (${pt[0]},${pt[1]})`);
          break;
        }
      }
    }
    // At the start, nothing of a redraw stroke shows beyond what holds (its band is a zero-area segment).
    const heldOnly = drawVertices({ ...p, strokes: [], eraseIn: 0 }, { ms: 0, bloom: 0 });
    for (const y of GRID) {
      for (const x of GRID) {
        if ((windingAt(start, [x, y]) !== 0) !== (windingAt(heldOnly, [x, y]) !== 0)) {
          failures.push(`${name} start mismatch at (${x},${y})`);
          break;
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('keeps the reach at 15% of the box: 3px at 20px', () => {
    expect(ICON_FX_REACH).toBe(15);
  });

  it('keeps every telling\'s extras inside the row\'s pill: the collapsed rail\'s 32px round button, with 0.5px to spare', () => {
    // The button is a circle about the 20px box's centre, radius 16px = 80% of the box; the open panel's pill (32px tall,
    // its round end centred 2px further left) is roomier everywhere but straight up and down, where both leave 6px.
    for (const [name, story] of STORIES) {
      for (const x of story.extras ?? []) {
        const r = x.fill ? 0 : (x.width ?? story.pen ?? 6) / 2;
        for (const [px, py] of x.line) expect(Math.hypot(px - 50, py - 50) + r, `${name} extra at ${px},${py}`).toBeLessThanOrEqual(80 - 2.5);
      }
    }
    const rocket = ICON_STORIES.rocket_launch!;
    expect(rocket.extras!.length).toBeGreaterThanOrEqual(3);
    // The fire comes from the body: every streak starts at the nozzle (the tail's outer edge on the
    // axis, about (41, 61)): its round cap's near edge within 1px (5% of the box) of it; and the jet runs out past the
    // flame to the box's lower edge.
    const r = (x: NonNullable<typeof rocket.extras>[number]) => (x.width ?? rocket.pen ?? 6) / 2;
    for (const x of rocket.extras!) expect(Math.hypot(x.line[0][0] - 41, x.line[0][1] - 61) - r(x), 'rocket streak start').toBeLessThanOrEqual(5);
    expect(Math.max(...rocket.extras!.flatMap((x) => x.line.map(([, py]) => py + r(x))))).toBeGreaterThan(100);
    expect(Math.min(...rocket.extras!.flatMap((x) => x.line.map(([px]) => px - r(x))))).toBeLessThan(1);
  });

  it('erases in: a redraw stroke\'s own ink still shows at the start and goes along its path over the erase-in, never in one frame', () => {
    expect(ICON_FX_ERASE_IN_MS).toBe(75);
    // Ease-in: in the first 60Hz-ish frame (33ms) at most a fifth of each stroke is taken away; all of it by the window's end.
    expect(erasedAt({ eraseIn: 75 }, 0)).toBe(0);
    expect(erasedAt({ eraseIn: 75 }, 33)).toBeLessThan(0.2);
    expect(erasedAt({ eraseIn: 75 }, 75)).toBe(1);
    expect(erasedAt({ eraseIn: 0 }, 0)).toBe(1);
    let seen = 0;
    const failures: string[] = [];
    for (const [name, story] of STORIES) {
      const p = preparedStoryOf(story);
      if (!p.strokes.length || !p.eraseIn) continue;
      seen++;
      // At the start every stroke's centre line inside the box shows (its ink is all still there).
      const start = drawVertices(p, { ms: 0, bloom: 0 });
      for (const st of p.strokes) for (let j = 1; j < st.pts.length; j++) {
        const pt: [number, number] = [(st.pts[j - 1][0] + st.pts[j][0]) / 2, (st.pts[j - 1][1] + st.pts[j][1]) / 2];
        if (pt[0] > 0 && pt[0] < 100 && pt[1] > 0 && pt[1] < 100 && windingAt(start, pt) === 0) {
          failures.push(`${name} start at (${pt[0]},${pt[1]})`);
          break;
        }
      }
      // From the erase-in's end, its tails are gone: what shows is the erased start plus what the redraw has drawn.
      const end = drawVertices(p, { ms: p.eraseIn, bloom: 0 });
      const cutAt = drawVertices({ ...p, eraseIn: 0 }, { ms: p.eraseIn, bloom: 0 });
      for (const y of GRID) {
        let bad = false;
        for (const x of GRID) {
          if ((windingAt(end, [x, y]) !== 0) !== (windingAt(cutAt, [x, y]) !== 0)) {
            failures.push(`${name} at (${x},${y})`);
            bad = true;
            break;
          }
        }
        if (bad) break;
      }
    }
    expect(failures).toEqual([]);
    expect(seen).toBeGreaterThan(5);
    // The rocket cuts at once: its flame is gone from the first frame (the fire comes out of the body).
    expect(preparedStoryOf(ICON_STORIES.rocket_launch!).eraseIn).toBe(0);
  }, 30_000);

  it('erases the redrawn part: with erase areas, what lies inside them and off every band is hidden at the start', () => {
    const rocket = preparedStoryOf(ICON_STORIES.rocket_launch!);
    const start = drawVertices(rocket, { ms: 0, bloom: 0 });
    expect(windingAt(start, [26.5, 73.5])).toBe(0); // the flame's middle
    expect(windingAt(start, [26.5, 66.5])).toBe(0); // the flame's top
    expect(windingAt(start, [60, 40])).not.toBe(0); // the rocket's body holds
    expect(windingAt(start, [90, 10])).not.toBe(0);
  });

  it('reveals every redraw centre line by the end of the redraw, and blooms to the whole box with no hole opening', () => {
    expect(DRAW_BLOOM_DISC * Math.cos(Math.PI / 24)).toBeGreaterThan(50 * Math.SQRT2);
    const failures: string[] = [];
    for (const [name, story] of STORIES) {
      const p = preparedStoryOf(story);
      if (!p.strokes.length) continue;
      const done = drawVertices(p, { ms: p.complete, bloom: 0 });
      for (const st of p.strokes) for (let j = 1; j < st.pts.length; j++) {
        const pt: [number, number] = [(st.pts[j - 1][0] + st.pts[j][0]) / 2, (st.pts[j - 1][1] + st.pts[j][1]) / 2];
        if (pt[0] > 0 && pt[0] < 100 && pt[1] > 0 && pt[1] < 100 && windingAt(done, pt) === 0) {
          failures.push(`${name} redraw centre at (${pt[0]},${pt[1]})`);
          break;
        }
      }
      let before = done;
      for (const bloom of [0.25, 0.5, 0.75, 1]) {
        const now = drawVertices(p, { ms: p.complete, bloom });
        let bad = false;
        for (const y of GRID) {
          for (const x of GRID) {
            if (windingAt(before, [x, y]) !== 0 && windingAt(now, [x, y]) === 0) {
              failures.push(`${name} bloom ${bloom} at (${x},${y})`);
              bad = true;
              break;
            }
          }
          if (bad) break;
        }
        before = now;
      }
      if (nonzeroArea(drawVertices(p, REST_STATE), 2) !== 100) {
        failures.push(`${name} rest area !== 100`);
      }
    }
    expect(failures).toEqual([]);
  }, 30_000);

  it('shows a first beat within about 100ms, easing out (nothing eases in)', () => {
    for (const [name, story] of STORIES) {
      const glyph = clipTrackOf(story);
      // An extra drawn, or a cover starting to un-draw, by 100ms is a first beat too.
      const extraBeat = (story.extras ?? []).some((x) => (isCover(x) ? x.leave[0] : x.draw[0]) <= 100);
      if (story.turn || story.parts) continue; // A turn, or pieces, move from the first frame (guarded in their tests).
      if (!glyph) { expect(extraBeat, name).toBe(true); continue; }
      const p = preparedStoryOf(story);
      const area = (ms: number) => nonzeroArea(drawVertices(p, drawStateAt(p, ms, landOf(story))), 1);
      // The clip grows as strokes draw, or shrinks as a punch opens.
      expect(Math.abs(area(100) - area(0)) > 1 || extraBeat || p.punches.some((u) => u.open[0] <= 100), name).toBe(true);
    }
    expect(drawEase(0.05) - drawEase(0)).toBeGreaterThan(drawEase(0.5) - drawEase(0.45));
  }, 30_000); // An area integral per story: about 2s alone, over 5s under the whole suite's load (lane 6C's erase-in tails).
});

describe('icon draw: the geometry', () => {
  const s = prepareStory({ says: 't', redraw: [{ line: line([10, 50], [50, 50], [50, 90]), band: 10 }] }).strokes[0];

  it('keeps every vertex of a drawn line: those past the tip sit on the tip', () => {
    expect(drawnLine(s, 0)).toEqual([[10, 50], [10, 50], [10, 50]]);
    expect(drawnLine(s, 0.25)).toEqual([[10, 50], [30, 50], [30, 50]]);
    expect(drawnLine(s, 1)).toEqual([[10, 50], [50, 50], [50, 90]]);
  });

  it('progress 0 reveals nothing of a stroke, progress 1 all of its band', () => {
    expect(nonzeroArea(bandOutline(s, 0, 10))).toBe(0);
    // Two arms 10 wide meeting in a mitred (square) corner: x 10–55 × y 45–55, then x 45–55 × y 55–90: 800 of 10000.
    expect(nonzeroArea(bandOutline(s, 1, 10), 0.25)).toBeCloseTo(8, 1);
  });

  it('winds bands, held parts and the disc one way and erase areas the other, so held ink and bands survive an erase', () => {
    const p = prepareStory({ says: 't', redraw: [{ line: arc(50, 50, 20, 0, 360) }], hold: [{ line: line([10, 90], [90, 90]) }], holdAreas: [roundRect(40, 40, 60, 60, 4)], erase: [line([5, 5], [95, 5], [95, 70], [5, 70])] });
    const shapes = drawShapes(p, { ms: 100, bloom: 0.5 });
    const [box, erase, ...rest] = shapes;
    expect(signedArea(box)).toBeLessThan(0);
    expect(signedArea(erase)).toBeGreaterThan(0);
    for (const shape of rest) expect(signedArea(shape)).toBeLessThanOrEqual(0);
    const startPoly = drawVertices(p, { ms: 0, bloom: 0 });
    expect(windingAt(startPoly, [20, 20])).toBe(0); // erased
    expect(windingAt(startPoly, [50, 50])).not.toBe(0); // held area inside the erase area
    expect(windingAt(startPoly, [50, 90])).not.toBe(0); // held stroke
    expect(windingAt(startPoly, [50, 80])).not.toBe(0); // outside the erase area
  });

  it('runs sequenced strokes one after another at one speed, `with` together, `lag` behind; `keys` on their own', () => {
    const p = prepareStory({ says: 't', redraw: [{ line: line([0, 0], [40, 0]) }, { line: line([0, 10], [20, 10]) }, { line: line([0, 20], [20, 20]), start: 'with', lag: 5 }, { line: line([0, 30], [20, 30]), keys: [[0, 0], [100, 1], [150, 0.5], [200, 1]] }] });
    expect(p.strokes.slice(0, 3).map((x) => x.start)).toEqual([0, 40, 45]);
    expect(p.total).toBe(65);
    expect(p.complete).toBe(530);
    const p2 = prepareStory({ says: 't', redraw: [{ line: line([0, 30], [20, 30]), keys: [[0, 0], [100, 1], [150, 0.5], [280, 1]] }] });
    expect(p2.complete).toBe(280);
  });
});
