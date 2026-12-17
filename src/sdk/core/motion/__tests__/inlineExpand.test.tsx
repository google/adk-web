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

// Unit and behavior tests for `inlineExpand.ts` and `InlineExpandMotion.tsx`:
// distance-scaled timing, cubic-bezier evaluation, smooth vertical height glide with bottom-pinned closing slot,
// top-to-bottom entering opacity cascade (zero vertical travel), bottom-to-top inert departing clones (block and
// table rows), mid-flight reversal cleanup, mount/resetKey silence, and reduced-motion bypass.
import React, { useRef, useState } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACC_INLINE_EXPAND,
  INLINE_EXPAND_ACTIVE_ATTR,
  INLINE_EXPAND_GHOST_ATTR,
  INLINE_EXPAND_HEIGHT_ID,
  INLINE_EXPAND_ITEM_ID,
  evaluateCubicBezier,
  inlineExpandMs,
  queryTableBodyRows,
  type InlineExpandItem,
} from '../inlineExpand.ts';
import { InlineExpandMotion } from '../../../react/InlineExpandMotion.tsx';
import {
  ACC_CARD_STACK_SHOW_LESS,
  ACC_CARD_STACK_SHOW_MORE,
  SDK_DEMO_CARD_STACK_RESET,
} from '../../../../copy/sdkTiles.ts';

interface RecordedAnim {
  el: Element;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  id: string;
  playState: 'running' | 'finished' | 'idle';
  finish: () => void;
  cancel: () => void;
}

function installMockWaapi() {
  const anims: RecordedAnim[] = [];
  const origAnimate = Element.prototype.animate;
  const origGetAnimations = Element.prototype.getAnimations;

  Element.prototype.animate = function mockAnimate(
    this: Element,
    keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
    options?: number | KeyframeAnimationOptions,
  ) {
    const opts: KeyframeAnimationOptions = typeof options === 'number' ? { duration: options } : (options ?? {});
    const frames = Array.isArray(keyframes) ? keyframes : [];
    const listeners: Record<string, Array<() => void>> = { finish: [], cancel: [] };
    const rec: RecordedAnim = {
      el: this,
      keyframes: frames,
      options: opts,
      id: opts.id ?? '',
      playState: 'running',
      finish() {
        if (rec.playState !== 'running') return;
        rec.playState = 'finished';
        listeners.finish.splice(0).forEach((fn) => fn());
      },
      cancel() {
        if (rec.playState !== 'running') return;
        rec.playState = 'idle';
        listeners.cancel.splice(0).forEach((fn) => fn());
      },
    };
    anims.push(rec);
    return {
      id: rec.id,
      get playState() {
        return rec.playState;
      },
      effect: {
        getComputedTiming: () => ({ duration: Number(opts.duration ?? 0), localTime: rec.playState === 'finished' ? Number(opts.duration ?? 0) : 0 }),
      },
      finish: () => rec.finish(),
      cancel: () => rec.cancel(),
      addEventListener: (type: string, fn: () => void) => {
        if (type === 'finish' || type === 'cancel') listeners[type].push(fn);
      },
    } as unknown as Animation;
  };

  Element.prototype.getAnimations = function mockGetAnimations(this: Element) {
    return anims.filter((a) => a.el === this && a.playState === 'running') as unknown as Animation[];
  };

  return {
    anims,
    restore() {
      Element.prototype.animate = origAnimate;
      Element.prototype.getAnimations = origGetAnimations;
    },
  };
}

function rectOf(top: number, height: number, width = 800, left = 0): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  } as DOMRect;
}

