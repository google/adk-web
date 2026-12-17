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
 * Dedicated hybrid custom view builder (`/views/:id/edit`): wraps the shared Home `ViewCanvas` (section stack,
 * inline section rename/delete/reorder, 2D card resize, `CardConfigModal`, `AddSectionSlot`) in `PageFrame` +
 * `PanelHost` with full scope controls (agents filter, time range, environment), icon/name editing, and live
 * YAML / A2UI JSON panel editing.
 */
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ROUTES, decodeSegment, viewEditPath } from '../../routes.ts';
import type { FleetMetricsRange } from '../../hub/index.ts';
import { Button } from '../../ui/foundation/Button.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import type { MoreMenuItem } from '../../ui/shared/MoreMenu.tsx';
import { Select, SELECT_ALIGN_END } from '../../sdk/patterns/select/Select.tsx';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import { AsyncSurface } from '../../platform/asyncState/index.ts';
import { useAppNavigate } from '../../platform/core/state.ts';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import { EnvFilter } from '../../platform/shared/EnvPicker.tsx';
import { PageFrame } from '../../platform/shared/PageFrame.tsx';
import { PanelHost, type PanelHostPanel } from '../../platform/shared/PanelHost.tsx';
import { QuietMenuButton, RangeMenu } from '../../platform/shared/RangeMenu.tsx';
import {
  VIEW_ENV_ALL,
  commitDraftView,
  deleteCustomView,
  discardDraftView,
  duplicateView,
  getViewById,
  isDraftView,
  saveCustomView,
  serializeViewYaml,
  setViewEnv,
  updateDraftView,
  useViewEnv,
  useViewEnvironments,
  useViewSections,
  useViewsVersion,
  type ViewScope,
  type ViewSpec,
} from '../../platform/views/index.ts';
import { isListedAgentRow } from '../../platform/fleet/fleetFacts.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import {
  ACC_VIEW_ACTION_BACK_TO_VIEW,
  ACC_VIEW_ACTION_DELETE,
  ACC_VIEW_ACTION_DUPLICATE,
  ACC_VIEW_ACTION_EDIT_YAML,
  ACC_VIEW_ACTION_EXPORT_YAML,
  ACC_VIEW_ACTION_RENAME,
  ACC_VIEW_DIALOG_CANCEL,
  ACC_VIEW_DIALOG_NEW_CREATE,
  ACC_VIEW_DIALOG_YAML_TITLE,
  ACC_VIEW_DRAFT_MIN_SECTIONS,
  ACC_VIEW_NOT_FOUND_BODY,
  ACC_VIEW_NOT_FOUND_TITLE,
  ACC_VIEW_SCOPE_AGENTS_LABEL,
  ACC_VIEW_SCOPE_AGENTS_SEARCH,
  ACC_VIEW_SCOPE_ALL_AGENTS,
  ACC_VIEW_TOAST_YAML_APPLIED,
  ADK_METRICS_RANGE_1D,
  ADK_METRICS_RANGE_1H,
  ADK_METRICS_RANGE_30D,
  ADK_METRICS_RANGE_6H,
  ADK_METRICS_RANGE_7D,
  accViewScopeAgentsSelected,
  accViewTabDuplicated,
} from '../../copy.ts';
import { ViewCanvas } from './ViewCanvas.tsx';
import { DeleteViewDialog, RenameViewDialog } from './viewTabDialogs.tsx';

const mountedDraftMounts = new Map<string, number>();

const LazyViewYamlPanel = React.lazy(() =>
  import('./ViewYamlPanel.tsx').then((m) => ({ default: m.ViewYamlPanel })),
);

const RANGE_OPTIONS: readonly { value: FleetMetricsRange; label: string }[] = [
  { value: '1h', label: ADK_METRICS_RANGE_1H },
  { value: '6h', label: ADK_METRICS_RANGE_6H },
  { value: '1d', label: ADK_METRICS_RANGE_1D },
  { value: '7d', label: ADK_METRICS_RANGE_7D },
  { value: '30d', label: ADK_METRICS_RANGE_30D },
];

