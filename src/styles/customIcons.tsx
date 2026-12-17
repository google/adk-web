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
 * Clean-room, mathematically constructed Apache-2.0 SVG icons for glyphs where a tailored
 * geometric silhouette reads more cleanly alongside ACC's rounded chrome than the default
 * font glyph (`settings`, `search`, `edit`, and `playlist_add`).
 *
 * Every icon is authored in a 0–100 coordinate box matching `<Icon>`'s 1em layout square so
 * `<LiveIcon>` animations (`stories/settings.ts`, `stories/search.ts`) and `<SelectedArt>`
 * (`iconSelectedArt.ts`) register to exact subpixel coordinates with zero scale hacks.
 */
import React from 'react';

/** Optical stroke width in the 0–100 box, tracking `<Icon>`'s size weight ramp. */
const STROKE_RAMP: ReadonlyArray<readonly [number, number]> = [
  [16, 7.2],
  [20, 6.4],
  [24, 5.9],
  [28, 5.4],
  [32, 5.0],
];

/** Multiplier for standalone bold/stroke-selected forms (matches `FILLED_STROKE_WEIGHT_BOOST`). */
const BOLD_STROKE_FACTOR = 1.45;

const customIconStrokeWidth = (px: number, bold = false): number => {
  const ramp = STROKE_RAMP;
  let sw = ramp[ramp.length - 1][1];
  if (px <= ramp[0][0]) {
    sw = ramp[0][1];
  } else {
    for (let i = 1; i < ramp.length; i++) {
      const [x1, w1] = ramp[i];
      if (px <= x1) {
        const [x0, w0] = ramp[i - 1];
        sw = w0 + ((px - x0) / (x1 - x0)) * (w1 - w0);
        break;
      }
    }
  }
  return Math.round(sw * (bold ? BOLD_STROKE_FACTOR : 1) * 100) / 100;
};

/**
 * Single source of truth for the clean-room `settings` 8-lobe precision gear geometry (0–100 box).
 * Exact 8-fold rotational symmetry about (50, 50): any multiple of 45° (1/8 turn) lands on itself.
 * Outer ink spans ~71.6 units (~14.3px at 20px), matching the circular overshoot target beside `edit`
 * (13.0px) and Material Symbols Rounded nav glyphs.
 */
const SETTINGS_ICON_GEOMETRY = {
  cx: 50,
  cy: 50,
  teeth: 8,
  rOut: 32.6,
  rIn: 24.8,
  bore: 10.6,
  fillROut: 35.4,
  fillRIn: 27.4,
  fillBore: 11.6,
  shaping: 1.8,
} as const;

/**
 * Single source of truth for the clean-room `search` magnifying glass geometry (0–100 box).
 * Balanced circular lens with a crisp tucked 45° handle; ink spans 16.8..83.2 (~66.4 units =
 * 13.3px at 20px, centered at 50, 50), matching `edit` (13.0px), `playlist_add` (12.7px),
 * `InlineDeleteGlyph` (13.0px), and `arrow_back` (12.0px) across top bars and headers.
 */
export const SEARCH_ICON_GEOMETRY = {
  cx: 45,
  cy: 45,
  r: 25,
  /** Half of the 20px stroke (6.4 / 2), so inner = 21.8, outer = 28.2. */
  halfStroke20: 3.2,
  handleEnd: 80,
} as const;

/**
 * Single source of truth for the clean-room `edit` square-and-pen geometry (0–100 box).
 * An open rounded square (`20.8..69.8` x `30.2..79.2`, `r=9`) paired with a 45-degree pen
 * (`halfWidth=6.58`, semicircular rounded cap at `(72.85, 27.15)` tapering cleanly to `(38.7, 61.3)`).
 * Ink spans `17.6..82.6` x `17.4..82.4` (~65 x 65 units = 13.0 x 13.0px at 20px, centered at 50.1, 49.9),
 * matching `InlineDeleteGlyph` (13.0px tall), `add_2` (13.25px), and `database` (13.25px) with zero
 * pinched parallel strokes at 16px or 20px.
 */
