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

/** The no-deployment state hides Deploy and its command when the instance is read-only, as Deployments does. */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ADK_DEPLOYMENTS_V2_EMPTY_COMMAND, ADK_PAGE_GO_DEPLOY } from '../../../copy.ts';

import { deriveCapabilities } from '../capabilities.ts';

const mode = vi.hoisted(() => ({ cloudWritesAllowed: true, mode: 'builder' as const, readOnly: false }));
vi.mock('../capabilitiesStore.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../capabilitiesStore.ts')>();
  return {
    ...actual,
    useCapabilities: () =>
      deriveCapabilities({
        host: mode.readOnly ? 'remote' : 'local',
        cloudWrites: mode.cloudWritesAllowed,
      }),
  };
});
vi.mock('../../core/state.ts', () => ({
  useAppNavigate: () => vi.fn(),
  useParams: () => ({ app: 'billing_assistant', params: new URLSearchParams(), update: vi.fn() }),
}));

import { OperateGate } from '../OperateGate.tsx';

const gate = () =>
  render(
    <OperateGate id="gate" app="billing_assistant" connected loading={false} hasDeployments={false}>
      <div />
    </OperateGate>,
  );

describe('AdkOperateGate: no deployments', () => {
  it('offers Go to Deployments as the single CTA where cloud writes are allowed', () => {
    mode.cloudWritesAllowed = true;
    gate();
    expect(screen.getByText(ADK_PAGE_GO_DEPLOY)).toBeTruthy();
    expect(screen.queryByText(ADK_DEPLOYMENTS_V2_EMPTY_COMMAND)).toBeNull();
  });

  it('hides Deploy and offers Clear filter on a read-only instance', () => {
    mode.cloudWritesAllowed = false;
    gate();
    expect(screen.queryByText(ADK_PAGE_GO_DEPLOY)).toBeNull();
    expect(screen.queryByText(ADK_DEPLOYMENTS_V2_EMPTY_COMMAND)).toBeNull();
    expect(screen.getByText('Clear filter')).toBeTruthy();
  });

  it('uses the host tab scene on no-deployments (`[unique tab scenes]`)', () => {
    mode.cloudWritesAllowed = true;
    const { container } = render(
      <OperateGate id="gate" app="billing_assistant" scene="monitoring" connected loading={false} hasDeployments={false}>
        <div />
      </OperateGate>,
    );
    expect(container.querySelector('#gate-no-deployments svg[data-acc-scene="monitoring"]')).toBeTruthy();
  });
});
