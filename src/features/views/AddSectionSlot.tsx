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
 * The add control at the end of every view, the page's last element:
 * mounted after the view's stack by `ViewCanvas` on every view (on Builder under the Agents section, on the band's
 * ground).
 *
 * - **In every state** (rest, hover, focus, list open) it is the one add control (`ADD_SLOT_PAGE`): the kit's borderless
 *   `on-surface` pill button, 36px, `bg-transparent` at rest with no edge, neutral `ui-state-layer` on hover/press and
 *   held while open, hugging its content and centred in the column (`ADD_SLOT_PAGE_WIDTH`, up to 320px or the column's
 *   width below 480px), with `add_2` and "Add new section" in full ink and nothing at its end. The label is the placeholder of a text field (a combobox) stacked over an invisible label sizer
 *   (`ADD_SLOT_PAGE_INPUT`), so short typed queries never collapse the pill while longer ones grow smoothly up to the
 *   cap; with focus inside the placeholder turns muted and typed text reads in full ink. It is no heading, has no grip,
 *   chevron or Edit, and adds no tick to the rail.
 * - **The inline list** opens on a press anywhere on the control, on typing, or on ArrowDown, ArrowUp or Enter (Tab
 *   focus alone does not). It is a float centred 8px over the control (`align: 'center'`, `ADD_SLOT_PAGE_LIST_WIDTH`,
 *   320px on desktop), built
 *   from the Home search dropdown's parts (`useListbox`, `usePosition`, `useLayer`, `MenuItem`, the float surface), one
 *   36px line per option with no section headers or dividers. It opens upward, because the preview
 *   takes the room under the control. Its height is the room above the control, measured again whenever the control
 *   moves; when the rows do not fit (a short window), it scrolls inside and ends halfway through a row, so the cut
 *   shows. Options: Agents, Key metrics, Fleet map, Inventory & quality, Cost & usage, Active issues, Governance, and Custom
 *   section (Needs attention is sidelined under `_internal/attention/` and omitted).
 *   Typing filters by name, case aside. **No option is lit when the list opens**: hover lights the option under the pointer, ArrowDown the first, ArrowUp the
 *   last, and typing lights the first match, so Enter adds it (typed text is a request; an empty field is not). Enter
 *   with no lit option does nothing; the highlight goes when the list closes. An option whose section type the page
 *   draws now ends with the muted word "Added" and is named "<name>, added"; it can still be chosen (it adds one more).
 *   A section whose name the view already uses gets the first free numbered name ("Cost & usage 2",
 *   `freeViewSectionTitle`): the preview shows it, the add stores it as the section's `title` and the toast says it,
 *   while the option keeps the plain name.
 * - **The inline preview**: nothing shows under the control until an option is lit. The lit option's section then
 *   stands under the control, one section gap (the stack's 40px) under it, drawn by `SectionPreview notAdded` at the
 *   column's own width and x, with the view's data, inert, solid at full opacity and with no container: each outermost
 *   card draws its edge dashed, a body with no card one dashed outline (`PREVIEW_EDGES`), and the muted word "Preview"
 *   stands beside its section name on the left. What you see is what you get: the section lands where its preview stood, with no move
 *   and no reflow. The preview follows the lit option with a 150ms crossfade (at most the outgoing and the incoming
 *   preview mounted), and keeps the last lit option when the pointer leaves the list. With no option to show (no
 *   match), nothing shows under the control.
 * - **One data scope for the list**: a preview reads the view's scope with the view's environment (`useViewEnv`), so it
 *   shows the figures the section will show. It reads the Manager data the canvas already provides (the view's
 *   environment included); elsewhere the control mounts one Manager scope, in the view's environment, the first time a
 *   Manager option is lit and keeps it until the list closes.
 * - **Nothing moves under the pointer**: the preview grows downward only, so the control and the list above it stay.
 *   When the list opens it fades in, and the page glides once (`ACC_PAGE_GLIDE`, `pageGlide.ts`; at once with reduced
 *   motion) so the whole list fits above the control under the page's top edge, 8px from each (`revealTarget`): never so
 *   low that less than 280px stays under the control's row for the preview, never higher than 45% of the scroller. It
 *   skips the glide when the control already sits there (within 8px). The room the page needs for it is an invisible
 *   spacer under the preview, and it holds the page's end while the preview changes height, so the control's top stays.
 *   A close without an add fades the list and the preview out while the page glides back to where it was before the
 *   open; the room goes when both are done.
 * - **Adding**: a press or Enter on a building block adds it (`addViewSection`), in place on every view, at the
 *   bottom where the add control is rather than at the top. The list fades out,
 *   the preview stays where it stood and turns solid (its dashes become the cards' solid edge and "Preview" fades out
 *   over 150ms, instant with reduced motion) while the control fades out of its row, and at the same press one glide
 *   starts closing the control's old row (`closeRowEarly`): the content above glides down to meet the solid preview,
 *   which stays and stands in for the section, to where the stack says the section will mount (`stackJoinPlace`). A
 *   short section that would leave the page too short to stay there keeps a room at the page's end (`keepPx`) until the
 *   person scrolls up; only a page that cannot scroll up that far (a short page at its start) lets it rise. When
 *   the glide ends the section is added at rest (`enterSectionAtRest`) and takes the preview's place in the frame it
 *   mounts, and the control fades in under it: the movement never waits for the add's commit. Focus moves to its
 *   title, and a toast says "<name> added" with Undo. Undo takes the section out with the stack's exit movement,
 *   resets focus on a pointer click (or moves keyboard focus to the last remaining section's title, never into the add
 *   control's text field), and the page glides on the room's clock so the control is in view, holding the page's end
 *   meanwhile (`holdPage`).
 * - Escape closes the list and the preview; a second Escape clears the text. A press outside, or focus leaving the
 *   control and the list, closes them too, and the spacer goes. The control draws its keyboard ring only when focus came
 *   from the keyboard (`isFocusFromKeyboard`), never after a pointer action moved it there.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { MenuItem } from '../../ui/menu/MenuItem.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { InlineConfirmAddButton } from '../../ui/shared/InlineConfirmAddButton.tsx';
import { SectionGhostCard } from '../../ui/shared/SectionGhostCard.tsx';
import { ACC_FLOAT_SURFACE } from '../../ui/shared/elevation.ts';
import { STATUS_GRID_BY_COLUMNS, groupCornerClass, statusGroupLayoutOf } from '../../ui/shared/calm/statusGroup.ts';
import { ACC_EASE_STANDARD } from '../../ui/shared/motion.ts';
import { ACC_PAGE_GLIDE, ACC_SECTION_ROOM } from '../../ui/shared/canvasMotion.ts';
import {
  ADD_SLOT_GLYPH,
  ADD_SLOT_PAGE,
  ADD_SLOT_PAGE_HOST,
  ADD_SLOT_PAGE_INPUT,
  ADD_SLOT_PAGE_LIST_WIDTH,
  ADD_SLOT_PAGE_WIDTH,
  PREVIEW_EDGES,
} from '../../ui/shared/addSlot.ts';
import { SectionHeader } from '../../sdk/patterns/section-header/SectionHeader.tsx';
import { HeaderControlSlot } from '../../platform/shared/HeaderControl.tsx';
import { SectionNameField, type SectionNameDraft } from '../../platform/shared/SectionNameField.tsx';
import { useLayer } from '../../sdk/react/useLayer.ts';
import { useListbox } from '../../sdk/react/useListbox.ts';
import { usePosition } from '../../sdk/react/usePosition.ts';
import { composeRefs } from '../../sdk/react/composeRefs.ts';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import { focusAfterRemoval } from '../../sdk/patterns/toast/removeForUndo.ts';
import { isFocusFromKeyboard, trackInput } from '../../sdk/core/kernel/inputSource.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { prefersReducedMotion } from '../../sdk/core/kernel/env.ts';
import {
  SECTION_BLOCKS,
  SECTION_ICONS,
  SECTION_TITLE_MAX,
  SectionInlineEditProvider,
  SectionScopeProvider,
  addViewSection,
  buildCustomSectionSpec,
  deleteViewSection,
  enterSectionAtRest,
  forgetDeletedViewSection,
  freeViewSectionTitle,
  getViewSections,
  resetFocusAfterRemoval,
  scopeWithEnv,
  useViewEnv,
  useViewHidden,
  useViewSections,
  useViewsVersion,
  type CustomSectionSource,
  type ViewScope,
  type ViewSectionSpec,
  type ViewSpec,
} from '../../platform/views/index.ts';
import { SECTION_ROOM_ANIMATION_ID, homeGroupId, homeGroupTitleId } from '../fleet/index.ts';
import {
  ACC_ADD_SECTION_ADDED,
  ACC_ADD_SECTION_CUSTOM_OPTION,
  ACC_ADD_SECTION_LABEL,
  ACC_ADD_SECTION_LIST_LABEL,
  ACC_ADD_SECTION_PREVIEW_LABEL,
  ACC_CUSTOM_SECTION_DEFAULT_TITLE,
  ACC_GHOST_CARD_SUBTITLE,
  ACC_GHOST_CARD_TITLE,
  ACC_INLINE_ADD_BACK_OUT,
  ACC_INLINE_ADD_CANCEL_ARM,
  ACC_INLINE_ADD_DISCARD,
  ACC_INLINE_ADD_TRIGGER,
  ACC_VIEW_SECTION_UNDO,
  accAddSectionNoMatch,
  accAddSectionOptionAdded,
  accInlineAddConfirmLabel,
  accInlineAddDiscardLabel,
  accInlineAddLabel,
  accInlineAddPrompt,
  accSectionAddedToast,
} from '../../copy.ts';
import {
  PreviewManagerScope,
  SectionPreview,
  StagedSectionUpdaterProvider,
  ViewSectionScopes,
  sectionGroupOf,
  sectionLabel,
  sectionNeedsManagerData,
  useManagerDataInScope,
  useWarmManagerData,
} from './sectionRegistry.tsx';
import { glideScroll, holdScrollAnchor, layoutTop, roomAnimationIn, scrollEnd, type PageGlide } from './pageGlide.ts';

/** The key of the interactive custom section option. Building blocks never take it. */
export const ADD_SECTION_CUSTOM = 'custom';
/** The DOM id of the "<name> added" toast; its Undo is `<id>-action`. */
export const SECTION_ADD_TOAST_ID = 'acc-section-add-toast';
/** The slot's DOM id in a view; its field is `<id>-input` (the canvas focuses it after a delete). */
export const addSectionSlotId = (viewId: string): string => `acc-view-${viewId}-add-section`;

/** The gap between the list's bottom and the slot's top edge, and between the list's top and the scroller's top. */
const LIST_GAP = 8;
/** The room the preview keeps under the slot's row after the reveal scroll, at least. */
const PREVIEW_ROOM_MIN = 280;
/** The slot's row: the 48px slot. */
const SLOT_ROW = 48;
/** The highest the reveal scroll puts the slot's top: this share of the scroller's height. */
const TARGET_MIN_SHARE = 0.45;
/** The slot already sits at the target when it is this close: no scroll then. */
const SETTLED_PX = 8;
const CROSSFADE_S = ACC_PAGE_GLIDE.fadeMs / 1000;
/** The standard curve as a CSS timing function, for the fades played as Web Animations. */
const EASE_STANDARD_CSS = `cubic-bezier(${ACC_EASE_STANDARD.join(', ')})`;
/** After an Undo of an add, the control is in view when its foot stands this far over the scroller's foot, at least. */
const UNDO_FOOT_GAP = 24;

interface SlotOption {
  readonly key: string;
  readonly label: string;
  readonly icon: string;
  readonly spec: ViewSectionSpec | null;
}

/**
 * The list's options, built once: the operational building blocks in one flat list, Custom section last. A preview's
 * section has an id of its own (`-preview`), so its DOM ids and per-section state never meet those of a real section.
 */
const OPTIONS: readonly SlotOption[] = [
  ...SECTION_BLOCKS.map((block) => ({
    key: block.value,
    label: sectionLabel('', block.spec),
    icon: SECTION_ICONS[block.type],
    spec: block.spec,
  })),
  { key: ADD_SECTION_CUSTOM, label: ACC_ADD_SECTION_CUSTOM_OPTION, icon: 'tune', spec: null },
];
const PREVIEW_SPECS = new Map(
  OPTIONS.flatMap((o) => (o.spec ? [[o.key, { ...o.spec, id: `${o.spec.id}-preview` } as ViewSectionSpec] as const] : [])),
);

/** The options whose name holds the query (case aside). */
const matchOptions = (query: string): readonly SlotOption[] => {
  const q = query.trim().toLowerCase();
  if (!q) return OPTIONS;
  return OPTIONS.filter((o) => o.label.toLowerCase().includes(q));
};

/**
 * Where the reveal scroll puts the slot's top, in the scroller (`height` tall): low enough that the whole list
 * (`listHeight`, its natural height) fits above it under the scroller's top edge, 8px from each; never so low that less
 * than 280px stays under the slot's row for the preview; never higher than 45% of the scroller.
 */
export function revealTarget(height: number, listHeight: number): number {
  const fit = LIST_GAP + listHeight + LIST_GAP;
  return Math.max(height * TARGET_MIN_SHARE, Math.min(fit, height - SLOT_ROW - PREVIEW_ROOM_MIN));
}

type AddSlotListSide = 'top' | 'bottom';

/** Approximate height of one option row plus panel padding before the list is measured. */
const OPTION_ROW_ESTIMATE_PX = 36;
const LIST_PADDING_ESTIMATE_PX = 16;

/**
 * Picks `'bottom'` when the slot sits too close to the scroller top (e.g. an empty custom view at `scrollTop = 0`)
 * for the dropdown to fit above even at rest, and more room exists below; otherwise keeps `'top'`.
 */
function preferredListSide(
  anchor: HTMLElement | null,
  optionCount: number,
  listEl: HTMLElement | null,
): AddSlotListSide {
  if (!anchor) return 'top';
  const scroller = scrollerOf(anchor);
  if (!scroller || scroller.clientHeight <= 0) return 'top';
  const scrollerRect = scroller.getBoundingClientRect();
  const anchorRect = anchor.getBoundingClientRect();
  if (anchorRect.height <= 0 && scrollerRect.height <= 0) return 'top';
  const naturalHeight =
    listEl && listEl.scrollHeight > 0
      ? listEl.scrollHeight
      : optionCount * OPTION_ROW_ESTIMATE_PX + LIST_PADDING_ESTIMATE_PX;
  const maxRoomAbove = layoutTop(anchor, scroller) - scrollerRect.top + scroller.scrollTop - 2 * LIST_GAP;
  const roomBelow = scrollerRect.bottom - anchorRect.bottom - 2 * LIST_GAP;
  return maxRoomAbove < naturalHeight && roomBelow > maxRoomAbove ? 'bottom' : 'top';
}

/**
 * Sizes the list to the available room on `side` (`'top'` above the slot, `'bottom'` below it).
 * All rows show when they fit. When they do not, the list scrolls inside and ends halfway through a row, so the cut
 * shows. Rows are read relative to the list (`relative`).
 */
function fitList(list: HTMLElement, anchor: HTMLElement | null, side: AddSlotListSide): void {
  if (!anchor) return;
  const scroller = scrollerOf(anchor);
  const room =
    side === 'top'
      ? anchor.getBoundingClientRect().top - LIST_GAP - ((scroller ? scroller.getBoundingClientRect().top : 0) + LIST_GAP)
      : (scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight) -
        LIST_GAP -
        (anchor.getBoundingClientRect().bottom + LIST_GAP);
  list.style.maxHeight = '';
  if (list.scrollHeight <= room + 0.5) return;
  let end = 0;
  for (const option of list.querySelectorAll<HTMLElement>('[role="option"]')) {
    const middle = option.offsetTop + option.offsetHeight / 2;
    if (middle <= room) end = Math.max(end, middle);
  }
  list.style.maxHeight = `${Math.max(0, Math.round(end > 0 ? end : room))}px`;
}

/**
 * After an add, per view: the new section's id, where its preview stood, and when. Kept outside the slot, because a state
 * gate that replaces the canvas's tree (Manager's empty or Connect cloud state, `ViewStates`, and its Undo) mounts a new
 * slot.
 * An entry older than `LANDING_MS` is dropped, so a landing never fires on a later visit to the view.
 */
const landings = new Map<string, Landing>();
interface Landing {
  readonly id: string;
  /** Where the preview's section stood (viewport y), for the landing glide. Null when the preview was not measured. */
  readonly top: number | null;
  readonly at: number;
  /** The option added: its preview stays drawn until the section has mounted, also in a slot the add mounted anew. */
  readonly key: string;
  /** The name it was added under (a numbered copy's): a slot the add mounted anew draws the preview with it. */
  readonly title: string;
  /** The spacer's height at the add: kept until the landing, so the page's end does not pull the scroll before it. */
  readonly spacer: number;
  /** The add came from a key (Enter): the new title takes focus with the keyboard ring; after a press, with none. */
  readonly byKey: boolean;
  /**
   * The person stopped the row glide that ran from the press (a wheel, a press on the page): the landing then only takes
   * the hold away where the page stands, with no glide of its own.
   */
  readonly stopped?: boolean;
}
const LANDING_MS = 5000;
/** Notes a landing for the view (after an add, from the event that added it). */
function noteLanding(viewId: string, landing: Omit<Landing, 'at'>): void {
  landings.set(viewId, { ...landing, at: performance.now() });
}

/**
 * Focuses a landed section's title. After a press, the title draws no keyboard ring: a text field matches
 * `:focus-visible` on a click too, a script focus inherits it from the element that had focus, and a key pressed in the
 * field before (Escape) counts as well, so the title drew the ring after a pointer add. After a key, the
 * ring shows.
 */
function focusLanded(title: HTMLElement, byKey: boolean, field: HTMLInputElement | null): void {
  if (!byKey && field && document.activeElement === field) field.blur();
  // `focusVisible` says it outright where the browser takes it; the blur covers the rest.
  title.focus({ preventScroll: true, focusVisible: byKey } as FocusOptions);
}

/** Whether the page plays movement (Web Animations); a test DOM has none, and every change there is at once. */
const canMove = (): boolean => typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';

/** Fades an element in or out on the state-change clock, as a Web Animation the compositor plays; null with none. */
function fadeTo(el: Element | null | undefined, to: 0 | 1): Animation | null {
  if (!el || !canMove()) return null;
  return el.animate([{ opacity: to === 1 ? 0 : 1 }, { opacity: to }], {
    duration: ACC_PAGE_GLIDE.fadeMs,
    easing: EASE_STANDARD_CSS,
    fill: to === 1 ? 'none' : 'forwards',
  });
}

/**
 * Per view, the room the control holds at the page's end while the Undo of an add closes the section's room: the
 * page's end would otherwise pull the scroll back in one frame. A control the Undo mounts anew (a state gate replaced the
 * canvas's tree) reads it; the mounted one is told (`holdSetters`).
 */
const holds = new Map<string, number>();
const holdSetters = new Map<string, (px: number) => void>();
function holdPage(viewId: string, px: number): void {
  if (px > 0) holds.set(viewId, px);
  else holds.delete(viewId);
  const set = holdSetters.get(viewId);
  if (set) flushSync(() => set(px));
}

/**
 * The Undo-of-add glide per view, so the control's own paths can end it (code review L1): a key in the field opens the
 * list during the glide, and the open glide then takes over from the place shown (`openList` stops this one).
 */
const undoGlides = new Map<string, { stop: () => void }>();

/**
 * The in-place row glide per view (`closeRowEarly`), while it runs: a previous add's toast Undo finishes it first, so
 * one loop writes the scroll (the toast is outside the scroller, so its press does not stop the glide; code review L1).
 */
const rowGlides = new Map<string, PageGlide>();

/**
 * After the Undo of an add: once the section has left the stack, the page glides so the control is in view (its foot
 * `UNDO_FOOT_GAP` over the scroller's foot), and to no more than the page's end without the held room. It reads the
 * stack's room movement's clock, so the scroll and the room's transforms stand at the same progress in every frame.
 * The held room goes when the glide ends. Stopped by a wheel or a press, and when the view's control leaves the page (a
 * tab change), with nothing run after.
 */
function glideAfterUndo(viewId: string, sectionId: string): void {
  const started = performance.now();
  let frame = 0;
  let run: { stop: () => void } | null = null;
  const handle = {
    stop: () => {
      cancelAnimationFrame(frame);
      if (run) run.stop();
      else holdPage(viewId, 0);
      if (undoGlides.get(viewId) === handle) undoGlides.delete(viewId);
    },
  };
  undoGlides.set(viewId, handle);
  const step = () => {
    if (document.getElementById(homeGroupId(sectionId))) {
      if (performance.now() - started < LANDING_MS) frame = requestAnimationFrame(step);
      else holdPage(viewId, 0);
      return;
    }
    const slot = document.getElementById(addSectionSlotId(viewId));
    const scroller = scrollerOf(slot);
    if (!slot || !scroller) {
      holdPage(viewId, 0);
      return;
    }
    const held = holds.get(viewId) ?? 0;
    const foot = scroller.getBoundingClientRect().bottom - UNDO_FOOT_GAP;
    const bottom = layoutTop(slot, scroller) + slot.offsetHeight;
    const now = scroller.scrollTop;
    const end = scrollEnd(scroller, held);
    const show = Math.max(0, Math.min(end, bottom > foot ? now + bottom - foot : now));
    // Near the page's end, the page's end: the control comes back to where it rests.
    const to = end - show < 2 * UNDO_FOOT_GAP ? end : show;
    const release = () => {
      if (undoGlides.get(viewId) === handle) undoGlides.delete(viewId);
      holdPage(viewId, 0);
    };
    if (prefersReducedMotion()) {
      scroller.scrollTop = to;
      release();
      return;
    }
    const glide = glideScroll(scroller, {
      to,
      follow: roomAnimationIn(scroller, SECTION_ROOM_ANIMATION_ID),
      onFrame: () => {
        if (!document.getElementById(addSectionSlotId(viewId))) glide.stop();
      },
      onEnd: release,
    });
    run = glide;
  };
  frame = requestAnimationFrame(step);
}

const scrollerOf = (el: Element | null): HTMLElement | null => el?.closest<HTMLElement>('[data-acc-zoom-scroller]') ?? null;

/** A DOM id part for an option key (`agents_table`). */
const idPart = (key: string): string => key.replace(/[^A-Za-z0-9_-]/g, '-');

/**
 * The section types the page draws now: the view's shown sections (its own and the ones the person added; hidden ones
 * do not count), live with the page (an add, a delete, an Undo, the Edit dialog's Save).
 */
function useShownKinds(viewId: string, base: readonly ViewSectionSpec[] | undefined): ReadonlySet<string> {
  const sections = useViewSections(viewId, base);
  const hidden = useViewHidden(viewId);
  return useMemo(() => new Set(sections.filter((s) => !hidden.has(s.id)).map((s) => s.type)), [sections, hidden]);
}

/**
 * On Add in place, the preview turns solid where it stands before the section takes its place: its dashes become the
 * cards' solid edge and "Preview" fades out (the preview edge transition, 150ms on the standard curve). The section
 * is added when the row's glide ends (`closeRowEarly`), which outlasts the 150ms; with no glide to run (no stack to
 * read), when that transition ends (`transitionend`), not on a timer, so the add's re-render never cuts the 150ms short.
 * This cap adds it anyway if no end is reported. Instant with reduced motion.
 */
const SOLID_CAP_MS = 600;

/**
 * The name each building block would be added under in the view now (`freeViewSectionTitle`): its plain name, or the
 * first free numbered one when a section of the view goes by it.
 */
function freeTitlesOf(viewId: string, base: readonly ViewSectionSpec[] | undefined): ReadonlyMap<string, string> {
  const nameOf = (section: ViewSectionSpec) => sectionLabel(viewId, section);
  return new Map(OPTIONS.flatMap((o) => (o.spec ? [[o.key, freeViewSectionTitle(viewId, o.label, nameOf, base)] as const] : [])));
}

/** A building block's spec under the name it is added with: a numbered copy's carries it as its `title`. */
function titled<T extends ViewSectionSpec>(spec: T, option: SlotOption, name: string | undefined): T {
  return name && name !== option.label ? ({ ...spec, title: name } as T) : spec;
}

const DEFAULT_STAGED_CUSTOM_SOURCES: readonly CustomSectionSource[] = ['fleet_metrics', 'agents', 'signals'];

interface StagedSectionState {
  readonly optionKey: string;
  readonly spec: ViewSectionSpec;
  readonly defaultTitle: string;
  readonly plainLabel: string;
  readonly titleDraft: string;
}

/**
 * Allocates the exact unique section id `addViewSection` will store, before the staged section mounts, so every card
 * edit, size override, and custom module made during staging uses the same `SectionScope` and carries over 1:1 on
 * confirm.
 */
function allocateStagedSectionId(
  viewId: string,
  baseId: string,
  defaultTitle: string,
  plainLabel: string,
  base: readonly ViewSectionSpec[] | undefined,
): string {
  const taken = new Set(getViewSections(viewId, base).map((s) => s.id));
  const cleanBase = baseId.trim() || 'section';
  const numMatch = defaultTitle !== plainLabel ? /(\d+)$/.exec(defaultTitle.trim()) : null;
  if (numMatch) {
    let n = Math.max(2, Number(numMatch[1]));
    let candidate = `${cleanBase}-${n}`;
    while (taken.has(candidate)) {
      n += 1;
      candidate = `${cleanBase}-${n}`;
    }
    return candidate;
  }
  if (!taken.has(cleanBase)) return cleanBase;
  let n = 2;
  while (taken.has(`${cleanBase}-${n}`)) n += 1;
  return `${cleanBase}-${n}`;
}

function effectiveStagedTitle(staged: StagedSectionState): string {
  return staged.titleDraft.trim().slice(0, SECTION_TITLE_MAX).trim() || staged.defaultTitle;
}

function effectiveStagedSpec(staged: StagedSectionState): ViewSectionSpec {
  const title = effectiveStagedTitle(staged);
  if (staged.spec.type === 'board') {
    return { ...staged.spec, title };
  }
  if (title !== staged.plainLabel) {
    return { ...staged.spec, title } as ViewSectionSpec;
  }
  const { title: _drop, ...rest } = staged.spec as ViewSectionSpec & { title?: string };
  return rest as ViewSectionSpec;
}

function createStarterCustomSectionSpec(
  viewId: string,
  defaultTitle: string,
  base: readonly ViewSectionSpec[] | undefined,
): Extract<ViewSectionSpec, { type: 'board' }> {
  const stagedId = allocateStagedSectionId(viewId, 'custom-section', defaultTitle, ACC_CUSTOM_SECTION_DEFAULT_TITLE, base);
  return buildCustomSectionSpec({
    id: stagedId,
    title: defaultTitle,
    sources: DEFAULT_STAGED_CUSTOM_SOURCES,
    cards: [],
  });
}

const StagedSectionInner: React.FC<{
  readonly slotId: string;
  readonly staged: StagedSectionState;
  readonly effectiveSpec: ViewSectionSpec;
  readonly solid: boolean;
  readonly Body: React.FC;
  readonly stagedRef: React.RefObject<HTMLDivElement | null>;
  readonly onTitleChange: (next: string) => void;
  readonly onConfirm: () => void;
  readonly onDiscard: () => void;
  readonly onTransitionEnd: (event: React.TransitionEvent<HTMLDivElement>) => void;
}> = ({
  slotId,
  staged,
  effectiveSpec,
  solid,
  Body,
  stagedRef,
  onTitleChange,
  onConfirm,
  onDiscard,
  onTransitionEnd,
}) => {
  const effectiveTitle = effectiveStagedTitle(staged);
  const nameDraft: SectionNameDraft = {
    value: staged.titleDraft,
    set: onTitleChange,
    changed: effectiveTitle !== staged.defaultTitle,
    atDefault: effectiveTitle === staged.defaultTitle,
    reset: () => onTitleChange(staged.defaultTitle),
    commit: () => undefined,
  };

  const [confirmArmed, setConfirmArmed] = useState(false);

  return (
    <div
      ref={stagedRef}
      data-staged-section={effectiveSpec.id}
      data-staged-section-type={effectiveSpec.type}
      data-preview-solid={solid ? '' : undefined}
      onTransitionEnd={onTransitionEnd}
      className={cn(
        PREVIEW_EDGES,
        solid &&
          '[&_[data-section-ghost-card]]:opacity-0 [&_[data-card-resize-edge]]:opacity-0 [&_[data-card-resize-corner]]:opacity-0 [&_[data-staged-actions]]:opacity-0',
      )}
    >
      <SectionHeader
        id={`${slotId}-staged-${idPart(effectiveSpec.id)}`}
        title={effectiveTitle}
        mark={ACC_ADD_SECTION_PREVIEW_LABEL}
        titleContent={
          <span
            className="flex min-w-0 max-w-full items-center"
            onBlur={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              if (!staged.titleDraft.trim()) onTitleChange(staged.defaultTitle);
            }}
            onKeyDown={(e) => {
              if (isComposing(e)) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                (e.target as HTMLElement).blur();
              }
            }}
          >
            <SectionNameField
              id={`${slotId}-staged-name`}
              draft={nameDraft}
              placeholder={staged.defaultTitle}
              maxLength={SECTION_TITLE_MAX}
              hideIcon
            />
          </span>
        }
        actionsShown
        actions={
          <span
            data-staged-actions=""
            className="flex items-center gap-0.5 transition-opacity duration-short3 ease-standard motion-reduce:transition-none"
          >
            <InlineConfirmAddButton
              id={`${slotId}-staged-confirm`}
              label={accInlineAddLabel(effectiveTitle)}
              tooltip={ACC_INLINE_ADD_TRIGGER}
              cancelArmLabel={ACC_INLINE_ADD_CANCEL_ARM}
              confirmLabel={accInlineAddConfirmLabel(effectiveTitle)}
              backOutLabel={ACC_INLINE_ADD_BACK_OUT}
              promptLabel={accInlineAddPrompt(effectiveTitle)}
              onArmedChange={setConfirmArmed}
              onConfirm={onConfirm}
            />
            {!confirmArmed && (
              <HeaderIconButton
                id={`${slotId}-staged-discard`}
                icon="close"
                label={accInlineAddDiscardLabel(effectiveTitle)}
                tooltip={ACC_INLINE_ADD_DISCARD}
                onClick={onDiscard}
              />
            )}
          </span>
        }
      >
        <HeaderControlSlot host={null}>
          <Body />
        </HeaderControlSlot>
      </SectionHeader>
    </div>
  );
};

