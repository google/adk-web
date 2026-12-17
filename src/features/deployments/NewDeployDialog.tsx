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

import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Icon } from '../../styles/Icons.tsx';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import { Button } from '../../ui/foundation/Button.tsx';
import { CircularProgressIndicator } from '../../ui/progress-indicators/CircularProgressIndicator.tsx';
import { GetCodeSnippet } from '../../ui/shared/GetCodeSnippet.tsx';
import { buildDeployCommand, type DeployCommandOptions } from '../../platform/core/deployCommands.ts';
import { getDeployDefaults } from '../../platform/core/hubMappers.ts';
import { agentId } from '../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { TARGET_LABEL, deploymentName, shortId } from '../../platform/core/format.ts';
import { useHubCapabilitiesVersion } from '../../platform/core/state.ts';
import {
  deployableTargets,
  getTargetCapability,
  hubDefaultRegion,
  targetSupportsDeployOption,
  type CloudRunIngress,
} from '../../hub/index.ts';
import type { AgentSource, DeployTarget, Deployment } from '../../platform/core/adkTypes.ts';
import { fill } from '../../platform/shared/evalFormat.ts';
import { DeployExtensionHooks } from '../../platform/extensions/DeployExtensionHooks.tsx';
import { archetypesFor } from '../../archetypes/registry.ts';
import { RegionField, isValidRegion } from '../../platform/shared/RegionField.tsx';
import { PageStatusMark } from '../../platform/shared/PageFrame.tsx';
import { envKeyOf, envLabelOf, envTierRoleOf, type EnvTierRole } from '../../ui/shared/environment.ts';
import {
  cancelDeployJob,
  dismissDeployJob,
  isDeployJobActive,
  isDeployJobFinished,
  startDeployJob,
  useDeployJob,
} from './deployJobStore.ts';
import {
  ADK_ROW_SPAN,
  ADK_TONAL_ON_DIALOG,
  FormDialog,
  Fact,
  FactField,
  RowCard,
  Rows,
  FormSelectField,
  SwitchRow,
  FormTextField,
} from '../../platform/shared/fields.tsx';
import {
  ACC_DEPLOY_INSTANCE,
  ACC_DEPLOY_INSTANCE_NEW,
  ADK_CLOUD_PROJECT,
  ADK_CLOUD_REGION,
  ADK_DEPLOY_DIALOG_AGENT_IDENTITY,
  ADK_DEPLOY_DIALOG_BODY,
  ADK_DEPLOY_DIALOG_CANCEL,
  ADK_DEPLOY_DIALOG_CANCELLED,
  ADK_DEPLOY_DIALOG_INTERRUPTED,
  ADK_DEPLOY_DIALOG_CANCELLING,
  ADK_DEPLOY_DIALOG_CLI_LABEL,
  ADK_DEPLOY_DIALOG_CLI_NOTE,
  ADK_DEPLOY_DIALOG_CLUSTER,
  ADK_DEPLOY_DIALOG_DISPLAY_NAME,
  ADK_DEPLOY_DIALOG_DISPLAY_NAME_EXISTS,
  ADK_DEPLOY_DIALOG_DISPLAY_NAME_LOCKED_HELP,
  ADK_DEPLOY_DIALOG_DONE,
  ADK_DEPLOY_DIALOG_ENV,
  ADK_DEPLOY_DIALOG_ENV_CUSTOM,
  ADK_DEPLOY_DIALOG_ENV_CUSTOM_HELP,
  ADK_DEPLOY_DIALOG_ENV_CUSTOM_NAME,
  ADK_DEPLOY_DIALOG_FAILED,
  ADK_DEPLOY_DIALOG_GATEWAY,
  ADK_DEPLOY_DIALOG_HIDE,
  ADK_DEPLOY_DIALOG_IAP,
  ADK_DEPLOY_DIALOG_IDENTITY,
  ADK_DEPLOY_DIALOG_INGRESS,
  ADK_DEPLOY_DIALOG_INGRESS_ALL,
  ADK_DEPLOY_DIALOG_INGRESS_INTERNAL,
  ADK_DEPLOY_DIALOG_INGRESS_INTERNAL_GCLB,
  ADK_DEPLOY_DIALOG_LOG_WAIT,
  ADK_DEPLOY_DIALOG_OUTPUT,
  ADK_DEPLOY_DIALOG_RUNNING,
  ADK_DEPLOY_DIALOG_SERVICE,
  ADK_DEPLOY_DIALOG_SERVICE_CREATES_NEW,
  ADK_DEPLOY_DIALOG_SERVICE_UPDATES_EXISTING,
  ADK_DEPLOY_DIALOG_SOURCE,
  ADK_DEPLOY_DIALOG_SOURCE_AT,
  ADK_DEPLOY_DIALOG_SOURCE_COMMIT,
  ADK_DEPLOY_DIALOG_SOURCE_DIRTY,
  ADK_DEPLOY_DIALOG_SOURCE_DIRTY_ONE,
  ADK_DEPLOY_DIALOG_SOURCE_LOCAL,
  ADK_DEPLOY_DIALOG_START,
  ADK_DEPLOY_DIALOG_STARTING,
  ADK_DEPLOY_DIALOG_SUCCEEDED,
  ADK_DEPLOY_DIALOG_SUCCEEDED_WITH_WARNING,
  ADK_DEPLOY_DIALOG_TARGET,
  ADK_DEPLOY_DIALOG_TITLE,
  ADK_DEPLOY_DIALOG_UPDATE_NEW,
  BUTTON_CANCEL,
} from '../../copy.ts';

