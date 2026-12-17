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

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AgentRow } from '../../../hub/index.ts';
import { accRegisterCommandCopied } from '../../../copy.ts';
import {
  CLI_AGENT_NAME_RE,
  catalogProjectOfRow,
  hubAddCommandOrNull,
  hubAddPreviewCommandOrNull,
  toCliAgentName,
} from '../hubAddModel.ts';

const PROJECT = 'acme-sandbox-dev';

const unlisted = (agent: string, overrides: Partial<AgentRow>): AgentRow => ({
  agent,
  target: 'other',
  where: `${PROJECT} / global`,
  project: PROJECT,
  state: 'unlisted',
  state_kind: 'unlisted',
  stage: 'Dev',
  you_can: ['view'],
  registered: true,
  ...overrides,
});

describe('hubAddModel CLI parity and dogfood unregistered rows', () => {
  it('shares the exact CLI agent name regex (and matches record_check.py when ACC_CLI_DIR is set)', () => {
    expect(CLI_AGENT_NAME_RE.source).toBe('^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$');
    const cliDir = process.env.ACC_CLI_DIR;
    if (!cliDir) return;
    const recordCheckPath = resolve(cliDir, 'src/google/agents/cli/hub/record_check.py');
    if (!existsSync(recordCheckPath)) return;
    const source = readFileSync(recordCheckPath, 'utf8');
    const match = /NAME\s*=\s*re\.compile\(r"([^"]+)"\)/.exec(source);
    expect(match).not.toBeNull();
    expect(CLI_AGENT_NAME_RE.source).toBe(match![1]);
  });

  it('preserves valid CLI agent names, slugifies display names, and rejects unsalvageable names', () => {
    expect(toCliAgentName('AGENT_DESIGNER_GENERATED_DO_NOT_DELETE')).toBe('AGENT_DESIGNER_GENERATED_DO_NOT_DELETE');
    expect(toCliAgentName('adk-recipe.01-sandbox-host')).toBe('adk-recipe.01-sandbox-host');
    expect(toCliAgentName('regression_detector')).toBe('regression_detector');
    expect(toCliAgentName('Workspace Agent')).toBe('workspace-agent');
    expect(toCliAgentName('Gemini Enterprise Core Assistant')).toBe('gemini-enterprise-core-assistant');
    expect(toCliAgentName("weird'agent name")).toBe('weird-agent-name');
    expect(toCliAgentName('   ')).toBeNull();
    expect(toCliAgentName('!!!')).toBeNull();

    // Toast copy names the derived --agent slug only when it differs from the display name.
    expect(accRegisterCommandCopied('Workspace Agent', toCliAgentName('Workspace Agent'))).toBe(
      'Copied add command for Workspace Agent (--agent workspace-agent)',
    );
    expect(accRegisterCommandCopied('regression_detector', toCliAgentName('regression_detector'))).toBe(
      'Copied add command for regression_detector',
    );
  });

  it('gates Agent Registry paths and http URLs, and builds CLI-valid commands for dogfood rows', () => {
    // Dogfood row: Agent Registry path (CLI rejects) -> omitted.
    expect(
      hubAddCommandOrNull(
        unlisted('Deep Research', {
          url: `projects/${PROJECT}/locations/global/agents/agentregistry-00000000-0000-0000-5c90-6b8127f3751b`,
        }),
      ),
    ).toBeNull();

    // Dogfood row: https A2A endpoint with multi-word display name -> valid slugified --agent;
    // copied command omits --environment when env is unknown (CLI defaults to dev), preview keeps <env>.
    const workspaceRow = unlisted('Workspace Agent', {
      where: `${PROJECT} / us-east1`,
      url: 'https://workspaceagent.googleapis.com/a2a',
    });
    expect(hubAddCommandOrNull(workspaceRow)).toBe(
      `agents-cli hub add https://workspaceagent.googleapis.com/a2a --agent workspace-agent --catalog-project ${PROJECT}`,
    );
    expect(hubAddPreviewCommandOrNull(workspaceRow)).toBe(
      `agents-cli hub add https://workspaceagent.googleapis.com/a2a --agent workspace-agent --environment <env> --catalog-project ${PROJECT}`,
    );

    // Row with known env includes --environment in both copied and preview commands.
    const stagedRow = unlisted('Workspace Agent', {
      env: 'staging',
      where: `${PROJECT} / us-east1`,
      url: 'https://workspaceagent.googleapis.com/a2a',
    });
    expect(hubAddCommandOrNull(stagedRow)).toBe(
      `agents-cli hub add https://workspaceagent.googleapis.com/a2a --agent workspace-agent --environment staging --catalog-project ${PROJECT}`,
    );
    expect(hubAddPreviewCommandOrNull(stagedRow)).toBe(
      `agents-cli hub add https://workspaceagent.googleapis.com/a2a --agent workspace-agent --environment staging --catalog-project ${PROJECT}`,
    );

    const discoveryUrl =
      'https://discoveryengine.googleapis.com/v1/projects/123456789012/locations/global/collections/default_collection/engines/gemini-enterprise-17782366_1778236651828/assistants/default_assistant/agents/core_assistant/a2a';
    expect(
      hubAddCommandOrNull(
        unlisted('Gemini Enterprise Core Assistant', {
          url: discoveryUrl,
        }),
      ),
    ).toBe(
      `agents-cli hub add ${discoveryUrl} --agent gemini-enterprise-core-assistant --catalog-project ${PROJECT}`,
    );

    // Dogfood row: Agent Runtime reasoning engine with valid uppercase/underscore name -> preserved verbatim.
    expect(
      hubAddCommandOrNull(
        unlisted('AGENT_DESIGNER_GENERATED_DO_NOT_DELETE', {
          target: 'agent_runtime',
          where: `${PROJECT} / us-west1`,
          url: `projects/${PROJECT}/locations/us-west1/reasoningEngines/1406539254716170240`,
        }),
      ),
    ).toBe(
      `agents-cli hub add projects/${PROJECT}/locations/us-west1/reasoningEngines/1406539254716170240 --agent AGENT_DESIGNER_GENERATED_DO_NOT_DELETE --catalog-project ${PROJECT}`,
    );

    // Plain http:// URL is rejected by remote `agents-cli hub add` (membership.py requires https://).
    expect(
      hubAddCommandOrNull(
        unlisted('insecure-bot', {
          url: 'http://bot.example.com/a2a',
        }),
      ),
    ).toBeNull();

    // Name that cannot produce a valid CLI slug -> omitted.
    expect(
      hubAddCommandOrNull(
        unlisted('!!!', {
          target: 'cloud_run',
          url: `projects/${PROJECT}/locations/us-central1/services/bot`,
        }),
      ),
    ).toBeNull();
  });

  it('catalogProjectOfRow filters resource paths and numeric project ids while extracting named ids', () => {
    expect(
      catalogProjectOfRow({
        agent: 'intake',
        target: 'agent_runtime',
        where: 'northstar-prod / us-central1',
        url: 'projects/123456/locations/us-central1/reasoningEngines/9',
        state: 'unlisted',
        stage: 'Dev',
        you_can: [],
      }),
    ).toBe('northstar-prod');
    expect(
      catalogProjectOfRow({
        agent: 'intake',
        target: 'agent_runtime',
        where: 'projects/123456/locations/us-central1/reasoningEngines/9',
        url: 'projects/123456/locations/us-central1/reasoningEngines/9',
        state: 'unlisted',
        stage: 'Dev',
        you_can: [],
      }),
    ).toBeNull();
    expect(
      catalogProjectOfRow({
        agent: 'intake',
        target: 'cloud_run',
        where: 'projects/northstar-prod/locations/us-central1/services/intake',
        url: 'projects/northstar-prod/locations/us-central1/services/intake',
        state: 'unlisted',
        stage: 'Dev',
        you_can: [],
      }),
    ).toBe('northstar-prod');
  });
});
