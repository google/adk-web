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
 * Reorderable, collapsible section stack for extension panels (`panel.reorderable: true`), reusing ACC's core
 * section-stack pattern (`HomeGroupStack` / `HomeGroup`):
 * - Persistence via `viewLayoutStore` (`useViewOrder`, `setViewOrder`, `useViewFolded`, `setViewFolded`) under
 *   `acc.views.layout.<viewId>.order` and `.folded`.
 * - Pointer drag and keyboard reorder (`ArrowUp`, `ArrowDown`, `Home`, `End`, `Escape`) via SDK `useReorder`
 *   (`preset: 'homeGroups'`), auto-collapsing open sections during drag and lifting a compact `ACC_STATUS_CELL_LIFTED`
 *   header float.
 * - Collapsible bodies animated strictly via `AnimatePresence initial={false}` + `useReveal()` (height + opacity,
 *   zero vertical travel) with `SectionTitleRow` (`fold`), `GripIcon`, and `DisclosureChevron`.
 */
import React, { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import {
  ACC_STATUS_MOVE_HINT,
  ACC_STATUS_MOVE_TIP,
  accEditSection,
  accHomeCollapse,
  accHomeExpand,
  accStatusMove,
  accStatusMoved,
} from '../../copy.ts';
import { dismissTooltip } from '../../ui/tooltip/tooltipWarmth.ts';
import { DisclosureChevron, useReveal } from '../../ui/shared/Disclosure.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { SectionInlineEditBar } from '../../ui/shared/SectionInlineEditBar.tsx';
import { ACC_SECTION, ACC_SECTION_TITLE, ACC_SECTIONS, ACC_TEXT_INSET_END } from '../../ui/shared/calm/calm.ts';
import { cardClass } from '../../ui/shared/motion.ts';
import { ACC_STATUS_CELL_LIFTED } from '../shared/calm/StatusCard.tsx';
import { GripIcon } from '../shared/calm/StatusGrid.tsx';
import { SectionLevelContext, sectionDelay } from '../shared/PageFrame.tsx';
import { REORDER_HANDLE_ATTR, REORDER_ITEM_ATTR } from '../../sdk/core/drag/reorder.ts';
import { useReorder, type UseReorderResult } from '../../sdk/react/useReorder.ts';
import { REORDER_GHOST, REORDER_GRABBING, useCardFeedback } from '../../sdk/patterns/connected-cards/reorderParts.tsx';
import { SECTION_FOLD_GROUP, SectionTitleRow } from '../../sdk/patterns/section-header/SectionHeader.tsx';
import { setViewFolded, setViewOrder, useViewFolded, useViewOrder } from '../views/viewLayoutStore.ts';

const FLOAT_PAD = 16;
const CHEVRON_ON_AXIS = '-me-2';

const rowOf = (section: HTMLElement | undefined) =>
  section?.querySelector<HTMLElement>('[data-panel-section-title-row]') ?? null;

const floatBoxOf = (row: DOMRect) =>
  new DOMRect(row.left - FLOAT_PAD, row.top - FLOAT_PAD, row.width + 2 * FLOAT_PAD, row.height + 2 * FLOAT_PAD);

export interface PanelStackItem {
  /** Stable slug persisted in `viewLayoutStore` (must match `/^[a-z0-9][a-z0-9._:-]{0,95}$/i`). */
  id: string;
  title: string;
  /** Optional count rendered right after the title (for table sections). */
  count?: number | null;
  /** Optional single-line folded summary displayed on the title baseline while collapsed. */
  foldedSummary?: string | null;
  /** Optional trailing controls in the section header when open. */
  headerEnd?: React.ReactNode;
  /** Optional inline edit controls for customizable sections (matching core `HomeGroup` Edit -> Cancel/Save). */
  edit?: {
    editing: boolean;
    onEnter: () => void;
    onCancel: () => void;
    onSave: () => void;
  };
  /** Section body rendered inside the collapsible frame. */
  body: React.ReactNode;
}

interface StackFloat {
  id: string;
  width: number;
  height: number;
}

export const PanelSectionStack: React.FC<{
  id: string;
  viewId: string;
  items: readonly PanelStackItem[];
  delayOffset?: number;
}> = ({ id, viewId, items, delayOffset = 0 }) => {
  const reduce = !!useReducedMotion();
  const reveal = useReveal();
  const hintId = useId();
  const feedback = useCardFeedback();
  const defaultIds = useMemo(() => items.map((g) => g.id), [items]);
  const storedOrder = useViewOrder(viewId, defaultIds);
  const foldedSet = useViewFolded(viewId);

  const [dragId, setDragId] = useState<string | null>(null);
  const [float, setFloat] = useState<StackFloat | null>(null);

  const folding = dragId !== null;
  const byId = useMemo(() => new Map(items.map((g) => [g.id, g])), [items]);
  const activeOrder = useMemo(() => storedOrder.filter((k) => byId.has(k)), [storedOrder, byId]);

  const stackEl = useRef<HTMLDivElement | null>(null);
  const [sectionEls] = useState(() => new Map<string, HTMLElement>());
  const [sectionRefs] = useState(() => new Map<string, (el: HTMLElement | null) => void>());
  const floatEl = useRef<HTMLDivElement | null>(null);
  const liveEl = useRef<HTMLParagraphElement | null>(null);
  const reorderRef = useRef<UseReorderResult['reorder'] | null>(null);

  const live = useRef({ foldedSet, defaultIds, byId, viewId });
  useLayoutEffect(() => {
    live.current = { foldedSet, defaultIds, byId, viewId };
  });

  const scroller = () => stackEl.current?.closest<HTMLElement>('[data-acc-zoom-scroller]') ?? null;
  const labelOf = (k: string) => live.current.byId.get(k)?.title ?? k;
  const moved = (say: { key: string; position: number; total: number }) =>
    accStatusMoved(labelOf(say.key), say.position, say.total);

  const registerSection = (k: string) => {
    let ref = sectionRefs.get(k);
    if (!ref) {
      ref = (el: HTMLElement | null) => {
        if (el) sectionEls.set(k, el);
        else sectionEls.delete(k);
      };
      sectionRefs.set(k, ref);
    }
    return ref;
  };

  const toggleFold = useCallback((k: string) => {
    dismissTooltip();
    const nextFolded = !live.current.foldedSet.has(k);
    setViewFolded(live.current.viewId, k, nextFolded);
  }, []);

  const floatBox = (k: string) => {
    const row = rowOf(sectionEls.get(k))?.getBoundingClientRect();
    return row && row.width > 0 ? floatBoxOf(row) : null;
  };

  const lift = (k: string) => {
    const box = floatBox(k);
    const first = reorderRef.current?.measure() ?? null;
    flushSync(() => {
      setDragId(k);
      if (box) setFloat({ id: k, width: box.width, height: box.height });
    });
    if (first && !reduce) {
      queueMicrotask(() => {
        reorderRef.current?.expect(first);
        reorderRef.current?.layout();
      });
    }
  };

  const { order, reorder, itemProps, handleProps } = useReorder({
    preset: 'homeGroups',
    measure: 'live',
    value: activeOrder,
    onValueChange: (next) => {
      setViewOrder(live.current.viewId, next, live.current.defaultIds);
    },
    feedback,
    label: labelOf,
    announce: (text) => {
      if (liveEl.current) liveEl.current.textContent = text;
    },
    announceDelay: 0,
    messages: { drop: moved, moved },
    grabbingCursor: REORDER_GRABBING,
    autoScroll: { scroller: () => scroller() },
    preview: {
      adopt: true,
      of: () => floatEl.current,
      origin: (key) => floatBox(key) ?? new DOMRect(),
      target: (key) => floatBox(key),
      onRemove: () => setFloat(null),
    },
    flip: { stack: 'later-over' },
    onDrag: (event) => {
      if (event.phase === 'lift') lift(event.key);
      else if (event.phase === 'settled') setDragId(null);
    },
  });

  useLayoutEffect(() => {
    reorderRef.current = reorder;
  }, [reorder]);

  useLayoutEffect(() => {
    for (const [k, el] of sectionEls) {
      if (el.getAttribute(REORDER_ITEM_ATTR) !== k) el.setAttribute(REORDER_ITEM_ATTR, k);
      const grip = el.querySelector('[data-panel-section-grip]');
      if (grip && grip.getAttribute(REORDER_HANDLE_ATTR) !== k) grip.setAttribute(REORDER_HANDLE_ATTR, k);
    }
  });

  const shownOrder = useMemo(() => order.filter((k) => byId.has(k)), [order, byId]);
  const floatItem = float ? byId.get(float.id) : undefined;

  return (
    <>
      <div
        ref={stackEl}
        data-panel-section-stack=""
        data-panel-dragging={folding || undefined}
        className={cn(ACC_SECTIONS, 'relative', folding && 'pointer-events-none select-none')}
      >
        {shownOrder.map((key, i) => {
          const item = byId.get(key)!;
          const folded = foldedSet.has(key);
          const open = !folded;
          const shownOpen = open && !folding;
          const editing = Boolean(item.edit?.editing);
          const sectionDomId = `${id}-sec-${key.replace(/[^a-z0-9_-]/gi, '-')}`;
          const titleDomId = `${sectionDomId}-title`;
          const bodyDomId = `${sectionDomId}-body`;
          const { onKeyDown } = handleProps(key) as { onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void };
          const itemRef = itemProps(key, { ref: registerSection(key) }).ref;

          return (
            <section
              key={key}
              ref={itemRef}
              id={sectionDomId}
              aria-labelledby={titleDomId}
              data-panel-section={key}
              data-panel-section-folded={shownOpen ? undefined : ''}
              data-panel-section-editing={editing ? '' : undefined}
              className={cn(
                SECTION_FOLD_GROUP,
                ACC_SECTION,
                'relative min-w-0',
                dragId === key && 'opacity-0',
              )}
            >
              <SectionTitleRow
                titleId={titleDomId}
                title={item.title}
                count={item.count}
                rowData={{ 'data-panel-section-title-row': '' }}
                actionsData={{ 'data-panel-section-actions': '' }}
                actionsShown={dragId === key || folded || editing}
                entrance={{ variants: cardClass, custom: sectionDelay(delayOffset + i) }}
                fold={{
                  onToggle: editing ? undefined : () => toggleFold(key),
                  summary:
                    folded && item.foldedSummary ? (
                      <span
                        data-panel-section-summary=""
                        className="min-w-0 truncate body-small text-ui-on-surface-variant"
                      >
                        {item.foldedSummary}
                      </span>
                    ) : null,
                }}
                end={shownOpen && !editing ? item.headerEnd : undefined}
                actions={
                  editing && item.edit ? (
                    <SectionInlineEditBar
                      id={sectionDomId}
                      sectionLabel={item.title}
                      barData={{ 'data-panel-section-edit-bar': '' }}
                      cancelData={{ 'data-panel-section-edit-cancel': '' }}
                      saveData={{ 'data-panel-section-edit-save': '' }}
                      onCancel={item.edit.onCancel}
                      onSave={item.edit.onSave}
                    />
                  ) : (
                    <>
                      {item.edit && (
                        <HeaderIconButton
                          id={`${sectionDomId}-edit`}
                          icon="edit"
                          label={accEditSection(item.title)}
                          data-panel-section-edit=""
                          onClick={() => {
                            if (folded) toggleFold(key);
                            item.edit!.onEnter();
                          }}
                        />
                      )}
                      <HeaderIconButton
                        id={`${sectionDomId}-move`}
                        icon={<GripIcon />}
                        label={accStatusMove(item.title)}
                        tooltip={ACC_STATUS_MOVE_TIP}
                        pressed={dragId === key || folding}
                        aria-describedby={hintId}
                        data-panel-section-grip=""
                        className="cursor-grab touch-none"
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          dismissTooltip();
                          if (reorder.pointerdown(e.nativeEvent, key, e.currentTarget)) e.preventDefault();
                        }}
                        onKeyDown={onKeyDown}
                      />
                      <span className={CHEVRON_ON_AXIS}>
                        <HeaderIconButton
                          id={`${sectionDomId}-fold`}
                          icon={<DisclosureChevron open={shownOpen} />}
                          label={shownOpen ? accHomeCollapse(item.title) : accHomeExpand(item.title)}
                          aria-expanded={shownOpen}
                          aria-controls={bodyDomId}
                          data-panel-section-toggle=""
                          onClick={() => toggleFold(key)}
                        />
                      </span>
                    </>
                  )
                }
              />
              <AnimatePresence initial={false} presenceAffectsLayout={false}>
                {open && (
                  <motion.div
                    key="body"
                    id={bodyDomId}
                    data-panel-section-body=""
                    {...reveal}
                    style={folding ? { display: 'none' } : undefined}
                  >
                    <SectionLevelContext.Provider value={3}>{item.body}</SectionLevelContext.Provider>
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          );
        })}
      </div>
      <span id={hintId} hidden className="sr-only">
        {ACC_STATUS_MOVE_HINT}
      </span>
      <p ref={liveEl} role="status" className="sr-only" data-panel-section-live="" />
      {float &&
        floatItem &&
        createPortal(
          <div
            ref={floatEl}
            data-panel-section-float=""
            className={REORDER_GHOST}
            style={{ width: float.width, height: float.height }}
          >
            <div className={cn(ACC_STATUS_CELL_LIFTED, 'items-center')}>
              <div aria-hidden className={cn('flex min-h-6 min-w-0 flex-1 items-baseline gap-x-4', ACC_TEXT_INSET_END)}>
                <p className={cn(ACC_SECTION_TITLE, 'min-w-0 shrink-0 truncate')}>{floatItem.title}</p>
                <div className="-my-1.5 ms-auto flex shrink-0 items-center gap-0.5 self-center">
                  <span className="flex size-9 items-center justify-center text-ui-on-surface">
                    <GripIcon />
                  </span>
                  <span className={cn('flex size-9 items-center justify-center text-ui-on-surface', CHEVRON_ON_AXIS)}>
                    <DisclosureChevron open={false} />
                  </span>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
