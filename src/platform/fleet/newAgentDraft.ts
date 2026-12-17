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
 * What the New agent modal holds: the person's picks, what the create sends, and the create itself. The modal
 * opens before the fleet's `new-agent` panel is read, so every value derives from `data` once it is in: nothing here
 * waits for it to mount.
 *
 * Create opens the action tab inside the click (`openActionTab`), which runs `new-agent` and opens the agent's link;
 * the modal waits for its report, then goes to the agent's Overview (or its Identity page when Google access failed).
 * With the tab blocked the create runs here and the link is dropped. A modal closed first stops listening.
 */
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { clearAgentsListCache, hubKeys, type AgentRow, type NewAgentPanelData } from '../../hub/index.ts';
import { ROUTES } from '../../routes.ts';
import { useHubClient } from '../query/index.ts';
import { useAppNavigate } from '../core/state.ts';
import { extensionTabRoute } from '../extensions/routes.ts';
import { useHubHost } from '../shared/capabilitiesStore.ts';
import { detachActionTab, openActionTab, watchActionTab, type ActionTab, type ActionTabReport } from './actionTab.ts';
import { actionFailure, hubReason } from './agentActionsModel.ts';
import {
  AGENT_NAME_RE,
  EMPTY_ACCESS,
  accessActionParams,
  openGoogleAuthSameTab,
  presetsFromAccess,
  teamAgentPrompt,
  validateNewAgentName,
  type GoogleAccessSelection,
  type IdentityChoice,
} from './identityModel.ts';
import {
  ACC_NEW_AGENT_CREATE,
  ACC_NEW_AGENT_FALLBACK_TEMPLATE,
  ACC_NEW_AGENT_RUNTIME_DEFAULT,
  ACC_NEW_AGENT_TITLE,
  ACC_NEW_AGENT_WORKSPACE_SNAPSHOT,
  ACC_NEW_AGENT_WORKSPACE_SNAPSHOT_DESC,
  accNewAgentTabClosed,
  accNewAgentWorkspaceVolume,
  accNewAgentWorkspaceVolumeDesc,
} from '../../copy.ts';

/** The tab closed, or never reported, before the create said what happened. */
class TabGone extends Error {}

/** What the click asked for: later edits, or closing the modal, change none of it. */
interface CreateRequest {
  tab: ActionTab | null;
  name: string;
  params: Record<string, string>;
}

/** A single Workspace storage dropdown option (`snapshot`, `volume:<size>`, or `volume`). */
export interface WorkspaceOption {
  value: string;
  label: string;
  description?: string;
}

function workspaceOptionsFor(selected: NewAgentPanelData['templates'][number] | undefined): WorkspaceOption[] {
  const base: WorkspaceOption[] = [
    {
      value: 'snapshot',
      label: ACC_NEW_AGENT_WORKSPACE_SNAPSHOT,
      description: ACC_NEW_AGENT_WORKSPACE_SNAPSHOT_DESC,
    },
  ];
  if (selected?.workspace !== 'optional') return base;
  const sizes =
    selected.volume_sizes && selected.volume_sizes.length > 0
      ? selected.volume_sizes
      : selected.volume_size
        ? [selected.volume_size]
        : [];
  if (sizes.length === 0) {
    return [
      ...base,
      {
        value: 'volume',
        label: accNewAgentWorkspaceVolume(null),
        description: accNewAgentWorkspaceVolumeDesc(null),
      },
    ];
  }
  return [
    ...base,
    ...sizes.map((size) => ({
      value: `volume:${size}`,
      label: accNewAgentWorkspaceVolume(size),
      description: accNewAgentWorkspaceVolumeDesc(size),
    })),
  ];
}

export interface NewAgentDraft {
  /** The name field's value: the fleet's default name until the person types. */
  name: string;
  setName: (value: string) => void;
  template: string;
  setTemplate: (value: string) => void;
  runtime: string;
  setRuntime: (value: string) => void;
  /** The picked template's runtimes, else the fleet's; one "Deployment default" when it lists none. */
  runtimeOptions: { value: string; label: string }[];
  workspace: string;
  setWorkspace: (value: string) => void;
  workspaceOptions: WorkspaceOption[];
  isVolumeWorkspace: boolean;
  canPickWorkspace: boolean;
  identity: IdentityChoice;
  setIdentity: (value: IdentityChoice) => void;
  access: GoogleAccessSelection;
  setAccess: (value: GoogleAccessSelection) => void;
  buckets: string[];
  setBuckets: (value: string[]) => void;
  nameProblem: string | null;
  overLimit: boolean;
  /** Why the person's Google access could not be read, if it could not. */
  unreadableGa: string | null;
  /** The Team agent prompt, once the name and template make one. */
  promptText: string | null;
  canCopyPrompt: boolean;
  copied: boolean;
  copyPrompt: () => void;
  canCreate: boolean;
  /** The create runs; the fields hold still. */
  creating: boolean;
  /** The name a tab is creating now. */
  opening: string | null;
  submitError: string | null;
  create: () => void;
}

