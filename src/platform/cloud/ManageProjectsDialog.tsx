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

import React, { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Icon } from '../../styles/Icons.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { DIVIDER_BELOW } from '../../ui/foundation/Divider.tsx';
import { LinearProgress } from '../../ui/progress-indicators/LinearProgress.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import {
  ACC_GRID_ROW,
  ACC_HOVER_LAYER,
  ACC_ROW_BLEED_FULL,
  ACC_ROW_FOCUS,
  ACC_ROW_SHAPE,
} from '../../ui/shared/hoverInk.ts';
import { staleFor } from '../../hub/index.ts';
import { cn } from '../../lib/utils.ts';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import type { CloudProject } from '../core/adkTypes.ts';
import { useCloudStatus, useHubCapabilitiesVersion } from '../core/state.ts';
import { useHubClient } from '../query/index.ts';
import { ADK_TONAL_ON_DIALOG, FormDialog, FormTextField } from '../shared/fields.tsx';
import { CommandRow } from '../shared/PageFrame.tsx';
import { listProjects } from './cloudStatus.ts';
import { usePinnedProjects } from './pinnedProjects.ts';
import { closeProjectPicker, useProjectPickerOpen, type ProjectPickerMode } from './projectPickerStore.ts';
import { isLocalAuthFailure, localAuthExplanation } from './useCloudAccount.tsx';
import { useRecheckCloudAuth, useSelectCloudProjects } from './useCloudConnection.ts';
import {
  ACC_CLOUD_UNREACHABLE,
  ACC_PROJECTS_DIALOG_TITLE,
  ACC_PROJECTS_EMPTY,
  ACC_PROJECTS_SEARCH_LABEL,
  ACC_PROJECTS_SEARCH_PLACEHOLDER,
  ACC_PROJECTS_SECTION_ALL,
  ACC_PROJECTS_SECTION_PINNED,
  ACC_PROJECTS_SECTION_RECENT,
  ACC_PROJECTS_SECTION_SUGGESTED,
  ACC_PROJECTS_TRUNCATED,
  ACC_SOURCES_DONE,
  ADK_CLOUD_ADC_LOGIN_COMMAND,
  ADK_CLOUD_CHECKING,
  ADK_CLOUD_CHECK_AGAIN,
  ADK_CLOUD_PROJECT_USE,
  ADK_CLOUD_PROJECT_USE_HINT,
  ADK_CLOUD_SAVE_ERROR,
  BUTTON_TRY_AGAIN,
  accProjectSwitched,
  accProjectsPinAria,
  accProjectsUnpinAria,
} from '../../copy.ts';

const ID = 'acc-manage-projects';
/** A Google Cloud project id as typed: 6 to 30 lowercase letters, digits, and hyphens. */
const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
/** How long typing pauses before the hub project search runs. */
const SEARCH_DELAY_MS = 250;

interface ProjectSection {
  key: string;
  title: string;
  items: CloudProject[];
}

function matchesQuery(project: CloudProject, needle: string): boolean {
  if (!needle) return true;
  return (
    project.projectId.toLowerCase().includes(needle) ||
    (project.name ?? '').toLowerCase().includes(needle)
  );
}

export interface ManageProjectsDialogProps {
  open: boolean;
  onClose: () => void;
  /** Default `'single'` sets one active project; `'multi'` reserves the multi-project callback signature. */
  mode?: ProjectPickerMode;
  openCount?: number;
}

