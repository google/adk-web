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

// Nav icon motion: the player's rules, with a stubbed `Element.prototype.animate` (jsdom has none) and fake
// timers: a settle plays once, a crossing plays nothing, touch and reduced motion play nothing, a running effect never
// restarts, every live icon in a host plays, and a live icon alone is its own host.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ICON_FX_INTENT_MS, ICON_FX_LEAVE_RATE, ICON_FX_STORY_MS, selectedTellingOf } from '../iconEffects.ts';
import { ICON_FX_HOST_ATTR, iconFxHostProps, installIconEffects, uninstallIconEffects } from '../iconEffectPlayer.ts';
import { LiveIcon, LiveMark } from '../LiveIcon.tsx';
import { ICON_STORIES } from '../stories/index.ts';

interface Call { glyph: string; layer: string; duration: number }
let calls: Call[] = [];
const originalAnimate = (Element.prototype as { animate?: unknown }).animate;

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  (Element.prototype as unknown as { animate: unknown }).animate = function (this: Element, _k: Keyframe[], opts: KeyframeAnimationOptions) {
    const duration = Number(opts.duration);
    calls.push({ glyph: this.closest('[data-icon-fx]')?.getAttribute('data-icon-fx-glyph') ?? 'mark', layer: this.getAttribute('data-icon-fx-layer') ?? (this.hasAttribute('data-icon-fx-extra') ? 'extra' : ''), duration });
    return { finished: new Promise((resolve) => setTimeout(resolve, duration)), cancel: () => {} } as unknown as Animation;
  };
});

afterEach(() => {
  uninstallIconEffects();
  (Element.prototype as unknown as { animate: unknown }).animate = originalAnimate;
  vi.useRealTimers();
  document.body.innerHTML = '';
  delete (window as { matchMedia?: unknown }).matchMedia;
});

let root: Root;
const mount = (el: React.ReactElement) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => { root = createRoot(host); root.render(el); });
  return host;
};

const pointer = (type: 'pointerover' | 'pointerout', target: Element, pointerType = 'mouse', relatedTarget: Element | null = null) => {
  const e = new MouseEvent(type, { bubbles: true, relatedTarget });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  act(() => { target.dispatchEvent(e); });
};
const glyphPlays = (glyph?: string) => calls.filter((c) => c.layer === 'glyph' && (!glyph || c.glyph === glyph)).length;
const wait = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

const Row: React.FC<{ glyph: string; id: string }> = ({ glyph, id }) => (
  <div {...iconFxHostProps} data-testid={id}>
    <LiveIcon className="text-[20px]">{glyph}</LiveIcon>
    <span>{id}</span>
  </div>
);

