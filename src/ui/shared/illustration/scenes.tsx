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
 * The scene registry: the one owner of the product's pictures. A host asks for a scene by
 * name through `<AccScene name size />` (or `AccEmptyState scene=`); nothing else draws an illustration.
 *
 * Every scene is drawn on one 200 by 160 grid and comes in two drawings: `page` (rendered 200 by 160) and `section`
 * (rendered 120 by 96, so the grid shows at 0.6). The section drawing is its own composition, not the page one shrunk: it
 * keeps the ground, the face and the one prop that tells the story, larger, and drops the rest. Lines stay 1.5px on
 * screen at both sizes; the face is 48 to 58 grid units wide (about 44 to 56px on a page, 29 to 35px in a section).
 *
 * Before each drawing, one line: the situation, the visible action, what the person does next. The same story, in the
 * product's words, is `ACC_SCENE_STORY` (shown on the review page, `#/tune/scenes`). A scene shows what its
 * page is about and never promises a capability the product lacks; it carries no words and no fake text lines.
 *
 * Paint: grounds in accent-container, props in accent, empty places and tracks in on-surface-low, the face and small-prop
 * lines in ink, accent-fixed for one small mark at most, and the error role once, in `unreachable`. Draw order is the
 * entrance order: ground, props, then the face.
 */
import React from 'react';
import { SCENE_INK as C, SceneEmpty, SceneFace, SceneLine, SceneRect, SceneShape, SceneSlot, rrect, shapeAt } from './sceneParts.tsx';

export type SceneName =
  | 'agents'
  | 'search'
  | 'evals'
  | 'datasets'
  | 'deployments'
  | 'traces'
  | 'logs'
  | 'learnings'
  | 'clear'
  | 'extensions'
  | 'unavailable'
  | 'connect'
  | 'unreachable'
  | 'canvas'
  | 'events'
  | 'manifest'
  | 'monitoring'
  | 'graph'
  | 'event'
  | 'registry'
  | 'improve';

export type SceneSize = 'page' | 'section' | 'spot';

export const ACC_SCENE_NAMES: readonly SceneName[] = [
  'agents',
  'search',
  'evals',
  'datasets',
  'deployments',
  'traces',
  'logs',
  'learnings',
  'clear',
  'extensions',
  'unavailable',
  'connect',
  'unreachable',
  'canvas',
  'events',
  'manifest',
  'monitoring',
  'graph',
  'event',
  'registry',
  'improve',
];

/** Rendered px per drawing; every size draws on the 200 by 160 grid (`spot` reuses the `section` composition at 2/5). */
export const ACC_SCENE_BOX: Record<SceneSize, { width: number; height: number }> = {
  page: { width: 200, height: 160 },
  section: { width: 120, height: 96 },
  spot: { width: 80, height: 64 },
};
export const ACC_SCENE_GRID = { width: 200, height: 160 } as const;

/** A drawing is its parts in entrance order. */
type Drawing = () => React.ReactNode[];
interface SceneEntry {
  /** Whether the scene is good news: only then may its face smile and greet a hover. */
  good?: boolean;
  page: Drawing;
  section: Drawing;
}

/**
 * A jigsaw piece, the literal picture of an extension (an add-on that fits in): a rounded square of side `s` whose body is
 * centred on (`cx`, `cy`), with a knob out of its top and its right side and a notch into its bottom, the left side
 * straight. Its knobs reach 0.27 `s` past the body.
 */
const jigsaw = (cx: number, cy: number, s: number) => {
  const x = cx - s / 2;
  const y = cy - s / 2;
  const r = s * 0.1;
  const n = (v: number) => +v.toFixed(2);
  const k = (a: number) => n(a * s);
  return [
    `M${n(x + r)} ${n(y)}`,
    `L${n(x + k(0.36))} ${n(y)}`,
    `C${n(x + k(0.36))} ${n(y - k(0.1))} ${n(x + k(0.25))} ${n(y - k(0.27))} ${n(x + k(0.5))} ${n(y - k(0.27))}`,
    `C${n(x + k(0.75))} ${n(y - k(0.27))} ${n(x + k(0.64))} ${n(y - k(0.1))} ${n(x + k(0.64))} ${n(y)}`,
    `L${n(x + s - r)} ${n(y)}Q${n(x + s)} ${n(y)} ${n(x + s)} ${n(y + r)}`,
    `L${n(x + s)} ${n(y + k(0.36))}`,
    `C${n(x + s + k(0.1))} ${n(y + k(0.36))} ${n(x + s + k(0.27))} ${n(y + k(0.25))} ${n(x + s + k(0.27))} ${n(y + k(0.5))}`,
    `C${n(x + s + k(0.27))} ${n(y + k(0.75))} ${n(x + s + k(0.1))} ${n(y + k(0.64))} ${n(x + s)} ${n(y + k(0.64))}`,
    `L${n(x + s)} ${n(y + s - r)}Q${n(x + s)} ${n(y + s)} ${n(x + s - r)} ${n(y + s)}`,
    `L${n(x + k(0.64))} ${n(y + s)}`,
    `C${n(x + k(0.64))} ${n(y + s - k(0.1))} ${n(x + k(0.75))} ${n(y + s - k(0.27))} ${n(x + k(0.5))} ${n(y + s - k(0.27))}`,
    `C${n(x + k(0.25))} ${n(y + s - k(0.27))} ${n(x + k(0.36))} ${n(y + s - k(0.1))} ${n(x + k(0.36))} ${n(y + s)}`,
    `L${n(x + r)} ${n(y + s)}Q${n(x)} ${n(y + s)} ${n(x)} ${n(y + s - r)}`,
    `L${n(x)} ${n(y + r)}Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)}Z`,
  ].join('');
};

