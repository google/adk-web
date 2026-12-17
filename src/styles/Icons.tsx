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

import React from 'react';
import { renderCustomIcon } from './customIcons.tsx';
import { hasMaterialSymbol } from './materialSymbolsSubset.ts';

/**
 * Legacy icon names mapped to their Apache-2.0 Material Symbols Rounded equivalents so dynamic hub
 * manifests and older callers continue to render a glyph rather than raw ligature text.
 */
export const ICON_ALIASES: Readonly<Record<string, string>> = {
  plus: 'add_2',
  side_nav: 'side_navigation',
  side_nav_collapse: 'left_panel_close',
  side_nav_expand: 'left_panel_open',
  screen_share_landscape: 'present_to_all',
  drive_pdf: 'picture_as_pdf',
  compliance: 'policy',
};

/** Resolves any legacy alias to its Material Symbols Rounded ligature name. */
export const resolveIconName = (name: string): string => ICON_ALIASES[name] ?? name;

const warnedMissing = new Set<string>();
/** Dev only: a name the index.html subset lacks draws as a word, so say so once. */
const warnIfMissingFromSubset = (name: string) => {
  if (!import.meta.env?.DEV || import.meta.env?.MODE === 'test') return;
  if (hasMaterialSymbol(name) || warnedMissing.has(name)) return;
  warnedMissing.add(name);
  console.warn(`Icon "${name}" is not in the Material Symbols Rounded subset: add it to src/styles/materialSymbolsSubset.ts and run npm run generate:material-symbols.`);
};

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

export interface IconProps extends React.HTMLAttributes<HTMLSpanElement> {
  children: string; // The name of the icon, e.g., "settings"
  rounded?: boolean;
  size?: 'small' | 'medium' | 'large' | number;
  /**
   * Retained for caller compatibility. All icons now render from the self-hosted
   * Apache-2.0 Material Symbols Rounded variable font.
   */
  font?: 'auto' | 'primary' | 'google';
  /**
   * Draw the glyph's selected form: its filled form (`'FILL' 1`) when the font has one, else the same stroke made
   * heavier by `FILLED_STROKE_WEIGHT_BOOST` (see `iconFillForm`). The span then carries `data-icon-filled="fill"` or
   * `"stroke"`. A selected state, never a hover: nothing animates between the two forms.
   */
  filled?: boolean;
}

/**
 * Material Symbols Rounded glyphs drawn only with strokes, so `'FILL' 1` changes nothing on them.
 * Checked on the committed subset font at 20px: `home`, `account_tree`,
 * `forum`, `fact_check`, `dataset`, `rocket_launch`, `view_timeline`, `chat_bubble`, `lightbulb`,
 * `widgets`, `settings`, `notifications`, `build` and `check_circle` fill; the glyphs below are
 * lines and stay as they are, so they take the heavier stroke when filled.
 */
export const GOOGLE_STROKE_ONLY_GLYPHS: ReadonlySet<string> = new Set([
  'arrow_back',
  'attach_money',
  'autorenew',
  'chevron_right',
  'close',
  'monitoring',
  'terminal',
  'trending_up',
]);

/**
 * How much heavier (in `wght` units) a filled glyph with no filled form draws, over the weight it has at rest.
 * Measured at 20px, the same in both themes:
 * +200 grows stroke-only glyphs cleanly so each reads as selected beside filled glyphs without clumsy strokes.
 */
export const FILLED_STROKE_WEIGHT_BOOST = 200;

/**
 * Glyphs whose filled form loses their meaning, so `filled` draws the heavier stroke even where the font has a fill.
 * A lens is see-through: filled, the magnifier reads as a solid disc on a stick, so `search`
 * opts out of solid fill. Add a name only on the same ground.
 */
export const FILL_OPT_OUT_GLYPHS: ReadonlySet<string> = new Set(['search']);

/**
 * The selected form a glyph takes under `filled`: `'fill'` when Material Symbols Rounded draws a
 * filled form and the glyph is not in `FILL_OPT_OUT_GLYPHS` or `GOOGLE_STROKE_ONLY_GLYPHS`, else
 * `'stroke'`, a heavier stroke.
 */
export const iconFillForm = (name: string, _font: IconProps['font'] = 'auto'): 'fill' | 'stroke' => {
  const resolved = resolveIconName(name);
  if (FILL_OPT_OUT_GLYPHS.has(resolved) || GOOGLE_STROKE_ONLY_GLYPHS.has(resolved)) return 'stroke';
  return 'fill';
};

/**
 * Optical balance for Material Symbols Rounded glyphs whose ink reads bigger or smaller than the
 * glyph they sit beside. The glyph is scaled with the CSS `scale` property, so the layout box
 * doesn't change. `weight`, when set, adjusts the ramp weight so a scaled glyph keeps a uniform
 * stroke (stroke grows ~0.004px per wght unit).
 */