const EDIT_FRAME_PATH = 'M46.8 30.2H29.8A9 9 0 0 0 20.8 39.2V70.2A9 9 0 0 0 29.8 79.2H60.8A9 9 0 0 0 69.8 70.2V53.2';
const EDIT_PEN_PATH = 'M68.2 22.5A6.58 6.58 0 0 1 77.5 31.8L53 56.3L38.7 61.3L43.7 47Z';

/**
 * Single source of truth for the clean-room `playlist_add` list-and-plus geometry (0–100 box).
 * Three evenly spaced rows (`y = 24.5, 51.5, 78.5`, matching `drag_indicator`'s 3-row vertical
 * rhythm and respecting optical overshoot for flat horizontal tops): one full top bar (`21.5..78.5`)
 * over two aligned left bars (`21.5..41.5`) paired with a square lower-right plus (`52.5..78.5` x
 * `52.5..78.5`, centered at `(65.5, 65.5)`). Ink spans `18.3..81.7` x `21.3..81.7` (~63.4 x 60.4
 * units = 12.7 x 12.1px at 20px, ink centroid `(49.8, 49.0)`), aligning flush with `edit`,
 * `InlineDeleteGlyph`, and `drag_indicator` with even weight and zero top-heavy crowding.
 */
const PLAYLIST_ADD_LINES_PATH = 'M21.5 24.5H78.5M21.5 51.5H41.5M21.5 78.5H41.5';
const PLAYLIST_ADD_PLUS_PATH = 'M65.5 52.5V78.5M52.5 65.5H78.5';

const fmt = (v: number): string => String(Math.round(v * 100) / 100);

/**
 * Generates a closed C²-smooth periodic N-lobe gear contour from the radial profile
 * `r(θ) = rMid + amp * tanh(k * cos(N * θ)) / tanh(k)` converted via cyclic Catmull-Rom
 * cubic Béziers. Guarantees exact N-fold rotational symmetry with monotonic flanks.
 */
function buildPrecisionGearPath(
  cx: number,
  cy: number,
  teeth: number,
  rOut: number,
  rIn: number,
  shaping: number,
  samplesPerTooth = 6,
): string {
  const rMid = 0.5 * (rOut + rIn);
  const amp = 0.5 * (rOut - rIn);
  const norm = Math.tanh(shaping);
  const total = teeth * samplesPerTooth;
  const pts: Array<[number, number]> = [];

  for (let i = 0; i < total; i++) {
    const rad = -Math.PI / 2 + (2 * Math.PI * i) / total;
    const wave = Math.cos(teeth * (rad + Math.PI / 2));
    const shaped = shaping > 0 ? Math.tanh(shaping * wave) / norm : wave;
    const r = rMid + amp * shaped;
    pts.push([cx + r * Math.cos(rad), cy + r * Math.sin(rad)]);
  }

  const cmds: string[] = [`M${fmt(pts[0][0])} ${fmt(pts[0][1])}`];
  for (let i = 0; i < total; i++) {
    const p0 = pts[(i - 1 + total) % total];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % total];
    const p3 = pts[(i + 2) % total];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    cmds.push(`C${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(p2[0])} ${fmt(p2[1])}`);
  }
  cmds.push('Z');
  return cmds.join('');
}

function circleCounterClockwise(cx: number, cy: number, r: number): string {
  return `M${fmt(cx - r)} ${fmt(cy)}A${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(cx + r)} ${fmt(cy)}A${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(cx - r)} ${fmt(cy)}Z`;
}

const SETTINGS_OUTLINE_PATH = buildPrecisionGearPath(
  SETTINGS_ICON_GEOMETRY.cx,
  SETTINGS_ICON_GEOMETRY.cy,
  SETTINGS_ICON_GEOMETRY.teeth,
  SETTINGS_ICON_GEOMETRY.rOut,
  SETTINGS_ICON_GEOMETRY.rIn,
  SETTINGS_ICON_GEOMETRY.shaping,
);

