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

import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import type { ActivityRow } from '../../../hub/activityFeed.ts';
import { setActivityFeed, type FeedSnapshot } from '../../../hub/activityStore.ts';
import { ActivityTab } from '../ActivityTab.tsx';
import { row } from './activityFormat.test.ts';
import type { HubClient } from '../../../hub/index.ts';

import { PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const feed = (partial: Pick<FeedSnapshot, 'state' | 'rows'> & Partial<FeedSnapshot>) => {
  const snapshot: FeedSnapshot = { focus: null, frozen: new Map(), ...partial };
  return setActivityFeed({ subscribe: () => () => undefined, getSnapshot: () => snapshot, start: () => () => undefined });
};
const Where = () => <output data-testid="where">{useLocation().pathname + useLocation().search}</output>;
const mount = (ui: React.ReactElement, entry = '/agents/a/inspector?repo=/r/a') =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[entry]}>
        {ui}
        <Where />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
const done = (over: Partial<ActivityRow>) => row({ status: 'passed', exitCode: 0, durationMs: 3000, ...over });

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  setActivityFeed(undefined);
});

describe('Inspector Activity tab', () => {
  const rows = [
    row({ id: 'run', command: 'eval run', agent: 'a', repo: '/r/a' }),
    done({ id: 'mine', command: 'deploy', agent: 'a', repo: '/r/a', commandPath: 'deploy' }),
    done({ id: 'other-repo', command: 'lint other repo', agent: 'a', repo: '/r/b' }),
    done({ id: 'other-agent', command: 'lint other agent', agent: 'b', repo: '/r/c' }),
    done({ id: 'none', command: 'create', agent: null, repo: null }),
  ];
  it('lists only the agent and repo in scope, running commands as Now cards', () => {
    feed({ state: 'live', rows });
    mount(<ActivityTab />, '/agents/a/inspector?repo=/r/a');
    const items = [...document.querySelectorAll('[data-activity-row]')].map((e) => e.getAttribute('data-activity-row'));
    expect(items).toEqual(['run', 'mine']);
    expect(document.querySelector('[data-activity-row="run"]')?.hasAttribute('data-activity-now')).toBe(true);
    expect(document.querySelector('[role="progressbar"]')).toBeNull();
    expect(screen.getByText('Now')).toBeTruthy();
  });
  it('shows the empty state when the agent has no commands', () => {
    feed({ state: 'live', rows });
    mount(<ActivityTab />, '/agents/zzz/inspector?repo=/r/z');
    expect(screen.getByText('No commands yet.')).toBeTruthy();
  });
  it('renders hostile fields as text', () => {
    feed({ state: 'live', rows: [done({ command: '<img src=x onerror=alert(1)>', extension: '<b>x</b>' })] });
    mount(<ActivityTab />, '/agents/a/inspector?repo=/r/a');
    expect(document.querySelector('img, b')).toBeNull();
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy();
  });
  it('does not repeat the agent name when the repo folder shares it, and keeps distinct repo folder names', () => {
    feed({
      state: 'live',
      rows: [
        done({ id: 'same-folder', command: 'eval runs list', agent: 'pirate-r7b-86cf', repo: '/tmp/work/pirate-r7b-86cf' }),
      ],
    });
    const same = mount(<ActivityTab />, '/agents/pirate-r7b-86cf/inspector?repo=/tmp/work/pirate-r7b-86cf');
    const sameText = document.querySelector('[data-activity-row="same-folder"]')!.textContent ?? '';
    expect(sameText.match(/pirate-r7b-86cf/g)).toHaveLength(1);
    same.unmount();

    feed({
      state: 'live',
      rows: [
        done({ id: 'diff-folder', command: 'eval runs list', agent: 'pirate-r7b-86cf', repo: '/tmp/work/monorepo' }),
      ],
    });
    mount(<ActivityTab />, '/agents/pirate-r7b-86cf/inspector?repo=/tmp/work/monorepo');
    const diffText = document.querySelector('[data-activity-row="diff-folder"]')!.textContent ?? '';
    expect(diffText).toContain('pirate-r7b-86cf');
    expect(diffText).toContain('monorepo');
  });
});

