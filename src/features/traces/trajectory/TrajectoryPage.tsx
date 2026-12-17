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
 * The page around the one trajectory view, for both Traces pages (the core conversation page and the extension run
 * page). Its header reads like every agent page's: the title (what was asked), then one
 * run: Download as an icon, the platforms' links, "Make an eval case" as the one accent button, and More (View logs,
 * Copy link). No pills and no line under the title: the run's details live in Run overview -> Run details. No
 * previous and next trace arrows either: Back returns to the list. Loading, failed and expired states
 * keep the page's title and back link.
 */
import React, { useEffect, useState } from 'react';
import { Button } from '../../../ui/foundation/Button.tsx';
import { Menu } from '../../../ui/menu/Menu.tsx';
import { MenuItem } from '../../../ui/menu/MenuItem.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import type { MoreMenuItem } from '../../../ui/shared/MoreMenu.tsx';
import { useOptionalSnackbar } from '../../../contexts/SnackbarContext.tsx';
import { PageFrame } from '../../../platform/shared/PageFrame.tsx';
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import type { RunRef } from '../../../platform/traces/contract.ts';
import type { TraceContributions } from '../registry.ts';
import { isPreviewRun, type OpenTrajectory } from './model.ts';
import { usePhone, type ViewMode } from './useTrajectory.ts';
import type { StepFill } from './useStepFill.ts';
import { useTraceViewData } from './useTraceViewData.ts';
import { TrajectoryView } from './TrajectoryView.tsx';
import {
  ACC_TRACES_VIEW_LOGS,
  TRAJ_COPIED_JSON,
  TRAJ_COPY_JSON,
  TRAJ_COPY_JSON_FAILED,
  TRAJ_COPY_LINK,
  TRAJ_DOWNLOAD,
  TRAJ_DOWNLOAD_ATIF,
  TRAJ_DOWNLOAD_JSON,
  TRAJ_WHOLE_FAILED,
  TRAJ_MAKE_EVAL,
} from '../../../copy.ts';

export interface TrajectoryPageProps {
  id: string;
  app: string;
  run: RunRef;
  model: AtifModel;
  contributions?: TraceContributions;
  title: string;
  back?: { label: string; onClick: () => void };
  onViewLogs?: () => void;
  /** The source document as read (a session's events and spans), when it is not the ATIF itself; absent, the menu has no JSON item. */
  onDownloadJson?: () => void;
  onDownloadAtif: () => void;
  /** Copies the document as read to the clipboard. */
  onCopyJson?: () => Promise<void> | void;
  onMakeEvalCase?: () => void;
  /** The platforms' declared links, as quiet text actions before Download. */
  extraActions?: React.ReactNode;
  /** The same links as menu items, for a phone, where the text actions go into More. */
  extraMore?: readonly MoreMenuItem[];
  initialSelection?: string | null;
  /** The left card's mode from the URL (`?view=`), and the call that writes a pick back. */
  initialMode?: ViewMode;
  onModeChange?: (mode: ViewMode) => void;
  /** A run opened from its outline: reads a step's content when it opens. */
  fill?: StepFill;
  onSelectionChange?: (id: string | null) => void;
  /** Opens a child trajectory of a 2.0 bundle (an AgentTool call's run). */
  onOpenTrajectory?: OpenTrajectory;
  status?: 'completed' | 'running' | 'failed';
  children?: React.ReactNode;
}

/** How long the Copy JSON note stays on screen in the product toast. */
const COPY_NOTE_MS = 3000;

/** Runs an async clipboard copy and announces success or failure in the product snackbar. */
export function useCopyTrajectoryJson(onCopy: (() => Promise<void> | void) | undefined): (() => void) | undefined {
  const snackbar = useOptionalSnackbar();
  if (!onCopy) return undefined;
  return () =>
    void Promise.resolve()
      .then(onCopy)
      .then(
        () => snackbar?.showSnackbar(TRAJ_COPIED_JSON, { duration: COPY_NOTE_MS }),
        () => snackbar?.showSnackbar(TRAJ_COPY_JSON_FAILED, { duration: COPY_NOTE_MS }),
      );
}

