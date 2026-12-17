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

// Deployments Logs tab reads only the agent in ?app=: the deployment picker
// offers its deployments only, and every HubClient call names one of them.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import React from 'react';
import { DeploymentsView } from '../../../features/deployments/DeploymentsView.tsx';
import { AGENTS, operateCalls, renderOperate, resetOperateBackend, stubOperateBackend } from './operateFixture.tsx';

const byId = (id: string) => document.getElementById(id);
const scoped = (kind: 'logs') => operateCalls.filter((c) => c.kind === kind);

describe('Logs is one agent only', () => {
  beforeEach(stubOperateBackend);
  afterEach(() => {
    cleanup();
    resetOperateBackend();
  });

  for (const app of AGENTS) {
    it(`Logs reads only ${app}`, async () => {
      renderOperate(`/agents/${app}/deployments?view=logs`, <DeploymentsView />);
      await waitFor(() => expect(byId(`adk-deployment-${app}-run-logs-row-${app}-run-l1`)).toBeTruthy());
      expect(scoped('logs').length).toBeGreaterThan(0);
      for (const call of scoped('logs')) {
        expect(call.agent).toBe(app);
        expect(call.deploymentId.startsWith(`${app}-`)).toBe(true);
      }
    });
  }
});