export const GOOGLE_OPTICAL_BALANCE: Readonly<Record<string, { scale: number; weight?: number }>> = {
  arrow_selector_tool: { scale: 1.1, weight: -26 },
  close_fullscreen: { scale: 0.75, weight: 90 },
  open_in_full: { scale: 0.8, weight: 65 },
  hub: { scale: 0.75, weight: 90 },
  laptop: { scale: 0.92, weight: 25 },
  monitoring: { scale: 1.2, weight: -45 },
  widgets: { scale: 1.06, weight: -20 },
};

/**
 * Optical balance for glyphs that read larger/heavier or smaller/lighter than the ~67% square
 * keyline (`dataset`, `view_timeline`, `edit`, `add_2`) across nav rails, flywheels, headers,
 * panels, and action runs. `scale` brings each glyph to one unified optical size inside its 1em
 * bounding box; `weight` adjusts `wght` so scaled strokes stay uniform (`scale * (1 + w*0.004/1.15) ≈ 1`).
 * The panel toggle glyphs (`side_navigation`, `left_panel_open`, `left_panel_close`) share one entry
 * so the hover swap to the directional glyph does not change size.
 *
 * Note: any glyph with an authored story (`iconEffects/stories/`) or selected art (`iconSelectedArt.ts`)
 * keeps its coordinates scaled by the same factor about `(50, 50)` (`iconSelectedArt.test.ts` guards this).
 */
export const UI_OPTICAL_BALANCE: Readonly<Record<string, { scale: number; weight: number }>> = {
  // Panel toggles & cardinal arrows
  side_navigation: { scale: 1.08, weight: -17 },
  left_panel_open: { scale: 1.08, weight: -17 },
  left_panel_close: { scale: 1.08, weight: -17 },
  arrow_back: { scale: 1.08, weight: -18 },
  arrow_forward: { scale: 1.08, weight: -18 },
  arrow_upward: { scale: 1.08, weight: -18 },
  arrow_downward: { scale: 1.08, weight: -18 },

  // Compact action & media glyphs scaled up to match neighbors
  check: { scale: 1.14, weight: -35 },
  close: { scale: 1.18, weight: -44 },
  send: { scale: 1.12, weight: -30 },
  add: { scale: 1.24, weight: -56 },
  play_arrow: { scale: 1.18, weight: -44 },
  stop: { scale: 1.18, weight: -44 },
  expand_content: { scale: 1.15, weight: -38 },
  person: { scale: 1.12, weight: -30 },
  filter_alt: { scale: 1.1, weight: -26 },
  undo: { scale: 1.1, weight: -26 },
  refresh: { scale: 1.08, weight: -21 },
  download: { scale: 1.08, weight: -21 },
  upload: { scale: 1.08, weight: -21 },
  home: { scale: 1.06, weight: -16 },

  // Oversized / visually heavy glyphs scaled down inside their 1em box
  fact_check: { scale: 0.87, weight: 42 },
  crisis_alert: { scale: 0.86, weight: 46 },
  groups: { scale: 0.86, weight: 46 },
  verified: { scale: 0.88, weight: 38 },
  difference: { scale: 0.88, weight: 38 },
  thumb_up: { scale: 0.88, weight: 38 },
  thumb_down: { scale: 0.88, weight: 38 },
  cloud_off: { scale: 0.88, weight: 38 },
  public: { scale: 0.88, weight: 38 },
  travel_explore: { scale: 0.88, weight: 38 },
  inventory_2: { scale: 0.88, weight: 38 },
  forum: { scale: 0.9, weight: 32 },
  chat_bubble: { scale: 0.9, weight: 32 },
  chat: { scale: 0.9, weight: 32 },
  rate_review: { scale: 0.9, weight: 32 },
  extension: { scale: 0.9, weight: 32 },
  auto_awesome: { scale: 0.9, weight: 32 },
  auto_fix: { scale: 0.9, weight: 32 },
  lock_person: { scale: 0.9, weight: 32 },
  savings: { scale: 0.9, weight: 32 },
  cloud: { scale: 0.9, weight: 32 },
  cloud_done: { scale: 0.9, weight: 32 },
  timeline: { scale: 0.9, weight: 32 },
  link_off: { scale: 0.9, weight: 32 },
  videocam_off: { scale: 0.9, weight: 32 },
  mic_off: { scale: 0.9, weight: 32 },
  timer_off: { scale: 0.9, weight: 32 },
  edit_document: { scale: 0.9, weight: 32 },
  front_hand: { scale: 0.9, weight: 32 },
  account_tree: { scale: 0.92, weight: 25 },
  lan: { scale: 0.92, weight: 25 },
  terminal: { scale: 0.92, weight: 25 },
  visibility: { scale: 0.92, weight: 25 },

  // Circle & wide-card families: ~7% optical overshoot over ~67% squares instead of 80%
  error: { scale: 0.93, weight: 22 },
  warning: { scale: 0.93, weight: 22 },
  info: { scale: 0.93, weight: 22 },
  check_circle: { scale: 0.93, weight: 22 },
  radio_button_unchecked: { scale: 0.93, weight: 22 },
  pending: { scale: 0.93, weight: 22 },
  cancel: { scale: 0.93, weight: 22 },
  help: { scale: 0.93, weight: 22 },
  block: { scale: 0.93, weight: 22 },
  progress_activity: { scale: 0.93, weight: 22 },
  pause_circle: { scale: 0.93, weight: 22 },
  stop_circle: { scale: 0.93, weight: 22 },
  schedule: { scale: 0.93, weight: 22 },
  data_usage: { scale: 0.93, weight: 22 },
  mail: { scale: 0.93, weight: 22 },
  folder: { scale: 0.93, weight: 22 },
  present_to_all: { scale: 0.93, weight: 22 },
  speed: { scale: 0.93, weight: 22 },
};