const StagedSectionView: React.FC<{
  readonly slotId: string;
  readonly viewId: string;
  readonly env: string;
  readonly previewScope: ViewScope;
  readonly pinnedBase: readonly ViewSectionSpec[] | undefined;
  readonly staged: StagedSectionState;
  readonly effectiveSpec: ViewSectionSpec;
  readonly solid: boolean;
  readonly stagedRef: React.RefObject<HTMLDivElement | null>;
  readonly onTitleChange: (next: string) => void;
  readonly onUpdateSpec: (updater: (prev: ViewSectionSpec) => ViewSectionSpec) => void;
  readonly onConfirm: () => void;
  readonly onDiscard: () => void;
  readonly onTransitionEnd: (event: React.TransitionEvent<HTMLDivElement>) => void;
}> = ({
  slotId,
  viewId,
  env,
  previewScope,
  pinnedBase,
  staged,
  effectiveSpec,
  solid,
  stagedRef,
  onTitleChange,
  onUpdateSpec,
  onConfirm,
  onDiscard,
  onTransitionEnd,
}) => {
  const stagedView = useMemo<ViewSpec>(
    () => ({ id: viewId, name: '', description: '', category: 'custom', scope: previewScope, sections: [effectiveSpec] }),
    [viewId, previewScope, effectiveSpec],
  );
  const group = useMemo(
    () => sectionGroupOf(effectiveSpec, { viewId, agentsCount: null, base: pinnedBase }),
    [effectiveSpec, viewId, pinnedBase],
  );

  return (
    <ViewSectionScopes view={stagedView} sections={stagedView.sections} env={env}>
      <StagedSectionUpdaterProvider value={onUpdateSpec}>
        <SectionScopeProvider value={group.scope ?? null}>
          <SectionInlineEditProvider editing staged>
            <StagedSectionInner
              slotId={slotId}
              staged={staged}
              effectiveSpec={effectiveSpec}
              solid={solid}
              Body={group.Body}
              stagedRef={stagedRef}
              onTitleChange={onTitleChange}
              onConfirm={onConfirm}
              onDiscard={onDiscard}
              onTransitionEnd={onTransitionEnd}
            />
          </SectionInlineEditProvider>
        </SectionScopeProvider>
      </StagedSectionUpdaterProvider>
    </ViewSectionScopes>
  );
};