const ID = 'adk-new-deploy';
const DEFAULT_ENVS: readonly string[] = ['dev', 'staging', 'prod'];
const CUSTOM_ENV = '__custom__';
const ENV_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const NEW = '__new__';
/** Shown in a fact's slot until the deploy defaults arrive, never a guess. */
const PENDING = '–';

/** What the deploy packages: the files on this machine, or the last commit checked out clean. */
type SourceKind = 'local' | 'commit';

/**
 * The line under Source (`AdkSelectField` places children on its box's text inset). Files that aren't committed get the
 * warning mark and the consequence in ink; otherwise the commit the deploy matches, muted.
 */
const SourceNote: React.FC<{ source: AgentSource; kind: SourceKind }> = ({ source, kind }) => {
  const dirty = kind === 'local' && source.changed.length > 0;
  return (
    <p id={`${ID}-source-note`} className="flex gap-2 pt-1 body-small">
      {dirty ? (
        <>
          <span className="-ms-0.5 flex h-[1lh] shrink-0 items-center">
            <Icon size={16} className="text-ui-warning">
              warning
            </Icon>
          </span>
          <span className="min-w-0 text-ui-on-surface">
            {source.changed.length === 1
              ? fill(ADK_DEPLOY_DIALOG_SOURCE_DIRTY_ONE, { file: source.changed[0] })
              : fill(ADK_DEPLOY_DIALOG_SOURCE_DIRTY, { count: source.changed.length })}
          </span>
        </>
      ) : (
        <span className="min-w-0 text-ui-on-surface-variant">
          {fill(ADK_DEPLOY_DIALOG_SOURCE_AT, { commit: source.commit, branch: source.branch, subject: source.subject })}
        </span>
      )}
    </p>
  );
};

export interface NewDeployDialogProps {
  open: boolean;
  onClose: () => void;
  app: string;
  project: string;
  region: string;
  /** The agent's Agent Runtime instances: an Agent Runtime deploy can update one instead of creating another. */
  runtimes: Deployment[];
  /** All known deployments for this agent, used for Cloud Run service-name hints and optimistic navigation. */
  deployments?: readonly Deployment[];
  /** Called immediately once the hub accepts the deploy job (`202`), closing the dialog non-blockingly. */
  onStarted?: (deploymentId: string) => void;
  /** The agent's known/declared environments in promotion/manifest order (falls back to dev, staging, prod when empty). */
  environments?: readonly string[];
  /** Non-prod default environment computed by `agentEnvironmentPlanOf().deployDialogOptions()`, or `null` for custom. */
  defaultEnv?: string | null;
  /** Optional known tier per environment name so direct callers without `defaultEnv` never auto-select a prod-tier env. */
  envTiers?: Readonly<Record<string, EnvTierRole | null>>;
  /** The environment the dialog opens on (a Deploy to Staging link's `deployEnv`), else the first non-prod/dev env. */
  initialEnv?: string | null;
  /** Where the agent already runs, which the dialog opens on, else Agent Runtime. */
  initialTarget?: DeployTarget | null;
}