/**
 * Unified weight offset (0 now that every icon renders from one Material Symbols Rounded font and
 * shares one optical weight ramp). Retained as an export for existing callers and tests.
 */
export const GOOGLE_FALLBACK_WEIGHT_OFFSET = 0;

/** CSS `scale` and `wght` offset that balance a glyph in Material Symbols Rounded. */
const opticalBalance = (name: string): { scale?: number; weight: number } => {
  const primary = UI_OPTICAL_BALANCE[name];
  if (primary) return primary;
  const balance = GOOGLE_OPTICAL_BALANCE[name];
  return { scale: balance?.scale, weight: balance?.weight ?? GOOGLE_FALLBACK_WEIGHT_OFFSET };
};

/**
 * Icon weight ramp: the stroke gets lighter as the icon grows so every size reads with the same
 * visual weight (s 16px -> 330, m 20px -> 320, l 24px -> 300, xl 28px -> 260, xxl 32px -> 240).
 * Sizes between steps interpolate; sizes outside clamp.
 */
const UI_ICON_WEIGHT_RAMP: ReadonlyArray<readonly [number, number]> = [
  [16, 330],
  [20, 320],
  [24, 300],
  [28, 260],
  [32, 240],
];

/**
 * Optical size never drops below 20: 14, 16 and 18px glyphs all render at `opsz 20`. Larger icons
 * track their size via `font-optical-sizing: auto`, so an explicit `opsz` is only emitted below
 * this floor.
 */
const UI_ICON_MIN_OPSZ = 20;

/** Explicit `opsz` axis for a size, or '' when auto optical sizing already matches the ramp. */
const uiIconOpszAxis = (px: number): string =>
  px < UI_ICON_MIN_OPSZ ? `, 'opsz' ${UI_ICON_MIN_OPSZ}` : '';

export const uiIconWeight = (px: number): number => {
  const ramp = UI_ICON_WEIGHT_RAMP;
  if (px <= ramp[0][0]) return ramp[0][1];
  for (let i = 1; i < ramp.length; i++) {
    const [x1, w1] = ramp[i];
    if (px <= x1) {
      const [x0, w0] = ramp[i - 1];
      return Math.round(w0 + ((px - x0) / (x1 - x0)) * (w1 - w0));
    }
  }
  return ramp[ramp.length - 1][1];
};

const TAILWIND_TEXT_PX: Readonly<Record<string, number>> = {
  xs: 12, sm: 14, base: 16, lg: 18, xl: 20, '2xl': 24, '3xl': 30, '4xl': 36,
};

/**
 * Best-effort rendered size of an icon, read from its props: a numeric
 * `size`, a size preset, an inline `fontSize`, or a `text-[Npx]` /
 * `text-xl`-style class. Icons sized by an ancestor (e.g. an IconButton's
 * icon-size class) resolve to 20px, the default ("m") for buttons and inputs.
 */
export const resolveIconPx = (
  size: IconProps['size'],
  className?: string,
  style?: React.CSSProperties,
): number => {
  if (typeof size === 'number') return size;
  if (size === 'small') return 20;
  if (size === 'medium') return 24;
  if (size === 'large') return 32;
  const inline = style?.fontSize;
  if (typeof inline === 'number') return inline;
  if (typeof inline === 'string' && /^\d+(\.\d+)?px$/.test(inline)) return parseFloat(inline);
  if (className) {
    // Last matching class wins, as it would in the cascade for equal specificity.
    const matches = [...className.matchAll(/(?:^|\s)!?text-(?:\[(\d+(?:\.\d+)?)px\]|(xs|sm|base|lg|xl|2xl|3xl|4xl))(?=\s|$)/g)];
    const last = matches[matches.length - 1];
    if (last) return last[1] ? parseFloat(last[1]) : TAILWIND_TEXT_PX[last[2]];
  }
  return 20;
};