export function useNewAgentDraft(row: AgentRow, data: NewAgentPanelData | null, initialTemplate: string | null): NewAgentDraft {
  const hub = useHubClient();
  const navigate = useAppNavigate();
  const queryClient = useQueryClient();
  const host = useHubHost();

  const [typed, setTyped] = useState<string | null>(null);
  const [templatePick, setTemplatePick] = useState<string | null>(null);
  const [runtimePick, setRuntimePick] = useState<string | null>(null);
  const [workspacePick, setWorkspacePick] = useState<string>('snapshot');
  const [identity, setIdentity] = useState<IdentityChoice>('none');
  const [access, setAccess] = useState<GoogleAccessSelection>(EMPTY_ACCESS);
  const [buckets, setBuckets] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const templates = data?.templates ?? [];
  const runtimes = data?.runtimes ?? [];
  const name = typed ?? data?.default_name ?? '';
  const template =
    templatePick ?? (initialTemplate && templates.some((t) => t.name === initialTemplate) ? initialTemplate : (templates[0]?.name ?? ''));
  const selected = templates.find((t) => t.name === template) ?? templates[0];
  const canPickWorkspace = selected?.workspace === 'optional';
  const workspaceOptions = workspaceOptionsFor(selected);
  const workspace =
    canPickWorkspace && workspaceOptions.some((o) => o.value === workspacePick) ? workspacePick : 'snapshot';
  const isVolumeWorkspace = workspace === 'volume' || workspace.startsWith('volume:');
  const hasMultipleVolumeSizes = (selected?.volume_sizes?.length ?? 0) > 1;
  const selectedVolumeSize = workspace.startsWith('volume:') ? workspace.slice('volume:'.length) : null;
  const labels = new Map(runtimes.map((r) => [r.id, r.label]));
  const allowed = selected?.sandboxes ?? [];
  const listed = allowed.length > 0 ? allowed.map((id) => ({ value: id, label: labels.get(id) ?? id })) : runtimes.map((r) => ({ value: r.id, label: r.label }));
  const baseRuntimeOptions = listed.length > 0 ? listed : [{ value: '', label: ACC_NEW_AGENT_RUNTIME_DEFAULT }];
  const runtimeOptions =
    isVolumeWorkspace && !baseRuntimeOptions.some((r) => r.value === 'gvisor')
      ? [...baseRuntimeOptions, { value: 'gvisor', label: labels.get('gvisor') ?? 'gvisor' }]
      : baseRuntimeOptions;
  // A pick the new template doesn't offer gives way to its first runtime; volume workspaces lock to gvisor.
  const pickedRuntime =
    runtimePick !== null && runtimeOptions.some((r) => r.value === runtimePick) ? runtimePick : (runtimeOptions[0]?.value ?? '');
  const runtime = isVolumeWorkspace ? 'gvisor' : pickedRuntime;

  const effectiveName = name.trim() || data?.default_name || '';
  const nameProblem = data
    ? validateNewAgentName(effectiveName, { defaultName: data.default_name, fleet: data.fleet, takenNames: data.taken_names })
    : null;
  const overLimit = !!data && typeof data.owned === 'number' && typeof data.max_agents === 'number' && data.max_agents > 0 && data.owned >= data.max_agents;
  const presets = presetsFromAccess(access);
  const unreadableGa = data?.grant.unreadable_reason ?? null;
  const blockedUnconfigured = host === 'remote' && identity === 'you' && (!!unreadableGa || !data?.grant.configured);
  const effectiveTemplate = template.trim() || ACC_NEW_AGENT_FALLBACK_TEMPLATE;
  const canCopyPrompt = !!effectiveName && !nameProblem && AGENT_NAME_RE.test(effectiveName) && AGENT_NAME_RE.test(effectiveTemplate);
  const promptText = canCopyPrompt ? teamAgentPrompt(effectiveName, effectiveTemplate, row) : null;

  const createParams = (): Record<string, string> => ({
    name: effectiveName,
    template,
    ...(runtimes.length > 1 && runtime ? { runtime } : {}),
    ...(canPickWorkspace && isVolumeWorkspace
      ? {
          workspace: 'volume',
          ...(hasMultipleVolumeSizes && selectedVolumeSize ? { volume_size: selectedVolumeSize } : {}),
        }
      : {}),
    ...(host === 'remote' && identity === 'you' && presets.length > 0 ? accessActionParams(access, buckets) : {}),
  });

  const refreshAgents = (agent: string) => {
    clearAgentsListCache(queryClient);
    void queryClient.invalidateQueries({ queryKey: hubKeys.agentPanelsAll(agent) });
  };
  const where = { target: row.target, ...(row.fleet ? { fleet: row.fleet } : {}) };
  const goOverview = (agent: string) => navigate(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app: agent, ...where });
  const identityNotice = (agent: string, notice: string) => {
    refreshAgents(agent);
    navigate(extensionTabRoute(row.extension ?? row.target, 'identity'), { app: agent, ...where }, { state: { identityNotice: notice } });
  };

  // The tab still running for this modal; a modal that goes away stops listening and drops the report when it comes.
  const watching = useRef<{ tab: ActionTab; stop: () => void } | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (!watching.current) return;
      watching.current.stop();
      detachActionTab(watching.current.tab);
    };
  }, []);

  const run = useMutation<ActionTabReport, unknown, CreateRequest>({
    mutationFn: async ({ tab, params }) => {
      if (!tab) {
        const result = await hub.runAgentAction(row.agent, 'new-agent', params, { target: row.target, fleet: row.fleet }, undefined, { confirmed: false });
        return { opened: false, text: '', stale: false, created: true, ...(result.url && result.same_tab ? { google: result.url } : {}) };
      }
      return new Promise<ActionTabReport>((resolve, reject) => {
        const stop = watchActionTab(
          tab,
          (report) => {
            watching.current = null;
            resolve(report);
          },
          () => {
            watching.current = null;
            reject(new TabGone());
          },
        );
        watching.current = { tab, stop };
      });
    },
    onMutate: () => setSubmitError(null),
    onSuccess: (report, { name: created }) => {
      if (!mounted.current) return;
      if (report.google && openGoogleAuthSameTab(report.google)) return;
      if (report.created && report.text.startsWith(`created ${created};`)) return identityNotice(created, report.text);
      if (!report.opened && !report.created) {
        setSubmitError(report.text);
        return;
      }
      refreshAgents(created);
      goOverview(created);
    },
    onError: (err, { name: created }) => {
      if (!mounted.current) return;
      // Closed or silent: the create may have run all the same.
      if (err instanceof TabGone) {
        refreshAgents(created);
        setSubmitError(accNewAgentTabClosed(created));
        return;
      }
      const rawReason = hubReason(err);
      if (rawReason.startsWith(`created ${created};`)) return identityNotice(created, rawReason);
      setSubmitError(actionFailure(err, { title: ACC_NEW_AGENT_CREATE }, created || row.agent).message);
    },
  });

  const canCreate =
    identity !== 'team' && templates.length > 0 && !!effectiveName && !nameProblem && !overLimit && !blockedUnconfigured && !run.isPending;

  return {
    name,
    setName: (value) => {
      setTyped(value);
      if (submitError) setSubmitError(null);
    },
    template,
    setTemplate: (value) => {
      setTemplatePick(value);
      const next = templates.find((t) => t.name === value);
      const nextOptions = workspaceOptionsFor(next);
      if (next?.workspace !== 'optional' || !nextOptions.some((o) => o.value === workspacePick)) {
        setWorkspacePick('snapshot');
      }
    },
    runtime,
    setRuntime: setRuntimePick,
    runtimeOptions,
    workspace,
    setWorkspace: setWorkspacePick,
    workspaceOptions,
    isVolumeWorkspace,
    canPickWorkspace,
    identity,
    setIdentity,
    access,
    setAccess,
    buckets,
    setBuckets,
    nameProblem,
    overLimit,
    unreadableGa,
    promptText,
    canCopyPrompt,
    copied,
    copyPrompt: () => {
      if (!promptText) return;
      void Promise.resolve(navigator.clipboard?.writeText(promptText)).catch(() => undefined);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    },
    canCreate,
    creating: run.isPending,
    opening: run.isPending && run.variables?.tab ? run.variables.name : null,
    submitError,
    // Inside the click or the Enter that submits, so no popup blocker stops the tab.
    create: () => {
      if (!canCreate) return;
      const params = createParams();
      const tab = openActionTab({
        agent: row.agent,
        action: 'new-agent',
        title: ACC_NEW_AGENT_TITLE,
        params,
        target: row.target,
        fleet: row.fleet ?? '',
        confirmed: false,
        group: true,
        creates: effectiveName,
      });
      run.mutate({ tab, name: effectiveName, params });
    },
  };
}