/** Download as the header's icon-only action (36px, primary ink), opening its menu as More does. */
export const TrajectoryDownloadMenu: React.FC<{ id: string; onJson?: () => void; onAtif: () => void; onCopy?: () => void; busy?: boolean }> = ({ id, onJson, onAtif, onCopy, busy }) => {
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    document.getElementById(`${id}-download`)?.focus({ preventScroll: true });
  };
  return (
    <>
      <span ref={setAnchor} className="inline-flex">
        <HeaderIconButton
          id={`${id}-download`}
          icon="download"
          label={TRAJ_DOWNLOAD}
          pressed={open}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? `${id}-download-menu` : undefined}
          onClick={() => setOpen((v) => !v)}
        />
      </span>
      <Menu id={`${id}-download-menu`} aria-labelledby={`${id}-download`} anchorEl={anchor} open={open} onClose={close} anchorInteractive anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }} className="min-w-[200px]">
        {onJson && <MenuItem id={`${id}-download-json`} role="menuitem" disabled={busy} headline={TRAJ_DOWNLOAD_JSON} onClick={() => { onJson(); close(); }} />}
        <MenuItem id={`${id}-download-atif`} role="menuitem" disabled={busy} headline={TRAJ_DOWNLOAD_ATIF} onClick={() => { onAtif(); close(); }} />
        {onCopy && <MenuItem id={`${id}-copy-json`} role="menuitem" headline={TRAJ_COPY_JSON} onClick={() => { onCopy(); close(); }} />}
      </Menu>
    </>
  );
};

/** When a trajectory was last opened from this page (ms), so the page that replaces it focuses its header. */
let headerFocusAsked = 0;