/**
 * Merge two `font-variation-settings` strings. Later axes override earlier
 * ones for the same axis tag. Returns a single CSS string suitable for the
 * `font-variation-settings` property.
 *
 * Example: mergeFvs("'wght' 320", "'FILL' 1") -> "'wght' 320, 'FILL' 1"
 *          mergeFvs("'wght' 320", "'wght' 500") -> "'wght' 500"
 */
const mergeFvs = (base: string, override?: string): string => {
  const axes = new Map<string, string>();
  const parse = (s: string) => {
    // Match each `'AXIS' value` pair, allowing quoted axis tags and any value.
    const re = /'([A-Za-z]{1,4})'\s+(-?\d*\.?\d+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s)) !== null) {
      axes.set(m[1], m[2]);
    }
  };
  parse(base);
  if (override) parse(override);
  return Array.from(axes.entries()).map(([axis, value]) => `'${axis}' ${value}`).join(', ');
};

/**
 * The project's universal icon component. Call sites should use `<Icon>` rather than raw
 * `<span class="material-symbols-*">` markup.
 *
 * Every icon renders from the self-hosted Apache-2.0 **Material Symbols Rounded** variable font
 * (`src/styles/materialSymbolsSubset.ts`). Legacy names in `ICON_ALIASES` are resolved before
 * rendering so dynamic hub manifests keep drawing a glyph.
 *
 * Stroke weight follows the optical ramp for the icon's size (`uiIconWeight`), with per-glyph
 * optical balance applied via CSS `scale` and `wght` offsets. Any caller-supplied
 * `style.fontVariationSettings` (e.g. `'FILL' 1`) is merged in on a per-axis basis.
 */
export const Icon: React.FC<IconProps> = ({ children, className, rounded, size, font = 'auto', style, filled, ...props }) => {
  const isNumeric = typeof size === 'number';
  const sizeClass = isNumeric
    ? ''
    : size === 'small'
      ? 'text-[20px]'
      : size === 'large'
        ? 'text-[32px]'
        : size === 'medium'
          ? 'text-[24px]'
          : '';

  const resolved = resolveIconName(children);
  warnIfMissingFromSubset(resolved);

  const px = resolveIconPx(size, className, style as React.CSSProperties | undefined);
  const balance = opticalBalance(resolved);
  // `filled`: the filled form adds `'FILL' 1`; a glyph without one keeps FILL 0 and draws a heavier stroke.
  const fillForm = filled ? iconFillForm(resolved, font) : undefined;
  const wght = uiIconWeight(px) + balance.weight + (fillForm === 'stroke' ? FILLED_STROKE_WEIGHT_BOOST : 0);
  const baseFvs = `'wght' ${wght}${uiIconOpszAxis(px)}${fillForm === 'fill' ? ", 'FILL' 1" : ''}`;
  const callerFvs = (style as React.CSSProperties | undefined)?.fontVariationSettings as string | undefined;
  const mergedFvs = mergeFvs(baseFvs, callerFvs);

  // Strip fontVariationSettings out of the incoming style so the merged value
  // wins; everything else from `style` is preserved and applied last.
  const { fontVariationSettings: _ignored, ...restStyle } = (style ?? {}) as React.CSSProperties;

  const fontClass = rounded === false ? 'material-symbols-outlined' : 'material-symbols-rounded';
  const customSvg = renderCustomIcon(resolved, px, fillForm);

  if (customSvg) {
    return (
      <span
        className={cn(
          fontClass,
          'align-middle leading-none flex items-center justify-center select-none',
          sizeClass,
          className,
        )}
        style={{
          ...(isNumeric ? { fontSize: size } : {}),
          width: '1em',
          height: '1em',
          fontFamily: "'Material Symbols Rounded'",
          fontVariationSettings: mergedFvs,
          ...restStyle,
        }}
        aria-hidden="true"
        data-icon-svg={resolved}
        {...(fillForm ? { 'data-icon-filled': fillForm } : {})}
        {...props}
      >
        <span className="sr-only">{resolved}</span>
        {customSvg}
      </span>
    );
  }

  return (
    <span
      className={cn(
        fontClass,
        'align-middle leading-none flex items-center justify-center select-none',
        sizeClass,
        className,
      )}
      style={{
        ...(isNumeric ? { fontSize: size } : {}),
        fontFamily: "'Material Symbols Rounded'",
        fontVariationSettings: mergedFvs,
        ...(balance.scale ? { scale: String(balance.scale) } : {}),
        ...restStyle,
      }}
      aria-hidden="true"
      {...(fillForm ? { 'data-icon-filled': fillForm } : {})}
      {...props}
    >
      {resolved}
    </span>
  );
};
Icon.displayName = 'Icon';