const SETTINGS_FILLED_PATH =
  buildPrecisionGearPath(
    SETTINGS_ICON_GEOMETRY.cx,
    SETTINGS_ICON_GEOMETRY.cy,
    SETTINGS_ICON_GEOMETRY.teeth,
    SETTINGS_ICON_GEOMETRY.fillROut,
    SETTINGS_ICON_GEOMETRY.fillRIn,
    SETTINGS_ICON_GEOMETRY.shaping,
  ) +
  circleCounterClockwise(
    SETTINGS_ICON_GEOMETRY.cx,
    SETTINGS_ICON_GEOMETRY.cy,
    SETTINGS_ICON_GEOMETRY.fillBore,
  );

const SEARCH_HANDLE_START =
  Math.round((SEARCH_ICON_GEOMETRY.cx + SEARCH_ICON_GEOMETRY.r * Math.SQRT1_2) * 100) / 100;

/**
 * Renders the clean-room SVG artwork for a supported icon name, or `null` to fall back to the
 * Material Symbols Rounded variable font.
 */
export function renderCustomIcon(
  name: string,
  px: number,
  fillForm: 'fill' | 'stroke' | undefined,
): React.ReactElement | null {
  if (name === 'settings') {
    if (fillForm === 'fill') {
      return (
        <svg
          viewBox="0 0 100 100"
          width="1em"
          height="1em"
          className="block size-[1em] shrink-0 overflow-visible"
          fill="currentColor"
          aria-hidden="true"
          focusable="false"
        >
          <path d={SETTINGS_FILLED_PATH} fillRule="evenodd" />
        </svg>
      );
    }
    const sw = customIconStrokeWidth(px, fillForm === 'stroke');
    return (
      <svg
        viewBox="0 0 100 100"
        width="1em"
        height="1em"
        className="block size-[1em] shrink-0 overflow-visible"
        fill="none"
        stroke="currentColor"
        strokeWidth={sw}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d={SETTINGS_OUTLINE_PATH} />
        <circle
          cx={SETTINGS_ICON_GEOMETRY.cx}
          cy={SETTINGS_ICON_GEOMETRY.cy}
          r={SETTINGS_ICON_GEOMETRY.bore}
        />
      </svg>
    );
  }

  if (name === 'search') {
    const sw = customIconStrokeWidth(px, fillForm === 'stroke');
    return (
      <svg
        viewBox="0 0 100 100"
        width="1em"
        height="1em"
        className="block size-[1em] shrink-0 overflow-visible"
        fill="none"
        stroke="currentColor"
        strokeWidth={sw}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <circle
          cx={SEARCH_ICON_GEOMETRY.cx}
          cy={SEARCH_ICON_GEOMETRY.cy}
          r={SEARCH_ICON_GEOMETRY.r}
        />
        <line
          x1={SEARCH_HANDLE_START}
          y1={SEARCH_HANDLE_START}
          x2={SEARCH_ICON_GEOMETRY.handleEnd}
          y2={SEARCH_ICON_GEOMETRY.handleEnd}
        />
      </svg>
    );
  }

  if (name === 'edit') {
    const sw = customIconStrokeWidth(px, fillForm === 'stroke' || fillForm === 'fill');
    return (
      <svg
        viewBox="0 0 100 100"
        width="1em"
        height="1em"
        className="block size-[1em] shrink-0 overflow-visible"
        fill="none"
        stroke="currentColor"
        strokeWidth={sw}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d={EDIT_FRAME_PATH} />
        <path d={EDIT_PEN_PATH} />
      </svg>
    );
  }

  if (name === 'playlist_add') {
    const sw = customIconStrokeWidth(px, fillForm === 'stroke' || fillForm === 'fill');
    return (
      <svg
        viewBox="0 0 100 100"
        width="1em"
        height="1em"
        className="block size-[1em] shrink-0 overflow-visible rtl:-scale-x-100"
        fill="none"
        stroke="currentColor"
        strokeWidth={sw}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d={PLAYLIST_ADD_LINES_PATH} />
        <path d={PLAYLIST_ADD_PLUS_PATH} />
      </svg>
    );
  }

  return null;
}