export const CustomViewBuilderPage: React.FC = () => {
  const { id: rawId = '' } = useParams();
  const viewId = decodeSegment(rawId);
  useViewsVersion();
  const view = getViewById(viewId);
  const liveSections = useViewSections(viewId);
  const isDraft = isDraftView(viewId);
  const navigate = useAppNavigate();
  const { canWrite } = useCapabilities();
  const hubAgents = useHubAgents({ includeUnlisted: false });
  const availableEnvs = useViewEnvironments();
  const storedEnv = useViewEnv(view ?? { id: viewId, scope: { agents: [], env: VIEW_ENV_ALL, range: '7d' } });
  const committedRef = useRef(false);

  useEffect(() => {
    if (!isDraft) return undefined;
    committedRef.current = false;
    mountedDraftMounts.set(viewId, (mountedDraftMounts.get(viewId) ?? 0) + 1);
    return () => {
      const remaining = Math.max(0, (mountedDraftMounts.get(viewId) ?? 1) - 1);
      if (remaining === 0) mountedDraftMounts.delete(viewId);
      else mountedDraftMounts.set(viewId, remaining);
      if (committedRef.current) return;
      window.setTimeout(() => {
        if (!mountedDraftMounts.has(viewId)) discardDraftView(viewId);
      }, 0);
    };
  }, [isDraft, viewId]);

  const [yamlOpen, setYamlOpen] = useState(false);
  const [yamlSignal, setYamlSignal] = useState(0);
  const [yamlDraft, setYamlDraft] = useState<{ viewId: string; text: string } | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameSeq, setRenameSeq] = useState(0);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [agentQuery, setAgentQuery] = useState('');

  const availableAgents = useMemo(() => {
    const rows = hubAgents.data?.rows ?? [];
    return [...new Set(rows.filter(isListedAgentRow).map((r) => r.agent))].sort();
  }, [hubAgents.data?.rows]);

  const goHome = useCallback(() => {
    navigate(ROUTES.DEV_TOOLS_ADK_HOME, { view: '', app: '', scope: '', tab: '', from: '' });
  }, [navigate]);

  if (!view || view.category !== 'custom') {
    return (
      <PageFrame id="acc-view-builder-missing" title={ACC_VIEW_NOT_FOUND_TITLE} back={{ onClick: goHome }}>
        <AsyncSurface
          id="acc-view-builder-missing-surface"
          view={{ kind: 'empty', reason: 'no-data' }}
          loading={{ label: ACC_VIEW_NOT_FOUND_TITLE }}
          empty={{
            id: 'acc-view-builder-not-found',
            scope: 'page',
            scene: 'agents',
            title: ACC_VIEW_NOT_FOUND_TITLE,
            body: ACC_VIEW_NOT_FOUND_BODY,
            action: { label: ACC_VIEW_ACTION_BACK_TO_VIEW, onClick: goHome },
          }}
        >
          {() => null}
        </AsyncSurface>
      </PageFrame>
    );
  }

  const scope: ViewScope = { ...view.scope, env: storedEnv };
  const editable = canWrite;
  const persistView = (nextSpec: ViewSpec): ViewSpec =>
    isDraft ? (updateDraftView(nextSpec) ?? nextSpec) : saveCustomView(nextSpec);

  const setScope = (nextScope: ViewScope) => {
    if (!editable) return;
    const saved = persistView({ ...view, scope: nextScope });
    setViewEnv(saved, nextScope.env);
  };

  const openViewOnHome = () => {
    navigate(ROUTES.DEV_TOOLS_ADK_HOME, {
      view: view.id,
      env: storedEnv === VIEW_ENV_ALL ? '' : storedEnv,
      app: '',
      scope: '',
      tab: '',
      from: '',
    });
  };

  const handleCancelDraft = () => {
    discardDraftView(view.id);
    navigate(ROUTES.DEV_TOOLS_ADK_NEW_VIEW, { view: '', app: '', scope: '', tab: '', from: '' });
  };

  const handleCommitDraft = () => {
    if (liveSections.length === 0 || !view.name.trim()) return;
    const envToKeep = storedEnv;
    committedRef.current = true;
    const saved = commitDraftView(view.id);
    if (!saved) return;
    setViewEnv(saved, envToKeep);
    toast.show(accViewTabDuplicated(saved.name));
    navigate(ROUTES.DEV_TOOLS_ADK_HOME, {
      view: saved.id,
      env: envToKeep === VIEW_ENV_ALL ? '' : envToKeep,
      app: '',
      scope: '',
      tab: '',
      from: '',
    });
  };

  const openYamlPanel = () => {
    setYamlDraft({ viewId: view.id, text: serializeViewYaml({ ...view, scope }) });
    setYamlOpen(true);
    setYamlSignal((n) => n + 1);
  };

  const handleExportYaml = () => {
    const text = serializeViewYaml({ ...view, scope });
    const blob = new Blob([text], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${view.id || 'custom-view'}.yaml`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleApplyYaml = (parsed: ViewSpec) => {
    const saved = persistView({ ...parsed, id: view.id, category: 'custom' });
    setViewEnv(saved, saved.scope.env);
    setYamlDraft(null);
    toast.show(ACC_VIEW_TOAST_YAML_APPLIED);
  };

  const handleDuplicate = () => {
    const copy = duplicateView(view.id);
    setViewEnv(copy, storedEnv);
    toast.show(accViewTabDuplicated(copy.name));
    navigate(viewEditPath(copy.id), { view: '', app: '', scope: '', tab: '', from: '' });
  };

  const agentOptions = availableAgents.map((a) => ({ value: a, label: a }));
  const agentTriggerLabel =
    scope.agents.length === 0
      ? ACC_VIEW_SCOPE_ALL_AGENTS
      : scope.agents.length === 1
        ? scope.agents[0]!
        : accViewScopeAgentsSelected(scope.agents.length);

  const activeYamlText =
    yamlDraft && yamlDraft.viewId === view.id ? yamlDraft.text : serializeViewYaml({ ...view, scope });

  const yamlPanel: PanelHostPanel | null = yamlOpen
    ? {
        id: `${view.id}-yaml-panel`,
        title: ACC_VIEW_DIALOG_YAML_TITLE,
        body: (
          <Suspense fallback={null}>
            <LazyViewYamlPanel
              id={`${view.id}-yaml-panel`}
              embedded
              allowA2uiToggle
              readOnly={!editable}
              value={activeYamlText}
              onChange={(text) => setYamlDraft({ viewId: view.id, text })}
              fallbackSpec={{ ...view, scope }}
              onApply={editable ? handleApplyYaml : undefined}
            />
          </Suspense>
        ),
      }
    : null;

  const canCreateDraft = liveSections.length > 0 && view.name.trim().length > 0;

  const moreItems: MoreMenuItem[] = [
    { id: 'yaml', label: ACC_VIEW_ACTION_EDIT_YAML, icon: 'code', onSelect: openYamlPanel },
    { id: 'export-yaml', label: ACC_VIEW_ACTION_EXPORT_YAML, icon: 'download', onSelect: handleExportYaml },
    ...(editable
      ? [
          {
            id: 'rename',
            label: ACC_VIEW_ACTION_RENAME,
            icon: 'text_fields',
            onSelect: () => {
              setRenameSeq((n) => n + 1);
              setRenameOpen(true);
            },
          },
          ...(!isDraft
            ? [
                { id: 'duplicate', label: ACC_VIEW_ACTION_DUPLICATE, icon: 'content_copy', onSelect: handleDuplicate },
                {
                  id: 'delete',
                  label: ACC_VIEW_ACTION_DELETE,
                  icon: 'delete',
                  onSelect: () => setDeleteOpen(true),
                },
              ]
            : []),
        ]
      : !isDraft
        ? [{ id: 'duplicate', label: ACC_VIEW_ACTION_DUPLICATE, icon: 'content_copy', onSelect: handleDuplicate }]
        : []),
  ];

  return (
    <PanelHost
      panel={yamlPanel}
      onClosePanel={() => setYamlOpen(false)}
      storageKey="acc.viewBuilderYamlPanelWidth.v1"
      defaultWidth={480}
      openSignal={yamlSignal}
    >
      <PageFrame
        id={`acc-view-builder-${view.id}`}
        title={view.name}
        back={{ onClick: isDraft ? handleCancelDraft : openViewOnHome }}
        onRenameTitle={
          editable
            ? (nextName) => {
                const trimmed = nextName.trim();
                if (trimmed) persistView({ ...view, name: trimmed });
              }
            : undefined
        }
        renameTitleLabel={ACC_VIEW_ACTION_RENAME}
        actions={
          !yamlOpen ? (
            <HeaderIconButton
              id={`${view.id}-yaml-btn`}
              icon="code"
              label={ACC_VIEW_ACTION_EDIT_YAML}
              onClick={openYamlPanel}
            />
          ) : undefined
        }
        controls={
          <>
            <Select
              id={`${view.id}-agents-filter`}
              label={ACC_VIEW_SCOPE_AGENTS_LABEL}
              multiple
              value={scope.agents}
              options={agentOptions}
              search={{ query: agentQuery, onQueryChange: setAgentQuery }}
              searchPlaceholder={ACC_VIEW_SCOPE_AGENTS_SEARCH}
              placement={SELECT_ALIGN_END}
              width="wide"
              onOpenChange={(open) => {
                if (!open) setAgentQuery('');
              }}
              onValueChange={(nextAgents) => setScope({ ...scope, agents: nextAgents })}
              renderTrigger={(trigger) => (
                <QuietMenuButton
                  open={trigger.open}
                  {...trigger.props({
                    'aria-label': `${ACC_VIEW_SCOPE_AGENTS_LABEL}: ${agentTriggerLabel}`,
                  })}
                >
                  {agentTriggerLabel}
                </QuietMenuButton>
              )}
            />
            <RangeMenu
              id={`${view.id}-range-filter`}
              value={scope.range}
              options={RANGE_OPTIONS}
              onChange={(nextRange) => setScope({ ...scope, range: nextRange })}
            />
          </>
        }
        environment={
          <EnvFilter
            id={`${view.id}-env-filter`}
            envs={availableEnvs}
            value={scope.env}
            onChange={(nextEnv) => setScope({ ...scope, env: nextEnv })}
          />
        }
        primary={
          isDraft ? (
            <>
              <Button
                id={`${view.id}-create-view`}
                variant="accent"
                size="ui-small"
                disabled={!canCreateDraft}
                title={!canCreateDraft ? ACC_VIEW_DRAFT_MIN_SECTIONS : undefined}
                onClick={handleCommitDraft}
              >
                {ACC_VIEW_DIALOG_NEW_CREATE}
              </Button>
              <Button id={`${view.id}-cancel-draft`} variant="on-surface" size="ui-small" onClick={handleCancelDraft}>
                {ACC_VIEW_DIALOG_CANCEL}
              </Button>
            </>
          ) : (
            <Button id={`${view.id}-back-to-view`} variant="tonal-kit" size="ui-small" onClick={openViewOnHome}>
              {ACC_VIEW_ACTION_BACK_TO_VIEW}
            </Button>
          )
        }
        more={moreItems}
      >
        <div className="-mx-6">
          <ViewCanvas view={view} />
        </div>
        {renameOpen && editable && (
          <RenameViewDialog
            key={renameSeq}
            view={view}
            open
            onClose={() => setRenameOpen(false)}
            onSave={({ name, icon }) => persistView({ ...view, name, icon })}
          />
        )}
        {deleteOpen && editable && (
          <DeleteViewDialog
            view={view}
            open
            onClose={() => setDeleteOpen(false)}
            onDelete={() => {
              setDeleteOpen(false);
              deleteCustomView(view.id);
              goHome();
            }}
          />
        )}
      </PageFrame>
    </PanelHost>
  );
};
