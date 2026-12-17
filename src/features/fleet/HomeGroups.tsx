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
 * Manager Home's six foldable, reorderable groups:
 * Fleet map, Key metrics, Inventory & quality, Cost & usage, Active issues, and Governance.
 *
 * Each group renders inside `<section id="acc-home-group-<id>" data-home-group="<id>">` (direct child of
 * `[data-home-group-stack]` for `HomeTickRail`) with a Headline S section title (`ACC_SECTION_TITLE`, matching Builder
 * view), an optional muted total 8px after the title, optional
 * single-line folded summary on the title baseline, trailing portal
 * slots (`search`, `controls`, `environment`), drag grip, rotating `AccDisclosureChevron`, fluid `useAccReveal()`
 * height+opacity accordion body (`HOME_GROUP_FOLD_REST` at rest, `overflow-y: clip` while animating), `HomeDigest` 5-row
 * cap, and `<AdkSectionLevelContext.Provider value={3}>`.
 */
import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionContext, animate, motion, useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import {
  ACC_KM_TITLE,
  ACC_GROUP_COST,
  ACC_GROUP_GOVERNANCE,
  ACC_GROUP_INVENTORY,
  ACC_GROUP_ISSUES,
  ACC_STATUS_MOVE_TIP,
  ADK_FLEET_MAP_TITLE,
  accHomeCollapse,
  accHomeExpand,
  accSectionCountLabel,
  accStatusMove,
} from '../../copy.ts';
import { DisclosureChevron, useReveal } from '../../ui/shared/Disclosure.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { INLINE_DELETE_DRAWER_WIDTH, InlineDeleteButton } from '../../ui/shared/InlineDeleteButton.tsx';
import { SectionInlineEditBar } from '../../ui/shared/SectionInlineEditBar.tsx';
import { ACC_ACCORDION } from '../../ui/shared/canvasMotion.ts';
import { ACC_EASE_GLIDE, cardClass } from '../../ui/shared/motion.ts';
import { ACC_SECTION_BODY, ACC_SECTION_TITLE, ACC_TEXT_INSET_END } from '../../ui/shared/calm/calm.ts';
import { GripIcon } from '../../platform/shared/calm/StatusGrid.tsx';
import { HeaderControlSlot } from '../../platform/shared/HeaderControl.tsx';
import { WaveGround } from '../../platform/shared/WaveBand.tsx';
import { ADK_HEADER_SEARCH_WIDTH, HeaderSlots, useHeaderHosts } from '../../platform/shared/HeaderSearch.tsx';
import { SectionLevelContext, sectionDelay } from '../../platform/shared/PageFrame.tsx';
import { SectionNameField, type SectionEdit, type SectionNameDraft } from '../../platform/shared/SectionNameField.tsx';
import { TableTitleCount } from '../../platform/shared/TableSection.tsx';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { isFocusFromKeyboard, withFocusRestore } from '../../sdk/core/kernel/inputSource.ts';
import { bindShortcuts } from '../../sdk/core/platform/shortcuts.ts';
import { SECTION_FOLD_GROUP, SectionEmptyScope, SectionTitleRow, useSectionEmptyHost } from '../../sdk/patterns/section-header/SectionHeader.tsx';
import { SectionScopeProvider, useSectionScope, type SectionScope } from '../../platform/views/sectionScope.ts';
import { SectionEditClaimProvider, createSectionEditClaims, useSectionDelete, useSectionEdit } from '../../platform/views/sectionDelete.tsx';
import { SectionInlineEditProvider, useSectionInlineEdit } from '../../platform/views/sectionInlineEdit.tsx';
import { SectionEditAction } from './home/SectionEditAction.tsx';
import { SectionRowCountContext } from './home/sectionRowCount.ts';
import { HomeDigest } from './home/detail/homeDigest.ts';
import { homeGroupBodyId, homeGroupId, homeGroupTitleId, type HomeGroupId } from '../../platform/fleet/homeGroupStores.ts';
import { CostGroupBody, costGroupSummary } from './home/groups/CostGroup.tsx';
import { FleetMapGroupBody, fleetMapGroupSummary } from './home/groups/FleetMapGroup.tsx';
import { GovernanceGroupBody, governanceGroupSummary } from './home/groups/GovernanceGroup.tsx';
import { InventoryGroupBody, inventoryGroupSummary } from './home/groups/InventoryGroup.tsx';
import { IssuesGroupBody, issuesGroupSummary } from './home/groups/IssuesGroup.tsx';
import { KeyMetricsGroupBody, keyMetricsGroupSummary } from './home/groups/KeyMetricsGroup.tsx';
import { useManagerHomeData, type ManagerHomeData } from './home/managerHomeContext.tsx';

