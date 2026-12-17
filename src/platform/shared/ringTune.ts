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
 * The lifecycle ring's figure. `LifecycleRing` takes it as
 * its `tune`: the agent Overview draws `RING_TUNE_DEFAULTS` (a 352px ring, 48px band, 10px chevrons, 4px corners,
 * 20px glyphs, so the icons breathe inside the 48px band), and the onboarding
 * pictures draw their own shape on it (`ONB_RING_SHAPE`).
 *
 * Fields: `size` (the ring's box), `band` (thickness), `gap`, `arrow` (chevron depth; 0 = straight ends), `corner`, `pad`
 * (padding around the figure in its cell), `icon` (stage glyph size: 16, 20, 24) and `lift` (the geometry's select
 * offset). One design draws the rest: the stage name in the hub, following the stage under the pointer, the stage in
 * focus outlined, the ring right of the stage items and centred on them, a tonal action.
 */
export interface RingTune {
  /** The ring's box, px. */
  size: number;
  /** The band's thickness, px. */
  band: number;
  /** The gap between two segments, px along the arc. */
  gap: number;
  /** The chevron's depth at the mid radius, px; 0 = straight ends. */
  arrow: number;
  /** Corner radius, px. */
  corner: number;
  /** Padding around the ring figure inside its cell, px. */
  pad: number;
  /** Stage glyph size on the band: 16, 20 or 24. */
  icon: number;
  /** How far a lifted segment moves out, px (the geometry's `selectOffset`). */
  lift: number;
}
export type RingTuneField = keyof RingTune;

/** The ring on the agent Overview: locked default values. */
export const RING_TUNE_DEFAULTS: RingTune = Object.freeze({
  size: 352,
  band: 48,
  gap: 4,
  arrow: 10,
  corner: 4,
  pad: 0,
  icon: 20,
  lift: 0,
});
/**
 * The Nov 10 figure's numbers (a 320px box, chevrons 16px deep, a 5px gap, 3px corners, 16px glyphs, a 5px lift), spelled
 * out so they never follow a change of the defaults: for the geometry's regression tests.
 */
export const RING_TUNE_BASELINE: RingTune = Object.freeze({ ...RING_TUNE_DEFAULTS, size: 320, band: 48, arrow: 16, gap: 5, corner: 3, icon: 16, lift: 5 });

/** What each field is, for clamping a value (`ringGeomOf`, `lifecycleRingBox`). */
export type RingTuneSpec =
  | { field: RingTuneField; kind: 'range'; min: number; max: number; step: number }
  | { field: RingTuneField; kind: 'steps'; values: readonly number[] }
  | { field: RingTuneField; kind: 'choice'; values: readonly string[] }
  | { field: RingTuneField; kind: 'switch' };

const range = (field: RingTuneField, min: number, max: number, step: number): RingTuneSpec => ({ field, kind: 'range', min, max, step });

/** Every field. */
export const RING_TUNE_SPECS: Readonly<Record<RingTuneField, RingTuneSpec>> = Object.freeze({
  size: range('size', 240, 400, 8),
  band: range('band', 16, 72, 2),
  gap: range('gap', 0, 16, 1),
  arrow: range('arrow', 0, 24, 2),
  corner: range('corner', 0, 24, 1),
  pad: range('pad', 0, 48, 4),
  icon: { field: 'icon', kind: 'steps', values: [16, 20, 24] },
  lift: range('lift', 0, 12, 1),
});
