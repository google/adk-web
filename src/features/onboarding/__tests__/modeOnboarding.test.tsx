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

// Full-page 2-step linear onboarding:
// - One hero `<h1>`, one subtext, body content, and one primary CTA on every step.
// - Minimal thin 2-bar bottom stepper + left/right carousel arrows between Step 1 and Step 2.
// - Step 1 (`lifecycle`): 4-stage ADLC flywheel card (`Build`, `Evaluate`, `Ship`, `Operate`) + loop row + optional zero-agent CLI snippet.
// - Step 2 (`metrics`): lists the 7 Home key metrics (4 defaults on) with checkmarks and drag/keyboard reordering, committing to `overviewKeyMetricsStore('builder')` on Get started.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useRealMotionInSuite } from '../../../../test/motion.ts';
import AccModeOnboardingDefault, { ModeOnboarding } from '../ModeOnboarding.tsx';
import { ONB_HOME_METRIC_IDS } from '../HomeMetricsList.tsx';
import {
  completeOnboarding,
  getOnboardMode,
  isOnboarded,
  resetOnboarding,
  useOnboardingSession,
} from '../../../platform/onboarding/onboardingSession.ts';
import { BUILDER_FLEET_KPI_DEFAULTS } from '../../../platform/metrics/fleetKpis.ts';
import { overviewKeyMetricsStore, resetKeyMetricsForTests } from '../../../platform/shared/keyMetricsStore.ts';
import {
  ACC_HV2_EMPTY_COMMAND,
  ACC_ONB_CONTINUE,
  ACC_ONB_METRICS_LINE,
  ACC_ONB_METRICS_MIN_ONE,
  ACC_ONB_METRICS_TITLE,
  ACC_ONB_NEXT_STEP,
  ACC_ONB_NO_AGENTS_LINE,
  ACC_ONB_PREV_STEP,
  ACC_ONB_PRODUCT,
  ACC_ONB_START,
  ACC_ONB_WELCOME_LINE,
} from '../../../copy.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';

const motionFlags = vi.hoisted(() => ({ reduce: false }));
vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>();
  return { ...actual, useReducedMotion: () => motionFlags.reduce };
});

const continueButton = () => screen.getByRole('button', { name: ACC_ONB_CONTINUE }) as HTMLButtonElement;
const startButton = () => screen.getByRole('button', { name: ACC_ONB_START }) as HTMLButtonElement;
const prevArrow = () => document.getElementById('acc-mode-onboarding-prev') as HTMLButtonElement;
const nextArrow = () => document.getElementById('acc-mode-onboarding-next') as HTMLButtonElement;
const stage = () => document.getElementById('acc-mode-onboarding')!;
const listenOnboarded = () => {
  const heard = vi.fn();
  const listen = (e: Event) => heard((e as CustomEvent<{ done?: boolean }>).detail);
  window.addEventListener('acc-onboarded', listen);
  return { heard, stop: () => window.removeEventListener('acc-onboarded', listen) };
};

