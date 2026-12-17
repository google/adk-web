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

/** An attribute value in DOM spelling. `undefined` leaves the attribute off; `''` writes a boolean attribute. */
export type AttrValue = string | number | undefined;

/** CSS declarations by property name (`'border-radius'`, `'--sdk-offset'`). `undefined` and `''` are skipped. */
export type CssDeclarations = Record<string, string | number | undefined>;

/**
 * Attributes in DOM spelling (`tabindex`, `aria-expanded`, `data-state`), so core stays framework-free. The React
 * binding translates names (`tabindex` to `tabIndex`) and turns `style` into a style object.
 */
export type Attrs = { [name: string]: AttrValue | CssDeclarations; style?: CssDeclarations };

/** The attribute every behavior part carries: `<primitive>` on the root, `<primitive>-<part>` on the others. */
export const SDK_PART_ATTR = 'data-sdk-part';
/** The attribute every styled pattern root carries, with the pattern name. Its parts carry `data-sdk-part`. */
export const SDK_PATTERN_ATTR = 'data-sdk-pattern';
/**
 * The attribute a pattern root carries when it renders a named variant with its own look (`narrow` for a section header
 * one role down). A treatment contract with `variant` checks only those roots; one without checks roots without it.
 */
export const SDK_VARIANT_ATTR = 'data-sdk-variant';

/** Where a part that comes and goes is: `closing` while its exit animation runs, so nothing treats it as open. */
export type PresencePhase = 'open' | 'closing' | 'closed';

/** `data-state` for a part that opens: `open` or `closed`, or the presence phase, `closing` included. */
export const openAttrs = (open: boolean | PresencePhase): Attrs => ({
  'data-state': typeof open === 'string' ? open : open ? 'open' : 'closed',
});

/**
 * The attributes of a part while it animates out: `data-state="closing"`, `inert` and `aria-hidden`, so presses fall
 * through it, assistive technology skips it, and a checker or a dismissal reads it as closed.
 */
export const presenceAttrs = (phase: PresencePhase): Attrs => ({
  'data-state': phase,
  inert: phase === 'closing' ? '' : undefined,
  'aria-hidden': phase === 'closing' ? 'true' : undefined,
});

/** `data-checked` for a checkable part: `true`, `false` or `mixed`. */
export const checkedAttrs = (checked: boolean | 'mixed'): Attrs => ({
  'data-checked': checked === 'mixed' ? 'mixed' : checked ? 'true' : 'false',
});

/** A boolean data attribute: present (`''`) when `on`, absent otherwise. */
export const flagAttr = (on: boolean | undefined): AttrValue => (on ? '' : undefined);

/** Drops empty declarations, so a part writes only the CSS variables and properties it has values for. */
export function css(declarations: CssDeclarations): CssDeclarations {
  const out: CssDeclarations = {};
  for (const [name, value] of Object.entries(declarations)) {
    if (value === undefined || value === '') continue;
    out[name] = value;
  }
  return out;
}

/**
 * Escapes an item key so it can sit inside an id and a CSS selector: letters, digits, `-` and `_` stay, every other
 * character becomes `_<hex>_`. Distinct keys stay distinct.
 */
export function idPart(value: string | number): string {
  return String(value).replace(/[^A-Za-z0-9-]|_/g, (char) => `_${char.codePointAt(0)?.toString(16) ?? '0'}_`);
}