export const ManageProjectsDialog: React.FC<ManageProjectsDialogProps> = ({
  open,
  onClose,
  mode = 'single',
  openCount = 0,
}) => {
  const hub = useHubClient();
  const status = useCloudStatus();
  useHubCapabilitiesVersion();
  const { pinnedProjects, isPinned, togglePin } = usePinnedProjects();

  const [queryState, setQueryState] = useState(() => ({ openCount, value: '' }));
  const [debouncedState, setDebouncedState] = useState(() => ({ openCount, value: '' }));
  const [saveErrorState, setSaveErrorState] = useState<{ openCount: number; message: string | null }>({
    openCount,
    message: null,
  });

  const query = queryState.openCount === openCount ? queryState.value : '';
  const debouncedQuery = debouncedState.openCount === openCount ? debouncedState.value : '';
  const saveError = saveErrorState.openCount === openCount ? saveErrorState.message : null;

  const setQuery = (value: string) => setQueryState({ openCount, value });
  const setSaveError = (message: string | null) => setSaveErrorState({ openCount, message });

  useEffect(() => {
    const trimmed = query.trim();
    const timer = window.setTimeout(() => setDebouncedState({ openCount, value: trimmed }), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [openCount, query]);

  const failed = status.isError || (status.errorUpdateCount > 0 && status.isFetching && !status.data);
  const checking = status.isPending || (failed && status.isFetching);
  const unreachable = failed && !status.isFetching;
  const needsLocalAuth = !checking && !failed && isLocalAuthFailure(status.data);
  const canList = open && !checking && !failed && !needsLocalAuth;

  const projectsQuery = useQuery({
    queryKey: ['adk', 'projects', debouncedQuery],
    queryFn: () => listProjects(hub, debouncedQuery),
    enabled: canList,
    staleTime: staleFor('detail'),
    placeholderData: keepPreviousData,
  });

  const recheckAuth = useRecheckCloudAuth();
  const selectMutation = useSelectCloudProjects({
    onSuccess: (nextStatus) => {
      setSaveError(null);
      const selected = nextStatus.project;
      onClose();
      if (selected) toast.show(accProjectSwitched(selected));
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : String(err);
      setSaveError(ADK_CLOUD_SAVE_ERROR.replace('{message}', message));
    },
  });

  const activeProjects = useMemo(() => status.data?.projects ?? [], [status.data?.projects]);
  const activeSet = useMemo(() => new Set(activeProjects), [activeProjects]);
  const needle = query.trim().toLowerCase();
  const typedProject = query.trim();

  const pickProject = (projectId: string) => {
    if (selectMutation.isPending) return;
    if (mode === 'single') {
      if (Boolean(status.data?.connected) && activeProjects.length === 1 && activeProjects[0] === projectId) {
        onClose();
        return;
      }
      setSaveError(null);
      selectMutation.mutate([projectId]);
      return;
    }
    const next = activeSet.has(projectId)
      ? activeProjects.filter((id) => id !== projectId)
      : [...activeProjects, projectId];
    setSaveError(null);
    selectMutation.mutate(next);
  };

  const recheckLocalAuth = () => {
    if (status.isFetching || recheckAuth.isPending) return;
    recheckAuth.mutate();
  };

  const fetchedProjects = useMemo(() => projectsQuery.data?.projects ?? [], [projectsQuery.data?.projects]);

  const sections = useMemo<ProjectSection[]>(() => {
    const byId = new Map<string, CloudProject>();
    for (const project of fetchedProjects) {
      byId.set(project.projectId, project);
    }
    const resolveProject = (id: string): CloudProject => byId.get(id) ?? { projectId: id, name: id };

    const placed = new Set<string>();
    const result: ProjectSection[] = [];

    const addSection = (key: string, title: string, candidates: CloudProject[]) => {
      const items: CloudProject[] = [];
      for (const project of candidates) {
        if (placed.has(project.projectId)) continue;
        if (!matchesQuery(project, needle)) continue;
        placed.add(project.projectId);
        items.push(project);
      }
      if (items.length > 0) result.push({ key, title, items });
    };

    addSection(
      'pinned',
      ACC_PROJECTS_SECTION_PINNED,
      pinnedProjects.map((id) => resolveProject(id)),
    );

    addSection(
      'suggested',
      ACC_PROJECTS_SECTION_SUGGESTED,
      fetchedProjects.filter((project) => project.suggested),
    );

    const recentIds: string[] = [];
    const recentSeen = new Set<string>();
    for (const id of status.data?.recentProjects ?? []) {
      if (!activeSet.has(id) && !recentSeen.has(id)) {
        recentSeen.add(id);
        recentIds.push(id);
      }
    }
    for (const project of fetchedProjects) {
      if (project.recent && !activeSet.has(project.projectId) && !recentSeen.has(project.projectId)) {
        recentSeen.add(project.projectId);
        recentIds.push(project.projectId);
      }
    }
    addSection(
      'recent',
      ACC_PROJECTS_SECTION_RECENT,
      recentIds.map((id) => resolveProject(id)),
    );

    const allCandidates: CloudProject[] = [...fetchedProjects];
    for (const id of activeProjects) {
      if (!byId.has(id)) {
        allCandidates.unshift({ projectId: id, name: id, saved: true });
      }
    }
    addSection('all', ACC_PROJECTS_SECTION_ALL, allCandidates);

    return result;
  }, [activeProjects, activeSet, fetchedProjects, needle, pinnedProjects, status.data?.recentProjects]);

  const showUseTyped =
    PROJECT_ID.test(typedProject) &&
    !sections.some((section) => section.items.some((item) => item.projectId === typedProject));

  const visibleCount = sections.reduce((total, section) => total + section.items.length, 0);

  const handleSubmit = () => {
    if (!canList || selectMutation.isPending) return;
    const flat = sections.flatMap((section) => section.items);
    const exactMatch = typedProject ? flat.find((item) => item.projectId === typedProject) : undefined;
    if (exactMatch) {
      pickProject(exactMatch.projectId);
    } else if (showUseTyped) {
      pickProject(typedProject);
    } else if (flat.length === 1) {
      pickProject(flat[0].projectId);
    }
  };

  return (
    <FormDialog
      id={`${ID}-dialog`}
      open={open}
      onClose={onClose}
      title={ACC_PROJECTS_DIALOG_TITLE}
      width={560}
      keepTop
      onSubmit={handleSubmit}
      actions={
        <Button
          id={`${ID}-done`}
          type="button"
          variant="tonal-kit"
          size="ui-small"
          className={ADK_TONAL_ON_DIALOG}
          onClick={onClose}
        >
          {ACC_SOURCES_DONE}
        </Button>
      }
    >
      {checking ? (
        <p className="body-small text-ui-on-surface-variant">{ADK_CLOUD_CHECKING}</p>
      ) : unreachable ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id={`${ID}-error`} role="alert" className="flex items-start gap-2 body-medium text-ui-on-surface">
            <span aria-hidden className="-ms-0.5 flex h-5 shrink-0 items-center overflow-clip">
              <Icon size={20} className="text-ui-error">
                error
              </Icon>
            </span>
            <span>{ACC_CLOUD_UNREACHABLE}</span>
          </p>
          <Button
            id={`${ID}-retry`}
            type="button"
            variant="tonal-kit"
            size="ui-small"
            className={ADK_TONAL_ON_DIALOG}
            disabled={status.isFetching}
            onClick={() => void status.refetch()}
          >
            {BUTTON_TRY_AGAIN}
          </Button>
        </div>
      ) : needsLocalAuth && status.data ? (
        <div className="flex flex-col gap-3">
          <p id={`${ID}-auth-error`} role="alert" className="flex items-start gap-2 body-medium text-ui-on-surface">
            <span aria-hidden className="-ms-0.5 flex h-5 shrink-0 items-center overflow-clip">
              <Icon size={20} className="text-ui-error">
                error
              </Icon>
            </span>
            <span>{localAuthExplanation(status.data)}</span>
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <CommandRow id={`${ID}-login`} command={ADK_CLOUD_ADC_LOGIN_COMMAND} tone="tonal" />
            <Button
              id={`${ID}-recheck`}
              type="button"
              variant="tonal-kit"
              size="ui-small"
              className={ADK_TONAL_ON_DIALOG}
              disabled={status.isFetching || recheckAuth.isPending}
              onClick={recheckLocalAuth}
            >
              {ADK_CLOUD_CHECK_AGAIN}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex min-w-0 flex-col">
          <div className="sticky top-0 z-10 -mx-6 -mt-1 bg-ui-surface-bright px-6 pb-3 pt-1">
            <div className="relative">
              <FormTextField
                id={`${ID}-search`}
                label={ACC_PROJECTS_SEARCH_LABEL}
                placeholder={ACC_PROJECTS_SEARCH_PLACEHOLDER}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
                autoComplete="off"
              />
              {projectsQuery.isFetching && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden rounded-b-small">
                  <LinearProgress
                    id={`${ID}-loading`}
                    thickness={2}
                    activeClassName="bg-ui-on-surface"
                    trackClassName="bg-ui-surface-dim"
                  />
                </div>
              )}
            </div>
            {saveError && (
              <p id={`${ID}-save-error`} role="alert" className="mt-2 px-3 body-small text-ui-error">
                {saveError}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-5 pb-1 pt-2">
            {showUseTyped && (
              <ul id={`${ID}-use-typed-list`} className="flex w-full flex-col">
                <li className="list-none">
                  <button
                    id={`${ID}-use-typed`}
                    type="button"
                    disabled={selectMutation.isPending}
                    onClick={() => pickProject(typedProject)}
                    className={cn(
                      'flex min-h-14 cursor-pointer items-center justify-between gap-3 py-2 text-left text-ui-on-surface',
                      ACC_ROW_BLEED_FULL,
                      ACC_ROW_SHAPE,
                      ACC_HOVER_LAYER,
                      ACC_GRID_ROW,
                      ACC_ROW_FOCUS,
                    )}
                  >
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate body-large text-ui-on-surface">
                        {ADK_CLOUD_PROJECT_USE.replace('{project}', typedProject)}
                      </span>
                      <span className="truncate body-small text-ui-on-surface-variant">{ADK_CLOUD_PROJECT_USE_HINT}</span>
                    </span>
                  </button>
                </li>
              </ul>
            )}

            {sections.map((section) => (
              <section key={section.key} aria-labelledby={`${ID}-heading-${section.key}`} className="flex flex-col">
                <h3
                  id={`${ID}-heading-${section.key}`}
                  className="pb-1 body-small text-ui-on-surface-variant"
                >
                  {section.title}
                </h3>
                <ul className="flex w-full flex-col">
                  {section.items.map((item, index) => {
                    const active = activeSet.has(item.projectId);
                    const pinned = isPinned(item.projectId);
                    const hasDistinctName = Boolean(item.name && item.name !== item.projectId);
                    return (
                      <li
                        key={item.projectId}
                        className={cn('list-none', index < section.items.length - 1 && DIVIDER_BELOW)}
                      >
                        <div
                          className={cn(
                            'group/project-row flex min-h-14 items-center gap-2',
                            ACC_ROW_BLEED_FULL,
                            ACC_ROW_SHAPE,
                            ACC_HOVER_LAYER,
                            ACC_GRID_ROW,
                          )}
                        >
                          <button
                            id={`${ID}-row-${item.projectId}`}
                            type="button"
                            aria-current={active ? 'true' : undefined}
                            disabled={selectMutation.isPending}
                            onClick={() => pickProject(item.projectId)}
                            className={cn(
                              'flex min-h-14 min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 py-2 text-left text-ui-on-surface',
                              ACC_ROW_SHAPE,
                              ACC_ROW_FOCUS,
                            )}
                          >
                            <span className="flex min-w-0 flex-col gap-0.5">
                              <span className="truncate body-large text-ui-on-surface">
                                {hasDistinctName ? item.name : item.projectId}
                              </span>
                              {hasDistinctName && (
                                <span className="truncate font-mono body-small text-ui-on-surface-variant">
                                  {item.projectId}
                                </span>
                              )}
                            </span>
                            {active && (
                              <span aria-hidden className="flex shrink-0 items-center text-ui-on-surface">
                                <Icon size={20}>check</Icon>
                              </span>
                            )}
                          </button>
                          <span
                            className={cn(
                              '-me-1 flex shrink-0 items-center transition-opacity duration-150 motion-reduce:transition-none',
                              !pinned &&
                                'opacity-0 group-hover/project-row:opacity-100 group-focus-within/project-row:opacity-100 [@media(hover:none)]:opacity-100',
                            )}
                          >
                            <HeaderIconButton
                              id={`${ID}-pin-${item.projectId}`}
                              type="button"
                              icon="keep"
                              label={pinned ? accProjectsUnpinAria(item.projectId) : accProjectsPinAria(item.projectId)}
                              pressed={pinned}
                              onClick={() => void togglePin(item.projectId)}
                            />
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}

            {!projectsQuery.isPending && !showUseTyped && visibleCount === 0 && (
              <p id={`${ID}-empty`} className="py-4 body-medium text-ui-on-surface-variant">
                {ACC_PROJECTS_EMPTY}
              </p>
            )}

            {projectsQuery.data?.truncated && (
              <p id={`${ID}-truncated`} className="body-small text-ui-on-surface-variant">
                {ACC_PROJECTS_TRUNCATED}
              </p>
            )}

            {projectsQuery.data?.notes.map((note) => (
              <p key={note} className="body-small text-ui-on-surface-variant">
                {note}
              </p>
            ))}
          </div>
        </div>
      )}
    </FormDialog>
  );
};

export const ManageProjectsHost: React.FC = () => {
  const { open, mode, openCount } = useProjectPickerOpen();
  return (
    <ManageProjectsDialog
      open={open}
      onClose={closeProjectPicker}
      mode={mode}
      openCount={openCount}
    />
  );
};
