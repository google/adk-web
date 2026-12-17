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

// Publish-skill registration dialog: shows the coding-agent prompt and setup command, plus hub add for an unlisted row.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AgentRow } from '../../../hub/index.ts';
import {
  ACC_MGR_HOME_REGISTER_COMMAND,
  ACC_MGR_HOME_REGISTER_DONE,
  ACC_MGR_HOME_REGISTER_LEAD,
  ACC_MGR_HOME_REGISTER_PROMPT,
  REGISTER_TITLE,
  accRegisterBulkPrompt,
  accRegisterSinglePrompt,
} from '../../../copy.ts';
import { RegisterAgentDialog } from '../../../platform/fleet/RegisterAgentDialog.tsx';
import {
  ACC_REGISTER_AGENT_ICON,
  hubAddCommand,
  hubAddPreviewCommandOrNull,
  hubAddScanCommand,
} from '../../../platform/fleet/hubAddModel.ts';

const ROW: AgentRow = {
  agent: 'rogue_service',
  kind: 'agent',
  target: 'cloud_run',
  where: 'acme-prod / us-central1',
  url: 'projects/acme-prod/locations/us-central1/services/rogue-service',
  state: 'unlisted',
  stage: 'Build',
  you_can: [],
};

describe('RegisterAgentDialog (#804)', () => {
  afterEach(cleanup);

  it('uses playlist_add for the Add agent icon and renders bulk prompt, --scan command, and setup command', () => {
    const onClose = vi.fn();
    expect(ACC_REGISTER_AGENT_ICON).toBe('playlist_add');
    render(<RegisterAgentDialog open onClose={onClose} />);
    expect(screen.getByRole('heading', { name: REGISTER_TITLE })).toBeTruthy();
    expect(screen.getByText(ACC_MGR_HOME_REGISTER_LEAD)).toBeTruthy();
    expect(document.getElementById('acc-fleet-register-prompt')?.textContent).toContain(ACC_MGR_HOME_REGISTER_PROMPT);
    expect(document.getElementById('acc-fleet-register-hub-add')?.textContent).toContain(hubAddScanCommand([]));
    expect(document.getElementById('acc-fleet-register-command')?.textContent).toContain(ACC_MGR_HOME_REGISTER_COMMAND);
    fireEvent.click(screen.getByRole('button', { name: ACC_MGR_HOME_REGISTER_DONE }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('scopes the bulk coding-agent prompt and --scan CLI command when one project is discovered', () => {
    const { rerender } = render(<RegisterAgentDialog open projects={['northstar-prod']} onClose={() => undefined} />);
    expect(document.getElementById('acc-fleet-register-prompt')?.textContent).toContain(
      accRegisterBulkPrompt('northstar-prod'),
    );
    expect(document.getElementById('acc-fleet-register-hub-add')?.textContent).toContain(
      'agents-cli hub add --scan --catalog-project northstar-prod --dry-run',
    );

    // Whitespace-only project entries fall back consistently across prompt and command.
    rerender(<RegisterAgentDialog open projects={['   ']} onClose={() => undefined} />);
    expect(document.getElementById('acc-fleet-register-prompt')?.textContent).toContain(accRegisterBulkPrompt(null));
    expect(document.getElementById('acc-fleet-register-hub-add')?.textContent).toContain(hubAddScanCommand([]));
  });

  it('resolves catalog project from where/url via catalogProjectOfRow when row.project is omitted', () => {
    const rowWithoutProject: AgentRow = {
      ...ROW,
      display_name: 'Rogue Service (Prod)',
      where: 'acme-prod / us-central1',
    };
    render(<RegisterAgentDialog open row={rowWithoutProject} onClose={() => undefined} />);
    expect(document.getElementById('acc-fleet-register-prompt')?.textContent).toContain(
      accRegisterSinglePrompt('Rogue Service (Prod)', rowWithoutProject.url!, 'acme-prod'),
    );
  });

  it('includes a single-row coding-agent prompt and pre-filled agents-cli hub add preview with <env>, copying runnable command', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const namedRow: AgentRow = { ...ROW, display_name: 'Rogue Service (Prod)', project: 'acme-prod' };
    render(<RegisterAgentDialog open row={namedRow} onClose={() => undefined} />);
    expect(document.getElementById('acc-fleet-register-prompt')?.textContent).toContain(
      accRegisterSinglePrompt('Rogue Service (Prod)', namedRow.url!, 'acme-prod'),
    );
    const rowEl = document.getElementById('acc-fleet-register-hub-add');
    expect(rowEl?.textContent).toContain(hubAddPreviewCommandOrNull(namedRow));
    expect(rowEl?.textContent).toContain('--environment <env>');
    fireEvent.click(document.getElementById('acc-fleet-register-hub-add-copy')!);
    expect(writeText).toHaveBeenCalledWith(hubAddCommand(namedRow));
    expect(writeText.mock.calls[0]?.[0]).not.toContain('<env>');
  });

  it('omits the direct hub add command when the unlisted row is not registrable by the CLI', () => {
    const registryRow: AgentRow = {
      ...ROW,
      agent: 'Deep Research',
      target: 'other',
      url: 'projects/acme-prod/locations/global/agents/agentregistry-00000000-0000-0000-5c90-6b8127f3751b',
    };
    render(<RegisterAgentDialog open row={registryRow} onClose={() => undefined} />);
    expect(document.getElementById('acc-fleet-register-hub-add')).toBeNull();
  });
});