describe('Inspector Activity tab links and states (#899, #1267)', () => {
  const repo = '/r/my agent&x';
  const enc = encodeURIComponent(repo);

  it('links an eval row to the agent eval runs and a deploy row to Deployments, with the repo encoded', () => {
    feed({
      state: 'live',
      rows: [
        done({ id: 'e', command: 'eval run', commandPath: 'eval.run', agent: 'a', repo }),
        done({ id: 'd', command: 'deploy', commandPath: 'deploy', agent: 'a', repo }),
        done({ id: 'n', command: 'create', commandPath: 'create', agent: 'a', repo }),
        row({ id: 'c', status: 'cancelled', exitCode: 130, durationMs: 1, agent: 'a', repo }),
        row({ id: 'f', status: 'failed', exitCode: 3, durationMs: 1, agent: 'a', repo }),
        row({ id: 'u', status: 'ended', agent: 'a', repo }),
      ],
    });
    mount(<ActivityTab />, `/agents/a/inspector?repo=${enc}`);
    const link = (id: string, name: string) => document.querySelector(`[data-activity-row="${id}"]`)?.querySelector<HTMLAnchorElement>(`a[aria-label="${name}"]`);
    const evalHref = link('e', 'Open eval runs')!.getAttribute('href')!;
    expect(evalHref).toContain('/agents/a/eval-runs?');
    expect(new URLSearchParams(evalHref.split('?')[1]).get('repo')).toBe(repo);
    expect(link('d', 'Open deployments')!.getAttribute('href')).toContain('/deployments?');
    expect(document.querySelector('[data-activity-row="n"] a')).toBeNull();
    for (const t of ['Canceled', 'exit 3', 'Ended, no result']) expect(document.body.textContent).toContain(t);
    // A plain click navigates in the app; a modified click is left to the browser.
    expect(fireEvent.click(link('e', 'Open eval runs')!, { metaKey: true })).toBe(true);
    fireEvent.click(link('e', 'Open eval runs')!);
    expect(screen.getByTestId('where').textContent).toContain('/eval-runs?');
    expect(enc).toContain('%20');
  });

  it('stops the clock of a frozen running row', () => {
    feed({ state: 'reconnecting', rows: [row({ startedAt: Date.now() - 3_600_000 })], frozen: new Map([['i', Date.now() - 3_600_000 + 5000]]) });
    mount(<ActivityTab />);
    expect(document.querySelector('[data-activity-now]')!.textContent).toContain('5s');
  });

  it('says auto-start is off in hub.yaml when the session says so, and the plain empty state otherwise', async () => {
    const session = (auto_start?: boolean) =>
      { testHubClient = { getSession: async () => ({ schema: 'hub-session/v1', ...(auto_start === undefined ? {} : { activity: { auto_start } }) }) } as unknown as HubClient; }
    feed({ state: 'live', rows: [] });
    session(false);
    const off = mount(<ActivityTab />);
    expect((await screen.findByText(/Auto-start is off/)).textContent).toBe('Auto-start is off in hub.yaml (acc_auto_start: false).');
    off.unmount();
    for (const v of [true, undefined]) {
      session(v);
      const on = mount(<ActivityTab />);
      await new Promise((r) => setTimeout(r, 10));
      expect(screen.getByText('No commands yet.').closest('p')!.textContent).toBe('No commands yet. Run any agents-cli command; AGENTS_CLI_ACC=0 turns this off.');
      on.unmount();
    }
  });

  it('the Activity tab tells an older hub how to update, and waits while connecting', () => {
    feed({ state: 'unsupported', rows: [] });
    const first = mount(<ActivityTab />);
    expect(screen.getByText(/This hub has no activity feed/).textContent).toBe('This hub has no activity feed. Update agents-cli and run agents-cli hub restart.');
    first.unmount();
    feed({ state: 'connecting', rows: [] });
    mount(<ActivityTab />);
    expect(screen.queryByText('No commands yet.')).toBeNull();
  });
});
