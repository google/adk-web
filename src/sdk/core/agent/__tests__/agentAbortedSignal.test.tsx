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

// A signal that is already aborted when `act()` gets it cancels at once. An
// `abort` listener added after the abort never runs, so the step used to wait for a person for the whole timeout,
// holding the queue and a pending approval.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { resetInputTracking } from '../../kernel/inputSource.ts';
import { createAgent, type Agent, type AgentOptions } from '../agent.ts';

const live: Agent[] = [];
const clicked: string[] = [];
afterEach(() => {
  live.splice(0).forEach((agent) => agent.destroy());
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
  clicked.length = 0;
});

const agentOf = (options: AgentOptions = {}) => {
  const agent = createAgent({ announce: false, trusted: () => true, timeout: 300_000, ...options });
  live.push(agent);
  return agent;
};
const tick = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));

// Test fixture names, not product copy.
const PROD = 'Delete prod';
const PLAN = 'Plan';

function Page() {
  return (
    <div data-sdk-pattern="card-stack">
      <button type="button" data-agent-confirm={PROD} aria-label={PROD} onClick={() => clicked.push(PROD)}>
        {PROD}
      </button>
      <button type="button" onClick={() => clicked.push(PLAN)}>
        {PLAN}
      </button>
    </div>
  );
}

const aborted = () => {
  const controller = new AbortController();
  controller.abort();
  return controller.signal;
};

describe('XK-04: an already-aborted signal', () => {
  it('cancels a destructive step at once: no approval waits, nothing is pressed, the queue moves on', async () => {
    render(<Page />);
    const agent = agentOf();
    let result: Awaited<ReturnType<Agent['act']>> | null = null;
    void agent.act({ steps: [{ ref: PROD, action: 'press' }] }, { signal: aborted() }).then((r) => (result = r));
    await tick();
    expect(result).not.toBeNull();
    expect(result!.ok).toBe(false);
    expect(agent.approvals()).toEqual([]);
    expect(clicked).toEqual([]);
    const next = await agent.act({ steps: [{ ref: PLAN, action: 'press' }] });
    expect(next.ok).toBe(true);
    expect(clicked).toEqual([PLAN]);
  });

  it('cancels a step that a `confirm` or an `allow` rule would ask about, without asking', async () => {
    render(<Page />);
    let asked = 0;
    const agent = agentOf({ confirm: () => new Promise<boolean>(() => void asked++), allow: () => new Promise<boolean>(() => void asked++) });
    let result: Awaited<ReturnType<Agent['act']>> | null = null;
    void agent.act({ steps: [{ ref: PROD, action: 'press' }] }, { signal: aborted() }).then((r) => (result = r));
    await tick();
    expect(result).not.toBeNull();
    expect(result!.ok).toBe(false);
    expect(asked).toBe(0);
    expect(clicked).toEqual([]);
  });
});