describe('inlineExpand timing and curve', () => {
  it('scales duration by travel distance within ACC_INLINE_EXPAND bounds', () => {
    expect(inlineExpandMs(0, 'expand')).toBe(ACC_INLINE_EXPAND.expandMinMs);
    expect(inlineExpandMs(384, 'expand')).toBeGreaterThan(ACC_INLINE_EXPAND.expandMinMs);
    expect(inlineExpandMs(384, 'expand')).toBeLessThan(ACC_INLINE_EXPAND.expandMaxMs);
    expect(inlineExpandMs(5000, 'expand')).toBe(ACC_INLINE_EXPAND.expandMaxMs);
    expect(inlineExpandMs(-384, 'expand')).toBe(inlineExpandMs(384, 'expand'));

    expect(inlineExpandMs(0, 'collapse')).toBe(ACC_INLINE_EXPAND.collapseMinMs);
    expect(inlineExpandMs(384, 'collapse')).toBeLessThan(inlineExpandMs(384, 'expand'));
    expect(inlineExpandMs(5000, 'collapse')).toBe(ACC_INLINE_EXPAND.collapseMaxMs);
    expect(inlineExpandMs(Number.NaN, 'collapse')).toBe(ACC_INLINE_EXPAND.collapseMinMs);
  });

  it('evaluates ACC_INLINE_EXPAND cubic-bezier monotonically from 0 to 1', () => {
    const [x1, y1, x2, y2] = ACC_INLINE_EXPAND.bezier;
    expect(evaluateCubicBezier(x1, y1, x2, y2, 0)).toBe(0);
    expect(evaluateCubicBezier(x1, y1, x2, y2, 1)).toBe(1);
    let prev = 0;
    for (let i = 1; i <= 20; i++) {
      const y = evaluateCubicBezier(x1, y1, x2, y2, i / 20);
      expect(y).toBeGreaterThanOrEqual(prev);
      expect(y).toBeLessThanOrEqual(1);
      prev = y;
    }
    // Immediate ease-out response: well past 0.5 by t = 0.5.
    expect(evaluateCubicBezier(x1, y1, x2, y2, 0.5)).toBeGreaterThan(0.7);
  });
});

