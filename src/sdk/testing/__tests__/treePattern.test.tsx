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

// checkPattern's tree rules against the SDK tree demo (all pass, left to right and right to left), a broken tree
// (named rules fail), a nested tree, and a virtualized window of flat rows.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { TreeDemo } from '../../gallery/demos/tree.demo.tsx';
import { checkPattern, supportedPatterns } from '../checkPattern.ts';
import { formatReport } from '../engine.ts';
import { press } from '../input.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const ids = (report: Awaited<ReturnType<typeof checkPattern>>) => report.results.map((result) => result.id);
const failed = (report: Awaited<ReturnType<typeof checkPattern>>) => report.failures.map((result) => result.id);

describe('checkPattern("tree")', () => {
  it('is registered by its file', () => {
    expect(supportedPatterns()).toContain('tree');
  });

  it('passes every rule on the SDK tree demo', async () => {
    render(<TreeDemo />);
    const report = await checkPattern(document.body, 'tree', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(ids(report)).toEqual([
      'tree/tree',
      'tree/name',
      'tree/has-items',
      'tree/items',
      'tree/expanded-state',
      'tree/structure',
      'tree/references',
      'tree/one-tab-stop',
      'tree/arrow-keys',
      'tree/home-end',
      'tree/branch-keys',
      'tree/typeahead',
      'tree/enter-activates',
      'tree/disabled-items',
      'tree/focus-kept',
    ]);
    const skipped = report.results.filter((result) => result.status === 'skip').map((result) => result.id);
    // The demo is a checkbox tree: Space checks, and Enter has no default action on an end item (APG tree view).
    expect(skipped).toEqual(['tree/enter-activates']);
  });

  it('fails the key rules on a tree that handles no keys', async () => {
    document.body.innerHTML = `
      <div role="tree" aria-label="Static">
        <div role="treeitem" tabindex="0" aria-level="1" aria-posinset="1" aria-setsize="2" aria-expanded="true">Alpha</div>
        <div role="treeitem" tabindex="-1" aria-level="2" aria-posinset="1" aria-setsize="1">Child</div>
        <div role="treeitem" tabindex="-1" aria-level="1" aria-posinset="2" aria-setsize="2">Beta</div>
      </div>`;
    const report = await checkPattern(document.body, 'tree');
    expect(failed(report)).toEqual(['tree/arrow-keys', 'tree/home-end', 'tree/branch-keys', 'tree/typeahead']);
  });

  it('passes right to left, where ArrowLeft opens and ArrowRight closes', async () => {
    render(<TreeDemo />);
    await act(async () => screen.getByRole('button', { name: 'Right to left' }).click());
    const report = await checkPattern(document.body, 'tree', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
  });

  it('passes when the first child of the checked branch is itself open, and leaves both open', async () => {
    render(<TreeDemo />);
    const plan = screen.getByRole('treeitem', { name: 'plan' });
    await act(async () => plan.focus());
    await press(document, 'ArrowRight', run);
    expect(plan.getAttribute('aria-expanded')).toBe('true');
    const report = await checkPattern(document.body, 'tree', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(screen.getByRole('treeitem', { name: 'checkout_run' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('treeitem', { name: 'plan' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('checks a disabled item: it takes focus, says so, and Space leaves its check alone', async () => {
    render(<TreeDemo />);
    const tools = screen.getByRole('treeitem', { name: 'tools' });
    await act(async () => tools.focus());
    await press(document, 'ArrowRight', run);
    const guard = screen.getByRole('treeitem', { name: 'guardrail_check' });
    expect(guard.getAttribute('aria-disabled')).toBe('true');
    const report = await checkPattern(document.body, 'tree', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.find((result) => result.id === 'tree/disabled-items')?.message).not.toBe('no disabled items to check');
    expect(guard.getAttribute('aria-checked')).toBe('false');
  });

  it('Space checks a branch, which reads mixed around the refused disabled leaf', async () => {
    render(<TreeDemo />);
    const tools = screen.getByRole('treeitem', { name: 'tools' });
    await act(async () => tools.focus());
    await press(document, ' ', run);
    expect(tools.getAttribute('aria-checked')).toBe('mixed');
    expect(screen.getByRole('treeitem', { name: 'checkout_run' }).getAttribute('aria-checked')).toBe('mixed');
    await press(document, ' ', run);
    expect(tools.getAttribute('aria-checked')).toBe('false');
  });

  it('a lazy branch loads on ArrowRight and hands focus to its first child', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    render(<TreeDemo />);
    const lazy = screen.getByRole('treeitem', { name: 'subagent_refunds' });
    await act(async () => lazy.focus());
    await act(async () => {
      lazy.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    });
    expect(lazy.getAttribute('aria-busy')).toBe('true');
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(1);
    });
    vi.useRealTimers();
    const child = screen.getByRole('treeitem', { name: 'lookup_order' });
    expect(document.activeElement).toBe(child);
    expect(child.getAttribute('aria-level')).toBe('3');
    expect(lazy.hasAttribute('aria-busy')).toBe(false);
  });

  it('names the rules a broken tree fails', async () => {
    document.body.innerHTML = `
      <div role="tree">
        <div role="treeitem" tabindex="0" aria-level="1" aria-posinset="1" aria-setsize="2">Alpha</div>
        <div role="treeitem" tabindex="0" aria-level="2" aria-posinset="1" aria-setsize="1">Child</div>
        <div role="treeitem" tabindex="0" aria-level="1" aria-posinset="3" aria-setsize="2" aria-checked="yes">Beta</div>
        <button>stray</button>
      </div>`;
    const report = await checkPattern(document.body, 'tree');
    expect(failed(report)).toEqual(expect.arrayContaining(['tree/name', 'tree/items', 'tree/expanded-state', 'tree/structure', 'tree/one-tab-stop']));
    expect(report.failures.find((result) => result.id === 'tree/structure')?.message).toContain('outside aria-setsize');
  });

  it('reads a nested tree (items inside groups) without aria-level', async () => {
    document.body.innerHTML = `
      <ul role="tree" aria-label="Files">
        <li role="treeitem" tabindex="0" aria-expanded="true">src
          <ul role="group"><li role="treeitem" tabindex="-1">index.ts</li></ul>
        </li>
        <li role="treeitem" tabindex="-1">README.md</li>
      </ul>`;
    const report = await checkPattern(document.body, 'tree', { skip: ['tree/arrow-keys', 'tree/home-end', 'tree/branch-keys', 'tree/typeahead'] });
    expect(report.failures, formatReport(report)).toEqual([]);
  });

  it('accepts a virtualized window whose rows keep their true set positions', async () => {
    document.body.innerHTML = `
      <div role="tree" aria-label="Spans">
        <div role="treeitem" tabindex="-1" aria-level="2" aria-posinset="41" aria-setsize="1000">row41</div>
        <div role="treeitem" tabindex="0" aria-level="2" aria-posinset="42" aria-setsize="1000">row42</div>
        <div role="treeitem" tabindex="-1" aria-level="2" aria-posinset="43" aria-setsize="1000">row43</div>
      </div>`;
    const report = await checkPattern(document.body, 'tree', { skip: ['tree/arrow-keys', 'tree/home-end', 'tree/branch-keys', 'tree/typeahead'] });
    expect(report.failures, formatReport(report)).toEqual([]);
  });

  it('fails a window whose rows jump or disagree on the set size', async () => {
    document.body.innerHTML = `
      <div role="tree" aria-label="Spans">
        <div role="treeitem" tabindex="0" aria-level="2" aria-posinset="41" aria-setsize="1000">row41</div>
        <div role="treeitem" tabindex="-1" aria-level="2" aria-posinset="44" aria-setsize="999">row44</div>
      </div>`;
    const report = await checkPattern(document.body, 'tree', { skip: ['tree/arrow-keys', 'tree/home-end', 'tree/branch-keys', 'tree/typeahead'] });
    expect(failed(report)).toEqual(['tree/structure']);
  });
});
