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

// Which sections move when they leave or join a view's stack (`sectionMotion.ts`).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SECTION_MOTION_TTL_MS,
  enterSectionAtRest,
  forgetSectionView,
  hasSectionMotion,
  leaveSectionAtRest,
  mountSectionStack,
  noteSectionStore,
  peekSectionLeave,
  rememberSectionStore,
  requestSectionEnter,
  requestSectionExit,
  resetSectionMotion,
  takeSectionJoin,
  takeSectionLeave,
  unmountSectionStack,
} from '../sectionMotion.ts';

const NO_SPEC: ReadonlySet<string> = new Set();
/** Each view's stack, mounted before every case: a request plays only for the stack mounted when it was made. */
const gens: Record<string, number> = {};

beforeEach(() => {
  resetSectionMotion();
  for (const view of ['builder', 'manager', 'ext']) gens[view] = mountSectionStack(view);
});
afterEach(() => vi.useRealTimers());

describe('sectionMotion: which sections move', () => {
  it('moves nothing on its own: a section with no request joins and leaves at rest', () => {
    expect(takeSectionJoin('builder', 'kpis', gens.builder)).toBe(false);
    expect(takeSectionLeave('builder', 'kpis', gens.builder)).toBe(false);
    expect(hasSectionMotion('builder')).toBe(false);
  });

  it('a delete asks for the exit, the Undo for the enter; each request is spent once read', () => {
    requestSectionExit('manager', 'cost');
    expect(hasSectionMotion('manager')).toBe(true);
    expect(peekSectionLeave('manager', 'cost', gens.manager)).toBe(true);
    expect(takeSectionLeave('manager', 'cost', gens.manager)).toBe(true);
    expect(takeSectionLeave('manager', 'cost', gens.manager)).toBe(false);
    requestSectionEnter('manager', 'cost');
    expect(takeSectionJoin('manager', 'cost', gens.manager)).toBe(true);
    expect(takeSectionJoin('manager', 'cost', gens.manager)).toBe(false);
  });

  it('a view seen for the first time moves nothing: first paint, a reload', () => {
    noteSectionStore('builder', ['kpis', 'attention', 'agents'], NO_SPEC);
    expect(takeSectionJoin('builder', 'kpis', gens.builder)).toBe(false);
  });

  it('a section the store gains joins with the enter movement, one it drops leaves with the exit', () => {
    rememberSectionStore('builder', ['kpis', 'agents']);
    noteSectionStore('builder', ['kpis', 'agents', 'cost'], NO_SPEC);
    expect(takeSectionJoin('builder', 'cost', gens.builder)).toBe(true);
    rememberSectionStore('builder', ['kpis', 'agents', 'cost']);
    noteSectionStore('builder', ['kpis', 'agents'], NO_SPEC);
    expect(takeSectionLeave('builder', 'cost', gens.builder)).toBe(true);
  });

  it("the view's own spec arrives and goes at rest (a pinned extension's catalog)", () => {
    rememberSectionStore('ext', []);
    noteSectionStore('ext', ['module-a'], new Set(['module-a']));
    expect(takeSectionJoin('ext', 'module-a', gens.ext)).toBe(false);
  });

  it("the adder's mount at rest and the Edit dialog's Save win over the store's diff", () => {
    rememberSectionStore('manager', ['fleet']);
    enterSectionAtRest('manager', 'cost-2');
    noteSectionStore('manager', ['fleet', 'cost-2'], NO_SPEC);
    expect(takeSectionJoin('manager', 'cost-2', gens.manager)).toBe(false);
    rememberSectionStore('manager', ['fleet', 'cost-2']);
    leaveSectionAtRest('manager', 'cost-2');
    noteSectionStore('manager', ['fleet'], NO_SPEC);
    expect(takeSectionLeave('manager', 'cost-2', gens.manager)).toBe(false);
  });

  // Code review M2: requests do not outlive the stack they were made for.
  it('a request made while no stack of the view is mounted never plays (the toast’s Undo on another tab)', () => {
    unmountSectionStack('manager');
    requestSectionEnter('manager', 'governance');
    const next = mountSectionStack('manager');
    expect(takeSectionJoin('manager', 'governance', next)).toBe(false);
  });

  it('a request made for one stack does not play for the next one', () => {
    requestSectionEnter('manager', 'governance');
    unmountSectionStack('manager');
    const next = mountSectionStack('manager');
    expect(takeSectionJoin('manager', 'governance', next)).toBe(false);
  });

  it('a view whose stacks all left is forgotten: its requests go, and a return is first seen', () => {
    rememberSectionStore('manager', ['fleet']);
    requestSectionExit('manager', 'fleet');
    unmountSectionStack('manager');
    forgetSectionView('manager');
    expect(hasSectionMotion('manager')).toBe(false);
    const next = mountSectionStack('manager');
    // The store changed while the view was away: the first render back diffs against nothing.
    noteSectionStore('manager', ['fleet', 'cost'], NO_SPEC);
    expect(takeSectionJoin('manager', 'cost', next)).toBe(false);
  });

  it('a view is not forgotten while another of its stacks is on the page (a swapped stack)', () => {
    const second = mountSectionStack('manager');
    rememberSectionStore('manager', ['fleet']);
    unmountSectionStack('manager');
    forgetSectionView('manager');
    noteSectionStore('manager', ['fleet', 'cost'], NO_SPEC);
    expect(takeSectionJoin('manager', 'cost', second)).toBe(true);
  });

  it('a request that is never read goes stale', () => {
    vi.useFakeTimers({ toFake: ['performance', 'Date'] });
    requestSectionExit('manager', 'issues');
    vi.advanceTimersByTime(SECTION_MOTION_TTL_MS + 1);
    expect(hasSectionMotion('manager')).toBe(false);
    expect(takeSectionLeave('manager', 'issues', gens.manager)).toBe(false);
  });
});
