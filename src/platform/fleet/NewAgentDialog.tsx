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

/**
 * New agent as one modal over the page that opened it, from every entry point: the action
 * runner opens it for a fleet's `new-agent` action, the one whose presentation names the `new-agent` route. The page
 * behind it never changes until a create lands on the new agent.
 *
 * The fleet's `new-agent` panel decides the form. With it: name, template and runtime, the daily budget, and the Google
 * Cloud identity (None, You, Team agent), You's access levels as filled picks. Without it (an extension version that
 * serves no panel): the action's own fields. One dialog holds every state, so the panel's read never swaps the frame.
 */
import React from 'react';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { GetCodeSnippet } from '../../ui/shared/GetCodeSnippet.tsx';
import { OptionCard } from '../../ui/shared/OptionCard.tsx';
import { ACC_CARD_MUTED, ACC_CARD_TEXT, ACC_CARD_TITLE } from '../../ui/shared/card.ts';
import { ACC_CARD_GAP } from '../../ui/shared/calm/calm.ts';
import type { AgentActionSpec, AgentRow, NewAgentPanelData } from '../../hub/index.ts';
import { useAgentPanel } from '../extensions/agentPanelsSource.ts';
import { QueryReadError } from '../extensions/ExtensionReadError.tsx';
import { cliHintFor } from '../extensions/index.ts';
import { fill } from '../shared/evalFormat.ts';
import { ADK_FIELD_LINE_INSET, ADK_ROW_CARD, ADK_ROW_SPAN, ADK_TONAL_ON_DIALOG, FormDialog, FormSelectField, FormTextField, Rows } from '../shared/fields.tsx';
import { useHubHost } from '../shared/capabilitiesStore.ts';
import { ActionParamFields, useActionParams } from './ActionParamFields.tsx';
import { GoogleAccessControls } from './GoogleAccessControls.tsx';
import { useNewAgentDraft, type NewAgentDraft } from './newAgentDraft.ts';
import {
  ACC_GA_NOT_CONFIGURED,
  ACC_GA_NOT_CONFIGURED_CREATE,
  ACC_IDENTITY_GROUP_ARIA,
  ACC_IDENTITY_LOCAL_CMD_LABEL,
  ACC_IDENTITY_LOCAL_LEAD,
  ACC_IDENTITY_NONE_DESC,
  ACC_IDENTITY_NONE_TITLE,
  ACC_IDENTITY_TEAM_DESC,
  ACC_IDENTITY_TEAM_LEAD,
  ACC_IDENTITY_TEAM_PROMPT_LABEL,
  ACC_IDENTITY_TEAM_TAG,
  ACC_IDENTITY_TEAM_TITLE,
  ACC_IDENTITY_UNREADABLE,
  ACC_IDENTITY_YOU_TITLE,
  ACC_NEW_AGENT_COPIED_PROMPT,
  ACC_NEW_AGENT_COPY_PROMPT,
  ACC_NEW_AGENT_CREATE,
  ACC_NEW_AGENT_CREATING,
  ACC_NEW_AGENT_FALLBACK_AGENT_NAME,
  ACC_NEW_AGENT_LOAD_FAILED,
  ACC_NEW_AGENT_LOADING,
  ACC_NEW_AGENT_NAME_HINT,
  ACC_NEW_AGENT_NAME_LABEL,
  ACC_NEW_AGENT_NAME_PLACEHOLDER,
  ACC_NEW_AGENT_NO_TEMPLATES,
  ACC_NEW_AGENT_RUNTIME_LABEL,
  ACC_NEW_AGENT_SECTION_IDENTITY,
  ACC_NEW_AGENT_TEAM_NEED_NAME,
  ACC_NEW_AGENT_TEMPLATE_LABEL,
  ACC_NEW_AGENT_WORKSPACE_LABEL,
  ACC_NEW_AGENT_WORKSPACE_VOLUME_HELP,
  ADK_FLEET_ACTION_DIALOG_TITLE_GROUP,
  BUTTON_CANCEL,
  accIdentityYouDesc,
  accNewAgentBudget,
  accNewAgentOpening,
  accNewAgentOverLimit,
} from '../../copy.ts';

