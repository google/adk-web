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

// Guards `[inline expand motion]` (`rules/motion-transitions.md` & `rules/needs-attention-stringent.md` rule 8):
// 1. Progressive `Show more` / `Show less` expansion and collapse run on the shared UI SDK `ACC_INLINE_EXPAND` role
//    via `InlineExpandMotion` (`sdk/react/InlineExpandMotion.tsx` over `sdk/core/motion/inlineExpand.ts`).
// 2. Vertical height glides on `cubic-bezier(0.3, 0, 0.2, 1)` within bounded distance-scaled durations (240–420ms),
//    clipping vertically only while active and restoring `overflow` cleanly at rest.
// 3. Entering and departing items animate `opacity` only (zero `translateY` / `y` travel, honoring `[fold motion]`).
// 4. `CardStack` mounts `InlineExpandMotion` with `tailRef`, `relative` on its `<ul>`, and `shrink-0` on slots so cards
//    never squish and the closing card stays locked to the moving edge.
// 5. Every counted paginated `<ScrollX>` table (`AllAgentsTable`, `HomeFactTable`, `AgentPickPage`, `AllAgentsRuns`,
//    `AllAgentsDatasets`, `ExperimentsList`) wires `InlineExpandMotion` with `queryTableBodyRows` and `ScrollX frameRef`.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { SRC } from '../../../test/sourceIndex.ts';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { ACC_HOME_ATTENTION_TITLE } from '../../copy.ts';
import {
  ACC_INLINE_EXPAND,
  INLINE_EXPAND_ACTIVE_ATTR,
  INLINE_EXPAND_GHOST_ATTR,
  INLINE_EXPAND_HEIGHT_ID,
  INLINE_EXPAND_ITEM_ID,
  inlineExpandMs,
} from '../../sdk/core/motion/inlineExpand.ts';
import { CARD_STACK_AT_REST, CardStack, CardStackItem } from '../../sdk/patterns/card-stack/CardStack.tsx';

const read = (rel: string) => fs.readFileSync(path.resolve(SRC, rel), 'utf8');