export { homeGroupBodyId, homeGroupId, homeGroupTitleId, type HomeGroupId };

export interface HomeGroupSpec {
  id: HomeGroupId;
  label: string;
  Body: React.FC;
  /** The folded line from the Manager Home data, read for the section's scope (a scoped Key metrics reads its own picks). */
  summary?: (data: ManagerHomeData, scope: SectionScope | null) => string | null;
  /** Direct single-line folded summary for surfaces outside `ManagerHomeContext` (such as Builder Home). */
  foldedSummary?: string | null;
  /**
   * The folded line from a hook, for a section whose line reads its own data (Builder's Key metrics, Needs attention):
   * called once per render of the folded line, inside the section's scope. The one slot every section's line goes
   * through (`FoldedLine`), so no section draws a folded design of its own (UI review 3).
   */
  useFoldedSummary?: () => string | null;
  /**
   * The view section the group draws (code review #4): its body, folded line and drag face read their stores and ids for
   * it (`platform/views/sectionScope.ts`). Unset outside a view.
   */
  scope?: SectionScope;
  /**
   * How many agents the section holds, a muted figure after the title, open and folded: a
   * function of the Manager Home data, or the number itself outside `ManagerHomeContext` (Builder Home). 0 draws nothing.
   */
  count?: number | null | ((data: ManagerHomeData) => number | null);
  /** Paints over following groups so Fleet map hover cards reach past the map regardless of group order. */
  raised?: boolean;
  /** Wraps the body in the 5-row `HomeDigest` cap (default true); a section with its own paging (Agents) passes false. */
  digest?: boolean;
  /** The open body's foot padding, forwarded to `HomeGroup` (`HOME_GROUP_BODY_FOOT` by default). */
  bodyFootClassName?: string;
  /**
   * The section stands on the wave band's ground (Builder's own Agents): the ground's
   * DOM id (`acc-home-agents-band`). The frame draws the ground (`WaveGround`) as its first child, keeps 56px over and
   * under the wave, and stays under every section that passes it; the stack gives it no grip and moves it aside like
   * any section.
   */
  ground?: string;
}

export const HOME_GROUPS: readonly HomeGroupSpec[] = [
  { id: 'kpis', label: ACC_KM_TITLE, Body: KeyMetricsGroupBody, summary: keyMetricsGroupSummary },
  {
    id: 'fleet',
    label: ADK_FLEET_MAP_TITLE,
    Body: FleetMapGroupBody,
    summary: fleetMapGroupSummary,
    raised: true,
  },
  { id: 'inventory', label: ACC_GROUP_INVENTORY, Body: InventoryGroupBody, summary: inventoryGroupSummary },
  { id: 'cost', label: ACC_GROUP_COST, Body: CostGroupBody, summary: costGroupSummary },
  { id: 'issues', label: ACC_GROUP_ISSUES, Body: IssuesGroupBody, summary: issuesGroupSummary },
  { id: 'governance', label: ACC_GROUP_GOVERNANCE, Body: GovernanceGroupBody, summary: governanceGroupSummary },
];

/**
 * 24px stack gap between group headers; an open group's body adds 40px at its foot (`HOME_GROUP_BODY_FOOT`, inside
 * `useAccReveal`), so open groups sit 64px apart while folded groups sit 24px apart and the 40px room folds smoothly.
 */
export const HOME_GROUP_STACK_GAP = 'gap-6';
const HOME_GROUP_BODY_FOOT = 'pb-10';
export const HOME_GROUP_FOOT = 'scroll-mb-6';
export const HOME_GROUP_EAGER = 2;
const CHEVRON_ON_AXIS = '-me-3.5';