/**
 * An open box's two side flaps, folded out from the top corners of a box front that spans `x0` to `x1` with its top at `y`:
 * each a panel hinged on the front's top edge, `w` along it, leaning out and up to `rise` over the edge.
 */
const flapsD = (x0: number, x1: number, y: number, w: number, rise: number) => {
  const lean = w * 0.6;
  const left = `M${x0} ${y}L${x0 + w} ${y}L${x0 + w - lean * 0.5} ${y - rise}L${x0 - lean} ${y - rise * 0.8}Z`;
  const right = `M${x1} ${y}L${x1 - w} ${y}L${x1 - w + lean * 0.5} ${y - rise}L${x1 + lean} ${y - rise * 0.8}Z`;
  return left + right;
};

/** A canvas's dot grid: dots `r` across in radius, `gap` apart, inside the box (`x`, `y`, `w`, `h`). */
const dotGrid = (x: number, y: number, w: number, h: number, gap: number, r: number, fill: string) => {
  const dots: React.ReactNode[] = [];
  for (let cy = y + gap / 2; cy < y + h; cy += gap) for (let cx = x + gap / 2; cx < x + w; cx += gap) dots.push(<circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} style={{ fill }} />);
  return <g>{dots}</g>;
};

/** A gauge's arc: a half ring over (`cx`, `cy`), radius `r`. */
const halfArc = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}A${r} ${r} 0 0 1 ${cx + r} ${cy}`;

/** A point on a circle, screen angle in degrees (0 right, 90 down). */
const at = (cx: number, cy: number, r: number, deg: number) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)] as const;

/** A radial capsule tick on (`cx`, `cy`) from `r0` to `r1` at `deg`, stroke `sw`. */
const dialTick = (cx: number, cy: number, r0: number, r1: number, deg: number, sw: number) => {
  const [x0, y0] = at(cx, cy, r0, deg);
  const [x1, y1] = at(cx, cy, r1, deg);
  const n = (v: number) => +v.toFixed(2);
  return <path key={deg} d={`M${n(x0)} ${n(y0)}L${n(x1)} ${n(y1)}`} style={{ fill: 'none', stroke: C.ink, strokeWidth: sw, strokeLinecap: 'round' }} />;
};

/** A gauge's tapered needle from (`cx`, `cy`) out `len` along `deg`, base half-width `rBase` to rounded tip `rTip`. */
const dialNeedle = (cx: number, cy: number, len: number, deg: number, rBase: number, rTip: number) => {
  const rad = (deg * Math.PI) / 180;
  const [nx, ny] = [Math.cos(rad), Math.sin(rad)];
  const [lx, ly] = [ny, -nx];
  const [tx, ty] = [cx + len * nx, cy + len * ny];
  const n = (v: number) => +v.toFixed(2);
  return [
    `M${n(cx + lx * rBase)} ${n(cy + ly * rBase)}`,
    `L${n(tx + lx * rTip)} ${n(ty + ly * rTip)}`,
    `A${rTip} ${rTip} 0 0 1 ${n(tx - lx * rTip)} ${n(ty - ly * rTip)}`,
    `L${n(cx - lx * rBase)} ${n(cy - ly * rBase)}Z`,
  ].join('');
};

/** A spec sheet (`x`, `y`, `w`, `h`) with rounded corners `r` and its top-right corner folded in by `fold`. */
const dogEarSheet = (x: number, y: number, w: number, h: number, r: number, fold: number) =>
  `M${x + r} ${y}H${x + w - fold}L${x + w} ${y + fold}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;

/** The folded corner flap at the sheet's top-right (`x + w - fold` to `x + w`, `y` to `y + fold`), inner corner `r`. */
const dogEarFlap = (x: number, y: number, w: number, fold: number, r: number) =>
  `M${x + w - fold} ${y}V${y + fold - r}Q${x + w - fold} ${y + fold} ${x + w - fold + r} ${y + fold}H${x + w}Z`;

/** A geometric curly brace (`dir = -1` for `{`, `1` for `}`) spanning `y0` to `y1` with its spine on `x`, corner radius `r`. */
const curlyBrace = (x: number, y0: number, y1: number, dir: -1 | 1, r: number) => {
  const ym = (y0 + y1) / 2;
  const tip = x + dir * r;
  const arm = x - dir * r;
  return `M${arm} ${y0}Q${x} ${y0} ${x} ${y0 + r}V${ym - r}Q${x} ${ym} ${tip} ${ym}Q${x} ${ym} ${x} ${ym + r}V${y1 - r}Q${x} ${y1} ${arm} ${y1}`;
};