/** The ids every part of the modal takes (`adk-new-agent-name`, `adk-new-agent-opt-you`, ...). */
const ID = 'adk-new-agent';
/** The fleet panel that holds the form's data (`panelBody.new_agent`). */
const NEW_AGENT_PANEL = 'new-agent';

/** A notice inside the You card: what keeps personal access from being set here. */
const YouNotice: React.FC<{ id: string; tone: 'error' | 'neutral'; children: React.ReactNode }> = ({ id, tone, children }) => (
  <div id={id} role={tone === 'error' ? 'alert' : 'status'} className={cn('flex items-start gap-3 rounded-small bg-ui-surface-dim px-4 py-3', ACC_CARD_TEXT)}>
    <Icon size={20} aria-hidden className={cn('shrink-0', tone === 'error' ? 'text-ui-error' : 'text-ui-on-surface-variant')}>
      {tone === 'error' ? 'error' : 'info'}
    </Icon>
    <span>{children}</span>
  </div>
);

/** The form the fleet's panel describes: one stack of rows, the identity a group of its own under them. */
const NewAgentFields: React.FC<{ row: AgentRow; data: NewAgentPanelData; draft: NewAgentDraft }> = ({ row, data, draft }) => {
  const host = useHubHost();
  const locked = draft.creating;
  if (data.templates.length === 0) return <p className={ACC_CARD_MUTED}>{ACC_NEW_AGENT_NO_TEMPLATES}</p>;
  const grantCmd = host === 'local' ? cliHintFor(row, 'grant_access', { agent: draft.name.trim() || ACC_NEW_AGENT_FALLBACK_AGENT_NAME }) : null;
  return (
    <Rows id={`${ID}-fields`}>
      <FormTextField
        id={`${ID}-name`}
        label={ACC_NEW_AGENT_NAME_LABEL}
        value={draft.name}
        placeholder={data.default_name || ACC_NEW_AGENT_NAME_PLACEHOLDER}
        onChange={(e) => draft.setName(e.target.value)}
        maxLength={31}
        error={draft.nameProblem ?? undefined}
        help={ACC_NEW_AGENT_NAME_HINT}
        autoComplete="off"
        spellCheck={false}
        disabled={locked}
      />
      {/* Template beside Runtime: the two picks that set what the agent runs on. */}
      <div data-adk-row="" className={cn(ADK_ROW_SPAN, 'flex flex-col gap-3 sm:flex-row')}>
        <FormSelectField
          id={`${ID}-template`}
          label={ACC_NEW_AGENT_TEMPLATE_LABEL}
          value={draft.template}
          onChange={draft.setTemplate}
          options={data.templates.map((t) => ({ value: t.name, label: t.name, description: t.label }))}
          disabled={locked}
          className="sm:flex-1"
        />
        <FormSelectField
          id={`${ID}-runtime`}
          label={ACC_NEW_AGENT_RUNTIME_LABEL}
          value={draft.runtime}
          onChange={draft.setRuntime}
          options={draft.runtimeOptions}
          disabled={draft.runtimeOptions.length <= 1 || draft.isVolumeWorkspace || locked}
          className="sm:flex-1"
        />
      </div>
      {draft.canPickWorkspace && (
        <FormSelectField
          id={`${ID}-workspace`}
          label={ACC_NEW_AGENT_WORKSPACE_LABEL}
          value={draft.workspace}
          onChange={draft.setWorkspace}
          options={draft.workspaceOptions}
          help={draft.isVolumeWorkspace ? ACC_NEW_AGENT_WORKSPACE_VOLUME_HELP : undefined}
          disabled={locked}
        />
      )}
      {data.budget_usd !== null && (
        <p id={`${ID}-budget`} className={cn(ADK_ROW_SPAN, ADK_FIELD_LINE_INSET, 'body-small text-ui-on-surface-variant')}>
          {accNewAgentBudget(data.budget_usd)}
        </p>
      )}
      {draft.overLimit && (
        <div
          id={`${ID}-over-limit`}
          role="alert"
          className={cn(ADK_ROW_SPAN, 'flex items-start gap-3 rounded-small bg-ui-warning-container px-4 py-3 body-small text-ui-on-surface')}
        >
          <Icon size={20} aria-hidden className="shrink-0 text-ui-warning">
            warning
          </Icon>
          <span>{accNewAgentOverLimit(data.owned!, data.max_agents!)}</span>
        </div>
      )}

      <section id={`${ID}-identity`} aria-labelledby={`${ID}-identity-title`} className={cn(ADK_ROW_SPAN, 'flex flex-col gap-3 pt-3')}>
        <h3 id={`${ID}-identity-title`} className={ACC_CARD_TITLE}>
          {ACC_NEW_AGENT_SECTION_IDENTITY}
        </h3>
        <div role="radiogroup" aria-label={ACC_IDENTITY_GROUP_ARIA} className={cn('grid grid-cols-1 sm:grid-cols-3', ACC_CARD_GAP)}>
          <OptionCard
            id={`${ID}-opt-none`}
            selected={draft.identity === 'none'}
            glyph="block"
            title={ACC_IDENTITY_NONE_TITLE}
            description={ACC_IDENTITY_NONE_DESC}
            disabled={locked}
            onSelect={() => draft.setIdentity('none')}
          />
          <OptionCard
            id={`${ID}-opt-you`}
            selected={draft.identity === 'you'}
            glyph="person"
            title={ACC_IDENTITY_YOU_TITLE}
            description={accIdentityYouDesc(data.email)}
            disabled={locked}
            onSelect={() => draft.setIdentity('you')}
          />
          <OptionCard
            id={`${ID}-opt-team`}
            selected={draft.identity === 'team'}
            glyph="groups"
            title={ACC_IDENTITY_TEAM_TITLE}
            description={ACC_IDENTITY_TEAM_DESC}
            tag={ACC_IDENTITY_TEAM_TAG}
            disabled={locked}
            onSelect={() => draft.setIdentity('team')}
          />
        </div>

        {draft.identity === 'you' && (
          <div id={`${ID}-you-card`} className={cn(ADK_ROW_CARD, 'flex flex-col gap-3')}>
            {host === 'local' ? (
              <>
                <p className={ACC_CARD_MUTED}>{ACC_IDENTITY_LOCAL_LEAD}</p>
                {grantCmd && <GetCodeSnippet language="shell" label={ACC_IDENTITY_LOCAL_CMD_LABEL} code={grantCmd} />}
              </>
            ) : draft.unreadableGa ? (
              <YouNotice id={`${ID}-unreadable`} tone="error">
                {draft.unreadableGa || ACC_IDENTITY_UNREADABLE}
              </YouNotice>
            ) : !data.grant.configured ? (
              <YouNotice id={`${ID}-not-configured`} tone="neutral">
                {data.grant.not_configured_reason ?? ACC_GA_NOT_CONFIGURED} {ACC_GA_NOT_CONFIGURED_CREATE}
              </YouNotice>
            ) : (
              <GoogleAccessControls
                id={`${ID}-ga`}
                picks
                access={draft.access}
                onAccessChange={draft.setAccess}
                buckets={draft.buckets}
                onBucketsChange={draft.setBuckets}
                email={data.email}
                grant={data.grant}
                presetMap={data.preset_map}
              />
            )}
          </div>
        )}

        {draft.identity === 'team' && (
          <div id={`${ID}-team-card`} className={cn(ADK_ROW_CARD, 'flex flex-col gap-3')}>
            <p className={ACC_CARD_TEXT}>{ACC_IDENTITY_TEAM_LEAD}</p>
            {draft.promptText ? (
              <GetCodeSnippet language="text" label={ACC_IDENTITY_TEAM_PROMPT_LABEL} code={draft.promptText} />
            ) : (
              <p id={`${ID}-team-need-name`} className={ACC_CARD_MUTED}>
                {ACC_NEW_AGENT_TEAM_NEED_NAME}
              </p>
            )}
          </div>
        )}
      </section>

      {draft.submitError && (
        <div id={`${ID}-submit-error`} role="alert" className={cn(ADK_ROW_SPAN, 'flex items-start gap-3 rounded-small bg-ui-surface-dim px-4 py-3 body-medium text-ui-error')}>
          <Icon size={20} aria-hidden className="shrink-0">
            error
          </Icon>
          <span>{draft.submitError}</span>
        </div>
      )}
      {draft.opening && (
        <p id={`${ID}-opening`} role="status" className={cn(ADK_ROW_SPAN, ADK_FIELD_LINE_INSET, 'body-medium text-ui-on-surface-variant')}>
          {accNewAgentOpening(draft.opening)}
        </p>
      )}
    </Rows>
  );
};

