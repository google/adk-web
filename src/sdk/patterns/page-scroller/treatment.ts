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

// A treatment contract (`testing/treatment.ts`, `TreatmentContract`), matched structurally where `checkTreatment`
// reads it: patterns may not import the testing tier.

/**
 * The page scroller (overlay page scrollbar): hides
 * the classic native scrollbar (`custom-scrollbar-content`, `scrollbar-width: none`) so full-bleed sections (`WaveBand`)
 * reach the edge with zero right-hand gap and folds move nothing sideways, paired with a fading overlay scrollbar track.
 * Class and attribute facts run anywhere; CSS facts in a real browser. `copy` finds a page scroller built by hand (the
 * page mark on an element no SDK owner rendered).
 */
export const pageScrollerTreatment = {
  pattern: 'page-scroller',
  copy: '[data-acc-zoom-scroller]',
  parts: {
    root: [
      { kind: 'class', includes: 'relative', why: 'anchors the floating overlay scrollbar track to the viewport edge' },
      { kind: 'class', includes: 'min-h-0', why: 'shrinks below its content inside the frame column, so the viewport can scroll' },
      { kind: 'class', includes: 'flex-1', why: 'fills the rest of the page frame column' },
      { kind: 'class', includes: 'overflow-hidden', why: 'clips the overlay scrollbar cleanly to the scroller bounds' },
    ],
    viewport: [
      { kind: 'class', includes: 'custom-scrollbar-content', why: 'hides the classic native scrollbar so full-bleed bands reach the edge with zero right-hand gutter gap' },
      { kind: 'class', includes: '[scrollbar-gutter:stable]', why: 'A3: keeps the layout width stable across overflow changes so a fold moves nothing sideways' },
      { kind: 'class', includes: 'overflow-y-auto', why: 'the page scrolls in its frame, not the document' },
      { kind: 'class', includes: 'min-h-0', why: 'shrinks below its content inside the frame column, so it can scroll' },
      { kind: 'attr', name: 'data-acc-zoom-scroller', expect: '', why: 'the mark scroll memory, the top bar and spotlights find the page scroller by' },
      { kind: 'css', property: 'scrollbar-width', expect: 'none', why: 'computed, the native scrollbar takes 0px so full-bleed backgrounds extend edge-to-edge' },
      { kind: 'css', property: 'overflow-y', expect: 'auto', why: 'computed, the page scrolls on y here' },
    ],
    scrollbar: [
      { kind: 'class', includes: 'absolute', why: 'overlays the viewport edge without taking layout width' },
      { kind: 'class', includes: 'end-0', why: 'sits on the inline-end edge of the viewport' },
      { kind: 'attr', name: 'aria-hidden', expect: 'true', why: 'decorative overlay indicator; native scrolling stays on the viewport' },
    ],
  },
} as const;
