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

// Renders a hook, renders it again with changed options, and checks that the new options apply. One shape for the bug
// class "a hook reads its options at mount only" (reviews wave1-xfamily XF-06, wave1-families M3): every SDK hook that
// takes options gets a case per option that can change after mount. No test framework: React's own `act`, so it runs
// under Vitest and in a page.

import { act, createElement, Fragment, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

export interface HookHarness<O, R> {
  /** The hook's result from the latest render. */
  result(): R;
  /** The element the view renders into. */
  host: HTMLElement;
  /** Renders again with these options and waits for effects and microtasks. */
  rerender(options: O): Promise<void>;
  unmount(): Promise<void>;
}

/**
 * Renders `useHook(options)` in a fresh root under `document.body`. `view` turns the result into elements (the items a
 * roving hook binds); without it the hook renders nothing.
 */
export async function renderHookWith<O, R>(useHook: (options: O) => R, options: O, view?: (result: R) => ReactNode): Promise<HookHarness<O, R>> {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  let latest: R | undefined;
  function Probe({ options: current }: { options: O }) {
    const result = useHook(current);
    latest = result;
    return createElement(Fragment, null, view ? view(result) : null);
  }
  const flush = async (fn: () => void) => {
    await act(async () => {
      fn();
      await Promise.resolve();
    });
  };
  await flush(() => root.render(createElement(Probe, { options })));
  return {
    host,
    result: () => latest as R,
    rerender: (next) => flush(() => root.render(createElement(Probe, { options: next }))),
    async unmount() {
      await flush(() => root.unmount());
      host.remove();
    },
  };
}

/** One option that can change after mount: the options of the first render, of the second, and the proof. */
export interface OptionCase<O, R> {
  /** The option's name, for the report. */
  name: string;
  first: O;
  next: O;
  view?: (result: R) => ReactNode;
  /** Runs after the second render (press keys, read attributes) and says whether `next` took effect. */
  applied(harness: HookHarness<O, R>): boolean | Promise<boolean>;
}

export interface OptionReport {
  name: string;
  applied: boolean;
  /** Set when the proof threw. */
  error?: string;
}

/**
 * Renders the hook once per case with `first`, then with `next`, and asks the case whether the new value applied.
 * Returns one entry per case; a test expects every `applied` to be true. Each case gets its own root, unmounted after.
 */
export async function checkOptionsApply<O, R>(useHook: (options: O) => R, cases: readonly OptionCase<O, R>[]): Promise<OptionReport[]> {
  const reports: OptionReport[] = [];
  for (const item of cases) {
    const harness = await renderHookWith(useHook, item.first, item.view);
    try {
      await harness.rerender(item.next);
      reports.push({ name: item.name, applied: await item.applied(harness) });
    } catch (error) {
      reports.push({ name: item.name, applied: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      await harness.unmount();
    }
  }
  return reports;
}

/** The names of the cases whose new option did not apply, for a one-line assertion message. */
export const frozenOptions = (reports: readonly OptionReport[]): string[] =>
  reports.filter((report) => !report.applied).map((report) => (report.error ? `${report.name} (${report.error})` : report.name));
