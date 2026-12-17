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

// The shape of a treatment contract: the measurable visual facts of a styled pattern. Types only, so a pattern
// (`patterns/<name>/treatment.ts`) can declare its contract with `satisfies TreatmentContract` without importing the
// testing kit, which patterns may not import. The checker is `checkTreatment` in `testing/treatment.ts`.

export type TreatmentExpectation = string | RegExp | ((value: string) => boolean);

/** A computed style. Read in a real browser; in jsdom (no stylesheet) it is skipped unless `jsdom: true`. */
export interface CssFact {
  kind: 'css';
  property: string;
  expect: TreatmentExpectation;
  pseudo?: '::before' | '::after';
  jsdom?: boolean;
  /** The rule this fact enforces, as a rule tag or file. */
  why: string;
}
/** A token class the element must carry. Checkable anywhere, jsdom included. */
export interface ClassFact {
  kind: 'class';
  includes: string;
  why: string;
}
/** An attribute value, like `data-state`. */
export interface AttrFact {
  kind: 'attr';
  name: string;
  expect: TreatmentExpectation;
  why: string;
}
export type TreatmentFact = CssFact | ClassFact | AttrFact;

export interface TreatmentContract {
  /** The pattern name, as its root's `data-sdk-pattern`. */
  pattern: string;
  /** Facts per part. `root` is the pattern root; any other key is the part named `<pattern>-<key>` by `data-sdk-part`. */
  parts: Record<string, readonly TreatmentFact[]>;
  /**
   * Parts an instance may leave out (a card with no secondary action). An absent optional part is no failure; a
   * present one is checked like any other. Every part not listed here is required: an instance without it fails.
   */
  optional?: readonly string[];
  /**
   * The variant this contract describes, matched against the root's `data-sdk-variant` (`SDK_VARIANT_ATTR`). Without
   * it, the contract checks roots that carry no variant, so a variant with its own look needs its own contract.
   */
  variant?: string;
  /**
   * A CSS selector that finds a hand-built instance of this pattern: what makes an element this kind of thing, like
   * `[role="separator"][tabindex]` for a resize edge. An element that matches it outside every root of the pattern,
   * and that carries no `data-sdk-*` attribute (no SDK hook or pattern rendered it), is a copy beside the owner: a
   * container or page check fails it (review wave3-patterns P3-12). Pick a selector that the kit's own markup does not
   * match; without one, no copy is looked for.
   */
  copy?: string;
}