/**
 * At rest a group body does not clip (`overflow-visible`) so overhanging controls, focus rings, and hover cards paint
 * whole without creating a sideways scroll container; while its fold animation runs it clips vertically (`overflow-y: clip`).
 */
export const HOME_GROUP_FOLD_REST = 'overflow-visible';

const foldClip = (el: HTMLElement | null, on: boolean) => {
  if (!el) return;
  if (on) el.style.overflowY = 'clip';
  else el.style.removeProperty('overflow-y');
};

const FoldedLine: React.FC<{ id?: string; summary: string | null }> = ({ id, summary }) => {
  const reduce = !!useReducedMotion();
  if (!summary) return null;
  return (
    <motion.p
      id={id}
      data-home-group-summary=""
      data-home-group-folded-line=""
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15, ease: ACC_EASE_GLIDE }}
      className="min-w-0 shrink truncate body-medium text-ui-on-surface-variant"
    >
      {summary}
    </motion.p>
  );
};

const FoldedSummary: React.FC<{
  id?: string;
  compute: (data: ManagerHomeData, scope: SectionScope | null) => string | null;
}> = ({ id, compute }) => {
  const data = useManagerHomeData();
  const scope = useSectionScope();
  return <FoldedLine id={id} summary={compute(data, scope)} />;
};

const HookFoldedSummary: React.FC<{ id?: string; useFoldedSummary: () => string | null }> = ({ id, useFoldedSummary }) => {
  const summary = useFoldedSummary();
  return <FoldedLine id={id} summary={summary} />;
};

const GroupFoldedSummary: React.FC<{ spec: HomeGroupSpec; id?: string }> = ({ spec, id }) => {
  let line: React.ReactElement | null = null;
  if (spec.useFoldedSummary) line = <HookFoldedSummary id={id} useFoldedSummary={spec.useFoldedSummary} />;
  else if (spec.foldedSummary !== undefined) line = <FoldedLine id={id} summary={spec.foldedSummary} />;
  else if (spec.summary) line = <FoldedSummary id={id} compute={spec.summary} />;
  return line && spec.scope ? <SectionScopeProvider value={spec.scope}>{line}</SectionScopeProvider> : line;
};

/** The title and its total, one unit: the figure sits 8px after the title's last glyph, on its baseline. */
const TITLE_WITH_COUNT = 'flex min-w-0 items-baseline gap-x-2';

/**
 * The section's total after its title: a bare figure in muted Body M, the folded line's style.
 * A screen reader hears "2,400 agents".
 */
export const TitleCount: React.FC<{ id?: string; count: number | null | undefined }> = ({ id, count }) => (
  <TableTitleCount id={id} count={count} srLabel={count ? accSectionCountLabel(count) : undefined} />
);

const ManagerTitleCount: React.FC<{ id?: string; compute: (data: ManagerHomeData) => number | null }> = ({
  id,
  compute,
}) => {
  const data = useManagerHomeData();
  const count = useMemo(() => compute(data), [compute, data]);
  return <TitleCount id={id} count={count} />;
};

const GroupTitleCount: React.FC<{ spec: HomeGroupSpec; id?: string }> = ({ spec, id }) =>
  typeof spec.count === 'function' ? (
    <ManagerTitleCount id={id} compute={spec.count} />
  ) : (
    <TitleCount id={id} count={spec.count} />
  );

/** A Manager group's total, from the Home data: computed in this child (a hook), then handed to the title line. */
const ManagerGroupCount: React.FC<{
  compute: (data: ManagerHomeData) => number | null;
  children: (count: number | null) => React.ReactElement;
}> = ({ compute, children }) => {
  const data = useManagerHomeData();
  const count = useMemo(() => compute(data), [compute, data]);
  return children(count);
};

/**
 * A section's body, kept out of its frame's renders: a delete, an Undo or an add re-renders
 * every section's frame (its index, its foot, its Delete), and without this every body (the fleet map, the charts, the
 * tables) rendered again in the same task, blocking the page for hundreds of milliseconds at the moment the stack
 * moves. A body still renders for its own data and the contexts it reads.
 */