export const AddSectionSlot: React.FC<{ view: ViewSpec }> = ({ view }) => {
  const viewId = view.id;
  const id = addSectionSlotId(viewId);
  const inputId = `${id}-input`;
  // A pinned view's spec is derived, never stored: `addViewSection` reads its sections from here.
  const pinnedBase = view.category === 'extension' ? view.sections : undefined;
  const reduce = !!useReducedMotion();
  const shownKinds = useShownKinds(viewId, pinnedBase);
  // The view's environment (its tab's menu): a preview shows the figures the section will show once added, so it reads
  // the view's scope with that environment, and a Manager scope the slot mounts reads it too.
  const env = useViewEnv(view);
  const previewScope = useMemo(() => scopeWithEnv(view.scope, env), [view.scope, env]);

  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const stagedRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [listSide, setListSide] = useState<AddSlotListSide>('top');
  const [bottomListHeight, setBottomListHeight] = useState(0);
  // The option the preview draws: the last lit one, kept when the pointer leaves the list. None when the list opens.
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  // Interactive staged section being customized inline before explicit confirmation via `InlineConfirmAddButton`.
  const [staged, setStaged] = useState<StagedSectionState | null>(null);
  const [stagedSolid, setStagedSolid] = useState(false);
  const stagedStateRef = useRef<StagedSectionState | null>(null);
  const stagedCommittedRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    stagedStateRef.current = staged;
  });
  // The name each option would be added under: read again while the list is open and the views
  // store changes (the view's sections or names, or a delete whose Undo window ended, which frees its name), and kept while it is closed, so the preview of an add keeps its name through the hand-over (the add
  // itself takes the name). A slot the add mounted anew draws the landing's preview under the name it was added with.
  const namesVersion = useViewsVersion();
  const [names, setNames] = useState<{ of: number | null; map: ReadonlyMap<string, string> }>(() => {
    const landing = landings.get(viewId);
    const map = new Map(freeTitlesOf(viewId, pinnedBase));
    if (landing) map.set(landing.key, landing.title);
    return { of: landing ? null : namesVersion, map };
  });
  if (open && names.of !== namesVersion) setNames({ of: namesVersion, map: freeTitlesOf(viewId, pinnedBase) });
  // The add that waits for its preview to turn solid; run early when the list opens again or the control unmounts.
  // Whether the control is on the page. Declared before the pending add's unmount flush, so its cleanup runs first (React
  // runs a component's effect cleanups in declaration order): an add flushed by the unmount (a tab change inside the
  // solid hand-over) adds and announces, but records no landing that would replay on the next visit (code review H1).
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // `gate`: what runs it. `solid`: the staged section's solid hand-over ends (its transition, or a cap).
  const pendingAdd = useRef<{ cancel: () => void; run: () => void; gate: 'solid' | 'glide' } | null>(null);
  const flushPendingAdd = useCallback(() => {
    const pending = pendingAdd.current;
    if (!pending) return;
    pendingAdd.current = null;
    pending.cancel();
    pending.run();
  }, []);
  useEffect(() => flushPendingAdd, [flushPendingAdd]);
  // Clean up uncommitted staged section storage if the slot unmounts without confirming.
  useEffect(
    () => () => {
      const leftover = stagedStateRef.current;
      if (leftover && stagedCommittedRef.current !== leftover.spec.id) {
        forgetDeletedViewSection(viewId, leftover.spec.id, pinnedBase);
      }
    },
    [viewId, pinnedBase],
  );
  // After an add, the preview stays where it stood until the section has mounted in the stack (it mounts in a transition),
  // so no painted frame shows neither of them; the landing below takes it away in the frame the section lands.
  const [landingKey, setLandingKey] = useState<string | null>(() => landings.get(viewId)?.key ?? null);
  // The spacer's height while a landing is pending: it holds the page's end until the landing scroll is done.
  const [landingSpacer] = useState(() => landings.get(viewId)?.spacer ?? 0);
  // The list fades out after a close or an add (the panel stays drawn, inert, until its fade ends).
  const [listOut, setListOut] = useState(false);
  // A close without an add: the list and the preview fade out while the page glides back, then the room goes.
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  // The control fades out on Add and fades in under the new section; a control the add mounted anew starts hidden.
  const [controlHidden, setControlHidden] = useState(() => landings.has(viewId));
  const controlFade = useRef<Animation | null>(null);
  // The room held at the page's end: after a landing until its glide ends, and through the Undo of an add (`holdPage`).
  const [holdPx, setHoldPx] = useState(() => holds.get(viewId) ?? 0);
  // After an add of a short section, the room the page's end keeps so the section stays where its preview stood:
  // it goes once the scroll no longer needs it (the person scrolled up), the list opens again, or an Undo holds the page's end instead.
  const [keepPx, setKeepPx] = useState(0);
  useEffect(() => {
    const set = (px: number) => {
      setHoldPx(px);
      setKeepPx(0);
    };
    holdSetters.set(viewId, set);
    return () => {
      if (holdSetters.get(viewId) === set) holdSetters.delete(viewId);
    };
  }, [viewId]);
  useEffect(() => {
    if (keepPx <= 0) return undefined;
    const scroller = scrollerOf(rootRef.current);
    if (!scroller) return undefined;
    const onScroll = () => {
      if (scroller.scrollTop <= scrollEnd(scroller, keepPx) + 0.5) setKeepPx(0);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [keepPx]);
  // The scroll before the open, to glide back to on a close (none once the person scrolled the page meanwhile), and at the
  // open's press, to put back when the browser moved it in the open's commit.
  const openFrom = useRef<number | null>(null);
  const openAt = useRef<number | null>(null);
  const userScrolled = useRef(false);
  // Scroll anchoring stays off from the open until the room has gone (`holdScrollAnchor`).
  const anchor = useRef<(() => void) | null>(null);
  const releaseAnchor = useCallback(() => {
    anchor.current?.();
    anchor.current = null;
  }, []);
  // The landing's glide; stopped when the control unmounts, so nothing runs after.
  const glide = useRef<PageGlide | null>(null);
  useEffect(
    () => () => {
      glide.current?.stop();
      releaseAnchor();
    },
    [releaseAnchor],
  );
  // The keyboard ring: only for focus the keyboard brought (Tab, or a key that moved focus here), never for a press or
  // for a pointer action that moved focus here (a header's Delete pressed with the mouse). A text field matches
  // `:focus-visible` on any focus, so the input source decides.
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  useEffect(() => trackInput(), []);

  const shown = useMemo(() => matchOptions(query), [query]);
  const typed = query.trim();
  const items = useMemo(() => shown.map((o) => ({ value: o.key, label: o.label })), [shown]);

  const openList = useCallback(() => {
    // A list that opens lights nothing and shows nothing under the control. An arrow key that opens it
    // lights its option after this, in the same event (`onHighlight`).
    if (!open) {
      setPreviewKey(null);
      const scroller = scrollerOf(rootRef.current);
      // A second add during the first one's movement: a landing still gliding ends at its place, one not started yet is
      // dropped (its section mounts at rest where the stack puts it), and the control shows again. An Undo's glide stops
      // where it stands, so one loop writes the scroll (code review L1).
      glide.current?.finish();
      undoGlides.get(viewId)?.stop();
      landings.delete(viewId);
      // The hold of an add's row glide goes with the landing it served.
      if (hostRef.current) hostRef.current.style.transform = '';
      controlFade.current?.cancel();
      controlFade.current = null;
      setControlHidden(false);
      // The open's spacer holds the page's end from here (`fill`), so a room kept after an add goes.
      setKeepPx(0);
      // Reopened while the close glides back: it opens from where the page shows, and still goes back to the first place.
      if (!closingRef.current) {
        openFrom.current = scroller?.scrollTop ?? null;
        userScrolled.current = false;
      }
      closingRef.current = false;
      setClosing(false);
      setListOut(false);
      anchor.current ??= holdScrollAnchor(scroller, SECTION_ROOM_ANIMATION_ID);
      openAt.current = scroller?.scrollTop ?? null;
      setListSide(preferredListSide(rootRef.current, OPTIONS.length, null));
    }
    setOpen(true);
    setLandingKey(null);
  }, [open, viewId]);
  // Close without an add (Escape, a press outside, Tab away): the list and the preview fade out and the
  // page glides back to where it was before the open; then the room goes. At once with no movement.
  const closeList = useCallback(() => {
    if (!open) return;
    setOpen(false);
    if (canMove()) {
      closingRef.current = true;
      setClosing(true);
      setListOut(true);
    } else {
      releaseAnchor();
    }
  }, [open, releaseAnchor]);
  // A list that opens again while an add waits for its preview to turn solid finishes that add first.
  // It lands nothing then: the page has changed under the preview it measured.
  useEffect(() => {
    if (!open) return;
    flushPendingAdd();
    landings.delete(viewId);
  }, [open, flushPendingAdd, viewId]);

  // While the list is open: the page glides once so the whole list fits above the slot (`revealTarget`), and the spacer
  // under the preview gives the page the room that glide needs. The preview grows downward only, so the slot's top,
  // measured here, is where the slot's was.
  //
  // - Scroll anchoring is off from the press (`openList`), and the scroll the press found is put back here if the browser
  //   moved it in this commit anyway: the glide starts from what the person saw, the same in a fresh page and after other
  //   views were open.
  // - The glide (`glideScroll`, `ACC_PAGE_GLIDE`) starts after this commit, so the list's mount is over before its first
  //   frame. Nothing else mounts during it: no option is lit yet, so no preview.
  // - `fill`: the page stays at least long enough for the scroll target and for the view as it stands (the scroller's
  //   top plus its height), so the page's end never pulls the scroll back when the preview gets shorter (another
  //   option's); the spacer shrinks again when the preview grows. It runs before paint (a size observer on the slot's
  //   host) and on each scroll.
  // - When the page's end pulled anyway (the browser clamped the scroll before `fill` ran), the scroll goes back to
  //   where it was before paint, so nothing above the preview moves.
  // - A wheel or a touch while the list is open is the person's own scroll: the close then leaves the page where it is.
  useLayoutEffect(() => {
    if (!open || listSide === 'bottom') return undefined;
    const root = rootRef.current;
    const spacer = spacerRef.current;
    const scroller = scrollerOf(root);
    if (!root || !spacer || !scroller) return undefined;
    if (openAt.current !== null && Math.abs(scroller.scrollTop - openAt.current) > 0.5) scroller.scrollTop = openAt.current;
    openAt.current = null;
    const height = scroller.clientHeight;
    const list = panelRef.current?.querySelector<HTMLElement>('[role="listbox"]') ?? null;
    const target = revealTarget(height, list?.scrollHeight ?? 0);
    const top = root.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    const want = scroller.scrollTop + top - target;
    let last = scroller.scrollTop;
    // On a page shorter than the window (a pinned tab) `scrollHeight` reads the window's height, not the page's (the page
    // box's `min-h-full`), so a spacer grown by the deficit stayed inside that slack and the open's glide found no room
    // and did not run. The spacer first takes the window's height there, so the page overflows and the loop reads the
    // page's own height; it never paints at that height (before paint).
    const fill = () => {
      const need = Math.max(want + height, last + height);
      if (need > height + 0.5 && scroller.scrollHeight <= height + 0.5) spacer.style.height = `${spacer.offsetHeight + height}px`;
      for (let i = 0; i < 4; i++) {
        const deficit = need - scroller.scrollHeight;
        if (Math.abs(deficit) < 0.5) break;
        const size = spacer.offsetHeight;
        const next = Math.max(0, size + deficit);
        if (Math.abs(next - size) < 0.5) break;
        spacer.style.height = `${next}px`;
      }
    };
    fill();

    let run: PageGlide | null = null;
    if (Math.abs(top - target) > SETTLED_PX) {
      const from = scroller.scrollTop;
      const to = Math.max(0, Math.min(scroller.scrollHeight - height, want));
      if (Math.abs(to - from) >= 1) {
        run = glideScroll(scroller, {
          to,
          ms: reduce ? 0 : undefined,
          onFrame: () => {
            last = scroller.scrollTop;
          },
        });
      }
    }

    const hold = () => {
      fill();
      if (Math.abs(scroller.scrollTop - last) > 0.5) scroller.scrollTop = last;
    };
    const onScroll = () => {
      const now = scroller.scrollTop;
      const atEnd = now >= scroller.scrollHeight - height - 1;
      // A scroll back that lands on the page's end is the page's end pulling: undo it.
      if (now < last - 0.5 && atEnd) {
        hold();
        return;
      }
      last = now;
      fill();
    };
    const onUser = () => {
      userScrolled.current = true;
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    scroller.addEventListener('wheel', onUser, { passive: true });
    scroller.addEventListener('touchstart', onUser, { passive: true });
    // The slot keeps its 48px; the preview under it changes height with the lit option, so the host is watched.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(hold);
    observer?.observe(hostRef.current ?? root);
    return () => {
      run?.stop();
      scroller.removeEventListener('scroll', onScroll);
      scroller.removeEventListener('wheel', onUser);
      scroller.removeEventListener('touchstart', onUser);
      observer?.disconnect();
    };
  }, [open, reduce, listSide]);

  // The close: the preview fades out where it stands while the page glides back to where it was before
  // the open (no further than the page's end without the room, and nowhere once the person scrolled meanwhile); when
  // both are done the room goes, with the scroll already where the shorter page puts it, so nothing jumps. Escape during
  // the open's glide starts this from the place shown. Reduced motion: the scroll goes there at once; the fades stay.
  useLayoutEffect(() => {
    if (!closing) return undefined;
    const root = rootRef.current;
    const host = hostRef.current;
    const scroller = scrollerOf(root);
    let disposed = false;
    const finish = () => {
      if (disposed) return;
      disposed = true;
      closingRef.current = false;
      setClosing(false);
    };
    if (!root || !host || !scroller) {
      finish();
      return undefined;
    }
    const end = scrollEnd(scroller, host.offsetHeight - root.offsetHeight);
    const now = scroller.scrollTop;
    const back = userScrolled.current || openFrom.current === null ? now : openFrom.current;
    const to = Math.max(0, Math.min(back, end));
    const fadeOut = fadeTo(previewRef.current, 0);
    let glided = false;
    let faded = false;
    const check = () => {
      if (glided && faded) finish();
    };
    const timer = window.setTimeout(() => {
      faded = true;
      check();
    }, ACC_PAGE_GLIDE.fadeMs);
    const run = glideScroll(scroller, {
      to,
      ms: reduce || Math.abs(to - now) < 1 ? 0 : undefined,
      onEnd: () => {
        glided = true;
        check();
      },
    });
    return () => {
      const done = disposed;
      disposed = true;
      window.clearTimeout(timer);
      run.stop();
      // Reopened before the close ended: the preview shows again at full opacity.
      if (!done) fadeOut?.cancel();
    };
  }, [closing, reduce]);
  // The room has gone (no list, no preview, no landing, nothing held): scroll anchoring comes back.
  const roomGone = !open && !closing && landingKey === null && holdPx === 0;
  useEffect(() => {
    if (roomGone) releaseAnchor();
  }, [roomGone, releaseAnchor]);

  // The list fades in when it opens and out when it closes (it stays drawn, inert, until its fade ends).
  const [panelEl, setPanelEl] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (open && panelEl) fadeTo(panelEl, 1);
  }, [open, panelEl]);
  useLayoutEffect(() => {
    if (!listOut || open) return undefined;
    const out = fadeTo(panelEl, 0);
    if (!out) {
      const timer = window.setTimeout(() => setListOut(false), 0);
      return () => window.clearTimeout(timer);
    }
    let live = true;
    const done = () => {
      if (live) setListOut(false);
    };
    out.finished.then(done, () => undefined);
    return () => {
      live = false;
      out.cancel();
    };
  }, [listOut, open, panelEl]);

  // The list's height: the room on its open side, measured again when the slot moves (the page's scroll, the
  // reveal included), when the window resizes and when the rows change.
  const [listEl, setListEl] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open || !listEl) return undefined;
    const fit = () => {
      fitList(listEl, rootRef.current, listSide);
      if (listSide === 'bottom') {
        const h = Math.ceil(panelRef.current?.getBoundingClientRect().height ?? listEl.getBoundingClientRect().height);
        setBottomListHeight((prev) => (prev === h ? prev : h));
      } else {
        setBottomListHeight((prev) => (prev === 0 ? prev : 0));
      }
    };
    fit();
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const nextSide = preferredListSide(rootRef.current, shown.length, listEl);
        if (nextSide !== listSide) {
          setListSide(nextSide);
          return;
        }
        fit();
      });
    };
    const scroller = scrollerOf(rootRef.current);
    scroller?.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    if (scroller) observer?.observe(scroller);
    return () => {
      cancelAnimationFrame(frame);
      scroller?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      observer?.disconnect();
    };
  }, [open, listEl, shown, listSide]);

  const pos = usePosition({
    // It keeps its place while it fades out.
    anchor: open || listOut ? rootRef : null,
    side: listSide,
    align: 'center',
    sideOffset: LIST_GAP,
    collisionPadding: LIST_GAP,
    flip: false,
    fit: 'size',
    boundary: () => scrollerOf(rootRef.current),
  });

  const layerRef = useLayer({
    active: open,
    trigger: rootRef,
    modal: false,
    closeOnOutsidePress: true,
    closeOnFocusOut: true,
    // The field handles Escape itself: the first closes, a second clears the text.
    closeOnEscape: false,
    contains: (target) => Boolean(rootRef.current?.contains(target) || panelRef.current?.contains(target)),
    onDismiss: closeList,
  });
  // One ref for the panel for the control's life: a new one on every render detached and attached the panel again,
  // which bound its layer and its placement anew and measured the page (a forced layout) in every render of the control,
  // the press that adds and the add's own commit included.
  const panelRefs = useMemo(() => composeRefs(layerRef, pos.ref, panelRef, setPanelEl), [layerRef, pos.ref]);

  const startStaging = (optionKey: string, spec: ViewSectionSpec, defaultTitle: string, plainLabel: string) => {
    glide.current?.finish();
    flushPendingAdd();
    const prev = stagedStateRef.current;
    if (prev && stagedCommittedRef.current !== prev.spec.id) {
      forgetDeletedViewSection(viewId, prev.spec.id, pinnedBase);
    }
    stagedCommittedRef.current = null;
    closingRef.current = false;
    setClosing(false);
    setOpen(false);
    setListOut(canMove());
    setQuery('');
    setPreviewKey(null);
    setKeepPx(0);
    releaseAnchor();
    const byKey = isFocusFromKeyboard();
    setStagedSolid(false);
    setStaged({ optionKey, spec, defaultTitle, plainLabel, titleDraft: defaultTitle });
    if (byKey) {
      requestAnimationFrame(() => document.getElementById(`${id}-staged-name`)?.focus({ preventScroll: true }));
    } else if (document.activeElement === inputRef.current) {
      inputRef.current?.blur();
    }
  };

  const discardStaged = useCallback(() => {
    const pending = pendingAdd.current;
    if (pending) {
      pendingAdd.current = null;
      pending.cancel();
    }
    const cur = stagedStateRef.current;
    if (cur && stagedCommittedRef.current !== cur.spec.id) {
      forgetDeletedViewSection(viewId, cur.spec.id, pinnedBase);
    }
    const byKey = isFocusFromKeyboard();
    setStaged(null);
    setStagedSolid(false);
    if (byKey) requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    else resetFocusAfterRemoval();
  }, [viewId, pinnedBase]);

  const confirmStaged = useCallback(() => {
    const cur = stagedStateRef.current;
    if (!cur || pendingAdd.current) return;
    const finalSpec = effectiveStagedSpec(cur);
    const finalTitle = effectiveStagedTitle(cur);
    const byKey = isFocusFromKeyboard();
    const commit = () => {
      const stagedTop = stagedRef.current?.getBoundingClientRect().top ?? null;
      const stored = addViewSection(viewId, finalSpec, pinnedBase);
      enterSectionAtRest(viewId, stored.id);
      stagedCommittedRef.current = stored.id;
      const hasStack = Boolean(rootRef.current?.closest('[data-view-canvas]')?.querySelector('[data-home-group-stack]'));
      if (mounted.current && hasStack) {
        noteLanding(viewId, { id: stored.id, top: stagedTop, key: cur.optionKey, title: finalTitle, spacer: 0, byKey });
        setLandingKey(cur.optionKey);
      } else if (mounted.current) {
        setStaged(null);
        setStagedSolid(false);
      }
      announceAdded(viewId, stored, pinnedBase);
    };

    if (canMove() && !reduce) {
      setStagedSolid(true);
      const timer = window.setTimeout(flushPendingAdd, SOLID_CAP_MS);
      pendingAdd.current = { cancel: () => window.clearTimeout(timer), run: commit, gate: 'solid' };
    } else {
      commit();
    }
  }, [viewId, pinnedBase, reduce, flushPendingAdd]);

  const handleUpdateStagedSpec = useCallback((updater: (prev: ViewSectionSpec) => ViewSectionSpec) => {
    setStaged((prev) => {
      if (!prev) return null;
      const currentSpec = effectiveStagedSpec(prev);
      const next = updater(currentSpec);
      const nextTitle = 'title' in next && typeof next.title === 'string' && next.title.trim() ? next.title : prev.titleDraft;
      return {
        ...prev,
        spec: { ...next, id: prev.spec.id } as ViewSectionSpec,
        titleDraft: nextTitle,
      };
    });
  }, []);

  const choose = (key: string) => {
    const option = OPTIONS.find((o) => o.key === key);
    if (!option) return;
    const nameOf = (section: ViewSectionSpec) => sectionLabel(viewId, section);
    if (option.key === ADD_SECTION_CUSTOM) {
      const defaultTitle = freeViewSectionTitle(viewId, ACC_CUSTOM_SECTION_DEFAULT_TITLE, nameOf, pinnedBase);
      const starterSpec = createStarterCustomSectionSpec(viewId, defaultTitle, pinnedBase);
      startStaging(ADD_SECTION_CUSTOM, starterSpec, defaultTitle, ACC_CUSTOM_SECTION_DEFAULT_TITLE);
      return;
    }
    if (!option.spec) return;
    const defaultTitle = names.map.get(option.key) ?? freeViewSectionTitle(viewId, option.label, nameOf, pinnedBase);
    const stagedId = allocateStagedSectionId(viewId, option.spec.id, defaultTitle, option.label, pinnedBase);
    const stagedSpec = {
      ...titled(option.spec, option, defaultTitle),
      id: stagedId,
    } as ViewSectionSpec;
    startStaging(option.key, stagedSpec, defaultTitle, option.label);
  };

  const lb = useListbox<string>({
    id: `${id}-list`,
    focus: 'activedescendant',
    owner: 'input',
    items,
    query: typed.toLowerCase(),
    filter: false,
    autoHighlight: true,
    chooseFirstMatch: true,
    announce: open,
    onHighlight: (key, details) => {
      // An arrow key on the closed field opens the list (its first option is lit then, below).
      if (details.reason === 'list-navigation' && !open) openList();
      if (key !== null) setPreviewKey(key);
    },
    onChoose: choose,
  });

  // No option is lit when the list opens: the highlight goes when the list closes, so nothing stays
  // chosen on the closed field and the next opening starts with none. An arrow key that opens the list
  // lights its option itself (`move`), in the same event.
  useLayoutEffect(() => {
    if (!open) lb.listbox.highlight(null, { reason: 'filter', scroll: false });
    // `lb.listbox` is one object for the hook's life.
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Typing lights the first match, so Enter adds it (typed text is a request); a field typed back to empty lights none.
  // The highlight reaches `onHighlight`, which points the preview at it.
  const firstKey = shown[0]?.key ?? null;
  useLayoutEffect(() => {
    if (!open) return;
    lb.listbox.highlight(typed ? firstKey : null, { reason: 'filter', scroll: false });
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * A landing whose section never mounted (the stack did not draw it): nothing jumps and the control comes back. The control's fade-out is cancelled and it fades in; the preview fades out where it
   * stands; then, in one commit, the preview goes while the held room takes its block, so the page's end stays, and the
   * hold of the row glide decays on the compositor; the page then glides to its end without the room, and the room goes.
   */
  const expireLanding = () => {
    const out = fadeTo(previewRef.current, 0);
    const drop = () => {
      if (!mounted.current) return;
      // The control's fade-out held it at opacity 0 (`fill: forwards`): it goes here, and the control fades in.
      controlFade.current?.cancel();
      controlFade.current = null;
      const host = hostRef.current;
      const scroller = scrollerOf(host);
      const room = (spacerRef.current?.offsetHeight ?? 0) + (previewRef.current?.offsetHeight ?? 0);
      // The row glide's hold, as it wrote it (`closeRowEarly`).
      const shift = Number(/translateY\((-?[\d.]+)px\)/.exec(host?.style.transform ?? '')?.[1] ?? 0);
      flushSync(() => {
        setStaged(null);
        setStagedSolid(false);
        setLandingKey(null);
        setHoldPx(room);
        setControlHidden(false);
      });
      fadeTo(rootRef.current, 1);
      if (host) {
        host.style.transform = '';
        if (Math.abs(shift) >= 0.5 && !reduce && canMove()) {
          host.animate([{ transform: `translateY(${shift}px)` }, { transform: 'translateY(0px)' }], {
            duration: ACC_PAGE_GLIDE.fadeMs,
            easing: ACC_SECTION_ROOM.easing,
          });
        }
      }
      const release = () => {
        glide.current = null;
        if (mounted.current) setHoldPx(0);
      };
      if (!scroller || room < 0.5) {
        release();
        return;
      }
      const to = Math.max(0, Math.min(scroller.scrollTop, scrollEnd(scroller, room)));
      glide.current = glideScroll(scroller, { to, ms: reduce || Math.abs(to - scroller.scrollTop) < 1 ? 0 : undefined, onEnd: release });
    };
    if (out) out.finished.then(drop, drop);
    else drop();
  };

  // The landing, once the new section has mounted (the stack mounts it in a transition): runs after every render until
  // the landing is spent or too old, in whichever slot the view shows by then. Focus goes to the section's title.
  //
  // In place on every view, in one frame before paint: the preview goes and the section
  // stands where it stood (it mounted at rest), the control already under it; the section and the control are held there
  // by a `translateY` the size of the control's old row, and the spacer keeps the page's end. Then one glide
  // (`glideScroll`) moves the scroll up by that row while the hold shrinks in the same frame: the content above glides
  // down to meet the section, which stays, and the control fades in under it. When the page would end too soon to keep
  // the section there (a short section), the page's end keeps the room it lacks (`keepPx`) until the person scrolls up,
  // so the section still stays. At the end the hold and the spacer go, with nothing left to move. Reduced motion: the
  // scroll goes there at once.
  useEffect(() => {
    if (open || !landings.has(viewId)) return undefined;
    let frame = 0;
    const settle = () => {
      const target = landings.get(viewId);
      // A control the add replaced (a state gate replaced the canvas's tree) leaves the landing to the one on the page.
      if (!target || !rootRef.current?.isConnected) return;
      cancelAnimationFrame(frame);
      if (performance.now() - target.at > LANDING_MS) {
        landings.delete(viewId);
        expireLanding();
        return;
      }
      const section = document.getElementById(homeGroupId(target.id));
      if (!section) {
        frame = requestAnimationFrame(settle);
        return;
      }
      landings.delete(viewId);
      const scroller = scrollerOf(section);
      const title = document.getElementById(homeGroupTitleId(target.id));
      const held = spacerRef.current?.offsetHeight ?? 0;
      // The preview goes in this same frame (a synchronous commit), so the section never shows beside its own preview.
      flushSync(() => {
        setStaged(null);
        setStagedSolid(false);
        setLandingKey(null);
        setHoldPx(held);
        setControlHidden(false);
      });
      const host = hostRef.current;
      const control = rootRef.current;
      const row = target.top !== null ? target.top - section.getBoundingClientRect().top : 0;
      const movers = [section, host].filter((el): el is HTMLElement => !!el);
      let shownY = row;
      const place = (progress: number) => {
        const y = Math.round(row * (1 - progress) * 100) / 100;
        shownY = y;
        for (const el of movers) el.style.transform = Math.abs(y) < 0.5 ? '' : `translateY(${y}px)`;
      };
      controlFade.current?.cancel();
      controlFade.current = null;
      fadeTo(control, 1);
      // The scroll goes no further than the page allows with the spacer still there, and never down for the page's end:
      // what the page lacks under a short section stays as a room at its end (`keepPx`) until the person scrolls up, so
      // the section stays where its preview stood.
      const to = scroller ? Math.max(0, Math.min(scrollEnd(scroller), scroller.scrollTop - row)) : 0;
      const release = (completed = true) => {
        // A wheel or a press stopped the glide (the person took the page): the hold that is left decays over the
        // fade clock on the compositor, where the scroll stopped, instead of going in one frame (code review L3).
        const rest = completed ? 0 : shownY;
        place(1);
        if (Math.abs(rest) >= 0.5 && !reduce && canMove()) {
          for (const el of movers) {
            el.animate([{ transform: `translateY(${rest}px)` }, { transform: 'translateY(0px)' }], {
              duration: ACC_PAGE_GLIDE.fadeMs,
              easing: ACC_SECTION_ROOM.easing,
            });
          }
        }
        glide.current = null;
        if (mounted.current) {
          setHoldPx(0);
          setKeepPx(scroller ? Math.max(0, Math.ceil(scroller.scrollTop - scrollEnd(scroller, held))) : 0);
        }
      };
      // After the row glide that ran from the press (`closeRowEarly`) the section stands where the preview stood: the
      // hold goes with nothing to move. What is left (the stack placed it otherwise) glides on in the same direction.
      if (!scroller || (Math.abs(row) < 0.5 && Math.abs(to - scroller.scrollTop) < 0.5)) {
        release();
      } else if (target.stopped) {
        // The person stopped the row glide: no second glide, the hold decays where the page stands.
        shownY = row;
        release(false);
      } else {
        place(0);
        glide.current = glideScroll(scroller, { to, ms: reduce ? 0 : undefined, onFrame: place, onEnd: release });
      }
      if (title) focusLanded(title, target.byKey, inputRef.current);
    };
    frame = requestAnimationFrame(settle);
    // The section's mount is seen right after its commit, before the next frame's callbacks run: no frame shows the
    // section and its preview together, or the section a row higher than its preview stood.
    const canvas = rootRef.current?.closest('[data-view-canvas]') ?? null;
    const observer =
      canvas && typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            const target = landings.get(viewId);
            if (target && document.getElementById(homeGroupId(target.id))) settle();
          })
        : null;
    if (canvas) observer?.observe(canvas, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  });

  // The field's combobox attributes from the listbox; its handlers go on the field itself (they reach the page's refs).
  const comboboxProps = lb.inputProps(
    { expanded: open },
    {
      id: inputId,
      type: 'text',
      value: query,
      placeholder: ACC_ADD_SECTION_LABEL,
      'aria-label': ACC_ADD_SECTION_LABEL,
      autoComplete: 'off',
      spellCheck: false,
      enterKeyHint: 'done',
    },
  ) as React.InputHTMLAttributes<HTMLInputElement>;

  const onRootMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    // A press anywhere on the slot (glyph, padding) focuses the field and opens the list.
    if (event.target !== inputRef.current) {
      event.preventDefault();
      inputRef.current?.focus({ preventScroll: true });
    }
    setKeyboardFocus(false);
    openList();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // An input method's Enter confirms a candidate: it neither opens the list nor reaches the listbox.
    if (isComposing(event)) return;
    if (event.key === 'Escape') {
      if (open) closeList();
      else if (query) setQuery('');
      else return;
      // The list's own Escape would act too: this one is the field's.
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // Enter chooses only from the open list, with its preview showing. On the closed field it opens the list (as
    // ArrowDown does), and the listbox never sees it (code review H1).
    if (event.key === 'Enter' && !open) {
      event.preventDefault();
      openList();
    }
    // Tab away closes the list, wherever focus goes next: the next control, or out of the page when the field is the
    // page's last control (at 390px nothing follows it). The key moves focus
    // as usual.
    if (event.key === 'Tab' && open) closeList();
  };

  // The option the preview draws: the last lit one while any option shows (also while it fades out on a close); none
  // with no match. After an add, the added option until its section has landed (unless the staged section itself stands in).
  const landingOption = !open && staged === null && landingKey !== null ? (OPTIONS.find((o) => o.key === landingKey) ?? null) : null;
  const previewOption = open || closing ? (shown.length > 0 ? (OPTIONS.find((o) => o.key === previewKey) ?? null) : null) : landingOption;
  const previewShownKey = previewOption?.key ?? null;
  // The crossfade keeps at most two previews mounted: the incoming one and the one it replaces.
  const [fade, setFade] = useState<{ current: string | null; outgoing: string | null }>({ current: null, outgoing: null });
  if (fade.current !== previewShownKey) {
    setFade({ current: previewShownKey, outgoing: reduce || !open ? null : fade.current });
  }
  // The outgoing preview leaves once its fade is done. A timer, not the animation's end: a preview that moves into the
  // Manager scope below remounts, and its fade's end is not reported then.
  const outgoingKey = fade.outgoing;
  useEffect(() => {
    if (outgoingKey === null) return undefined;
    const timer = window.setTimeout(
      () => setFade((f) => (f.outgoing === outgoingKey ? { ...f, outgoing: null } : f)),
      reduce ? 0 : CROSSFADE_S * 1000 + 50,
    );
    return () => window.clearTimeout(timer);
  }, [outgoingKey, reduce]);
  // One Manager data scope for the open list and staged section: the canvas's. The first time a Manager option is lit
  // or staged, the slot asks the canvas to mount it (before paint), so the add that may follow pays for no data scope;
  // the preview waits for it rather than mounting a second one. Outside a canvas, the slot mounts one
  // itself, kept until the list and staged section close.
  const managerInScope = useManagerDataInScope();
  const warmManager = useWarmManagerData();
  const [ownManagerScope, setOwnManagerScope] = useState(false);
  const previewNeedsManager = previewOption?.spec ? sectionNeedsManagerData(previewOption.spec) : false;
  const stagedNeedsManager = staged ? sectionNeedsManagerData(staged.spec) : false;
  useLayoutEffect(() => {
    if ((open || staged !== null) && (previewNeedsManager || stagedNeedsManager) && !managerInScope) {
      warmManager?.();
    }
  }, [open, staged, previewNeedsManager, stagedNeedsManager, managerInScope, warmManager]);
  if ((open || staged !== null) && (previewNeedsManager || stagedNeedsManager) && !managerInScope && !ownManagerScope && !warmManager) {
    setOwnManagerScope(true);
  }
  if (!open && !closing && landingKey === null && staged === null && ownManagerScope) setOwnManagerScope(false);
  const managerPending = Boolean(warmManager) && !managerInScope;

  const resolvedStagedSpec = useMemo(() => (staged ? effectiveStagedSpec(staged) : null), [staged]);

  // Each preview's spec under the name it would be added with: one object per name, so the preview's memoized content
  // does not draw again while the name stays (`PreviewContent`).
  const previewSpecs = useMemo(
    () => new Map(OPTIONS.flatMap((o) => { const spec = PREVIEW_SPECS.get(o.key); return spec ? [[o.key, titled(spec, o, names.map.get(o.key))] as const] : []; })),
    [names],
  );
  const renderPreview = (key: string) => {
    const spec = previewSpecs.get(key) ?? null;
    if (spec && managerPending && sectionNeedsManagerData(spec)) return null;
    if (spec) {
      return <SectionPreview notAdded viewId={viewId} scope={previewScope} section={spec} id={`${id}-preview-${idPart(key)}`} />;
    }
    // Centred under the control, as the control's own ink is.
    if (key === ADD_SECTION_CUSTOM) {
      const customName = freeViewSectionTitle(viewId, ACC_CUSTOM_SECTION_DEFAULT_TITLE, (s) => sectionLabel(viewId, s), pinnedBase);
      const previewLayout = statusGroupLayoutOf(2);
      return (
        <div inert data-view-section-preview="board">
          <SectionHeader id={`${id}-preview-custom`} title={customName} mark={ACC_ADD_SECTION_PREVIEW_LABEL}>
            <div className={STATUS_GRID_BY_COLUMNS[2]} data-custom-section-empty-preview="">
              <SectionGhostCard
                id={`${id}-preview-custom-slot-0`}
                title={ACC_GHOST_CARD_TITLE}
                subtitle={ACC_GHOST_CARD_SUBTITLE}
                ariaLabel={ACC_GHOST_CARD_TITLE}
                corners={groupCornerClass(0, 2, previewLayout)}
                onClick={() => undefined}
              />
              <SectionGhostCard
                id={`${id}-preview-custom-slot-1`}
                title={ACC_GHOST_CARD_TITLE}
                subtitle={ACC_GHOST_CARD_SUBTITLE}
                ariaLabel={ACC_GHOST_CARD_TITLE}
                corners={groupCornerClass(1, 2, previewLayout)}
                onClick={() => undefined}
              />
            </div>
          </SectionHeader>
        </div>
      );
    }
    return null;
  };
  const fadeKeys = [fade.outgoing, fade.current].filter((k, i, all): k is string => k !== null && all.indexOf(k) === i);
  const previews = fadeKeys.map((key) => {
    const incoming = key === fade.current;
    return (
      <motion.div
        key={key}
        // A section stands one section gap under the slot (the stack's 40px), where it will stand once added.
        className="min-w-0 pt-10"
        data-add-section-preview-layer={incoming ? 'incoming' : 'outgoing'}
        aria-hidden={incoming ? undefined : true}
        initial={{ opacity: incoming && fade.outgoing !== null ? 0 : 1 }}
        animate={{ opacity: incoming ? 1 : 0 }}
        transition={{ duration: reduce ? 0 : CROSSFADE_S, ease: ACC_EASE_STANDARD }}
      >
        {renderPreview(key)}
      </motion.div>
    );
  });

  const renderOption = (option: SlotOption) => {
    const lit = lb.highlighted === option.key;
    // "Added": the view shows a section of this kind now. The option can still be chosen (it adds one more); its name
    // carries the mark ("Cost & usage, added").
    const added = option.spec !== null && shownKinds.has(option.spec.type);
    const optionProps = lb.optionProps(
      option.key,
      { label: option.label },
      {
        tabIndex: -1,
        onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
        className: cn(lit && '!bg-ui-state-hover'),
        'aria-label': added ? accAddSectionOptionAdded(option.label) : undefined,
      },
    );
    return (
      <MenuItem
        key={option.key}
        {...(optionProps as Record<string, never>)}
        data-add-section-option={option.key}
        data-add-section-added={added ? '' : undefined}
        headline={option.label}
        leadingSymbol={option.icon}
        trailingText={added ? ACC_ADD_SECTION_ADDED : undefined}
      />
    );
  };

  const stagedContent =
    staged && resolvedStagedSpec && !(managerPending && stagedNeedsManager) ? (
      <StagedSectionView
        slotId={id}
        viewId={viewId}
        env={env}
        previewScope={previewScope}
        pinnedBase={pinnedBase}
        staged={staged}
        effectiveSpec={resolvedStagedSpec}
        solid={stagedSolid}
        stagedRef={stagedRef}
        onTitleChange={(next) => setStaged((prev) => (prev ? { ...prev, titleDraft: next } : null))}
        onUpdateSpec={handleUpdateStagedSpec}
        onConfirm={confirmStaged}
        onDiscard={discardStaged}
        onTransitionEnd={(event) => {
          if (stagedSolid && pendingAdd.current?.gate === 'solid' && (event.target as HTMLElement).hasAttribute('data-preview-word')) {
            flushPendingAdd();
          }
        }}
      />
    ) : null;

  return (
    <>
      <div ref={hostRef} className={cn('min-w-0', ADD_SLOT_PAGE_HOST)} data-add-section-host="">
        {stagedContent && (
          <div className="mb-10 min-w-0">
            {ownManagerScope && stagedNeedsManager ? (
              <PreviewManagerScope env={previewScope.env}>{stagedContent}</PreviewManagerScope>
            ) : (
              stagedContent
            )}
          </div>
        )}
        {/* The control: the same 36px borderless pill button in every state (rest, hover, focus, list open). It never grows into a frame. */}
        <div
          id={id}
          ref={rootRef}
          data-view-add-section=""
          data-add-section-open={open ? '' : undefined}
          data-keyboard-focus={keyboardFocus ? '' : undefined}
          onMouseDown={onRootMouseDown}
          className={cn(ADD_SLOT_PAGE, ADD_SLOT_PAGE_WIDTH)}
          // In place, a control the add mounted anew waits hidden until the section lands, then fades in under it.
          style={controlHidden ? { opacity: 0 } : undefined}
        >
          <Icon size={20} className={ADD_SLOT_GLYPH} aria-hidden>
            add_2
          </Icon>
          <span className="grid min-w-0 flex-1 self-stretch items-center [&>*]:[grid-area:1/1]">
            <span aria-hidden className="pointer-events-none invisible select-none whitespace-pre body-medium">
              {ACC_ADD_SECTION_LABEL}
            </span>
            <input
              ref={inputRef}
              {...comboboxProps}
              onFocus={() => setKeyboardFocus(isFocusFromKeyboard())}
              onBlur={() => setKeyboardFocus(false)}
              // The field's own keys first (Escape, Enter on the closed field); the listbox's unless it took the key.
              onKeyDown={(event) => {
                onKeyDown(event);
                if (!event.defaultPrevented) comboboxProps.onKeyDown?.(event);
              }}
              onChange={(event) => {
                setQuery(event.target.value);
                openList();
              }}
              className={ADD_SLOT_PAGE_INPUT}
            />
          </span>
        </div>
        {previewOption && (
          // The preview, under the slot with no container. The outgoing and incoming previews share one cell while they
          // crossfade, each at its own offset (`previews`). Downward only: the slot above never moves.
          <div
            ref={previewRef}
            data-add-section-preview={previewOption.key}
            style={
              listSide === 'bottom' && (open || closing) && bottomListHeight > 0
                ? { paddingTop: bottomListHeight + LIST_GAP }
                : undefined
            }
            className="grid min-w-0 [&>*]:[grid-area:1/1]"
          >
            {ownManagerScope ? <PreviewManagerScope env={previewScope.env}>{previews}</PreviewManagerScope> : previews}
          </div>
        )}
        {/* The room the page needs to scroll the slot to its target: an invisible spacer under the preview. While the list
            is open or closing the reveal sizes it; after an add it holds the page's end until the landing glide is done,
            and through an Undo of an add until the page has glided (`holdPage`). */}
        {(open || closing || landingKey !== null || holdPx > 0 || keepPx > 0) && (
          <div
            ref={spacerRef}
            aria-hidden
            data-add-section-spacer=""
            style={open || closing ? undefined : { height: landingKey !== null ? landingSpacer : Math.max(holdPx, keepPx) }}
          />
        )}
      </div>

      {(open || listOut) &&
        createPortal(
          <div
            ref={panelRefs}
            className={cn('fixed z-[1000] flex flex-col', ADD_SLOT_PAGE_LIST_WIDTH, !open && 'pointer-events-none')}
            // Fading out after a close or an add: drawn, but out of reach and out of the accessibility tree.
            aria-hidden={open ? undefined : true}
            inert={!open}
          >
            <div
              id={`${id}-panel`}
              data-add-section-panel=""
              data-add-section-side={listSide}
              className={cn(ACC_FLOAT_SURFACE, 'flex min-h-0 w-full flex-col overflow-hidden rounded-medium')}
            >
              <div
                {...lb.listProps({
                  ref: setListEl,
                  // Not a tab stop: a list that scrolls is keyboard-focusable by default, so Tab from the field landed on
                  // it and then on the page's body with the list still open. The field owns the keys.
                  tabIndex: -1,
                  'aria-label': ACC_ADD_SECTION_LIST_LABEL,
                  className: cn('relative flex min-h-0 flex-1 flex-col overflow-y-auto scroll-thin p-2', shown.length === 0 && 'hidden'),
                })}
              >
                {shown.map(renderOption)}
              </div>
              {shown.length === 0 && (
                // No match: one muted line that names the query, beside the list (a listbox holds options and groups
                // only); the live region says "No results".
                <p id={`${id}-empty`} className="p-4 body-small text-ui-on-surface-variant">
                  {accAddSectionNoMatch(typed)}
                </p>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

/**
 * "<name> added" with Undo, which takes the section out of the view again, for good. On a pointer Undo focus resets to
 * `document.body` (never into the add control's text input); on a keyboard Undo focus moves to the last remaining
 * section's title through `focusAfterRemoval` (else resets). The section leaves by the stack's exit movement (the
 * store's diff asks for it); the control holds the page's end meanwhile (`holdPage`), so the
 * page's end never pulls the scroll in one frame, and the page glides so the control is in view, on the room's clock
 * (`glideAfterUndo`).
 */
function announceAdded(viewId: string, stored: ViewSectionSpec, base: readonly ViewSectionSpec[] | undefined): void {
  toast.show(accSectionAddedToast(sectionLabel(viewId, stored)), {
    id: SECTION_ADD_TOAST_ID,
    action: {
      label: ACC_VIEW_SECTION_UNDO,
      onClick: () => {
        // A later add's row glide still running ends at its place first (it runs that add), so one loop writes the scroll.
        rowGlides.get(viewId)?.finish();
        const section = document.getElementById(homeGroupId(stored.id));
        const scroller = scrollerOf(section);
        // The room the section frees, and a viewport more: what the page's end may lose through the movement.
        const room = section && scroller && canMove() ? section.getBoundingClientRect().height + scroller.clientHeight : 0;
        if (room > 0) holdPage(viewId, room);
        const byKey = isFocusFromKeyboard();
        if (deleteViewSection(viewId, stored.id, base)) forgetDeletedViewSection(viewId, stored.id, base);
        if (byKey) {
          focusAfterRemoval(() => {
            const canvas = document.querySelector(`[data-view-canvas="${viewId}"]`);
            const groups = canvas ? [...canvas.querySelectorAll<HTMLElement>('[data-home-group]')] : [];
            const lastId = groups.at(-1)?.getAttribute('data-home-group');
            return lastId ? document.getElementById(homeGroupTitleId(lastId)) : null;
          });
        } else {
          resetFocusAfterRemoval();
        }
        if (room > 0) glideAfterUndo(viewId, stored.id);
      },
    },
  });
}