const PAGINATED_SCROLLX_TABLES = [
  'features/fleet/tables/AllAgentsTable.tsx',
  'features/fleet/home/detail/HomeFactTable.tsx',
  'features/navigation/AgentPickPage.tsx',
  'features/evals/runs/AllAgentsRuns.tsx',
  'features/evals/datasets/AllAgentsDatasets.tsx',
  'features/evals/datasets/DatasetDetail.tsx',
  'features/evals/experiments/ExperimentsList.tsx',
] as const;

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('[inline expand motion] UI SDK smooth vertical expansion and collapse', () => {
  it('keeps ACC_INLINE_EXPAND curve and distance-scaled duration bounds within spec', () => {
    expect(ACC_INLINE_EXPAND.easing).toBe('cubic-bezier(0.3, 0, 0.2, 1)');
    expect(ACC_INLINE_EXPAND.expandMinMs).toBeGreaterThanOrEqual(240);
    expect(ACC_INLINE_EXPAND.expandMaxMs).toBeLessThanOrEqual(450);
    expect(ACC_INLINE_EXPAND.collapseMinMs).toBeGreaterThanOrEqual(200);
    expect(ACC_INLINE_EXPAND.collapseMaxMs).toBeLessThanOrEqual(ACC_INLINE_EXPAND.expandMaxMs);
    expect(ACC_INLINE_EXPAND.reducedFadeMs).toBe(120);
    expect(inlineExpandMs(384, 'expand')).toBeGreaterThan(ACC_INLINE_EXPAND.expandMinMs);
    expect(inlineExpandMs(384, 'collapse')).toBeLessThan(inlineExpandMs(384, 'expand'));
  });

function inlineExpandKeyframeIssues(source: string): string[] {
  const issues: string[] = [];
  const keyframes = [...source.matchAll(/\.animate\(\s*\[([\s\S]*?)\]\s*,/g)].map((m) => m[1]);
  if (keyframes.length === 0) issues.push('no WAAPI keyframes found');
  for (const frames of keyframes) {
    const props = [...frames.matchAll(/(\w+)\s*:/g)].map((m) => m[1]);
    if (!props.every((p) => p === 'height' || p === 'opacity') || /\b(transform|translateY|y)\b/.test(frames)) {
      issues.push(`forbidden property in inlineExpand keyframes: ${frames.trim()}`);
    }
  }
  return issues;
}

  it('animates only container height and item opacity in inlineExpand.ts (zero vertical item travel) and catches a planted travel canary', () => {
    const source = read('sdk/core/motion/inlineExpand.ts');
    expect(inlineExpandKeyframeIssues(source)).toEqual([]);
    // Negative canary: a planted translateY keyframe fails the guard.
    expect(inlineExpandKeyframeIssues("el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }], {})")).toHaveLength(1);
    expect(source).toContain("shell.style.overflowY = 'clip'");
    expect(source).toContain('shell.style.overflowY = prevShell.overflowY');
    expect(source).toContain("overflowAnchor = 'none'");
  });

  it('wires InlineExpandMotion into CardStack with relative list, shrink-0 slots, and tailRef pinning', () => {
    const cardStackSrc = read('sdk/patterns/card-stack/CardStack.tsx');
    expect(cardStackSrc).toContain('<InlineExpandMotion');
    expect(cardStackSrc).toContain('tailRef={moreSlotRef}');
    expect(cardStackSrc).toContain('queryItems={queryCardStackItems}');
    expect(cardStackSrc).toMatch(/relative\s+m-0\s+flex\s+min-w-0\s+list-none\s+flex-col/);
    expect(cardStackSrc).toMatch(/className="flex min-w-0 shrink-0"/);
    expect(cardStackSrc).toContain('preventScroll: true');
  });

  it('wires InlineExpandMotion across every counted paginated ScrollX table', () => {
    for (const rel of PAGINATED_SCROLLX_TABLES) {
      const src = read(rel);
      expect(src, `${rel}: InlineExpandMotion`).toContain('<InlineExpandMotion');
      expect(src, `${rel}: queryTableBodyRows`).toContain('queryTableBodyRows');
      expect(src, `${rel}: ScrollX frameRef`).toMatch(/<ScrollX\b[^>]*\bframeRef=/);
    }
  });

  it('drives WAAPI height glide and opacity transitions on CardStack Show more and Show less and cleans up at rest', () => {
    const origAnimate = Element.prototype.animate;
    const origGetAnimations = Element.prototype.getAnimations;
    const recorded: Array<{ el: Element; id: string; keyframes: Keyframe[]; finish: () => void }> = [];

    Element.prototype.animate = function mockAnimate(
      this: Element,
      keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
      options?: number | KeyframeAnimationOptions,
    ) {
      const opts: KeyframeAnimationOptions = typeof options === 'number' ? { duration: options } : (options ?? {});
      const listeners: Record<string, Array<() => void>> = { finish: [], cancel: [] };
      let playState: 'running' | 'finished' | 'idle' = 'running';
      const rec = {
        el: this,
        id: opts.id ?? '',
        keyframes: Array.isArray(keyframes) ? keyframes : [],
        finish: () => {
          if (playState !== 'running') return;
          playState = 'finished';
          listeners.finish.splice(0).forEach((fn) => fn());
        },
      };
      recorded.push(rec);
      return {
        id: rec.id,
        get playState() {
          return playState;
        },
        effect: { getComputedTiming: () => ({ duration: Number(opts.duration ?? 0), localTime: 0 }) },
        finish: rec.finish,
        cancel: () => {
          if (playState !== 'running') return;
          playState = 'idle';
          listeners.cancel.splice(0).forEach((fn) => fn());
        },
        addEventListener: (type: string, fn: () => void) => {
          if (type === 'finish' || type === 'cancel') listeners[type].push(fn);
        },
      } as unknown as Animation;
    };
    Element.prototype.getAnimations = () => [];

    try {
      render(
        <ThemeProvider>
          <CardStack id="inline-guard-stack" label={ACC_HOME_ATTENTION_TITLE} initialCount={CARD_STACK_AT_REST}>
            {Array.from({ length: 10 }, (_, i) => (
              <CardStackItem
                key={`k-${i}`}
                id={`inline-guard-${i}`}
                title={`Item ${i + 1}`}
                primary={{ id: `inline-guard-${i}-open`, label: 'Fix', onClick: () => {} }}
                secondary={{ id: `inline-guard-${i}-done`, icon: 'check', label: `Done ${i + 1}`, onClick: () => {} }}
                more={{ label: `More ${i + 1}`, items: [] }}
              />
            ))}
          </CardStack>
        </ThemeProvider>,
      );

      const ul = document.getElementById('inline-guard-stack')!;
      ul.getBoundingClientRect = () => {
        const count = ul.querySelectorAll('[data-sdk-part="card-stack-item"]').length;
        return { x: 0, y: 0, left: 0, top: 0, width: 800, height: count * 76 + 44, right: 800, bottom: count * 76 + 44, toJSON: () => ({}) } as DOMRect;
      };
      const patchSlotRects = () => {
        [...ul.children].forEach((child, idx) => {
          child.getBoundingClientRect = () =>
            ({ x: 0, y: idx * 76, left: 0, top: idx * 76, width: 800, height: 72, right: 800, bottom: idx * 76 + 72, toJSON: () => ({}) } as DOMRect);
        });
      };
      patchSlotRects();

      // Expand 3 -> 8.
      fireEvent.click(document.getElementById('inline-guard-stack-more')!);
      const expandHeight = recorded.find((r) => r.id === INLINE_EXPAND_HEIGHT_ID);
      expect(expandHeight).toBeDefined();
      expect(expandHeight!.keyframes).toEqual([{ height: '272px' }, { height: '652px' }]);
      expect(ul.getAttribute(INLINE_EXPAND_ACTIVE_ATTR)).toBe('expand');
      act(() => expandHeight!.finish());
      expect(ul.getAttribute(INLINE_EXPAND_ACTIVE_ATTR)).toBeNull();

      // Collapse 8 -> 3.
      patchSlotRects();
      recorded.length = 0;
      fireEvent.click(document.getElementById('inline-guard-stack-less')!);
      const collapseHeight = recorded.find((r) => r.id === INLINE_EXPAND_HEIGHT_ID);
      expect(collapseHeight).toBeDefined();
      expect(collapseHeight!.keyframes).toEqual([{ height: '652px' }, { height: '272px' }]);
      expect(ul.querySelectorAll(`[${INLINE_EXPAND_GHOST_ATTR}]`)).toHaveLength(5);
      expect(recorded.some((r) => r.id === INLINE_EXPAND_ITEM_ID)).toBe(true);
      act(() => collapseHeight!.finish());
      expect(ul.querySelectorAll(`[${INLINE_EXPAND_GHOST_ATTR}]`)).toHaveLength(0);
      expect(ul.getAttribute(INLINE_EXPAND_ACTIVE_ATTR)).toBeNull();
    } finally {
      Element.prototype.animate = origAnimate;
      Element.prototype.getAnimations = origGetAnimations;
    }
  });
});