const GroupBodyContent = React.memo(function GroupBodyContent({ Body, digest }: { Body: React.FC; digest: boolean }) {
  return digest ? (
    <HomeDigest>
      <Body />
    </HomeDigest>
  ) : (
    <Body />
  );
});

export interface HomeGroupProps {
  spec: HomeGroupSpec;
  delay: number;
  folded?: boolean;
  /** True while a pointer drag auto-collapses every section to its header row. */
  held?: boolean;
  /** Adds foot room inside the folding body (every group except the last). */
  foot?: boolean;
  /** Foot padding class when `foot` is true (`HOME_GROUP_BODY_FOOT` `'pb-10'` default; `'pb-4'` on Builder Home). */
  bodyFootClassName?: string;
  /** Wraps `<Body />` in `HomeDigest` 5-row Manager cap (`true` default; `false` on Builder Home). */
  digest?: boolean;
  onToggleFold?: (id: HomeGroupId) => void;
  gripProps?: {
    describedBy: string;
    pressed: boolean;
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  };
  dragHidden?: boolean;
  sectionRef?: (el: HTMLElement | null) => void;
}

/**
 * A section's Delete on its title line:
 * the inline delete confirmation (`InlineDeleteButton`), icon-only, named by the section it deletes
 * ("Delete Cost & usage", on the band "Delete Agents"), after the section's own actions and before the Move grip, hidden
 * at rest like the rest of the run. A press arms it (the lid lifts, Confirm and Back out open after it); Confirm deletes
 * through `useSectionDelete` (the view canvas provides it), so it draws nothing outside a view canvas, on a preview, or
 * when the section cannot be deleted (such as the view's only shown section). While armed the host
 * keeps the run shown (`onArmedChange`).
 */
const SectionDeleteButton: React.FC<{ id: string; label: string; onArmedChange: (armed: boolean) => void }> = ({
  id,
  label,
  onArmedChange,
}) => {
  const del = useSectionDelete();
  if (!del || del.disabled) return null;
  return (
    <InlineDeleteButton
      id={id}
      subject={label}
      triggerData={{ 'data-home-group-delete': '' }}
      onArmedChange={onArmedChange}
      onConfirm={() => del.run(label)}
    />
  );
};

/**
 * The room the section's title line leaves for its action run to grow without wrapping, when Delete arms: `free`, the
 * space before the run on its line (after the title and its count, or from the line's start when the run already
 * wrapped), less the line's column gap; and `before`, the width of the run's controls before Delete, which can step
 * aside. The folded summary shrinks, so it does not count. Unknown (no title line drawn): room enough.
 */
const titleLineRoom = (id: HomeGroupId): { free: number; before: number } => {
  const row = document.getElementById(homeGroupId(id))?.querySelector<HTMLElement>('[data-home-group-title-row]');
  const run = row?.querySelector<HTMLElement>('[data-sdk-part="section-header-run"]');
  const lead = row?.querySelector<HTMLElement>('[data-sdk-part="section-header-lead"]');
  if (!row || !run || !lead) return { free: Infinity, before: 0 };
  const r = run.getBoundingClientRect();
  const l = lead.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
  const free = r.top < l.bottom ? r.left - l.right - gap : r.left - row.getBoundingClientRect().left;
  const trigger = run.querySelector<HTMLElement>('[data-home-group-delete]');
  const before = trigger ? Math.max(0, trigger.getBoundingClientRect().left - r.left) : 0;
  return { free, before };
};

/** The effective section name a draft stands for: trimmed, cut at maxLength, or the default name when empty. */
const effectiveSectionName = (value: string, edit: SectionEdit): string =>
  value.trim().slice(0, edit.maxLength).trim() || edit.defaultName;