/**
 * New deploy: the dev UI's deploy dialog in a 583px UI kit dialog.
 * Runs `agents-cli deploy` through `POST /api/v1/agents/{agent}/deploy`,
 * streams job output over SSE (`streamJobEvents`), and keeps running if hidden.
 */
export const NewDeployDialog: React.FC<NewDeployDialogProps> = ({
  open,
  onClose,
  app,
  project,
  region,
  runtimes,
  deployments,
  onStarted,
  environments,
  defaultEnv,
  envTiers,
  initialEnv,
  initialTarget,
}) => {
  const hub = useHubClient();
  const queryClient = useQueryClient();
  const job = useDeployJob(app);
  const running = isDeployJobActive(job);
  const finished = isDeployJobFinished(job);
  const inJobView = !onStarted && (running || finished);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const defaults = useQuery({ queryKey: ['adk', 'deploy-defaults', app], queryFn: () => getDeployDefaults(hub, app), enabled: open && !!app && !inJobView });
  // Undefined while the defaults load (the field holds its place), null when the agent folder isn't in git.
  const git = defaults.data ? (defaults.data.source ?? null) : undefined;
  const [sourceKind, setSourceKind] = useState<SourceKind>('local');
  const trimmedInitial = initialEnv?.trim() || '';
  const presetEnvs = (() => {
    const base = environments && environments.length > 0 ? environments : DEFAULT_ENVS;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of base) {
      const e = raw.trim();
      const key = envKeyOf(e);
      if (e && !seen.has(key)) {
        seen.add(key);
        out.push(e);
      }
    }
    if (trimmedInitial && !out.some((e) => e === trimmedInitial || envKeyOf(e) === envKeyOf(trimmedInitial))) {
      out.push(trimmedInitial);
    }
    return out.length > 0 ? out : [...DEFAULT_ENVS];
  })();
  const tierOfPreset = (e: string): EnvTierRole | null =>
    envTiers && e in envTiers ? (envTiers[e] ?? null) : envTierRoleOf({ env: e });
  const openEnv = trimmedInitial
    ? (presetEnvs.find((e) => e === trimmedInitial) ??
      presetEnvs.find((e) => envKeyOf(e) === envKeyOf(trimmedInitial)) ??
      trimmedInitial)
    : defaultEnv !== undefined
      ? (defaultEnv ?? CUSTOM_ENV)
      : (presetEnvs.find((e) => envKeyOf(e) === 'dev') ??
        presetEnvs.find((e) => tierOfPreset(e) === 'dev') ??
        presetEnvs.find((e) => tierOfPreset(e) !== 'prod') ??
        CUSTOM_ENV);
  useHubCapabilitiesVersion();
  const openTarget = initialTarget ?? 'agent_runtime';
  const [target, setTarget] = useState<DeployTarget>(openTarget);
  const [envChoice, setEnvChoice] = useState<string>(openEnv);
  const [customEnv, setCustomEnv] = useState<string>('');
  const env = envChoice === CUSTOM_ENV ? customEnv.trim() : envChoice;
  // Each opening starts on what the link asked for and where the agent runs (both may arrive after mount).
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const opening = open ? `${openEnv}|${openTarget}` : null;
  if (opening !== openedOn) {
    setOpenedOn(opening);
    if (opening) {
      setEnvChoice(openEnv);
      setCustomEnv('');
      setTarget(openTarget);
      setStarting(false);
      setStartError(null);
    }
  }
  // Null until edited: the server's defaults (the agent's name, service name, region) fill in.
  const [nameDraft, setDisplayName] = useState<string | null>(null);
  const [serviceDraft, setService] = useState<string | null>(null);
  const [regionDraft, setDeployRegion] = useState<string | null>(null);
  const [cluster, setCluster] = useState('adk-cluster');
  const [runtime, setRuntime] = useState<string>(NEW);
  // When existing Agent Runtime instances already exist and "Create a new instance" is selected,
  // leave Display name empty until the user chooses a new name or picks an existing instance above.
  const displayName = nameDraft ?? (runtime === NEW && runtimes.length > 0 ? '' : (defaults.data?.displayName ?? app));
  const service = serviceDraft ?? defaults.data?.serviceName ?? app.replace(/_/g, '-');
  const deployRegion = regionDraft ?? (defaults.data?.manifestRegion || region || hubDefaultRegion(hub));
  const [agentIdentity, setAgentIdentity] = useState(true);
  const [ingress, setIngress] = useState<CloudRunIngress>('all');
  const [iap, setIap] = useState(false);

  const logRef = useRef<HTMLPreElement | null>(null);
  const logText = job?.logLines.join('\n') ?? '';
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logText]);

  const onRuntimeChange = (next: string) => {
    setRuntime(next);
    if (next === NEW) {
      setDisplayName('');
      return;
    }
    const picked = runtimes.find((r) => r.resourceName === next);
    setDisplayName(picked?.displayName ?? null);
  };

  const normalizeRuntimeName = (value: string) => value.trim().toLowerCase().replace(/_/g, '-');
  const normalizedDeployRegion = deployRegion.trim().toLowerCase();
  const normalizedDisplayName = normalizeRuntimeName(displayName);
  const duplicateRuntime =
    target === 'agent_runtime' && runtime === NEW && normalizedDisplayName
      ? runtimes.find(
          (r) =>
            (!normalizedDeployRegion || r.region.trim().toLowerCase() === normalizedDeployRegion) &&
            normalizeRuntimeName(r.displayName ?? '') === normalizedDisplayName,
        )
      : undefined;
  const displayNameError = duplicateRuntime
    ? fill(ADK_DEPLOY_DIALOG_DISPLAY_NAME_EXISTS, {
        name: displayName.trim(),
        region: normalizedDeployRegion || duplicateRuntime.region,
      })
    : undefined;

  const envValid = envChoice !== CUSTOM_ENV || ENV_NAME_RE.test(env);
  const ready =
    // Until the defaults load, the region shown is not the manifest's: a fast click would deploy elsewhere.
    (regionDraft !== null || !defaults.isLoading) &&
    envValid &&
    isValidRegion(deployRegion) &&
    (target === 'agent_runtime'
      ? !!displayName.trim() && !duplicateRuntime
      : target === 'cloud_run'
        ? !!service.trim()
        : !!cluster.trim());

  const effectiveProject = project || defaults.data?.project || '';
  const trimmedService = service.trim();
  const existingCloudRun =
    target === 'cloud_run' && trimmedService
      ? (deployments ?? []).find(
          (d) =>
            d.target === 'cloud_run' &&
            (!effectiveProject || !d.project || d.project === effectiveProject) &&
            d.region.trim().toLowerCase() === normalizedDeployRegion &&
            d.resourceName.split('/').pop()?.toLowerCase() === trimmedService.toLowerCase(),
        )
      : undefined;

  const deployOptions: DeployCommandOptions = {
    env,
    project: effectiveProject || undefined,
    region: normalizedDeployRegion,
    displayName,
    serviceName: service,
    clusterName: cluster,
    agentIdentity,
    ingress,
    iap,
    updateExisting: target === 'agent_runtime' && runtime !== NEW,
    commit: sourceKind === 'commit' ? (git?.commit ?? null) : null,
  };
  const command = buildDeployCommand(app, target, deployOptions);

  const close = () => {
    if (finished && !onStarted) dismissDeployJob(app);
    onClose();
  };

  const start = () => {
    if (!ready || inJobView || starting || running) return;
    if (onStarted) {
      const selectedRuntimeId =
        target === 'agent_runtime' && runtime !== NEW
          ? runtimes.find((r) => r.resourceName === runtime)?.id
          : undefined;
      const defaultOptimisticId = `${agentId(app)}-${env || target}`;
      const hasCollision = (deployments ?? []).some((d) => d.id === defaultOptimisticId);
      const optimisticId =
        selectedRuntimeId ?? existingCloudRun?.id ?? (hasCollision ? `${defaultOptimisticId}-pending` : defaultOptimisticId);
      setStarting(true);
      setStartError(null);
      void startDeployJob({
        client: hub,
        queryClient,
        app,
        target,
        options: deployOptions,
        optimisticDeploymentId: optimisticId,
        onAccepted: () => {
          setStarting(false);
          setStartError(null);
          onStarted(optimisticId);
        },
        onStartError: (message) => {
          setStarting(false);
          setStartError(message);
        },
      });
      return;
    }
    void startDeployJob({
      client: hub,
      queryClient,
      app,
      target,
      options: deployOptions,
    });
  };

  const actions =
    inJobView && running ? (
      <>
        <Button
          key="stop"
          id={`${ID}-stop`}
          type="button"
          variant="on-surface"
          size="ui-small"
          disabled={!job?.jobId || job.cancelling}
          onClick={() => void cancelDeployJob(app)}
        >
          {job?.cancelling ? ADK_DEPLOY_DIALOG_CANCELLING : ADK_DEPLOY_DIALOG_CANCEL}
        </Button>
        <Button key="hide" id={`${ID}-hide`} type="button" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG} onClick={close}>
          {ADK_DEPLOY_DIALOG_HIDE}
        </Button>
      </>
    ) : inJobView && finished ? (
      <Button key="done" id={`${ID}-done`} type="button" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG} onClick={close}>
        {ADK_DEPLOY_DIALOG_DONE}
      </Button>
    ) : (
      <>
        <Button key="cancel" id={`${ID}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={close}>
          {BUTTON_CANCEL}
        </Button>
        <Button
          key="start"
          id={`${ID}-start`}
          type="submit"
          variant="tonal-kit"
          size="ui-small"
          className={ADK_TONAL_ON_DIALOG}
          disabled={!ready || starting || running}
        >
          {starting ? ADK_DEPLOY_DIALOG_STARTING : ADK_DEPLOY_DIALOG_START}
        </Button>
      </>
    );

  return (
    <FormDialog
      id={ID}
      open={open}
      onClose={close}
      title={ADK_DEPLOY_DIALOG_TITLE.replace('{agent}', app)}
      lead={<p>{ADK_DEPLOY_DIALOG_BODY}</p>}
      onSubmit={inJobView ? undefined : start}
      actions={actions}
    >
      {inJobView && job ? (
        <div id={`${ID}-job`} className="flex flex-col gap-3">
          <div id={`${ID}-status`} data-phase={job.phase} role="status" className="flex items-center gap-2 body-medium text-ui-on-surface">
            {running ? (
              <>
                <CircularProgressIndicator isIndeterminate size={18} strokeWidth={2} className="text-[var(--sys-color-accent-fixed)]" />
                <span>{job.phase === 'starting' ? ADK_DEPLOY_DIALOG_STARTING : ADK_DEPLOY_DIALOG_RUNNING}</span>
              </>
            ) : job.phase === 'succeeded' ? (
              job.warning ? (
                <PageStatusMark tone="warning" label={ADK_DEPLOY_DIALOG_SUCCEEDED_WITH_WARNING} />
              ) : (
                <PageStatusMark tone="positive" label={ADK_DEPLOY_DIALOG_SUCCEEDED} />
              )
            ) : job.phase === 'cancelled' ? (
              <PageStatusMark tone="neutral" label={ADK_DEPLOY_DIALOG_CANCELLED} />
            ) : job.phase === 'interrupted' ? (
              <PageStatusMark tone="warning" label={ADK_DEPLOY_DIALOG_INTERRUPTED} />
            ) : (
              <PageStatusMark tone="error" label={ADK_DEPLOY_DIALOG_FAILED} />
            )}
          </div>
          {job.warning && (
            <p id={`${ID}-warning`} role="alert" className="body-small text-ui-on-surface">
              {job.warning}
            </p>
          )}
          {job.error && (
            <p id={`${ID}-error`} className="body-small text-ui-error">
              {job.error}
            </p>
          )}
          <pre
            ref={logRef}
            id={`${ID}-log`}
            aria-label={ADK_DEPLOY_DIALOG_OUTPUT}
            className="scroll-thin h-[260px] overflow-auto whitespace-pre-wrap break-words rounded-large bg-[var(--sys-color-code-background)] px-4 py-3 text-[13px] leading-5 text-[color:var(--sys-color-code-primary-text)]"
            style={{ fontFamily: CODE_FONT_FAMILY }}
          >
            {logText || (running ? ADK_DEPLOY_DIALOG_LOG_WAIT : ADK_DEPLOY_DIALOG_OUTPUT)}
          </pre>
        </div>
      ) : (
        <Rows id={`${ID}-rows`}>
          <FormSelectField
            id={`${ID}-target`}
            label={ADK_DEPLOY_DIALOG_TARGET}
            value={target}
            onChange={(v) => setTarget(v as DeployTarget)}
            options={deployableTargets().map((t) => ({ value: t, label: TARGET_LABEL[t] ?? getTargetCapability(t)?.label ?? t }))}
          />
          <FormSelectField
            id={`${ID}-env`}
            label={ADK_DEPLOY_DIALOG_ENV}
            value={envChoice}
            onChange={setEnvChoice}
            options={[
              ...presetEnvs.map((e) => ({ value: e, label: envLabelOf(e) })),
              { value: CUSTOM_ENV, label: ADK_DEPLOY_DIALOG_ENV_CUSTOM },
            ]}
          />
          {envChoice === CUSTOM_ENV && (
            <FormTextField
              id={`${ID}-env-custom`}
              label={ADK_DEPLOY_DIALOG_ENV_CUSTOM_NAME}
              autoComplete="off"
              spellCheck={false}
              value={customEnv}
              onChange={(e) => setCustomEnv(e.target.value)}
              help={ADK_DEPLOY_DIALOG_ENV_CUSTOM_HELP}
            />
          )}
          <RegionField id={`${ID}-region`} label={ADK_CLOUD_REGION} value={deployRegion} onChange={setDeployRegion} />
          {git !== null && (
            <FormSelectField
              id={`${ID}-source`}
              label={ADK_DEPLOY_DIALOG_SOURCE}
              value={sourceKind}
              onChange={(v) => setSourceKind(v as SourceKind)}
              aria-describedby={git ? `${ID}-source-note` : undefined}
              options={[
                { value: 'local', label: ADK_DEPLOY_DIALOG_SOURCE_LOCAL },
                { value: 'commit', label: fill(ADK_DEPLOY_DIALOG_SOURCE_COMMIT, { commit: git?.commit ?? PENDING }) },
              ]}
            >
              {git && <SourceNote source={git} kind={sourceKind} />}
            </FormSelectField>
          )}
          {target === 'agent_runtime' ? (
            <>
              {runtimes.length > 0 ? (
                <FormSelectField
                  id={`${ID}-runtime`}
                  label={ACC_DEPLOY_INSTANCE}
                  value={runtime}
                  onChange={onRuntimeChange}
                  options={[
                    { value: NEW, label: ADK_DEPLOY_DIALOG_UPDATE_NEW, icon: 'add' },
                    ...runtimes.map((r) => ({ value: r.resourceName, label: `${deploymentName(r)} (${shortId(r.resourceName)})`, icon: 'hub' })),
                  ]}
                />
              ) : (
                <FactField id={`${ID}-runtime`} label={ACC_DEPLOY_INSTANCE}>
                  {ACC_DEPLOY_INSTANCE_NEW}
                </FactField>
              )}
              <FormTextField
                id={`${ID}-name`}
                label={ADK_DEPLOY_DIALOG_DISPLAY_NAME}
                autoComplete="off"
                spellCheck={false}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                disabled={runtime !== NEW}
                error={displayNameError}
                help={runtime !== NEW ? ADK_DEPLOY_DIALOG_DISPLAY_NAME_LOCKED_HELP : undefined}
              />
            </>
          ) : target === 'cloud_run' ? (
            <>
              <FormTextField
                id={`${ID}-service`}
                label={ADK_DEPLOY_DIALOG_SERVICE}
                autoComplete="off"
                spellCheck={false}
                value={service}
                onChange={(e) => setService(e.target.value)}
                help={
                  trimmedService
                    ? fill(
                        existingCloudRun
                          ? ADK_DEPLOY_DIALOG_SERVICE_UPDATES_EXISTING
                          : ADK_DEPLOY_DIALOG_SERVICE_CREATES_NEW,
                        { service: trimmedService },
                      )
                    : undefined
                }
              />
              {targetSupportsDeployOption(target, 'ingress') && (
                <FormSelectField
                  id={`${ID}-ingress`}
                  label={ADK_DEPLOY_DIALOG_INGRESS}
                  value={ingress}
                  onChange={(v) => setIngress(v as CloudRunIngress)}
                  options={[
                    { value: 'all', label: ADK_DEPLOY_DIALOG_INGRESS_ALL },
                    { value: 'internal-and-cloud-load-balancing', label: ADK_DEPLOY_DIALOG_INGRESS_INTERNAL_GCLB },
                    { value: 'internal', label: ADK_DEPLOY_DIALOG_INGRESS_INTERNAL },
                  ]}
                />
              )}
            </>
          ) : (
            <FormTextField
              id={`${ID}-cluster`}
              label={ADK_DEPLOY_DIALOG_CLUSTER}
              autoComplete="off"
              spellCheck={false}
              value={cluster}
              onChange={(e) => setCluster(e.target.value)}
            />
          )}
          {(targetSupportsDeployOption(target, 'agent_identity') || targetSupportsDeployOption(target, 'iap')) && (
            <RowCard id={`${ID}-switches`}>
              {targetSupportsDeployOption(target, 'agent_identity') && (
                <SwitchRow
                  id={`${ID}-agent-identity`}
                  label={ADK_DEPLOY_DIALOG_AGENT_IDENTITY}
                  checked={agentIdentity}
                  onCheckedChange={setAgentIdentity}
                />
              )}
              {targetSupportsDeployOption(target, 'iap') && (
                <SwitchRow id={`${ID}-iap`} label={ADK_DEPLOY_DIALOG_IAP} checked={iap} onCheckedChange={setIap} />
              )}
            </RowCard>
          )}
          {project && (
            <Fact id={`${ID}-project`} label={ADK_CLOUD_PROJECT}>
              {project}
            </Fact>
          )}
          <Fact id={`${ID}-identity`} label={ADK_DEPLOY_DIALOG_IDENTITY}>
            {defaults.data?.identity ?? PENDING}
          </Fact>
          <Fact id={`${ID}-gateway`} label={ADK_DEPLOY_DIALOG_GATEWAY}>
            {defaults.data?.gatewayPolicy ?? PENDING}
          </Fact>
          {/* What the agent's archetype modules ship with it (`ship.deployFields`). */}
          {archetypesFor(app)
            .modules.flatMap((m) => m.ship?.deployFields ?? [])
            .map((field) => (
              <div key={field.id} id={`adk-deploy-${field.id}`} className={`${ADK_ROW_SPAN} flex flex-col gap-0.5 rounded-medium bg-ui-surface-dim px-3 py-2.5`}>
                <span className="body-small font-medium text-ui-on-surface">{field.label}</span>
                {field.summary && <span className="body-small text-ui-on-surface-variant">{field.summary}</span>}
              </div>
            ))}
          <div className={ADK_ROW_SPAN}>
            <DeployExtensionHooks app={app} />
          </div>
          {startError && (
            <p id={`${ID}-error`} role="alert" className={`${ADK_ROW_SPAN} body-small text-ui-error`}>
              {startError}
            </p>
          )}
          <div id={`${ID}-cli`} className={`${ADK_ROW_SPAN} flex flex-col gap-2`}>
            <p id={`${ID}-cli-note`} className="body-small text-ui-on-surface-variant">
              {ADK_DEPLOY_DIALOG_CLI_NOTE}
            </p>
            <GetCodeSnippet language="shell" label={ADK_DEPLOY_DIALOG_CLI_LABEL} code={command} wrap />
          </div>
        </Rows>
      )}
    </FormDialog>
  );
};
