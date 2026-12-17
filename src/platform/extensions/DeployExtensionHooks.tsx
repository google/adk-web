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

// The Deploy dialog's copy-only extension section: the `commands.override.deploy` agents-cli would run for
// this agent (`deployOverrides.ts`), with "Provided by <extension>", read-only guidance for its declared flags, a
// copyable `agents-cli deploy` command (since the Deploy button only sends core J2 fields), and any
// overrides agents-cli ignores (one override per command). Nothing here names an extension or a field.
import React from 'react';
import { GetCodeSnippet } from '../../ui/shared/GetCodeSnippet.tsx';
import { fill } from '../shared/evalFormat.ts';
import type { ExtensionSpec } from './spec.ts';
import { defaultExtensionSpecs, useExtensions } from './ExtensionHostProvider.tsx';
import {
  deployCliPreview,
  deployInputFields,
  deployOverrideFor,
  overrideInvocation,
  type DeployInputValues,
  type ShadowedOverride,
} from './deployOverrides.ts';
import {
  ADK_DEPLOY_EXT_COMMAND_LABEL,
  ADK_DEPLOY_EXT_COPY_ONLY_NOTE,
  ADK_DEPLOY_EXT_HEADING,
  ADK_DEPLOY_EXT_INPUT_LABEL,
  ADK_DEPLOY_EXT_LOG_OVERRIDE,
  ADK_DEPLOY_EXT_LOG_SHADOWED,
  ADK_DEPLOY_EXT_PROVIDED_BY,
  ADK_DEPLOY_EXT_SHADOWED,
  ADK_DEPLOY_EXT_SHADOWED_ORDER,
  ADK_DEPLOY_EXT_SHADOWED_SCOPE,
} from '../../copy.ts';

const ID = 'adk-deploy-ext';

const shadowedReason = (s: ShadowedOverride) =>
  fill(s.why === 'scope' ? ADK_DEPLOY_EXT_SHADOWED_SCOPE : ADK_DEPLOY_EXT_SHADOWED_ORDER, { winner: s.winner.displayName });

/** The lines the deploy log starts with: which override agents-cli runs, with its flags, and which it ignores. */
export function buildExtensionDeployPreFlightLog(
  app: string,
  values: DeployInputValues = {},
  specs: readonly ExtensionSpec[] = defaultExtensionSpecs(),
): string {
  const { winner, shadowed } = deployOverrideFor(specs, app);
  if (!winner) return '';
  const lines = [
    fill(ADK_DEPLOY_EXT_LOG_OVERRIDE, { extension: winner.extension.id, command: overrideInvocation(winner.entry, values) }),
    ...shadowed.map((s) => fill(ADK_DEPLOY_EXT_LOG_SHADOWED, { extension: s.extension.id, reason: shadowedReason(s) })),
  ];
  return `${lines.join('\n')}\n`;
}

export const DeployExtensionHooks: React.FC<{ app?: string }> = ({ app }) => {
  const extensions = useExtensions();
  const { winner, shadowed } = deployOverrideFor(extensions, app);
  if (!winner) return null;
  const fields = deployInputFields(winner.entry);

  return (
    <div id={ID} className="flex flex-col gap-2 pt-1">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="body-small text-ui-on-surface-variant">{ADK_DEPLOY_EXT_HEADING}</span>
        <span id={`${ID}-provider`} className="body-small text-ui-on-surface">
          {fill(ADK_DEPLOY_EXT_PROVIDED_BY, { extension: winner.extension.displayName })}
        </span>
      </div>
      <p id={`${ID}-note`} className="body-small text-ui-on-surface-variant">
        {ADK_DEPLOY_EXT_COPY_ONLY_NOTE}
      </p>
      {fields.length > 0 && (
        <ul id={`${ID}-flags`} className="flex flex-col gap-1">
          {fields.map((f) => (
            <li key={f.name} id={`${ID}-${f.name}`} className="flex flex-col">
              <span className="body-small text-ui-on-surface">
                {fill(ADK_DEPLOY_EXT_INPUT_LABEL, { title: f.input.title ?? f.name, flag: f.flag })}
              </span>
              {f.input.description && <span className="body-small text-ui-on-surface-variant">{f.input.description}</span>}
            </li>
          ))}
        </ul>
      )}
      <div id={`${ID}-command`}>
        <GetCodeSnippet
          language="shell"
          label={fill(ADK_DEPLOY_EXT_COMMAND_LABEL, { extension: winner.extension.displayName })}
          code={deployCliPreview(winner.entry)}
          wrap
        />
      </div>
      {shadowed.map((s) => (
        <p key={s.extension.id} id={`${ID}-shadowed-${s.extension.id}`} className="body-small text-ui-on-surface-variant">
          {fill(ADK_DEPLOY_EXT_SHADOWED, { extension: s.extension.displayName, reason: shadowedReason(s) })}
        </p>
      ))}
    </div>
  );
};