export const NewAgentDialog: React.FC<{
  /** The fleet's own row: the agent the action runs on. */
  row: AgentRow;
  /** The fleet's `new-agent` action, whose fields the fallback draws. */
  action: AgentActionSpec;
  /** Values the modal opens with: a Templates row's `template`. */
  preset?: Readonly<Record<string, string>>;
  onClose: () => void;
  /** Runs the action with the fallback's values, as the runner runs any action (its tab, its outcome line). */
  onRun: (params: Record<string, string>) => void;
}> = ({ row, action, preset, onClose, onRun }) => {
  const { read } = useAgentPanel(row, NEW_AGENT_PANEL);
  const data = read.data?.panel?.new_agent ?? null;
  const phase = read.isPending ? 'loading' : read.isError ? 'error' : data ? 'form' : 'fallback';
  const draft = useNewAgentDraft(row, data, preset?.template ?? null);
  const fallback = useActionParams(action, preset);

  const submit = () => {
    if (phase === 'form') draft.create();
    else if (phase === 'fallback' && !fallback.blocked) onRun(fallback.body);
  };
  const confirm =
    phase === 'form' && draft.identity === 'team' ? (
      <Button
        id={`${ID}-copy-prompt`}
        type="button"
        variant="tonal-kit"
        size="ui-small"
        className={ADK_TONAL_ON_DIALOG}
        disabled={!draft.canCopyPrompt}
        onClick={draft.copyPrompt}
      >
        {draft.copied ? ACC_NEW_AGENT_COPIED_PROMPT : ACC_NEW_AGENT_COPY_PROMPT}
      </Button>
    ) : (
      <Button
        id={`${ID}-create`}
        type="submit"
        variant="tonal-kit"
        size="ui-small"
        className={ADK_TONAL_ON_DIALOG}
        disabled={phase === 'form' ? !draft.canCreate : phase === 'fallback' ? fallback.blocked : true}
      >
        {draft.creating ? ACC_NEW_AGENT_CREATING : ACC_NEW_AGENT_CREATE}
      </Button>
    );

  return (
    <FormDialog
      id={`${ID}-dialog`}
      open
      onClose={onClose}
      width={800}
      title={fill(ADK_FLEET_ACTION_DIALOG_TITLE_GROUP, { action: action.title, agent: row.agent })}
      onSubmit={submit}
      actions={
        <>
          <Button id={`${ID}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {BUTTON_CANCEL}
          </Button>
          {confirm}
        </>
      }
    >
      {phase === 'loading' ? (
        <p id={`${ID}-loading`} role="status" aria-label={ACC_NEW_AGENT_LOADING} className="body-medium text-ui-on-surface-variant">
          {ACC_NEW_AGENT_LOADING}
        </p>
      ) : phase === 'error' ? (
        <QueryReadError id={`${ID}-error`} error={read.error} fallback={() => ACC_NEW_AGENT_LOAD_FAILED} onRetry={() => void read.refetch()} />
      ) : phase === 'form' ? (
        <NewAgentFields row={row} data={data!} draft={draft} />
      ) : (
        <ActionParamFields id={ID} action={action} params={fallback} />
      )}
    </FormDialog>
  );
};