describe('ModeOnboarding (linear 2-step flow)', () => {
  useRealMotionInSuite();
  beforeEach(() => {
    window.localStorage.clear();
    resetKeyMetricsForTests();
    resetOnboarding(createFakeHubClient());
  });
  afterEach(() => {
    cleanup();
    resetKeyMetricsForTests();
    window.localStorage.clear();
    motionFlags.reduce = false;
    delete document.documentElement.dataset.accOnboarding;
  });

  it('exports the component as default and named', () => {
    expect(AccModeOnboardingDefault).toBe(ModeOnboarding);
  });

  it('renders Step 1 cleanly: mascot mark, ONE h1 hero title, ADLC flywheel, enabled Continue, and minimal 2-bar stepper', () => {
    render(<ModeOnboarding onDone={() => {}} />);
    const s = stage();
    expect(s.tagName).toBe('SECTION');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(s.hasAttribute('aria-modal')).toBe(false);
    expect(document.documentElement.dataset.accOnboarding).toBe('open');

    // Exactly ONE heading on Step 1 (`h1` hero text).
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: ACC_ONB_PRODUCT }).id).toBe(s.getAttribute('aria-labelledby'));
    expect(document.getElementById(s.getAttribute('aria-describedby')!)!.textContent).toBe(ACC_ONB_WELCOME_LINE);

    // 4 ADLC stages + LifecycleRing right on Step 1 (loop footer row omitted).
    expect(document.querySelector('[data-lifecycle-ring]')).not.toBeNull();
    expect(document.querySelectorAll('[data-ring-segment]')).toHaveLength(4);
    const stageRows = [...document.querySelectorAll('[data-onb-stage-row]')].map((el) =>
      el.getAttribute('data-onb-stage-row'),
    );
    expect(stageRows).toEqual(['Build', 'Evaluate', 'Ship', 'Operate']);
    expect(document.querySelector('[data-onb-improve-loop]')).toBeNull();

    const lockup = document.querySelector<HTMLElement>('[data-onb-lockup]')!;
    expect(lockup.querySelector('svg[data-acc-brand-mascot]')).not.toBeNull();
    expect(continueButton().disabled).toBe(false);
    expect(nextArrow().disabled).toBe(false);
    expect(nextArrow().getAttribute('aria-label')).toBe(ACC_ONB_NEXT_STEP);
    expect(prevArrow().disabled).toBe(true);

    // Minimal thin 2-bar stepper sits at the bottom.
    expect(screen.queryByRole('button', { name: /skip/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^back$/i })).toBeNull();
    const bars = [...document.querySelectorAll<HTMLElement>('[data-onb-step-bar]')];
    expect(bars).toHaveLength(2);
    expect(bars.map((b) => b.getAttribute('data-active'))).toEqual(['true', 'false']);
    expect(document.getElementById('acc-mode-onboarding-step-1')?.getAttribute('aria-current')).toBe('step');

    const stepper = document.querySelector<HTMLElement>('[data-onb-stepper]')!;
    expect(stepper.className).toMatch(/\bfixed\b.*\bbottom-7\b/);
    expect(prevArrow().className).toMatch(/\bfixed\b.*\btop-1\/2\b/);
    expect(nextArrow().className).toMatch(/\bfixed\b.*\btop-1\/2\b/);

    const sub = document.querySelector<HTMLElement>('[data-onb-line]')!;
    expect(sub.className).toContain('max-w-[860px]');
    expect(sub.className).not.toContain('balance');
  });

  it('draws the backdrop with no blur and no scale: without WebGL, a surface veil and four still mesh fields that fade in place', () => {
    render(<ModeOnboarding onDone={() => {}} />);
    const veil = document.querySelector<HTMLElement>('[data-acc-welcome-veil]')!;
    expect(veil.className).toMatch(/\bacc-welcome-veil\b/);
    expect(veil.className).not.toMatch(/bg-ui-black|backdrop-blur/);
    const mesh = document.querySelector<HTMLElement>('[data-acc-welcome-mesh]')!;
    expect(mesh.dataset.accWelcomeRenderer).toBe('css');
    const fields = [...mesh.querySelectorAll<HTMLElement>('[data-acc-welcome-field]')];
    expect(fields.map((f) => f.dataset.accWelcomeField)).toEqual(['tl', 'tr', 'br', 'bl']);
    expect(`${mesh.style.filter}${veil.style.filter}`).toBe('');
  });

  it('moves focus to the onboarding stage and makes the shell inert while open, then clears both on unmount', () => {
    const frame = document.createElement('div');
    frame.setAttribute('data-acc-frame', '');
    const canvas = document.createElement('div');
    canvas.setAttribute('data-acc-canvas', '');
    const title = document.createElement('h1');
    canvas.appendChild(title);
    frame.appendChild(canvas);
    document.body.appendChild(frame);
    const view = render(<ModeOnboarding onDone={() => {}} />);
    expect(frame.hasAttribute('inert')).toBe(true);
    expect(document.activeElement).toBe(stage());
    view.unmount();
    expect(frame.hasAttribute('inert')).toBe(false);
    expect(document.documentElement.dataset.accOnboarding).toBeUndefined();
    expect(document.activeElement).toBe(title);
    frame.remove();
  });

  it('shows the CLI create command inline on Step 1 when the hub has zero agents', () => {
    render(<ModeOnboarding onDone={() => {}} hasAgents={false} />);
    expect(document.querySelector('[data-onb-no-agents]')).not.toBeNull();
    expect(screen.getByText(ACC_ONB_NO_AGENTS_LINE)).toBeTruthy();
    expect(stage().textContent).toContain(ACC_HV2_EMPTY_COMMAND);
  });

  it('navigates Step 1 <-> Step 2 via arrows and stepper bars, and commits selected/reordered Home metrics on Get started', async () => {
    motionFlags.reduce = true;
    const onDone = vi.fn();
    const { heard, stop } = listenOnboarded();
    const view = render(<ModeOnboarding onDone={onDone} />);

    // Jump to Step 2 via next arrow.
    fireEvent.click(nextArrow());
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: ACC_ONB_METRICS_TITLE })).toBeTruthy(),
    );
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getByText(ACC_ONB_METRICS_LINE)).toBeTruthy();
    expect(prevArrow().disabled).toBe(false);
    expect(prevArrow().getAttribute('aria-label')).toBe(ACC_ONB_PREV_STEP);
    expect(nextArrow().disabled).toBe(true);
    expect(
      [...document.querySelectorAll<HTMLElement>('[data-onb-step-bar]')].map((b) => b.getAttribute('data-active')),
    ).toEqual(['false', 'true']);

    // All 7 metrics render with the 4 defaults checked and solid opaque surfaces.
    const rowEls = () => [...document.querySelectorAll<HTMLElement>('[data-onb-metric-row]')];
    const rows = () => rowEls().map((r) => r.getAttribute('data-onb-metric-row'));
    expect(rows()).toEqual([...ONB_HOME_METRIC_IDS]);
    for (const rowEl of rowEls()) {
      expect(rowEl.firstElementChild?.hasAttribute('data-onb-metric-icon')).toBe(true);
      expect(rowEl.lastElementChild?.querySelector('[data-onb-metric-check-slot]')).not.toBeNull();
      const grip = rowEl.querySelector<HTMLElement>('[data-onb-metrics-grip]')!;
      expect(grip.className).toContain('text-ui-on-surface');
      expect(rowEl.className).toContain('bg-ui-surface-bright');
      expect(rowEl.className).not.toContain('ui-state-layer');
    }
    const checkedIds = () =>
      rowEls()
        .filter((r) => r.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked)
        .map((r) => r.getAttribute('data-onb-metric-row'));
    expect(checkedIds()).toEqual([...BUILDER_FLEET_KPI_DEFAULTS]);

    // Unchecking all metrics shows alert and disables Get started.
    for (const id of BUILDER_FLEET_KPI_DEFAULTS) {
      fireEvent.click(document.getElementById(`acc-mode-onboarding-metric-${id}`)!);
    }
    expect(startButton().disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe(ACC_ONB_METRICS_MIN_ONE);
    // Still unsaved until Get started is clicked.
    expect(overviewKeyMetricsStore('builder').get()).toBeNull();

    // Check spend and errors, reorder spend above active, and go back then forward to confirm draft persists.
    fireEvent.click(document.getElementById('acc-mode-onboarding-metric-errors')!);
    fireEvent.click(document.getElementById('acc-mode-onboarding-metric-spend')!);
    expect(startButton().disabled).toBe(false);

    const spendGrip = document.getElementById('acc-mode-onboarding-metric-move-spend')!;
    fireEvent.keyDown(spendGrip, { key: 'ArrowUp' });
    fireEvent.keyDown(spendGrip, { key: 'ArrowUp' });
    fireEvent.keyDown(spendGrip, { key: 'ArrowUp' });
    expect(rows().indexOf('spend')).toBeLessThan(rows().indexOf('errors'));

    fireEvent.click(prevArrow());
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: ACC_ONB_PRODUCT })).toBeTruthy());
    fireEvent.click(document.getElementById('acc-mode-onboarding-step-2')!);
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: ACC_ONB_METRICS_TITLE })).toBeTruthy(),
    );
    expect(checkedIds()).toEqual(['spend', 'errors']);

    fireEvent.click(startButton());
    view.unmount();
    expect(overviewKeyMetricsStore('builder').get()).toEqual(['spend', 'errors']);
    expect(isOnboarded()).toBe(true);
    expect(getOnboardMode()).toBe('done');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    stop();
  });

  it('preserves unshown stored keys when committing Home metrics from Step 2', async () => {
    motionFlags.reduce = true;
    overviewKeyMetricsStore('builder').set(['active', 'custom_extra']);
    render(<ModeOnboarding onDone={() => {}} />);
    fireEvent.click(continueButton());
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: ACC_ONB_METRICS_TITLE })).toBeTruthy(),
    );
    fireEvent.click(document.getElementById('acc-mode-onboarding-metric-tokens')!);
    fireEvent.click(startButton());
    expect(overviewKeyMetricsStore('builder').get()).toEqual(['active', 'tokens', 'custom_extra']);
  });

  it('Escape completes onboarding without overwriting saved Home metrics; clicking the veil does nothing', async () => {
    overviewKeyMetricsStore('builder').set(['tokens', 'spend']);
    const onDone = vi.fn();
    render(<ModeOnboarding onDone={onDone} />);
    fireEvent.click(document.querySelector('[data-acc-welcome-veil]')!);
    expect(onDone).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(isOnboarded()).toBe(true);
    expect(overviewKeyMetricsStore('builder').get()).toEqual(['tokens', 'spend']);
  });

  it('glides `[data-onb-lockup]` smoothly into Home’s `[data-adk-page-hero]` coordinates during the wipe', async () => {
    const rafs: FrameRequestCallback[] = [];
    const spy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafs.push(cb);
      return rafs.length;
    });
    const hero = document.createElement('h1');
    hero.setAttribute('data-adk-page-hero', '');
    vi.spyOn(hero, 'getBoundingClientRect').mockReturnValue({
      x: 560,
      y: 77,
      left: 560,
      top: 77,
      right: 952,
      bottom: 241,
      width: 392,
      height: 164,
      toJSON: () => ({}),
    });
    document.body.appendChild(hero);

    render(<ModeOnboarding onDone={() => {}} />);
    fireEvent.click(continueButton());
    await waitFor(() => expect(document.querySelector('[data-onb-pane="lifecycle"]')).toBeNull());
    const lockup = document.querySelector<HTMLElement>('[data-onb-lockup]')!;
    vi.spyOn(lockup, 'getBoundingClientRect').mockReturnValue({
      x: 560,
      y: 239,
      left: 560,
      top: 239,
      right: 952,
      bottom: 351,
      width: 392,
      height: 112,
      toJSON: () => ({}),
    });

    const t0 = performance.now();
    fireEvent.click(startButton());
    expect(rafs.length).toBeGreaterThan(0);

    rafs[rafs.length - 1]!(t0 + 200);
    expect(lockup.style.transform).toMatch(/^translate3d\(0px, -\d+(\.\d+)?px, 0\)$/);

    rafs[rafs.length - 1]!(t0 + 800);
    expect(lockup.style.transform).toBe('translate3d(0px, -162px, 0)');

    hero.remove();
    spy.mockRestore();
  });

  it('staggers the hero title, subtext, body and CTA 8px low with a 4px soft blur; under reduced motion it renders settled', () => {
    render(<ModeOnboarding onDone={() => {}} />);
    const slots = [
      document.querySelector<HTMLElement>('[data-onb-hero-title]')!,
      document.querySelector<HTMLElement>('[data-onb-line]')!,
      document.querySelector<HTMLElement>('[data-onb-builder-body]')!.parentElement!,
      document.querySelector<HTMLElement>('[data-onb-actions]')!,
    ];
    for (const slot of slots) {
      expect(slot.style.opacity).toBe('0');
      expect(slot.style.transform).toBe('translateY(8px)');
      expect(slot.style.filter).toBe('blur(4px)');
    }
    cleanup();
    motionFlags.reduce = true;
    render(<ModeOnboarding onDone={() => {}} />);
    const styled = [...document.querySelectorAll<HTMLElement>('[data-acc-welcome], [data-acc-welcome] *')].filter(
      (el) => !el.closest('[data-lifecycle-ring], [data-acc-brand-mascot]'),
    );
    const inline = styled.filter((el) => el.style.filter || el.style.transform || el.style.opacity);
    expect(inline.map((el) => el.outerHTML.slice(0, 80))).toEqual([]);
  });

  it('slides and fades Step 1 off the canvas to the left and Step 2 in from the right, and Back mirrors it (`[onboarding step slide]`)', async () => {
    const canvas = window.innerWidth;
    render(<ModeOnboarding onDone={() => {}} />);
    fireEvent.click(continueButton());

    expect(document.querySelector<HTMLElement>('[data-onb-step-wrap]')!.className).toMatch(/\bgrid\b/);
    const leaving = document.querySelector<HTMLElement>('[data-onb-pane="lifecycle"][data-onb-leaving]')!;
    const arriving = document.querySelector<HTMLElement>('[data-onb-pane="metrics"]:not([data-onb-leaving])')!;
    for (const pane of [leaving, arriving]) expect(pane.className).toMatch(/\bcol-start-1\b.*\brow-start-1\b/);
    expect(leaving.getAttribute('aria-hidden')).toBe('true');
    expect(leaving.hasAttribute('inert')).toBe(true);
    expect(leaving.querySelector('[data-onb-hero-title]')!.id).toBe('');
    expect(document.querySelectorAll('#acc-mode-onboarding-start')).toHaveLength(1);

    const title = screen.getByRole('heading', { level: 1, name: ACC_ONB_METRICS_TITLE });
    expect(title.id).toBe(stage().getAttribute('aria-labelledby'));
    expect(document.activeElement).toBe(title);
    const slotsOf = (pane: HTMLElement) => [
      pane.querySelector<HTMLElement>('[data-onb-hero-title]')!,
      pane.querySelector<HTMLElement>('[data-onb-line]')!,
      ...pane.querySelectorAll<HTMLElement>('[data-onb-body-stage] > div:not([data-onb-actions])'),
      pane.querySelector<HTMLElement>('[data-onb-actions]')!,
    ];
    expect(slotsOf(arriving)).toHaveLength(4);
    const shiftOf = (el: HTMLElement) => Number(/^translateX\((-?[\d.]+)px\)$/.exec(el.style.transform)?.[1]);
    const arrivingShifts = slotsOf(arriving).map(shiftOf);
    for (const [i, slot] of slotsOf(arriving).entries()) {
      expect(slot.style.opacity).toBe('0');
      expect(arrivingShifts[i]).toBeGreaterThanOrEqual(canvas);
    }
    expect(new Set(arrivingShifts).size).toBeGreaterThan(1);

    const leavingTitle = leaving.querySelector<HTMLElement>('[data-onb-hero-title]')!;
    await waitFor(() => expect(leavingTitle.style.transform).toMatch(/^translateX\(-\d/));
    await waitFor(() => expect(Number(leavingTitle.style.opacity)).toBeLessThan(1));
    await waitFor(() => expect(document.querySelector('[data-onb-pane="lifecycle"]')).toBeNull());

    fireEvent.click(prevArrow());
    const back = document.querySelector<HTMLElement>('[data-onb-pane="lifecycle"]:not([data-onb-leaving])')!;
    expect(slotsOf(back)).toHaveLength(4);
    for (const slot of slotsOf(back)) expect(shiftOf(slot)).toBeLessThanOrEqual(-canvas);
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: ACC_ONB_PRODUCT }));
    const leavingBack = document.querySelector<HTMLElement>('[data-onb-pane="metrics"][data-onb-leaving] [data-onb-hero-title]')!;
    await waitFor(() => expect(leavingBack.style.transform).toMatch(/^translateX\(\d/));
  });

  it('swaps the steps at once under reduced motion, with no travel, and focuses the new heading', () => {
    motionFlags.reduce = true;
    render(<ModeOnboarding onDone={() => {}} />);
    fireEvent.click(continueButton());
    const title = screen.getByRole('heading', { level: 1, name: ACC_ONB_METRICS_TITLE });
    expect(document.activeElement).toBe(title);
    const arriving = document.querySelector<HTMLElement>('[data-onb-pane="metrics"]')!;
    const slots = [
      title,
      arriving.querySelector<HTMLElement>('[data-onb-line]')!,
      arriving.querySelector<HTMLElement>('[data-onb-home-metrics]')!.parentElement!,
      arriving.querySelector<HTMLElement>('[data-onb-actions]')!,
    ];
    const moved = slots.filter((el) => el.style.transform || el.style.opacity || el.style.filter);
    expect(moved.map((el) => el.outerHTML.slice(0, 80))).toEqual([]);
  });

  it('fades the step wrap away in 80ms on Get started, before the radial wipe starts', async () => {
    render(<ModeOnboarding onDone={() => {}} />);
    fireEvent.click(continueButton());
    await waitFor(() => expect(document.querySelector('[data-onb-pane="lifecycle"]')).toBeNull());

    const stepWrap = document.querySelector<HTMLElement>('[data-onb-step-wrap]')!;
    const animMock = { onfinish: null as (() => void) | null } as unknown as Animation;
    const animSpy = vi.fn(() => animMock);
    stepWrap.animate = animSpy;
    fireEvent.click(startButton());
    expect(stepWrap.style.pointerEvents).toBe('none');
    expect(animSpy).toHaveBeenCalledWith(
      [{ opacity: expect.any(String) }, { opacity: 0 }],
      expect.objectContaining({ duration: 80, fill: 'forwards' }),
    );
    expect(typeof animMock.onfinish).toBe('function');
  });
});

describe('onboardingSession completion and reset', () => {
  beforeEach(() => {
    resetOnboarding(createFakeHubClient());
  });

  it('tracks single-pass completion and reset', () => {
    const session = renderHook(() => useOnboardingSession({ pathname: '/' }));
    expect(session.result.current.rawTarget).toEqual({ kind: 'initial' });

    act(() => session.result.current.complete());
    expect(session.result.current.rawTarget).toBeNull();
    expect(isOnboarded()).toBe(true);

    act(() => session.result.current.reset());
    expect(session.result.current.rawTarget).toEqual({ kind: 'initial' });
    expect(getOnboardMode()).toBe('');

    act(() => completeOnboarding({ client: createFakeHubClient() }));
    expect(session.result.current.rawTarget).toBeNull();
  });
});