describe('InlineExpandMotion', () => {
  let waapi: ReturnType<typeof installMockWaapi>;

  beforeEach(() => {
    waapi = installMockWaapi();
  });

  afterEach(() => {
    cleanup();
    waapi.restore();
    vi.restoreAllMocks();
  });

  function querySlots(shell: HTMLElement): readonly InlineExpandItem[] {
    return [...shell.querySelectorAll<HTMLElement>(':scope > [data-slot-key]')].map((el) => ({
      key: el.getAttribute('data-slot-key')!,
      el,
    }));
  }

  const ListHarness: React.FC<{ initial?: number; total?: number; reduce?: boolean }> = ({
    initial = 3,
    total = 8,
    reduce,
  }) => {
    const [shown, setShown] = useState(initial);
    const [filter, setFilter] = useState('all');
    const shellRef = useRef<HTMLUListElement | null>(null);
    const tailRef = useRef<HTMLLIElement | null>(null);
    const ids = Array.from({ length: shown }, (_, i) => `${filter}-item-${i}`);

    // Provide deterministic geometry for jsdom so height transitions and clones are measurable.
    const applyRects = (ul: HTMLUListElement | null) => {
      shellRef.current = ul;
      if (!ul) return;
      ul.getBoundingClientRect = () => {
        const count = ul.querySelectorAll(`:scope > [data-slot-key]:not([${INLINE_EXPAND_GHOST_ATTR}])`).length;
        return rectOf(100, count * 76 + 44);
      };
    };

    return (
      <div>
        <ul ref={applyRects} data-testid="shell" style={{ position: 'relative' }}>
          {ids.map((id, i) => (
            <li
              key={id}
              id={`dom-${id}`}
              data-slot-key={id}
              data-sdk-part="card-stack-slot"
              ref={(el) => {
                if (el) el.getBoundingClientRect = () => rectOf(100 + i * 76, 72);
              }}
            >
              <button type="button" id={`btn-${id}`}>
                {id}
              </button>
            </li>
          ))}
          <li
            ref={(el) => {
              tailRef.current = el;
              if (el) el.getBoundingClientRect = () => rectOf(100 + ids.length * 76, 44);
            }}
            data-testid="tail"
          >
            <button type="button" data-testid="more" onClick={() => setShown(total)}>
              {ACC_CARD_STACK_SHOW_MORE}
            </button>
            <button type="button" data-testid="less" onClick={() => setShown(initial)}>
              {ACC_CARD_STACK_SHOW_LESS}
            </button>
          </li>
        </ul>
        <button type="button" data-testid="reset" onClick={() => { setFilter('other'); setShown(initial + 1); }}>
          {SDK_DEMO_CARD_STACK_RESET}
        </button>
        <InlineExpandMotion
          shellRef={shellRef}
          tailRef={tailRef}
          ids={ids}
          trigger={shown}
          resetKey={filter}
          reduce={reduce}
          queryItems={querySlots}
        />
      </div>
    );
  };

  it('does not animate on initial mount or resetKey swap', () => {
    const { getByTestId } = render(<ListHarness />);
    expect(waapi.anims).toHaveLength(0);

    fireEvent.click(getByTestId('reset'));
    expect(waapi.anims).toHaveLength(0);
  });

  it('glides height smoothly on expand, pins tail to bottom, fades new items in place with zero travel, and cleans up on finish', () => {
    const { getByTestId } = render(<ListHarness />);
    const shell = getByTestId('shell');
    const tail = getByTestId('tail');

    fireEvent.click(getByTestId('more'));

    const heightAnim = waapi.anims.find((a) => a.id === INLINE_EXPAND_HEIGHT_ID);
    expect(heightAnim).toBeDefined();
    expect(heightAnim!.el).toBe(shell);
    expect(heightAnim!.keyframes).toEqual([{ height: '272px' }, { height: '652px' }]);
    expect(heightAnim!.options.easing).toBe(ACC_INLINE_EXPAND.easing);
    expect(shell.getAttribute(INLINE_EXPAND_ACTIVE_ATTR)).toBe('expand');
    expect(shell.style.overflowY).toBe('clip');
    expect(tail.style.position).toBe('absolute');
    expect(tail.style.bottom).toBe('0px');

    // Newly revealed 5 items fade on opacity only (zero translateY / transform).
    const itemAnims = waapi.anims.filter((a) => a.id === INLINE_EXPAND_ITEM_ID);
    expect(itemAnims).toHaveLength(5);
    for (const anim of itemAnims) {
      expect(anim.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    }

    // Cleanup on finish restores all inline overrides.
    act(() => heightAnim!.finish());
    expect(shell.getAttribute(INLINE_EXPAND_ACTIVE_ATTR)).toBeNull();
    expect(shell.style.overflowY).toBe('');
    expect(tail.style.position).toBe('');
    expect(tail.style.bottom).toBe('');
  });

  it('mounts inert stripped clones on collapse, glides height down, and removes all clones on finish', () => {
    const { getByTestId } = render(<ListHarness />);
    const shell = getByTestId('shell');

    // Expand first and finish.
    fireEvent.click(getByTestId('more'));
    act(() => waapi.anims.find((a) => a.id === INLINE_EXPAND_HEIGHT_ID)!.finish());
    waapi.anims.length = 0;

    // Collapse 8 -> 3.
    fireEvent.click(getByTestId('less'));

    const heightAnim = waapi.anims.find((a) => a.id === INLINE_EXPAND_HEIGHT_ID);
    expect(heightAnim).toBeDefined();
    expect(heightAnim!.keyframes).toEqual([{ height: '652px' }, { height: '272px' }]);
    expect(shell.getAttribute(INLINE_EXPAND_ACTIVE_ATTR)).toBe('collapse');

    const ghosts = [...shell.querySelectorAll<HTMLElement>(`[${INLINE_EXPAND_GHOST_ATTR}]`)];
    expect(ghosts).toHaveLength(5);
    for (const ghost of ghosts) {
      expect(ghost.getAttribute('aria-hidden')).toBe('true');
      expect(ghost.inert).toBe(true);
      expect(ghost.id).toBe('');
      expect(ghost.getAttribute('data-sdk-part')).toBeNull();
      expect(ghost.querySelector('[id]')).toBeNull();
    }

    act(() => heightAnim!.finish());
    expect(shell.querySelectorAll(`[${INLINE_EXPAND_GHOST_ATTR}]`)).toHaveLength(0);
    expect(shell.getAttribute(INLINE_EXPAND_ACTIVE_ATTR)).toBeNull();
  });

  it('handles mid-flight reversal cleanly without leaking clones or leaving stuck inline styles', () => {
    const { getByTestId } = render(<ListHarness />);
    const shell = getByTestId('shell');
    const tail = getByTestId('tail');

    fireEvent.click(getByTestId('more'));
    const expandAnim = waapi.anims.find((a) => a.id === INLINE_EXPAND_HEIGHT_ID)!;
    expect(expandAnim.playState).toBe('running');

    // Reverse mid-flight before expand completes.
    fireEvent.click(getByTestId('less'));
    expect(expandAnim.playState).toBe('idle');

    const collapseAnim = waapi.anims.filter((a) => a.id === INLINE_EXPAND_HEIGHT_ID).at(-1)!;
    expect(collapseAnim.playState).toBe('running');
    act(() => collapseAnim.finish());

    expect(shell.querySelectorAll(`[${INLINE_EXPAND_GHOST_ATTR}]`)).toHaveLength(0);
    expect(shell.getAttribute(INLINE_EXPAND_ACTIVE_ATTR)).toBeNull();
    expect(shell.style.overflowY).toBe('');
    expect(tail.style.position).toBe('');
  });

  it('honors reduced motion: skips height travel and clones while playing a calm 120ms opacity fade on newly revealed items', () => {
    const { getByTestId } = render(<ListHarness reduce />);
    const shell = getByTestId('shell');

    fireEvent.click(getByTestId('more'));
    expect(waapi.anims.filter((a) => a.id === INLINE_EXPAND_HEIGHT_ID)).toHaveLength(0);
    expect(shell.getAttribute(INLINE_EXPAND_ACTIVE_ATTR)).toBeNull();

    const itemAnims = waapi.anims.filter((a) => a.id === INLINE_EXPAND_ITEM_ID);
    expect(itemAnims).toHaveLength(5);
    expect(itemAnims[0].options.duration).toBe(ACC_INLINE_EXPAND.reducedFadeMs);

    waapi.anims.length = 0;
    fireEvent.click(getByTestId('less'));
    expect(waapi.anims).toHaveLength(0);
    expect(shell.querySelectorAll(`[${INLINE_EXPAND_GHOST_ATTR}]`)).toHaveLength(0);
  });

  it('creates an inert table ghost with locked column widths when collapsing table rows', () => {
    const TableHarness: React.FC = () => {
      const [shown, setShown] = useState(5);
      const scrollRef = useRef<HTMLDivElement | null>(null);
      const rows = Array.from({ length: shown }, (_, i) => `agent_${i}`);
      return (
        <div>
          <div
            ref={(el) => {
              scrollRef.current = el;
              if (el) el.getBoundingClientRect = () => rectOf(0, 48 + el.querySelectorAll('tbody tr').length * 48);
            }}
            data-testid="scrollx"
          >
            <div className="custom-scrollbar-content" data-testid="scroll-content">
              <table
                ref={(el) => {
                  if (el) el.getBoundingClientRect = () => rectOf(0, 48 + el.querySelectorAll('tbody tr').length * 48, 900);
                }}
              >
                <tbody>
                  {rows.map((agent, i) => (
                    <tr
                      key={agent}
                      data-agent-row={agent}
                      ref={(el) => {
                        if (el) el.getBoundingClientRect = () => rectOf(48 + i * 48, 48, 900);
                      }}
                    >
                      <td
                        ref={(el) => {
                          if (el) el.getBoundingClientRect = () => rectOf(48 + i * 48, 48, 450);
                        }}
                      >
                        {agent}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <button type="button" data-testid="collapse-table" onClick={() => setShown(2)}>
            {ACC_CARD_STACK_SHOW_LESS}
          </button>
          <InlineExpandMotion shellRef={scrollRef} ids={rows} trigger={shown} queryItems={queryTableBodyRows} />
        </div>
      );
    };

    const { getByTestId } = render(<TableHarness />);
    fireEvent.click(getByTestId('collapse-table'));

    const content = getByTestId('scroll-content');
    const ghostTable = content.querySelector<HTMLTableElement>(`table[${INLINE_EXPAND_GHOST_ATTR}]`);
    expect(ghostTable).not.toBeNull();
    expect(ghostTable!.getAttribute('aria-hidden')).toBe('true');
    expect(ghostTable!.inert).toBe(true);
    expect(ghostTable!.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(ghostTable!.querySelectorAll('colgroup col')).toHaveLength(1);

    const heightAnim = waapi.anims.find((a) => a.id === INLINE_EXPAND_HEIGHT_ID)!;
    act(() => heightAnim.finish());
    expect(content.querySelector(`table[${INLINE_EXPAND_GHOST_ATTR}]`)).toBeNull();
  });

  it('compensates horizontal scrollLeft when positioning collapsed table ghosts', () => {
    const ScrolledTableHarness: React.FC = () => {
      const [shown, setShown] = useState(5);
      const scrollRef = useRef<HTMLDivElement | null>(null);
      const rows = Array.from({ length: shown }, (_, i) => `agent_${i}`);
      return (
        <div>
          <div
            ref={(el) => {
              scrollRef.current = el;
              if (el) el.getBoundingClientRect = () => rectOf(0, 48 + el.querySelectorAll('tbody tr').length * 48, 600, 100);
            }}
            data-testid="scrollx"
          >
            <div
              className="custom-scrollbar-content"
              data-testid="scroll-content"
              ref={(el) => {
                if (!el) return;
                el.getBoundingClientRect = () => rectOf(0, 48 + el.querySelectorAll('tbody tr').length * 48, 600, 100);
                el.scrollLeft = 200;
              }}
            >
              <table
                ref={(el) => {
                  // Scrolled 200px left inside a 24px padded host starting at x=100 -> visual left = -76.
                  if (el) el.getBoundingClientRect = () => rectOf(0, 48 + el.querySelectorAll('tbody tr').length * 48, 900, -76);
                }}
              >
                <tbody>
                  {rows.map((agent, i) => (
                    <tr
                      key={agent}
                      data-row-key={agent}
                      ref={(el) => {
                        if (el) el.getBoundingClientRect = () => rectOf(48 + i * 48, 48, 900, -76);
                      }}
                    >
                      <td
                        ref={(el) => {
                          if (el) el.getBoundingClientRect = () => rectOf(48 + i * 48, 48, 450, -76);
                        }}
                      >
                        {agent}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <button type="button" data-testid="collapse-scrolled-table" onClick={() => setShown(2)}>
            {ACC_CARD_STACK_SHOW_LESS}
          </button>
          <InlineExpandMotion shellRef={scrollRef} ids={rows} trigger={shown} queryItems={queryTableBodyRows} />
        </div>
      );
    };

    const { getByTestId } = render(<ScrolledTableHarness />);
    fireEvent.click(getByTestId('collapse-scrolled-table'));

    const content = getByTestId('scroll-content');
    const ghostTable = content.querySelector<HTMLTableElement>(`table[${INLINE_EXPAND_GHOST_ATTR}]`)!;
    // (-76 - 100) + scrollLeft(200) = 24px (the host's padding-left, not double-shifted to -176px).
    expect(ghostTable.style.left).toBe('24px');
    expect(ghostTable.style.minWidth).toBe('900px');
    expect(ghostTable.querySelector('[data-row-key]')).toBeNull();
  });

  it('syncs wide table ghostHost height to the animated shell during collapse and restores it at rest', () => {
    const WideTableHarness: React.FC = () => {
      const [shown, setShown] = useState(12);
      const scrollRef = useRef<HTMLDivElement | null>(null);
      const rows = Array.from({ length: shown }, (_, i) => `agent_${i}`);
      return (
        <div>
          <div
            ref={(el) => {
              scrollRef.current = el;
              if (el) el.getBoundingClientRect = () => rectOf(0, 64 + el.querySelectorAll('tbody tr').length * 48, 600, 0);
            }}
            style={{ marginBottom: '-8px' }}
            data-testid="wide-scrollx"
          >
            <div
              className="custom-scrollbar-content"
              data-testid="wide-scroll-content"
              style={{ overflowX: 'auto', overflowY: 'hidden', paddingBottom: '8px' }}
              ref={(el) => {
                if (el) el.getBoundingClientRect = () => rectOf(0, 64 + el.querySelectorAll('tbody tr').length * 48, 600, 0);
              }}
            >
              <table
                ref={(el) => {
                  if (el) el.getBoundingClientRect = () => rectOf(8, 48 + el.querySelectorAll('tbody tr').length * 48, 960, 0);
                }}
              >
                <tbody>
                  {rows.map((agent, i) => (
                    <tr
                      key={agent}
                      data-agent-row={agent}
                      ref={(el) => {
                        if (el) el.getBoundingClientRect = () => rectOf(56 + i * 48, 48, 960, 0);
                      }}
                    >
                      <td
                        ref={(el) => {
                          if (el) el.getBoundingClientRect = () => rectOf(56 + i * 48, 48, 480, 0);
                        }}
                      >
                        {agent}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <button type="button" data-testid="collapse-wide" onClick={() => setShown(2)}>
            {ACC_CARD_STACK_SHOW_LESS}
          </button>
          <InlineExpandMotion shellRef={scrollRef} ids={rows} trigger={shown} queryItems={queryTableBodyRows} />
        </div>
      );
    };

    const { getByTestId } = render(<WideTableHarness />);
    const content = getByTestId('wide-scroll-content');
    fireEvent.click(getByTestId('collapse-wide'));

    // Tracks shell's animated height minus the 8px ScrollX negative-margin gutter so overflow-y: hidden never clips
    // departing rows early and never lets rows bleed below TableFoot's hairline.
    expect(content.style.height).toBe('calc(100% - 8px)');
    expect(content.style.overflowY).toBe('hidden');

    // Bottom-to-top dissolve cascades past the old 85ms cap so the topmost departing row stays visible until the rising edge approaches.
    const rowAnims = waapi.anims.filter((a) => a.id === INLINE_EXPAND_ITEM_ID);
    expect(rowAnims).toHaveLength(10);
    const topDelay = Number(rowAnims[0].options.delay ?? 0);
    const bottomDelay = Number(rowAnims[rowAnims.length - 1].options.delay ?? 0);
    expect(topDelay).toBeGreaterThan(85);
    expect(bottomDelay).toBe(0);

    const heightAnim = waapi.anims.find((a) => a.id === INLINE_EXPAND_HEIGHT_ID)!;
    act(() => heightAnim.finish());
    expect(content.style.height).toBe('');
    expect(content.style.overflowY).toBe('hidden');
    expect(content.querySelector(`table[${INLINE_EXPAND_GHOST_ATTR}]`)).toBeNull();
  });

  it('ignores ghost clones on mid-flight collapse-to-expand reversal so re-expanding items still fade in', () => {
    const { getByTestId } = render(<ListHarness initial={3} total={8} />);
    const shell = getByTestId('shell');

    // Expand 3 -> 8 and finish.
    fireEvent.click(getByTestId('more'));
    act(() => waapi.anims.find((a) => a.id === INLINE_EXPAND_HEIGHT_ID)!.finish());
    waapi.anims.length = 0;

    // Collapse 8 -> 3, leaving 5 ghost clones in `shell` while in flight.
    fireEvent.click(getByTestId('less'));
    expect(shell.querySelectorAll(`[${INLINE_EXPAND_GHOST_ATTR}]`)).toHaveLength(5);
    waapi.anims.length = 0;

    // Reverse mid-flight back to 8 items before collapse completes.
    fireEvent.click(getByTestId('more'));

    const enterAnims = waapi.anims.filter((a) => a.id === INLINE_EXPAND_ITEM_ID);
    expect(enterAnims).toHaveLength(5);
    for (const anim of enterAnims) {
      expect(anim.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    }
    expect(shell.querySelectorAll(`[${INLINE_EXPAND_GHOST_ATTR}]`)).toHaveLength(0);

    const expandAnim = waapi.anims.find((a) => a.id === INLINE_EXPAND_HEIGHT_ID)!;
    act(() => expandAnim.finish());
  });

  it('disposes active scroll glide, overflow-anchor lock, and animations when unmounted while in flight', () => {
    const rafQueue: FrameRequestCallback[] = [];
    const origRaf = globalThis.requestAnimationFrame;
    const origCancelRaf = globalThis.cancelAnimationFrame;
    let rafId = 1;
    const cancelled = new Set<number>();
    globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
      const id = rafId++;
      rafQueue.push((ts) => {
        if (!cancelled.has(id)) cb(ts);
      });
      return id;
    };
    globalThis.cancelAnimationFrame = (id: number) => {
      cancelled.add(id);
    };

    try {
      const ScrolledHost: React.FC<{ mounted: boolean }> = ({ mounted }) => {
        const [shown, setShown] = useState(8);
        const shellRef = useRef<HTMLUListElement | null>(null);
        const ids = Array.from({ length: shown }, (_, i) => `item-${i}`);
        return (
          <div data-sdk-pattern="page-scroller">
            <div
              data-testid="scroller"
              data-acc-zoom-scroller=""
              ref={(el) => {
                if (!el) return;
                el.getBoundingClientRect = () => rectOf(0, 600, 1000);
                Object.defineProperty(el, 'scrollHeight', { value: 2400, configurable: true });
                Object.defineProperty(el, 'clientHeight', { value: 600, configurable: true });
              }}
            >
              {mounted && (
                <section
                  ref={(el) => {
                    if (el) el.getBoundingClientRect = () => rectOf(-400, 1200, 800);
                  }}
                >
                  <ul
                    ref={(ul) => {
                      shellRef.current = ul;
                      if (!ul) return;
                      ul.getBoundingClientRect = () => rectOf(-400, ul.querySelectorAll(':scope > [data-slot-key]').length * 76);
                    }}
                  >
                    {ids.map((id, i) => (
                      <li
                        key={id}
                        data-slot-key={id}
                        ref={(el) => {
                          if (el) el.getBoundingClientRect = () => rectOf(-400 + i * 76, 72);
                        }}
                      >
                        {id}
                      </li>
                    ))}
                  </ul>
                  <button type="button" data-testid="collapse-now" onClick={() => setShown(3)}>
                    {ACC_CARD_STACK_SHOW_LESS}
                  </button>
                  <InlineExpandMotion shellRef={shellRef} ids={ids} trigger={shown} anchorOnCollapse queryItems={querySlots} />
                </section>
              )}
            </div>
            <div data-testid="overlay-scrollbar" />
          </div>
        );
      };

      const { getByTestId, rerender } = render(<ScrolledHost mounted />);
      const scroller = getByTestId('scroller');
      scroller.scrollTop = 900;

      // Start collapse (8 -> 3): activates height animation, overflow-anchor lock, and rAF scroll glide.
      fireEvent.click(getByTestId('collapse-now'));
      expect(scroller.style.overflowAnchor).toBe('none');
      const collapseAnim = waapi.anims.find((a) => a.id === INLINE_EXPAND_HEIGHT_ID)!;
      expect(collapseAnim.playState).toBe('running');

      // Unmount the section mid-flight while PageScroller stays mounted (simulating a route/tab switch).
      rerender(<ScrolledHost mounted={false} />);
      expect(collapseAnim.playState).toBe('idle');
      expect(scroller.style.overflowAnchor).toBe('');

      // Simulate the new route resetting scrollTop to 0; any remaining queued rAF must NOT jump scrollTop back.
      scroller.scrollTop = 0;
      while (rafQueue.length > 0) {
        rafQueue.shift()!(100);
      }
      expect(scroller.scrollTop).toBe(0);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancelRaf;
    }
  });

  it('yields collapse scroll glide to overlay scrollbar pointerdown and restores overflow-anchor after mid-flight interruption', () => {
    const rafQueue: FrameRequestCallback[] = [];
    const origRaf = globalThis.requestAnimationFrame;
    const origCancelRaf = globalThis.cancelAnimationFrame;
    let rafId = 1;
    const cancelled = new Set<number>();
    globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
      const id = rafId++;
      rafQueue.push((ts) => {
        if (!cancelled.has(id)) cb(ts);
      });
      return id;
    };
    globalThis.cancelAnimationFrame = (id: number) => {
      cancelled.add(id);
    };

    try {
      const ScrolledList: React.FC = () => {
        const [shown, setShown] = useState(8);
        const shellRef = useRef<HTMLUListElement | null>(null);
        const ids = Array.from({ length: shown }, (_, i) => `item-${i}`);
        return (
          <div data-sdk-pattern="page-scroller">
            <div
              data-testid="scroller"
              data-acc-zoom-scroller=""
              ref={(el) => {
                if (!el) return;
                el.getBoundingClientRect = () => rectOf(0, 600, 1000);
                Object.defineProperty(el, 'scrollHeight', { value: 2400, configurable: true });
                Object.defineProperty(el, 'clientHeight', { value: 600, configurable: true });
              }}
            >
              <section
                ref={(el) => {
                  if (el) el.getBoundingClientRect = () => rectOf(-400, 1200, 800);
                }}
              >
                <ul
                  ref={(ul) => {
                    shellRef.current = ul;
                    if (!ul) return;
                    ul.getBoundingClientRect = () => rectOf(-400, ul.querySelectorAll(':scope > [data-slot-key]').length * 76);
                  }}
                >
                  {ids.map((id, i) => (
                    <li
                      key={id}
                      data-slot-key={id}
                      ref={(el) => {
                        if (el) el.getBoundingClientRect = () => rectOf(-400 + i * 76, 72);
                      }}
                    >
                      {id}
                    </li>
                  ))}
                </ul>
                <button type="button" data-testid="collapse-a" onClick={() => setShown(5)}>
                  {ACC_CARD_STACK_SHOW_LESS}
                </button>
                <button type="button" data-testid="collapse-b" onClick={() => setShown(3)}>
                  {ACC_CARD_STACK_SHOW_LESS}
                </button>
                <InlineExpandMotion shellRef={shellRef} ids={ids} trigger={shown} anchorOnCollapse queryItems={querySlots} />
              </section>
            </div>
            <div data-testid="overlay-scrollbar" />
          </div>
        );
      };

      const { getByTestId } = render(<ScrolledList />);
      const scroller = getByTestId('scroller');
      scroller.scrollTop = 900;

      // Collapse 8 -> 5, then interrupt mid-flight with 5 -> 3.
      fireEvent.click(getByTestId('collapse-a'));
      expect(scroller.style.overflowAnchor).toBe('none');
      fireEvent.click(getByTestId('collapse-b'));
      expect(scroller.style.overflowAnchor).toBe('none');

      // User grabs PageScroller's sibling overlay scrollbar thumb -> scroll glide yields immediately.
      fireEvent.pointerDown(getByTestId('overlay-scrollbar'));
      scroller.scrollTop = 777;
      while (rafQueue.length > 0) {
        rafQueue.shift()!(100);
      }
      expect(scroller.scrollTop).toBe(777);

      // Finish the second collapse: scrollTop must stay at user's 777 and overflowAnchor must restore to ''.
      const lastAnim = waapi.anims.filter((a) => a.id === INLINE_EXPAND_HEIGHT_ID).at(-1)!;
      act(() => lastAnim.finish());
      expect(scroller.scrollTop).toBe(777);
      expect(scroller.style.overflowAnchor).toBe('');
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancelRaf;
    }
  });
});