export const ACC_SCENES: Record<SceneName, SceneEntry> = {
  // agents. No agents yet, the first run. The face peeks out of an open box, a new agent not built yet (the box is
  // the one literal prop). Next: build an agent.
  agents: {
    page: () => [
      <SceneShape key="g" name="cookie-12" x={100} y={80} size={128} fill={C.ground} />,
      <path key="l" data-scene-prop="box-flaps" d={flapsD(58, 142, 90, 26, 24)} style={{ fill: C.prop }} />,
      <SceneFace key="f" x={100} y={84} w={44} gaze={[0, -0.5]} />,
      <g key="b" data-scene-prop="box">
        <SceneRect x={58} y={92} w={84} h={40} r={5} fill={C.prop} />
      </g>,
    ],
    section: () => [
      <SceneShape key="g" name="cookie-12" x={100} y={80} size={140} fill={C.ground} />,
      <path key="l" data-scene-prop="box-flaps" d={flapsD(50, 150, 92, 30, 28)} style={{ fill: C.prop }} />,
      <SceneFace key="f" x={100} y={85} w={52} gaze={[0, -0.5]} />,
      <g key="b" data-scene-prop="box">
        <SceneRect x={50} y={94} w={100} h={46} r={6} fill={C.prop} />
      </g>,
    ],
  },
  // search. Nothing matches. The face looks into an empty lens (the shapes scattered around the lens
  // left, so the scene reads at a glance). Next: change or clear the search.
  search: {
    page: () => [
      <SceneShape key="g" name="circle" x={100} y={80} size={118} fill={C.ground} />,
      <g key="l">
        <path d="M133 89L148 104" style={{ fill: 'none', stroke: C.ink, strokeWidth: 9, strokeLinecap: 'round' }} />
        <circle cx={114} cy={70} r={24} style={{ fill: 'none', stroke: C.mark, strokeWidth: 7 }} />
      </g>,
      <SceneFace key="f" x={64} y={112} w={46} gaze={[0.8, -0.6]} />,
    ],
    section: () => [
      <SceneShape key="g" name="circle" x={100} y={80} size={136} fill={C.ground} />,
      <g key="l">
        <path d="M138 92L156 110" style={{ fill: 'none', stroke: C.ink, strokeWidth: 11, strokeLinecap: 'round' }} />
        <circle cx={116} cy={70} r={29} style={{ fill: 'none', stroke: C.mark, strokeWidth: 9 }} />
      </g>,
      <SceneFace key="f" x={62} y={116} w={54} gaze={[0.8, -0.6]} />,
    ],
  },
  // evals. No evaluation runs yet. Scale ticks sit inside the gauge's arc (major at zero, half and
  // full, minor between), the tapered needle rests at zero, and the face sits across the ground's bottom border. Next: run
  // an eval set.
  evals: {
    page: () => [
      <SceneShape key="g" name="cookie-4" x={100} y={76} size={120} fill={C.ground} />,
      <path key="a" data-scene-prop="dial-arc" d={halfArc(100, 88, 45)} style={{ fill: 'none', stroke: C.prop, strokeWidth: 13, strokeLinecap: 'round' }} />,
      <g key="t" data-scene-prop="dial-ticks">
        {[196, 233, 270, 307, 344].map((deg, i) => dialTick(100, 88, i % 2 === 0 ? 28 : 30.5, 33.5, deg, 2.2))}
      </g>,
      <g key="n" data-scene-prop="dial-needle">
        <path d={dialNeedle(100, 88, 22, 196, 2.2, 1)} style={{ fill: C.ink }} />
        <circle cx={100} cy={88} r={4.2} style={{ fill: C.ink }} />
      </g>,
      <SceneFace key="f" x={100} y={132} w={48} gaze={[-0.8, -0.6]} />,
    ],
    section: () => [
      <SceneShape key="g" name="cookie-4" x={100} y={74} size={134} fill={C.ground} />,
      <path key="a" data-scene-prop="dial-arc" d={halfArc(100, 86, 50)} style={{ fill: 'none', stroke: C.prop, strokeWidth: 16, strokeLinecap: 'round' }} />,
      <g key="t" data-scene-prop="dial-ticks">
        {[198, 270, 342].map((deg) => dialTick(100, 86, 30.5, 36.5, deg, 2.8))}
      </g>,
      <g key="n" data-scene-prop="dial-needle">
        <path d={dialNeedle(100, 86, 23.5, 198, 2.6, 1.2)} style={{ fill: C.ink }} />
        <circle cx={100} cy={86} r={5} style={{ fill: C.ink }} />
      </g>,
      <SceneFace key="f" x={100} y={134} w={56} gaze={[-0.8, -0.6]} />,
    ],
  },
  // datasets. No datasets yet. Shapes drop one after another into an empty tray; the face watches. Next: add a dataset.
  datasets: {
    page: () => [
      <SceneShape key="g" name="cookie-9" x={94} y={80} size={120} fill={C.ground} />,
      <SceneShape key="s1" name="clover-4" x={84} y={94} size={22} fill={C.prop} rot={63} />,
      <SceneShape key="s2" name="circle" x={96} y={66} size={16} fill={C.prop} />,
      <SceneShape key="s3" name="pentagon" x={110} y={44} size={18} fill={C.prop} rot={-12} />,
      <path key="t" d="M42 100H128V112Q128 128 112 128H58Q42 128 42 112Z" style={{ fill: C.prop }} />,
      <SceneFace key="f" x={160} y={112} w={44} gaze={[-0.8, -0.5]} />,
    ],
    section: () => [
      <SceneShape key="g" name="cookie-9" x={92} y={80} size={136} fill={C.ground} />,
      <SceneShape key="s1" name="clover-4" x={82} y={90} size={28} fill={C.prop} rot={63} />,
      <SceneShape key="s2" name="pentagon" x={102} y={54} size={22} fill={C.prop} rot={-12} />,
      <path key="t" d="M34 98H132V112Q132 130 114 130H52Q34 130 34 112Z" style={{ fill: C.prop }} />,
      <SceneFace key="f" x={164} y={112} w={50} gaze={[-0.8, -0.5]} />,
    ],
  },
  // deployments. Nothing deployed yet. The face waits at the foot; a path climbs to the target. Next: deploy the agent.
  deployments: {
    page: () => [
      <SceneShape key="g" name="arch" x={94} y={82} size={116} fill={C.ground} />,
      <SceneShape key="d" name="cookie-6" x={152} y={42} size={34} fill={C.prop} />,
      <SceneLine key="p" d="M110 106C132 104 140 82 144 64" dash="2 5" />,
      <SceneFace key="f" x={84} y={112} w={50} gaze={[0.8, -0.6]} />,
    ],
    section: () => [
      <SceneShape key="g" name="arch" x={92} y={84} size={132} fill={C.ground} />,
      <SceneShape key="d" name="cookie-6" x={156} y={42} size={42} fill={C.prop} />,
      <SceneLine key="p" d="M116 108C138 104 146 84 150 70" dash="2 5" />,
      <SceneFace key="f" x={82} y={112} w={56} gaze={[0.8, -0.6]} />,
    ],
  },
  // traces. No traces or sessions yet. A trace's waterfall stands empty: span places, staggered on a time grid, not yet
  // run. Next: run the agent once.
  traces: {
    page: () => [
      <SceneRect key="g" x={40} y={26} w={124} h={104} r={22} fill={C.ground} />,
      <g key="x">
        {[72, 102, 132].map((x) => (
          <SceneLine key={x} d={`M${x} 36V122`} stroke={C.low} />
        ))}
      </g>,
      <g key="b">
        <SceneEmpty d={rrect(54, 42, 58, 14, 7)} />
        <SceneEmpty d={rrect(78, 64, 70, 14, 7)} />
        <SceneEmpty d={rrect(98, 86, 30, 14, 7)} />
        <SceneEmpty d={rrect(116, 108, 36, 14, 7)} />
      </g>,
      <SceneFace key="f" x={46} y={124} w={42} gaze={[0.8, -0.6]} />,
    ],
    section: () => [
      <SceneRect key="g" x={36} y={22} w={132} h={112} r={26} fill={C.ground} />,
      <g key="x">
        {[84, 124].map((x) => (
          <SceneLine key={x} d={`M${x} 32V124`} stroke={C.low} />
        ))}
      </g>,
      <g key="b">
        <SceneEmpty d={rrect(52, 40, 66, 18, 9)} />
        <SceneEmpty d={rrect(80, 68, 76, 18, 9)} />
        <SceneEmpty d={rrect(110, 96, 42, 18, 9)} />
      </g>,
      <SceneFace key="f" x={42} y={124} w={48} gaze={[0.8, -0.6]} />,
    ],
  },
  // logs. No logs in this window. Entries stand on the timeline either side of the window; inside it, none. Next: widen it.
  logs: {
    page: () => [
      <SceneRect key="g" x={66} y={28} w={68} h={104} r={20} fill={C.ground} />,
      <g key="l">
        {[
          [24, 10],
          [32, 18],
          [40, 8],
          [48, 14],
          [56, 6],
          [144, 12],
          [152, 20],
          [160, 9],
          [168, 15],
          [176, 7],
        ].map(([x, h]) => (
          <SceneRect key={x} x={x - 2.5} y={110 - h} w={5} h={h} r={2.5} fill={C.prop} />
        ))}
      </g>,
      <SceneLine key="t" d="M18 114H182" />,
      <SceneFace key="f" x={100} y={76} w={46} gaze={[0, 0.8]} />,
    ],
    section: () => [
      <SceneRect key="g" x={62} y={24} w={76} h={112} r={24} fill={C.ground} />,
      <g key="l">
        {[
          [26, 12],
          [38, 22],
          [50, 10],
          [150, 16],
          [162, 24],
          [174, 10],
        ].map(([x, h]) => (
          <SceneRect key={x} x={x - 3.5} y={110 - h} w={7} h={h} r={3.5} fill={C.prop} />
        ))}
      </g>,
      <SceneLine key="t" d="M16 114H184" />,
      <SceneFace key="f" x={100} y={74} w={52} gaze={[0, 0.8]} />,
    ],
  },
  // learnings. No learnings yet. A sprout comes up beside the face. Next: let the agent run; learnings collect from use.
  learnings: {
    page: () => [
      <SceneShape key="g" name="cookie-6" x={104} y={80} size={118} fill={C.ground} />,
      <path key="m" d="M80 128C80 104 140 104 140 128Z" style={{ fill: C.prop }} />,
      <SceneLine key="s" d="M110 110C110 96 108 86 110 72" />,
      <SceneShape key="l1" name="oval" x={98} y={86} size={22} fill={C.mark} rot={-4} />,
      <SceneShape key="l2" name="oval" x={121} y={70} size={20} fill={C.prop} rot={70} />,
      <SceneFace key="f" x={58} y={114} w={44} gaze={[0.8, -0.5]} />,
    ],
    section: () => [
      <SceneShape key="g" name="cookie-6" x={104} y={80} size={134} fill={C.ground} />,
      <path key="m" d="M82 132C82 104 150 104 150 132Z" style={{ fill: C.prop }} />,
      <SceneLine key="s" d="M116 112C116 98 114 86 116 70" />,
      <SceneShape key="l1" name="oval" x={102} y={86} size={26} fill={C.mark} rot={-4} />,
      <SceneFace key="f" x={58} y={116} w={50} gaze={[0.8, -0.5]} />,
    ],
  },
  // clear. Nothing needs attention: the good news. The face smiles in front of a sunny ground. Next: nothing to do.
  clear: {
    good: true,
    page: () => [<SceneShape key="g" name="sunny" x={100} y={80} size={124} fill={C.ground} />, <SceneFace key="f" x={100} y={82} w={58} eyes="smile" />],
    section: () => [<SceneShape key="g" name="sunny" x={100} y={80} size={140} fill={C.ground} />, <SceneFace key="f" x={100} y={82} w={64} eyes="smile" />],
  },
  // extensions. None installed. A jigsaw piece, the literal add-on, waits beside the empty slot of its shape on the board;
  // the face looks at it. Next: browse and add an extension.
  extensions: {
    page: () => [
      <SceneShape key="g" name="square" x={84} y={86} size={104} fill={C.ground} />,
      <SceneEmpty key="h" d={jigsaw(80, 90, 40)} />,
      <path key="p" data-scene-prop="jigsaw" d={jigsaw(150, 46, 34)} style={{ fill: C.prop }} transform="rotate(18 150 46)" />,
      <SceneFace key="f" x={158} y={120} w={42} gaze={[-0.8, -0.5]} />,
    ],
    section: () => [
      <SceneShape key="g" name="square" x={80} y={86} size={116} fill={C.ground} />,
      <SceneEmpty key="h" d={jigsaw(76, 90, 46)} />,
      <path key="p" data-scene-prop="jigsaw" d={jigsaw(156, 42, 40)} style={{ fill: C.prop }} transform="rotate(18 156 42)" />,
      <SceneFace key="f" x={162} y={122} w={46} gaze={[-0.8, -0.5]} />,
    ],
  },
  // unavailable. This agent can't use this section: the section serves other kinds of agent. A board of sockets in other
  // outlines (a circle, a pentagon, a clover; the circle's piece seated in its socket, so the board plainly takes pieces),
  // and beside it the face's stadium, which fits none of them. No status mark, no warning. Next: pick an agent the
  // section serves.
  unavailable: {
    page: () => [
      <SceneRect key="g" x={88} y={24} w={92} h={112} r={22} fill={C.ground} />,
      <g key="s">
        <SceneEmpty d={shapeAt('circle', 116, 54, 30)} />
        <SceneEmpty d={shapeAt('pentagon', 154, 76, 30)} />
        <SceneEmpty d={shapeAt('clover-4', 118, 106, 32)} rot={[45, 118, 106]} />
      </g>,
      <SceneShape key="p" name="circle" x={116} y={54} size={20} fill={C.prop} />,
      <SceneFace key="f" x={46} y={80} w={50} gaze={[0.8, 0]} />,
    ],
    section: () => [
      <SceneRect key="g" x={94} y={18} w={92} h={124} r={24} fill={C.ground} />,
      <g key="s">
        <SceneEmpty d={shapeAt('circle', 124, 52, 36)} />
        <SceneEmpty d={shapeAt('pentagon', 156, 108, 38)} />
      </g>,
      <SceneShape key="p" name="circle" x={124} y={52} size={24} fill={C.prop} />,
      <SceneFace key="f" x={46} y={80} w={56} gaze={[0.8, 0]} />,
    ],
  },
  // connect. This page reads from a service that is not connected yet. A cable runs from the face to a plug that stops
  // short of the service's socket (a dashed empty place), with open space between them. Calm open eyes, no error mark
  // and no status color: nothing failed. Next: connect.
  connect: {
    page: () => [
      <SceneShape key="g" name="cookie-12" x={100} y={82} size={118} fill={C.ground} />,
      <SceneShape key="s" name="cookie-6" x={158} y={72} size={46} fill={C.prop} />,
      <SceneEmpty key="o" d={rrect(141, 64, 13, 16, 4)} />,
      <g key="c">
        <SceneLine d="M70 104C90 104 86 72 102 72" />
        <SceneRect x={102} y={64} w={14} h={16} r={4} fill={C.ink} />
        <SceneRect x={116} y={66.5} w={8} h={3} r={1.5} fill={C.ink} />
        <SceneRect x={116} y={74.5} w={8} h={3} r={1.5} fill={C.ink} />
      </g>,
      <SceneFace key="f" x={46} y={106} w={46} gaze={[0.8, -0.5]} />,
    ],
    section: () => [
      <SceneShape key="g" name="cookie-12" x={100} y={80} size={136} fill={C.ground} />,
      <SceneShape key="s" name="cookie-6" x={162} y={68} size={54} fill={C.prop} />,
      <SceneEmpty key="o" d={rrect(143, 58, 16, 20, 5)} />,
      <g key="c">
        <SceneLine d="M74 106C94 106 88 68 104 68" />
        <SceneRect x={104} y={58} w={17} h={20} r={5} fill={C.ink} />
        <SceneRect x={121} y={61} w={9} h={4} r={2} fill={C.ink} />
        <SceneRect x={121} y={71} w={9} h={4} r={2} fill={C.ink} />
      </g>,
      <SceneFace key="f" x={46} y={108} w={54} gaze={[0.8, -0.5]} />,
    ],
  },
  // unreachable. Can't reach the service. The line to it is broken; the face squeezes its eyes. Next: try again.
  unreachable: {
    page: () => [
      <SceneShape key="g" name="cookie-12" x={100} y={82} size={118} fill={C.ground} />,
      <SceneShape key="s" name="cookie-6" x={152} y={70} size={42} fill={C.prop} />,
      <g key="l">
        <SceneLine d="M72 96L90 90" />
        <SceneLine d="M110 84L130 77" />
      </g>,
      <circle key="e" cx={100} cy={87} r={3.5} style={{ fill: C.error }} />,
      <SceneFace key="f" x={50} y={104} w={46} eyes="error" />,
    ],
    section: () => [
      <SceneShape key="g" name="cookie-12" x={100} y={80} size={136} fill={C.ground} />,
      <SceneShape key="s" name="cookie-6" x={156} y={66} size={50} fill={C.prop} />,
      <g key="l">
        <SceneLine d="M76 98L92 92" />
        <SceneLine d="M112 85L130 79" />
      </g>,
      <circle key="e" cx={102} cy={88.5} r={4.5} style={{ fill: C.error }} />,
      <SceneFace key="f" x={48} y={106} w={54} eyes="error" />,
    ],
  },
  // canvas. Nothing selected, or nothing to draw. An empty dashed frame waits on a dotted canvas; the face looks at it (the
  // section drawing drops the dots, which read as noise at 120 by 96). No
  // pointer: a cursor made the picture look pressable. Next: select an item.
  canvas: {
    page: () => [
      <SceneRect key="g" x={34} y={26} w={132} h={98} r={18} fill={C.ground} />,
      <g key="d" data-scene-prop="dot-grid">
        {dotGrid(34, 26, 132, 98, 18, 1.6, C.prop)}
      </g>,
      <rect key="s" data-scene-prop="empty-frame" data-scene-empty="" x={66} y={46} width={68} height={50} rx={8} vectorEffect="non-scaling-stroke" style={{ fill: 'none', stroke: C.ink, strokeWidth: 1.5, strokeDasharray: '4 4' }} />,
      <SceneFace key="f" x={58} y={126} w={44} gaze={[0.6, -0.6]} />,
    ],
    section: () => [
      <SceneRect key="g" x={30} y={22} w={140} h={104} r={22} fill={C.ground} />,
      <rect key="s" data-scene-prop="empty-frame" data-scene-empty="" x={62} y={44} width={76} height={56} rx={10} vectorEffect="non-scaling-stroke" style={{ fill: 'none', stroke: C.ink, strokeWidth: 1.5, strokeDasharray: '4 4' }} />,
      <SceneFace key="f" x={56} y={126} w={50} gaze={[0.6, -0.6]} />,
    ],
  },
  // events. No events yet in this session (new in for the Playground canvas's Events tab). A list stands
  // empty: row places on one start edge, each with its mark's place, a list rather than `traces`' staggered waterfall.
  // The face waits beside it with a speech bubble, the message that starts the run. Next: send a message.
  events: {
    page: () => [
      <SceneRect key="g" x={36} y={24} w={116} h={104} r={22} fill={C.ground} />,
      <g key="r" data-scene-prop="event-rows">
        {[
          [42, 64],
          [66, 52],
          [90, 40],
        ].map(([y, w]) => (
          <g key={y}>
            <SceneEmpty d={rrect(52, y + 1, 12, 12, 6)} />
            <SceneEmpty d={rrect(72, y, w, 14, 7)} />
          </g>
        ))}
      </g>,
      <path key="b" data-scene-prop="speech" d={`${rrect(150, 76, 32, 22, 9)}M158 97L154 108L168 97Z`} style={{ fill: C.prop }} />,
      <SceneFace key="f" x={150} y={128} w={44} gaze={[-0.6, -0.6]} />,
    ],
    section: () => [
      <SceneRect key="g" x={30} y={22} w={124} h={110} r={26} fill={C.ground} />,
      <g key="r" data-scene-prop="event-rows">
        {[
          [44, 70],
          [76, 54],
        ].map(([y, w]) => (
          <g key={y}>
            <SceneEmpty d={rrect(46, y + 1, 16, 16, 8)} />
            <SceneEmpty d={rrect(72, y, w, 18, 9)} />
          </g>
        ))}
      </g>,
      <SceneFace key="f" x={152} y={126} w={50} gaze={[-0.6, -0.6]} />,
    ],
  },
  // manifest. No manifest file (`agent-manifest.md`) yet. An unwritten spec sheet with a
  // folded corner holds the agent's portrait slot and capability shapes; the face looks up at it from an offset across
  // the ground's lower-left edge. Next: copy the command for your coding agent.
  manifest: {
    page: () => [
      <SceneShape key="g" name="cookie-9" x={108} y={80} size={130} fill={C.ground} />,
      <g key="s" data-scene-prop="manifest-sheet">
        <SceneEmpty d={dogEarSheet(82, 34, 64, 84, 10, 18)} />
        <SceneSlot x={114} y={64} w={26} />
        <SceneShape name="clover-4" x={104} y={95} size={14} fill={C.prop} />
        <SceneShape name="pentagon" x={124} y={95} size={13} fill={C.mark} />
      </g>,
      <path key="e" data-scene-prop="manifest-fold" d={dogEarFlap(82, 34, 64, 18, 5.5)} style={{ fill: C.prop }} />,
      <SceneFace key="f" x={46} y={114} w={48} gaze={[0.8, -0.5]} />,
    ],
    section: () => [
      <SceneShape key="g" name="cookie-9" x={108} y={80} size={142} fill={C.ground} />,
      <g key="s" data-scene-prop="manifest-sheet">
        <SceneEmpty d={dogEarSheet(82, 30, 68, 88, 12, 20)} />
        <SceneSlot x={116} y={65} w={32} />
        <SceneShape name="clover-4" x={116} y={95} size={17} fill={C.prop} />
      </g>,
      <path key="e" data-scene-prop="manifest-fold" d={dogEarFlap(82, 30, 68, 20, 6)} style={{ fill: C.prop }} />,
      <SceneFace key="f" x={44} y={116} w={54} gaze={[0.8, -0.5]} />,
    ],
  },
  // monitoring. No metrics yet. A time-series chart's baseline rests flat at zero with its
  // live sample dot under an unrecorded dashed curve while the face watches. Next: deploy the agent to collect metrics.
  monitoring: {
    page: () => [
      <SceneRect key="g" x={34} y={24} w={136} h={96} r={22} fill={C.ground} />,
      <g key="x" data-scene-prop="chart-grid">
        <SceneLine d="M78 36V108" stroke={C.low} />
        <SceneLine d="M122 36V108" stroke={C.low} />
      </g>,
      <SceneEmpty key="c" d="M50 78C68 78 74 46 92 46C110 46 114 68 130 68C140 68 144 52 154 52" />,
      <g key="z" data-scene-prop="chart-zero">
        <SceneRect x={50} y={89} w={88} h={6} r={3} fill={C.prop} />
        <circle cx={150} cy={92} r={5} style={{ fill: C.mark }} />
      </g>,
      <SceneFace key="f" x={52} y={122} w={46} gaze={[0.8, -0.6]} />,
    ],
    section: () => [
      <SceneRect key="g" x={30} y={20} w={144} h={104} r={26} fill={C.ground} />,
      <g key="x" data-scene-prop="chart-grid">
        <SceneLine d="M102 34V110" stroke={C.low} />
      </g>,
      <SceneEmpty key="c" d="M48 78C70 78 76 44 98 44C120 44 126 64 154 50" />,
      <g key="z" data-scene-prop="chart-zero">
        <SceneRect x={48} y={90} w={90} h={8} r={4} fill={C.prop} />
        <circle cx={152} cy={94} r={6} style={{ fill: C.mark }} />
      </g>,
      <SceneFace key="f" x={48} y={124} w={52} gaze={[0.8, -0.6]} />,
    ],
  },
  // graph. No agent graph yet. A root agent node branches along curved edges to empty tool
  // places on a stage while the face looks up at it. Next: serve the agent locally with adk web.
  graph: {
    page: () => [
      <SceneRect key="g" x={36} y={24} w={132} h={98} r={22} fill={C.ground} />,
      <g key="e" data-scene-prop="graph-edges">
        <SceneLine d="M94 54C106 54 106 44 118 44" />
        <SceneLine d="M94 54C106 54 106 72 118 72" />
        <SceneLine d="M72 66C72 96 92 100 110 100" />
      </g>,
      <g key="r" data-scene-prop="graph-root">
        <SceneRect x={50} y={42} w={44} h={24} r={8} fill={C.prop} />
        <circle cx={62} cy={54} r={4} style={{ fill: C.ground }} />
      </g>,
      <g key="n" data-scene-prop="graph-nodes">
        <SceneEmpty d={rrect(118, 34, 36, 20, 7)} />
        <SceneEmpty d={rrect(118, 62, 36, 20, 7)} />
        <SceneEmpty d={rrect(110, 90, 44, 20, 7)} />
      </g>,
      <SceneFace key="f" x={52} y={122} w={46} gaze={[0.8, -0.6]} />,
    ],
    section: () => [
      <SceneRect key="g" x={32} y={20} w={140} h={104} r={26} fill={C.ground} />,
      <g key="e" data-scene-prop="graph-edges">
        <SceneLine d="M96 58C108 58 108 44 120 44" />
        <SceneLine d="M96 58C108 58 108 82 120 82" />
      </g>,
      <g key="r" data-scene-prop="graph-root">
        <SceneRect x={46} y={44} w={50} h={28} r={10} fill={C.prop} />
        <circle cx={60} cy={58} r={5} style={{ fill: C.ground }} />
      </g>,
      <g key="n" data-scene-prop="graph-nodes">
        <SceneEmpty d={rrect(120, 32, 38, 24, 8)} />
        <SceneEmpty d={rrect(120, 70, 38, 24, 8)} />
      </g>,
      <SceneFace key="f" x={50} y={124} w={52} gaze={[0.8, -0.6]} />,
    ],
  },
  // event. No event selected (Playground's Event tab). Geometric curly braces hold an empty
  // payload place open beside the face. Next: pick a message or tool call.
  event: {
    page: () => [
      <SceneShape key="g" name="square" x={108} y={76} size={116} fill={C.ground} />,
      <g key="b" data-scene-prop="event-braces">
        <path d={curlyBrace(78, 42, 106, -1, 8)} style={{ fill: 'none', stroke: C.prop, strokeWidth: 6.5, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
        <path d={curlyBrace(142, 42, 106, 1, 8)} style={{ fill: 'none', stroke: C.prop, strokeWidth: 6.5, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
      </g>,
      <g key="p" data-scene-prop="event-payload">
        <circle cx={95} cy={63} r={4.5} style={{ fill: C.mark }} />
        <SceneEmpty d={rrect(105, 57, 23, 12, 6)} />
        <SceneEmpty d={rrect(92, 79, 36, 12, 6)} />
      </g>,
      <SceneFace key="f" x={52} y={118} w={46} gaze={[0.8, -0.5]} />,
    ],
    section: () => [
      <SceneShape key="g" name="square" x={108} y={76} size={130} fill={C.ground} />,
      <g key="b" data-scene-prop="event-braces">
        <path d={curlyBrace(72, 38, 110, -1, 9)} style={{ fill: 'none', stroke: C.prop, strokeWidth: 8, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
        <path d={curlyBrace(148, 38, 110, 1, 9)} style={{ fill: 'none', stroke: C.prop, strokeWidth: 8, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
      </g>,
      <g key="p" data-scene-prop="event-payload">
        <circle cx={91} cy={74} r={5.5} style={{ fill: C.mark }} />
        <SceneEmpty d={rrect(103, 66, 28, 16, 8)} />
      </g>,
      <SceneFace key="f" x={48} y={120} w={52} gaze={[0.8, -0.5]} />,
    ],
  },
  // registry. Local agent not in Agent Registry yet. Seated entries stand on the registry
  // board above an open agent stadium slot while the face waits beside its place. Next: deploy once to register.
  registry: {
    page: () => [
      <SceneRect key="g" x={84} y={22} w={94} h={114} r={22} fill={C.ground} />,
      <g key="r" data-scene-prop="registry-rows">
        <SceneRect x={100} y={40} w={28} h={17} r={8.5} fill={C.prop} />
        <SceneRect x={136} y={45} w={26} h={7} r={3.5} fill={C.prop} />
        <SceneRect x={100} y={68} w={28} h={17} r={8.5} fill={C.prop} />
        <SceneRect x={136} y={73} w={20} h={7} r={3.5} fill={C.prop} />
      </g>,
      <g key="s" data-scene-prop="registry-slot">
        <SceneSlot x={114} y={106} w={28} />
        <SceneEmpty d={rrect(136, 100, 24, 12, 6)} />
      </g>,
      <SceneFace key="f" x={46} y={106} w={48} gaze={[0.9, 0]} />,
    ],
    section: () => [
      <SceneRect key="g" x={92} y={18} w={88} h={122} r={26} fill={C.ground} />,
      <g key="r" data-scene-prop="registry-rows">
        <SceneRect x={114} y={40} w={44} h={26.7} r={13.35} fill={C.prop} />
      </g>,
      <g key="s" data-scene-prop="registry-slot">
        <SceneSlot x={136} y={98} w={44} />
      </g>,
      <SceneFace key="f" x={46} y={98} w={54} gaze={[0.9, 0]} />,
    ],
  },
  // improve. Nothing deployed to optimize yet. Ascending hill-climbing steps lead toward an
  // unreached gem while the face looks up from the foot. Next: deploy the agent first.
  improve: {
    page: () => [
      <SceneShape key="g" name="circle" x={110} y={80} size={122} fill={C.ground} />,
      <path
        key="s"
        data-scene-prop="improve-steps"
        d="M78 122V104Q78 99 83 99H100V86Q100 81 105 81H122V68Q122 63 127 63H144Q149 63 149 68V122Z"
        style={{ fill: C.prop }}
      />,
      <SceneEmpty key="t" d={shapeAt('gem', 135.5, 45, 22)} />,
      <SceneFace key="f" x={52} y={116} w={46} gaze={[0.8, -0.6]} />,
    ],
    section: () => [
      <SceneShape key="g" name="circle" x={110} y={80} size={136} fill={C.ground} />,
      <path
        key="s"
        data-scene-prop="improve-steps"
        d="M76 126V102Q76 96 82 96H106V78Q106 72 112 72H136Q142 72 142 78V126Z"
        style={{ fill: C.prop }}
      />,
      <SceneEmpty key="t" d={shapeAt('gem', 125, 49, 26)} />,
      <SceneFace key="f" x={50} y={118} w={52} gaze={[0.8, -0.6]} />,
    ],
  },
};