describe('icon effect player', () => {
  it('plays once when the pointer settles on a host for the intent time', async () => {
    const page = mount(<><Row glyph="fact_check" id="a" /><Row glyph="settings" id="b" /></>);
    const label = page.querySelector('[data-testid=a] span:last-child')!;
    pointer('pointerover', label);
    await wait(ICON_FX_INTENT_MS - 1);
    expect(glyphPlays()).toBe(0);
    await wait(1);
    expect(glyphPlays('fact_check')).toBe(1);
    // Moving within the host (onto the glyph) does not replay.
    pointer('pointerover', page.querySelector('[data-testid=a] [data-icon-fx-layer=glyph]')!);
    await wait(500);
    expect(glyphPlays('fact_check')).toBe(1);
    expect(glyphPlays('settings')).toBe(0);
  });

  it('plays nothing for a pointer that only crosses the host', async () => {
    const page = mount(<><Row glyph="fact_check" id="a" /><Row glyph="settings" id="b" /></>);
    pointer('pointerover', page.querySelector('[data-testid=a]')!);
    await wait(20);
    pointer('pointerover', page.querySelector('[data-testid=b]')!);
    await wait(20);
    pointer('pointerout', page.querySelector('[data-testid=b]')!, 'mouse', null);
    await wait(500);
    expect(glyphPlays()).toBe(0);
  });

  it('plays nothing for touch, and for a pen it plays', async () => {
    const page = mount(<Row glyph="fact_check" id="a" />);
    pointer('pointerover', page.querySelector('[data-testid=a]')!, 'touch');
    await wait(500);
    expect(glyphPlays()).toBe(0);
    pointer('pointerover', page.querySelector('[data-testid=a]')!, 'pen');
    await wait(ICON_FX_INTENT_MS);
    expect(glyphPlays()).toBe(1);
  });

  it('plays nothing under prefers-reduced-motion, read when the play would start', async () => {
    const page = mount(<Row glyph="fact_check" id="a" />);
    let reduce = false;
    (window as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({ matches: reduce && q.includes('reduce') });
    pointer('pointerover', page.querySelector('[data-testid=a]')!);
    reduce = true;
    await wait(500);
    expect(glyphPlays()).toBe(0);
  });

  it('never restarts while running, and plays again on the next entry after it ended', async () => {
    const page = mount(<><Row glyph="search" id="a" /><Row glyph="fact_check" id="b" /></>);
    const a = page.querySelector('[data-testid=a]')!, b = page.querySelector('[data-testid=b]')!;
    pointer('pointerover', a);
    await wait(ICON_FX_INTENT_MS + 10);
    expect(glyphPlays('search')).toBe(1);
    // Leave and come back while the draw still runs.
    pointer('pointerover', b);
    await wait(10);
    pointer('pointerover', a);
    await wait(ICON_FX_INTENT_MS + 10);
    expect(glyphPlays('search')).toBe(1);
    // After it ended, the next entry plays.
    await wait(ICON_FX_STORY_MS);
    pointer('pointerover', b);
    await wait(10);
    pointer('pointerover', a);
    await wait(ICON_FX_INTENT_MS);
    expect(glyphPlays('search')).toBe(2);
  });

  it('plays every live icon inside the host, marks included, with the extras of a story that has them', async () => {
    const page = mount(
      <div {...iconFxHostProps} data-testid="h">
        <LiveIcon>rocket_launch</LiveIcon>
        <LiveIcon>monitoring</LiveIcon>
        <LiveMark><span>A</span></LiveMark>
      </div>,
    );
    pointer('pointerover', page.querySelector('[data-testid=h]')!);
    await wait(ICON_FX_INTENT_MS);
    expect(calls.filter((c) => c.layer === 'glyph').map((c) => c.glyph).sort()).toEqual(['mark', 'monitoring', 'rocket_launch']);
    // The rocket's exhaust (every extra of its story) starts with its flame, on the same clock.
    const streaks = calls.filter((c) => c.layer === 'extra');
    expect(streaks.length).toBe(ICON_STORIES.rocket_launch!.extras!.length);
    expect(new Set(streaks.map((c) => c.glyph))).toEqual(new Set(['rocket_launch']));
    // Each story on its own clock: the rocket's (its beats need the time), the others the default.
    for (const c of calls) expect(c.duration, c.glyph).toBe(c.glyph === 'rocket_launch' ? ICON_STORIES.rocket_launch!.duration ?? ICON_FX_STORY_MS : ICON_FX_STORY_MS);
  });

  it('starts nothing for a glyph with no story, an unlisted one, or a selected icon whose story has no selected telling', async () => {
    // Read from the registry, so the test holds whichever stories are authored.
    const glyphs = Object.keys(ICON_STORIES);
    const unauthored = glyphs.filter((g) => !ICON_STORIES[g]);
    const selectedStill = glyphs.filter((g) => ICON_STORIES[g] && !ICON_STORIES[g]!.selected);
    const page = mount(
      <div {...iconFxHostProps} data-testid="h">
        {unauthored.map((g) => <LiveIcon key={g}>{g}</LiveIcon>)}
        <LiveIcon>bookmark</LiveIcon>
        <LiveIcon filled>bookmark</LiveIcon>
        {selectedStill.map((g) => <LiveIcon key={g} filled>{g}</LiveIcon>)}
      </div>,
    );
    pointer('pointerover', page.querySelector('[data-testid=h]')!);
    await wait(500);
    expect(calls).toEqual([]);
  });

  it('plays a selected icon\'s selected telling: the same tracks for `selected: true`, its own otherwise', async () => {
    const page = mount(
      <div {...iconFxHostProps} data-testid="h">
        <LiveIcon filled>rocket_launch</LiveIcon>
        <LiveIcon filled>home</LiveIcon>
      </div>,
    );
    pointer('pointerover', page.querySelector('[data-testid=h]')!);
    await wait(ICON_FX_INTENT_MS);
    expect(glyphPlays('rocket_launch')).toBe(1);
    const rocketExtras = calls.filter((c) => c.layer === 'extra' && c.glyph === 'rocket_launch').length;
    expect(rocketExtras).toBe(ICON_STORIES.rocket_launch!.extras!.length);
    // The selected house plays its own telling: its door's cover (an extra), not the outlined door's clip.
    const own = selectedTellingOf(ICON_STORIES.home!)!;
    expect(calls.filter((c) => c.glyph === 'home' && c.layer === 'extra').length).toBe(own.extras!.length);
    expect(glyphPlays('home')).toBe(own.redraw?.length || own.punches?.length ? 1 : 0);
  });

  it('treats a live icon with no host ancestor as its own host', async () => {
    const page = mount(<div><LiveIcon>fact_check</LiveIcon><span data-testid="outside">x</span></div>);
    pointer('pointerover', page.querySelector('[data-testid=outside]')!);
    await wait(500);
    expect(glyphPlays()).toBe(0);
    pointer('pointerover', page.querySelector('[data-icon-fx] [class*="symbols"]')!);
    await wait(ICON_FX_INTENT_MS);
    expect(glyphPlays('fact_check')).toBe(1);
  });

  it('keeps one listener under repeated installs and remounts (StrictMode, reloads)', async () => {
    const page = mount(<React.StrictMode><Row glyph="fact_check" id="a" /></React.StrictMode>);
    installIconEffects();
    installIconEffects();
    pointer('pointerover', page.querySelector('[data-testid=a]')!);
    await wait(ICON_FX_INTENT_MS);
    expect(glyphPlays('fact_check')).toBe(1);
    expect(document.querySelector(`[${ICON_FX_HOST_ATTR}]`)).not.toBeNull();
  });

  it('plays nothing on keyboard focus', async () => {
    const page = mount(<button type="button" {...iconFxHostProps}><LiveIcon>fact_check</LiveIcon></button>);
    act(() => { (page.querySelector('button') as HTMLButtonElement).focus(); });
    await wait(500);
    expect(glyphPlays()).toBe(0);
  });
});

// Hover is a state: a holding telling (`holds`) arrives and stays while the pointer stays; leaving runs
// the arrival backward from where it is; coming back turns it round; a form change or an unmount stops it at once.
describe('icon effect player: holding tellings', () => {
  /** A fake Animation with a clock (fake timers), a playback rate and a fill: enough to follow the player's calls. */
  class FakeAnim {
    rate = 1; base = 0; t0 = Date.now(); state: 'running' | 'finished' | 'idle' = 'running'; cancelled = false;
    onfinish: (() => void) | null = null;
    finished = new Promise<void>(() => {});
    private timer: ReturnType<typeof setTimeout> | undefined;
    constructor(public glyph: string, public dur: number, public fill: string) { this.schedule(); }
    get currentTime() { return this.state !== 'running' ? this.base : Math.min(this.dur, Math.max(0, this.base + (Date.now() - this.t0) * this.rate)); }
    get playState() { return this.state; }
    get playbackRate() { return this.rate; }
    private schedule() {
      clearTimeout(this.timer);
      if (this.state !== 'running') return;
      const left = this.rate > 0 ? this.dur - this.base : this.base;
      this.timer = setTimeout(() => { this.base = this.rate > 0 ? this.dur : 0; this.state = 'finished'; this.onfinish?.(); }, left / Math.abs(this.rate));
    }
    updatePlaybackRate(r: number) { this.base = this.currentTime; this.t0 = Date.now(); this.rate = r; this.schedule(); }
    play() { if (this.state === 'running') return; this.t0 = Date.now(); this.state = 'running'; this.schedule(); }
    cancel() { clearTimeout(this.timer); this.state = 'idle'; this.cancelled = true; }
  }
  let anims: FakeAnim[] = [];
  beforeEach(() => {
    anims = [];
    (Element.prototype as unknown as { animate: unknown }).animate = function (this: Element, _k: Keyframe[], opts: KeyframeAnimationOptions) {
      const a = new FakeAnim(this.closest('[data-icon-fx]')?.getAttribute('data-icon-fx-glyph') ?? 'mark', Number(opts.duration), String(opts.fill));
      anims.push(a);
      return a as unknown as Animation;
    };
  });

  const Held: React.FC<{ filled?: boolean }> = ({ filled }) => (
    <div>
      <div {...iconFxHostProps} data-testid="row"><LiveIcon className="text-[20px]" filled={filled}>chat_bubble</LiveIcon></div>
      <span data-testid="away">away</span>
    </div>
  );
  const arrival = () => ICON_STORIES.chat_bubble!.extras!.reduce((m, x) => Math.max(m, (x as { draw: readonly [number, number] }).draw[1]), 0);

  it('arrives and stays while the pointer stays: 2s later still shown, nothing moving, nothing new', async () => {
    const page = mount(<Held />);
    pointer('pointerover', page.querySelector('[data-testid=row]')!);
    await wait(ICON_FX_INTENT_MS);
    expect(anims.length).toBe(ICON_STORIES.chat_bubble!.extras!.length);
    for (const a of anims) expect(a.fill).toBe('forwards');
    await wait(2000);
    expect(anims.length).toBe(3);
    for (const a of anims) { expect(a.cancelled).toBe(false); expect(a.currentTime).toBe(a.dur); expect(a.dur).toBe(arrival()); }
  });

  it('leaves the way it came when the pointer leaves, a little faster, then nothing remains', async () => {
    const page = mount(<Held />);
    pointer('pointerover', page.querySelector('[data-testid=row]')!);
    await wait(ICON_FX_INTENT_MS + 100);
    const mid = anims[0].currentTime;
    expect(mid).toBeGreaterThan(80);
    pointer('pointerover', page.querySelector('[data-testid=away]')!);
    for (const a of anims) expect(a.rate).toBeCloseTo(-ICON_FX_LEAVE_RATE, 6);
    await wait(20);
    // It runs backward from where it was: no jump.
    expect(anims[0].currentTime).toBeLessThan(mid);
    expect(anims[0].currentTime).toBeGreaterThan(mid - 20 * ICON_FX_LEAVE_RATE - 1);
    await wait(mid / ICON_FX_LEAVE_RATE + 10);
    for (const a of anims) expect(a.cancelled).toBe(true);
    expect(anims.length).toBe(3);
  });

  it('turns round from where it is when the pointer comes back during the leave: no restart, no new play', async () => {
    const page = mount(<Held />);
    const row = page.querySelector('[data-testid=row]')!;
    pointer('pointerover', row);
    await wait(ICON_FX_INTENT_MS + 1000);
    pointer('pointerover', page.querySelector('[data-testid=away]')!);
    await wait(60);
    const back = anims[0].currentTime;
    expect(back).toBeLessThan(anims[0].dur);
    pointer('pointerover', row);
    for (const a of anims) expect(a.rate).toBe(1);
    await wait(10);
    expect(anims[0].currentTime).toBeGreaterThan(back);
    expect(anims.length).toBe(3);
    await wait(1000);
    for (const a of anims) { expect(a.cancelled).toBe(false); expect(a.currentTime).toBe(a.dur); }
  });

  it('leaves when the pointer leaves the document, and stops at once when the form changes or it unmounts', async () => {
    const page = mount(<Held />);
    const row = page.querySelector('[data-testid=row]')!;
    pointer('pointerover', row);
    await wait(ICON_FX_INTENT_MS + 500);
    pointer('pointerout', row, 'mouse', null);
    for (const a of anims) expect(a.rate).toBeLessThan(0);
    // Back on, held again; then the row is selected: the icon re-renders as its selected form, the marks stop at once.
    pointer('pointerover', row);
    await wait(ICON_FX_INTENT_MS + 500);
    act(() => root.render(<Held filled />));
    for (const a of anims) expect(a.cancelled).toBe(true);
    // Unmount while holding: stopped too.
    act(() => root.render(<Held />));
    pointer('pointerover', page.querySelector('[data-testid=away]')!);
    pointer('pointerover', page.querySelector('[data-testid=row]')!);
    await wait(ICON_FX_INTENT_MS + 500);
    const live = anims.filter((a) => !a.cancelled);
    expect(live.length).toBe(3);
    act(() => root.unmount());
    for (const a of live) expect(a.cancelled).toBe(true);
  });

  it('touch and keyboard never start or hold it', async () => {
    const page = mount(<Held />);
    pointer('pointerover', page.querySelector('[data-testid=row]')!, 'touch');
    await wait(500);
    expect(anims.length).toBe(0);
  });
});

