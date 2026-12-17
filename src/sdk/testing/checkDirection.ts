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

// checkDirection: a widget's horizontal arrows follow the reading direction. Right to left, ArrowLeft must do what
// ArrowRight does left to right, and the other way around, with only `dir` on an ancestor (no provider). Messages are
// developer-facing (test output), not user copy.

import { SDK_PART_ATTR } from '../core/kernel/attrs.ts';
import { tabbables } from '../core/kernel/dom.ts';
import { press, runDirect, settle, type StepRunner } from './input.ts';

/** Mounts the widget into `host` and returns its unmount. Called once per direction and key. */
export type DirectionMount = (host: HTMLElement) => void | (() => void) | Promise<void | (() => void)>;

export interface CheckDirectionOptions {
  /** Wraps each step, like `(step) => act(step)` in a React test. */
  run?: StepRunner;
  /** Puts focus where the check starts. Defaults to the host's first Tab stop, the way Tab enters the widget. */
  start?: (host: HTMLElement) => void;
  /**
   * The state an arrow may change, as a string to compare. Defaults to the ARIA states (`aria-selected`,
   * `aria-checked`, `aria-pressed`, `aria-expanded`, `aria-valuenow`, `aria-valuetext`) and `data-state` of every
   * element in the host, by position.
   */
  snapshot?: (host: HTMLElement) => string;
  /** Throws one error listing every problem instead of returning the report. Defaults to false. */
  throwOnFailure?: boolean;
}

export interface DirectionReport {
  passed: boolean;
  problems: string[];
}

const STATES = ['aria-selected', 'aria-checked', 'aria-pressed', 'aria-expanded', 'aria-valuenow', 'aria-valuetext', 'data-state'];

function defaultSnapshot(host: HTMLElement): string {
  const lines: string[] = [];
  [...host.querySelectorAll('*')].forEach((el, index) => {
    for (const name of STATES) {
      const value = el.getAttribute(name);
      if (value !== null) lines.push(`${index}:${name}=${value}`);
    }
  });
  return lines.join(';');
}

/** Names the focused element by its part, key and text, so the same element in two mounts compares equal. */
function focusName(host: HTMLElement): string {
  const active = host.ownerDocument.activeElement;
  if (!active || !host.contains(active)) return 'nothing in the widget';
  const part = active.getAttribute(SDK_PART_ATTR) ?? active.getAttribute('role') ?? active.localName;
  const key = active.getAttribute('data-key') ?? active.getAttribute('data-value') ?? active.textContent?.trim().slice(0, 40) ?? '';
  return `${part} "${key}"`;
}

interface Outcome {
  focus: string;
  state: string;
}

async function pressIn(mount: DirectionMount, dir: 'ltr' | 'rtl', key: string, options: CheckDirectionOptions): Promise<{ start: Outcome; end: Outcome }> {
  const run = options.run ?? runDirect;
  const snapshot = options.snapshot ?? defaultSnapshot;
  const host = document.createElement('div');
  host.setAttribute('dir', dir);
  document.body.append(host);
  let unmount: void | (() => void) = undefined;
  try {
    await run(async () => {
      unmount = await mount(host);
    });
    await settle(run);
    await run(async () => {
      if (options.start) options.start(host);
      else tabbables(host)[0]?.focus();
    });
    await settle(run);
    const start = { focus: focusName(host), state: snapshot(host) };
    await press(host.ownerDocument, key, run);
    const end = { focus: focusName(host), state: snapshot(host) };
    return { start, end };
  } finally {
    const done = unmount as void | (() => void);
    if (typeof done === 'function') await run(async () => done());
    host.remove();
  }
}

// The page has one focus, so checks take turns.
let running: Promise<unknown> = Promise.resolve();

/**
 * Mounts a widget left to right and right to left, puts focus at its start, and presses each horizontal arrow:
 * ArrowLeft right to left must leave the same focus and state as ArrowRight left to right, and the other way around.
 * Fails too when ArrowRight changes nothing left to right, since there is nothing to compare. Returns a report;
 * `throwOnFailure` throws instead.
 */
export function checkDirection(mount: DirectionMount, options: CheckDirectionOptions = {}): Promise<DirectionReport> {
  const check = running.then(() => compare(mount, options));
  running = check.catch(() => undefined);
  return check;
}

async function compare(mount: DirectionMount, options: CheckDirectionOptions): Promise<DirectionReport> {
  const problems: string[] = [];
  for (const [forward, mirrored] of [
    ['ArrowRight', 'ArrowLeft'],
    ['ArrowLeft', 'ArrowRight'],
  ] as const) {
    const ltr = await pressIn(mount, 'ltr', forward, options);
    const rtl = await pressIn(mount, 'rtl', mirrored, options);
    const moved = ltr.end.focus !== ltr.start.focus || ltr.end.state !== ltr.start.state;
    if (forward === 'ArrowRight' && !moved) {
      problems.push('ArrowRight changes nothing left to right, so there is no direction to check');
      break;
    }
    if (rtl.end.focus !== ltr.end.focus) {
      problems.push(`${mirrored} right to left focuses ${rtl.end.focus}, where ${forward} left to right focuses ${ltr.end.focus}`);
    }
    if (rtl.end.state !== ltr.end.state) {
      problems.push(`${mirrored} right to left leaves state [${rtl.end.state}], where ${forward} left to right leaves [${ltr.end.state}]`);
    }
  }
  const report = { passed: problems.length === 0, problems };
  if (options.throwOnFailure && !report.passed) {
    throw new Error(`checkDirection found ${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  }
  return report;
}