const HomeGroupInner: React.FC<HomeGroupProps> = ({
  spec,
  delay,
  folded = false,
  held = false,
  foot = false,
  bodyFootClassName = HOME_GROUP_BODY_FOOT,
  digest = true,
  onToggleFold,
  gripProps,
  dragHidden = false,
  sectionRef,
}) => {
  const { id, label, Body, raised } = spec;
  const inlineEdit = useSectionInlineEdit();
  const editing = Boolean(inlineEdit?.editing);
  const bodyActions = inlineEdit?.bodyActions ?? null;
  const sectionEdit = useSectionEdit({ claim: false });

  const open = !folded;
  const shownOpen = open && !held;
  const { hasEmpty, register: registerEmpty } = useSectionEmptyHost();
  // An open section showing an illustrated empty state omits its visible
  // header and top section gap; when folded, held during drag, or in inline edit mode, the header stays visible so the
  // person can expand, move, rename, or finish editing it.
  const hideHeader = shownOpen && hasEmpty && !editing;
  // A section with a total (Agents) shows the rows its table lists now, filters and search
  // applied, while the table is mounted; folded, its total.
  const total = typeof spec.count === 'function' ? undefined : spec.count;
  const tableCount = total !== undefined;
  const [tableRows, setTableRows] = useState<number | null>(null);
  const titleCount = tableCount && open && tableRows !== null ? tableRows : total;
  const reveal = useReveal();
  const reduce = !!useReducedMotion();
  const pageMotion = useContext(MotionContext);
  const { hosts, searchMode, searchShown, setSearchHost, setIconsHost, setControlsHost, setEnvironmentHost } = useHeaderHosts(
    false,
    ADK_HEADER_SEARCH_WIDTH,
  );

  const localSectionEl = useRef<HTMLElement | null>(null);
  const setSectionEl = useCallback(
    (el: HTMLElement | null) => {
      localSectionEl.current = el;
      sectionRef?.(el);
    },
    [sectionRef],
  );
  const foldEl = useRef<HTMLDivElement | null>(null);
  const bodyEl = useRef<HTMLDivElement | null>(null);
  const wasHeld = useRef(held);

  // When a drag ends (`held`: true -> false), re-expand open bodies smoothly from height 0 + opacity 0 on ACC_ACCORDION.
  useLayoutEffect(() => {
    const was = wasHeld.current;
    wasHeld.current = held;
    const el = bodyEl.current;
    if (!was || held || !el || reduce) return undefined;
    const h = el.scrollHeight;
    if (h <= 0) return undefined;
    Object.assign(el.style, { height: '0px', opacity: '0', overflowY: 'clip' });
    let cancelled = false;
    const run = animate(el, { height: [0, h], opacity: [0, 1] }, ACC_ACCORDION);
    const settle = () => {
      el.style.removeProperty('height');
      el.style.removeProperty('opacity');
      el.style.removeProperty('overflow-y');
    };
    void run.then(() => {
      if (!cancelled) settle();
    });
    return () => {
      cancelled = true;
      run.stop();
      settle();
    };
  }, [held, reduce]);

  // Every group's header actions rest hidden and show on hover and keyboard focus;
  // a held grip, an armed Delete, and active inline editing pin them. A search holding a query is
  // state, so it keeps the run shown (the `has-[...]` class).
  const [deleteArmed, setDeleteArmed] = useState(false);
  // Where the title line has no room for the drawer (a phone), the controls before Delete step aside while it is armed,
  // so the run never wraps under the title and the pressed spot stays on Back out. Where that is still not enough (a
  // long title on a phone: "Inventory & quality"), the grip and the chevron after it step aside too: then the drawer
  // ends the line and the pressed spot lies on the armed trash ("Cancel delete"), never on Confirm.
  const [deleteCompact, setDeleteCompact] = useState(false);
  const [deleteTight, setDeleteTight] = useState(false);
  const onDeleteArmedChange = (armed: boolean) => {
    if (armed) {
      const { free, before } = titleLineRoom(id);
      setDeleteCompact(free < INLINE_DELETE_DRAWER_WIDTH);
      setDeleteTight(free + before < INLINE_DELETE_DRAWER_WIDTH);
    }
    setDeleteArmed(armed);
  };
  // Which body owns the section's Edit button: a body that claims Edit (`useSectionEdit()`) renders its own pencil;
  // otherwise the frame renders `SectionEditAction` so every section has one Edit before Delete.
  const [editClaims] = useState(createSectionEditClaims);
  const endVisible = Boolean(gripProps?.pressed) || deleteArmed;
  const hostsAside = deleteArmed && deleteCompact;
  const endAside = deleteArmed && deleteTight;

  // Inline section name draft: `null` tracks `sectionEdit.name` live without `setState` in an effect; a typed value
  // stays provisional until Save commits it or Cancel / Escape discards it.
  const [nameDraftState, setNameDraftState] = useState<{ base: string; value: string } | null>(null);
  const nameDraft = useMemo<SectionNameDraft | null>(() => {
    if (!sectionEdit) return null;
    const value = nameDraftState && nameDraftState.base === sectionEdit.name ? nameDraftState.value : sectionEdit.name;
    const effective = effectiveSectionName(value, sectionEdit);
    const atDefault = effective === sectionEdit.defaultName;
    const changed = effective !== sectionEdit.name;
    return {
      value,
      set: (next: string) => setNameDraftState({ base: sectionEdit.name, value: next }),
      changed,
      atDefault,
      reset: () => setNameDraftState(null),
      commit: () => {
        setNameDraftState(null);
        if (changed) {
          sectionEdit.rename(atDefault ? '' : effective);
        }
      },
    };
  }, [sectionEdit, nameDraftState]);

  const restoreEditFocus = () => {
    requestAnimationFrame(() => {
      const editBtn = localSectionEl.current?.querySelector<HTMLElement>('[data-home-group-edit], button[id$="-edit"]');
      if (editBtn) withFocusRestore(() => editBtn.focus({ preventScroll: true }));
    });
  };

  const saveEdit = useCallback(
    (restoreFocus = false) => {
      nameDraft?.commit();
      bodyActions?.onSave?.();
      inlineEdit?.setEditing(false);
      if (restoreFocus) restoreEditFocus();
    },
    [nameDraft, bodyActions, inlineEdit],
  );

  const cancelEdit = useCallback(
    (restoreFocus = false) => {
      setNameDraftState(null);
      bodyActions?.onCancel?.();
      inlineEdit?.setEditing(false);
      if (restoreFocus) restoreEditFocus();
    },
    [bodyActions, inlineEdit],
  );

  const cancelEditRef = useRef(cancelEdit);
  useLayoutEffect(() => {
    cancelEditRef.current = cancelEdit;
  });

  useEffect(() => {
    if (!editing) return undefined;
    return bindShortcuts(document, [
      {
        keys: 'escape',
        allowInInput: true,
        preventDefault: false,
        skipWhilePresent: '[role="dialog"]',
        when: () => !deleteArmed && !localSectionEl.current?.querySelector('[data-inline-delete][data-armed]'),
        run: (e) => {
          const el = localSectionEl.current;
          const target = e.target;
          if (
            target instanceof Node &&
            el &&
            !el.contains(target) &&
            target !== document.body &&
            target !== document.documentElement &&
            target !== document
          ) {
            return;
          }
          e.preventDefault();
          cancelEditRef.current(true);
        },
      },
    ]);
  }, [editing, deleteArmed]);

  // The title line is the section-header pattern's, in its fold look (`SectionTitleRow`, Rules3 question 2): the title
  // toggles the fold at rest (or becomes the inline name input while editing), the folded summary stands on the line,
  // and controls rest hidden in the 24px end slot (FT-06) unless pinned by hover, focus, drag, armed Delete, or edit.
  const titleLine = (count: number | null | undefined) => (
    <SectionTitleRow
      titleId={homeGroupTitleId(id)}
      title={label}
      titleContent={
        editing && sectionEdit && nameDraft ? (
          <span
            className="flex min-w-0 max-w-full items-center pe-1"
            onKeyDown={(e) => {
              if (isComposing(e)) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                (e.target as HTMLElement).blur();
              }
            }}
          >
            <SectionNameField
              id={`${id}-inline-name`}
              draft={nameDraft}
              placeholder={sectionEdit.defaultName}
              maxLength={sectionEdit.maxLength}
            />
          </span>
        ) : undefined
      }
      count={count}
      countLabel={count ? accSectionCountLabel(count) : undefined}
      countId={`${homeGroupId(id)}-count`}
      rowData={{ 'data-home-group-title-row': '' }}
      actionsData={{ 'data-home-group-end': '' }}
      actionsShown={endVisible || editing}
      entrance={{ variants: cardClass, custom: sectionDelay(delay) }}
      fold={{
        onToggle: !editing && onToggleFold ? () => onToggleFold(id) : undefined,
        summary: folded ? <GroupFoldedSummary spec={spec} id={`${homeGroupId(id)}-summary`} /> : null,
      }}
      actions={
        <>
          {shownOpen && (
            <>
              {searchShown && (
                <div
                  ref={setSearchHost}
                  data-home-group-search=""
                  className={cn('flex w-[280px] min-w-40 shrink items-center self-center', (hostsAside || editing) && 'hidden')}
                />
              )}
              <div ref={setIconsHost} data-home-group-icons="" className={cn('flex items-center gap-0.5 empty:hidden', (hostsAside || editing) && 'hidden')} />
              <div ref={setControlsHost} data-home-group-controls="" className={cn('flex items-center gap-0.5 empty:hidden', (hostsAside || editing) && 'hidden')} />
              <div ref={setEnvironmentHost} data-home-group-env="" className={cn('flex items-center gap-0.5 empty:hidden', (hostsAside || editing) && 'hidden')} />
            </>
          )}
          {shownOpen && <SectionEditAction id={id} claims={editClaims} aside={hostsAside} />}
          {editing ? (
            <SectionInlineEditBar
              id={id}
              sectionLabel={label}
              barData={{ 'data-home-group-edit-bar': '' }}
              cancelData={{ 'data-home-group-edit-cancel': '' }}
              saveData={{ 'data-home-group-edit-save': '' }}
              onCancel={() => cancelEdit(isFocusFromKeyboard())}
              onSave={() => saveEdit(isFocusFromKeyboard())}
            />
          ) : (
            <>
              {!held && <SectionDeleteButton id={`${id}-delete`} label={label} onArmedChange={onDeleteArmedChange} />}
              {gripProps && (
                <span className={cn(endAside && 'hidden')}>
                  <HeaderIconButton
                    id={`${id}-move`}
                    icon={<GripIcon />}
                    label={accStatusMove(label)}
                    tooltip={ACC_STATUS_MOVE_TIP}
                    pressed={gripProps.pressed || held}
                    aria-describedby={gripProps.describedBy}
                    data-home-group-grip=""
                    className="cursor-grab touch-none"
                    onPointerDown={gripProps.onPointerDown}
                    onKeyDown={gripProps.onKeyDown}
                  />
                </span>
              )}
              {onToggleFold && (
                <span className={cn(CHEVRON_ON_AXIS, endAside && 'hidden')}>
                  <HeaderIconButton
                    id={`${id}-fold`}
                    icon={<DisclosureChevron open={shownOpen} />}
                    label={shownOpen ? accHomeCollapse(label) : accHomeExpand(label)}
                    aria-expanded={shownOpen}
                    aria-controls={homeGroupBodyId(id)}
                    data-home-group-toggle=""
                    onClick={() => onToggleFold(id)}
                  />
                </span>
              )}
            </>
          )}
        </>
      }
    />
  );

  const section = (
    <section
      ref={setSectionEl}
      id={homeGroupId(id)}
      aria-labelledby={homeGroupTitleId(id)}
      data-home-group={id}
      data-home-group-folded={shownOpen ? undefined : ''}
      data-home-group-empty={hideHeader ? '' : undefined}
      data-home-group-editing={editing ? '' : undefined}
      className={cn(
        SECTION_FOLD_GROUP,
        // Positioned, so a section after the one on the band's ground paints over that ground (`WaveGround`).
        'relative flex min-w-0 scroll-mt-6 flex-col',
        raised && 'z-10',
        // On the ground: its own stacking context at rest and while it glides (the ground stays under its content), and
        // under every section that passes it, whose glide stacks it at 1 and up (the reorder engine's `flip.stack`).
        spec.ground && 'acc-wave-ground-section !z-0',
        dragHidden && 'opacity-0',
      )}
    >
      {spec.ground && <WaveGround id={spec.ground} homeAgentsBand />}
      {hideHeader ? (
        <h2 id={homeGroupTitleId(id)} className="sr-only">
          {label}
        </h2>
      ) : typeof spec.count === 'function' ? (
        <ManagerGroupCount compute={spec.count}>{titleLine}</ManagerGroupCount>
      ) : (
        titleLine(titleCount)
      )}
      {/* `presenceAffectsLayout={false}`: the body's presence context changes only when the body comes or goes (a fold).
          By default it changed on every render of the section's frame, which rendered every animated part of the body
          again (the fleet map's tiles, each key metric card: 380 presence hosts on Manager), on every add, delete and
          Undo in the stack. */}
      <AnimatePresence initial={false} presenceAffectsLayout={false}>
        {open && (
          <motion.div
            key="body"
            id={homeGroupBodyId(id)}
            data-home-group-body=""
            {...reveal}
            ref={foldEl}
            className={HOME_GROUP_FOLD_REST}
            onAnimationStart={() => foldClip(foldEl.current, true)}
            onAnimationComplete={() => foldClip(foldEl.current, false)}
            style={held ? { display: 'none' } : undefined}
          >
            <div ref={bodyEl}>
              {/* `data-home-group-body-foot`: the foot this body takes once another section follows it, read by the
                  stack's `stackJoinPlace` to tell where an appended section will stand before it mounts. */}
              <div
                className={cn(!hideHeader && ACC_SECTION_BODY, foot && bodyFootClassName)}
                data-home-group-body-foot={foot ? undefined : bodyFootClassName}
              >
                <MotionContext.Provider value={pageMotion}>
                  <SectionLevelContext.Provider value={3}>
                    <HeaderSlots hosts={hosts} searchMode={searchMode}>
                      <HeaderControlSlot host={hosts.controls ?? null}>
                        <SectionEmptyScope value={registerEmpty}>
                          <SectionRowCountContext.Provider value={tableCount ? setTableRows : null}>
                            <GroupBodyContent Body={Body} digest={digest} />
                          </SectionRowCountContext.Provider>
                        </SectionEmptyScope>
                      </HeaderControlSlot>
                    </HeaderSlots>
                  </SectionLevelContext.Provider>
                </MotionContext.Provider>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
  return <SectionEditClaimProvider value={editClaims}>{section}</SectionEditClaimProvider>;
};

export const HomeGroup: React.FC<HomeGroupProps> = (props) => {
  const { spec, folded = false, onToggleFold } = props;
  const [editing, setEditing] = useState(false);

  const handleEditingChange = useCallback(
    (next: boolean) => {
      if (next && folded) {
        onToggleFold?.(spec.id);
      }
      setEditing(next);
    },
    [folded, onToggleFold, spec.id],
  );

  const inner = (
    <SectionInlineEditProvider editing={editing} onEditingChange={handleEditingChange}>
      <HomeGroupInner {...props} />
    </SectionInlineEditProvider>
  );
  return spec.scope ? <SectionScopeProvider value={spec.scope}>{inner}</SectionScopeProvider> : inner;
};

/** Compact header face rendered inside the lifted float card during pointer drag reorder. */
export const HomeGroupFace: React.FC<{
  spec: HomeGroupSpec;
  folded?: boolean;
  delay?: number;
  lifted?: boolean;
}> = ({ spec, folded = false }) => (
  <div aria-hidden className={cn('flex min-h-6 min-w-0 flex-1 items-baseline gap-x-4', ACC_TEXT_INSET_END)}>
    <div className={TITLE_WITH_COUNT}>
      <p className={cn(ACC_SECTION_TITLE, 'min-w-0 shrink-0 truncate')}>{spec.label}</p>
      <GroupTitleCount spec={spec} />
    </div>
    {folded && <GroupFoldedSummary spec={spec} />}
    <div className="-my-1.5 ms-auto flex shrink-0 items-center gap-0.5 self-center">
      <span className="flex size-9 items-center justify-center text-ui-on-surface">
        <GripIcon />
      </span>
      <span className={cn('flex size-9 items-center justify-center text-ui-on-surface', CHEVRON_ON_AXIS)}>
        <DisclosureChevron open={false} />
      </span>
    </div>
  </div>
);