export const TrajectoryPage: React.FC<TrajectoryPageProps> = (p) => {
  const data = useTraceViewData(p.app, p.run, p.model, p.contributions);
  // Download and Make an eval case read route 8 for a run opened from its outline: shut while that read is on its way.
  const wholeBusy = p.fill?.wholeState === 'loading';
  // Make an eval case needs the prompt and tool results, which only a Cloud Trace run lacks.
  const preview = isPreviewRun(p.model);
  // The URL carries the opened row (`?node=`), so one link serves the trace and the step.
  const copyLink = () => void navigator.clipboard?.writeText(window.location.href).catch(() => {});
  const phone = usePhone();
  // Copy JSON says what happened, copied or not (a blocked clipboard, a read that failed), in the product toast, which
  // announces it once through the SDK announcer (no second live region on the page).
  const copyJson = useCopyTrajectoryJson(p.onCopyJson);
  // On a phone an open step takes the screen: the page's header (title and actions) steps aside until it closes.
  const [stepOpen, setStepOpen] = useState(false);
  const hideHeader = phone && stepOpen;
  const copyItem: MoreMenuItem = { id: `${p.id}-copy-link`, label: TRAJ_COPY_LINK, icon: 'link', onSelect: copyLink };
  // A child of a 2.0 bundle (an AgentTool run) leads back to the run that called it through the top-bar breadcrumb.
  const bundle = p.model.bundle;
  const parent = p.onOpenTrajectory ? (bundle?.parent ?? null) : null;
  // The page that opens is a new view: its header takes focus, so a keyboard user lands on the run they chose.
  const openTrajectory: OpenTrajectory | undefined = p.onOpenTrajectory && ((id, replace) => {
    headerFocusAsked = Date.now();
    p.onOpenTrajectory?.(id, replace);
  });
  useEffect(() => {
    if (Date.now() - headerFocusAsked > 10_000) return;
    headerFocusAsked = 0;
    document.getElementById(`${p.id}-title`)?.focus({ preventScroll: true });
  }, [p.id]);
  const rootId = bundle?.trajectories[0]?.id;
  const openParent = () => parent && openTrajectory?.(parent.trajectoryId === rootId ? null : parent.trajectoryId, true);
  const subviewParents = (() => {
    if (!openTrajectory || !bundle || !parent) return undefined;
    const byId = new Map(bundle.trajectories.map((t) => [t.id, t]));
    const chain: { id: string; label: string }[] = [];
    const seen = new Set<string>([bundle.current]);
    let curId: string | null = parent.trajectoryId;
    while (curId && !seen.has(curId)) {
      seen.add(curId);
      const entry = byId.get(curId);
      const fallbackAsk = curId === parent.trajectoryId ? parent.ask : undefined;
      const fallbackAgent = curId === parent.trajectoryId ? parent.agentName : undefined;
      const label = entry?.ask || fallbackAsk || entry?.agentName || fallbackAgent || curId;
      chain.push({ id: curId, label });
      curId = entry?.parent ?? null;
    }
    return chain.reverse().map((item) => ({
      label: item.label,
      onBack: () => openTrajectory(item.id === rootId ? null : item.id, true),
    }));
  })();
  const logsItem: MoreMenuItem[] = p.onViewLogs ? [{ id: `${p.id}-logs`, label: ACC_TRACES_VIEW_LOGS, icon: 'description', onSelect: p.onViewLogs }] : [];
  // View logs is a way out to another page, so it waits in More with Copy link. At phone width the labeled actions and
  // Download join it too.
  const more: MoreMenuItem[] = phone
    ? [
        ...(p.extraMore ?? []),
        ...logsItem,
        ...(p.onDownloadJson ? [{ id: `${p.id}-download-json`, label: TRAJ_DOWNLOAD_JSON, icon: 'download', disabled: wholeBusy, onSelect: p.onDownloadJson }] : []),
        { id: `${p.id}-download-atif`, label: TRAJ_DOWNLOAD_ATIF, icon: 'download', disabled: wholeBusy, onSelect: p.onDownloadAtif },
        ...(copyJson ? [{ id: `${p.id}-copy-json`, label: TRAJ_COPY_JSON, icon: 'content_copy', onSelect: copyJson }] : []),
        ...(p.onMakeEvalCase && !preview ? [{ id: `${p.id}-make-eval`, label: TRAJ_MAKE_EVAL, icon: 'add', disabled: wholeBusy, onSelect: p.onMakeEvalCase }] : []),
        copyItem,
      ]
    : [...logsItem, copyItem];
  return (
    <PageFrame
      id={p.id}
      title={p.title}
      titleHidden={hideHeader}
      titleFocusable
      back={hideHeader ? undefined : (parent ? { onClick: openParent } : p.back)}
      subviewParents={hideHeader ? undefined : subviewParents}
      more={hideHeader ? undefined : more}
      actions={hideHeader || phone ? undefined : <TrajectoryDownloadMenu id={p.id} onJson={p.onDownloadJson} onAtif={p.onDownloadAtif} onCopy={copyJson} busy={wholeBusy} />}
      primary={
        phone ? undefined : (
        <>
          {p.extraActions}
          {p.onMakeEvalCase && !preview && (
            <Button id={`${p.id}-make-eval`} variant="accent" size="ui-small" disabled={wholeBusy} onClick={p.onMakeEvalCase}>
              {TRAJ_MAKE_EVAL}
            </Button>
          )}
        </>
        )
      }
      phoneTitleWraps
    >
      {p.fill?.wholeState === 'failed' && <p role="alert" id={`${p.id}-whole-failed`} className="body-medium mb-3 text-[color:var(--err-ink)]">{TRAJ_WHOLE_FAILED}</p>}
      <TrajectoryView facts={false} onCopyStepLink={copyLink} data={data} id={`${p.id}-view`} app={p.app} run={p.run} model={p.model} contributions={p.contributions} initialSelection={p.initialSelection} initialMode={p.initialMode} onModeChange={p.onModeChange} onSelectionChange={p.onSelectionChange} onOpenTrajectory={openTrajectory} fill={p.fill} status={p.status} onDetailOpen={setStepOpen} />
      {p.children}
    </PageFrame>
  );
};
