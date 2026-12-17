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
 * The custom-module host: the streamlined inline
 * composer drawn directly inside each customizing section's Edit dialog (`PickOrderDialog`) AND directly inside a
 * section on the page when triggered from the section header's `+` ("Add module") action, plus the face a module's
 * chart takes where the section's own card has no part for it (a Donut). `ViewCanvas` and Home provide it, so a
 * section body in `features/metrics` or `features/fleet` reaches the composer and the face (built in `features/views`)
 * without importing that feature. Outside Home/views (an agent's Overview, a detail page) no provider exists: no
 * inline add control or composer renders.
 *
 * `CustomModuleReadings` reads a section's modules from the section's own sources (`customModuleReading`), mounted only
 * while the section holds a module, so a section with none reads nothing more than before.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { animate } from 'framer-motion';
import type { FleetMetricsDoc } from '../../hub/index.ts';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { ADD_SLOT, ADD_SLOT_GLYPH } from '../../ui/shared/addSlot.ts';
import { ACC_EASE_STANDARD } from '../../ui/shared/motion.ts';
import { isFocusFromKeyboard, prefersReducedMotion } from '../../sdk/core/kernel/index.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import type { KeyMetricsEntry } from '../metrics/keyMetricsTypes.ts';
import { useFleetMetricsScope } from '../metrics/readout/fleetMetricsScope.tsx';
import { useFleetMetrics } from '../metrics/readout/useFleetMetrics.ts';
import { useHubMetrics } from '../metrics/useHubMetrics.ts';
import { useSignals } from '../signals/useSignals.ts';
import { DEFAULT_VIEW_SCOPE } from './builtinViews.ts';
import {
  EXTENSION_MEASURE_PREFIX,
  customModuleDefaultTitle,
  customModuleKey,
  customModuleMeasureOf,
  customModuleReading,
  customModuleStatus,
  useCustomModules,
  type CustomModuleSources,
} from './customModules.ts';
import { useViewTelemetry, type ViewMetricReading } from './viewTelemetry.ts';
import type { ViewCardSpec, ViewCardWidth, ViewScope, ViewSectionSpec } from './viewTypes.ts';
import { ACC_CUSTOM_MODULE_ADD, ACC_VIEW_SECTION_UNDO, accCustomModuleAddedToast } from '../../copy.ts';

/** What a section reads for its modules (`CustomModuleSources` without the reads the host makes itself). */
export type CustomModuleSectionSources = Omit<CustomModuleSources, 'telemetry' | 'signals' | 'extensionMetrics'>;

/** Draft readiness reported by the inline composer to its host (`PickOrderDialog` or on-section host). */
export interface CustomModuleDraftStatus {
  /** True while a valid preview card is ready to add (enables one-click Save in dialogs). */
  ready: boolean;
  /** True while the user has typed text or picked a metric (Escape clears before dismissing). */
  dirty: boolean;
}

/**
 * The inline custom-module composer (`CustomModuleLeaf`), rendered directly in `PickOrderDialog` (`mode="dialog"`) or
 * inline beneath a section's cards on the page (`mode="section"`). Starts idle with one 48px inline row (describe
 * input + `Pick metric`), expanding compact inline pickers, `Add`, and the dashed preview card only when composing.
 */
export interface CustomModuleLeafProps {
  /** The section's store key: its modules live at `<scope>.custom` (`customModules.ts`). */
  scope: string;
  /** The data point used when the user types a breakdown without naming a metric (Cost & usage: Spend). */
  defaultMeasure?: string;
  /** The titles the section's list shows: a module with one of them takes a number ("Spend 2"). */
  takenTitles?: readonly string[];
  /** The composer's DOM id; the composer's parts start with it. */
  frameId: string;
  /** The 48px tonal inline row wrapping the describe input and optional trailing control (`Pick metric` / clear / close). */
  row: (field: React.ReactNode, trailing?: React.ReactNode) => React.ReactNode;
  /** Hands the host's commit (Enter, Add, or Save with an active preview) the composer's commit; returns the added key. */
  registerSubmit: (submit: () => string | void) => void;
  /** Hands the host (Escape / scrim) a clear callback that resets an active draft back to idle. */
  registerClear?: (clear: () => void) => void;
  /** Reports draft status (`ready`, `dirty`) as the user types, picks, adds, or clears. */
  onDraftChange?: (status: CustomModuleDraftStatus) => void;
  /** Runs the registered commit: Enter in the describe line or the preview card's title. */
  submit: () => void;
  /** Commits the new module card (and optional formatted figure for the dialog's list row); returns its list key when hosted in a dialog. */
  onAdd: (card: ViewCardSpec, value?: string) => string | void;
  /** Surface hosting the composer: `'dialog'` (inside `PickOrderDialog`) or `'section'` (inline on the page). */
  mode?: 'dialog' | 'section';
  /** Optional commit button label; default "Add". */
  addLabel?: string;
  /** Focus the describe input on mount (used when opened inline inside a section). */
  autoFocus?: boolean;
  /** Closes an on-section inline composer (Close button or Escape when idle). */
  onClose?: () => void;
  /** What the section reads for its modules, so the preview reads the same figures the section will show. */
  sources?: CustomModuleSectionSources;
  /**
   * The view scope the section reads its modules in (`CustomModuleReadings`' `scope`), so the preview reads the agents,
   * environment and range the stored module will. Unset: the default view scope.
   */
  viewScope?: ViewScope;
  /** The DOM id of one of the section's cards: the preview takes its width (the module's size in the section). */
  sizeOf?: string;
}

export interface CustomModuleFaceProps {
  card: ViewCardSpec;
  title: string;
  reading: ViewMetricReading;
}

/** The composer, which may carry the face as a static (`CustomModuleLeaf.Face`), so a host value of `{ Leaf }` gives both. */
export type CustomModuleLeafComponent = React.ComponentType<CustomModuleLeafProps> & {
  Face?: React.ComponentType<CustomModuleFaceProps>;
};

/** Props for the card configuration modal (`CardConfigModal`) opened when adding or editing a section card. */
export interface CardConfigModalProps {
  id: string;
  open: boolean;
  mode: 'add' | 'edit';
  onClose: () => void;
  initialCard?: ViewCardSpec | null;
  defaultMeasure?: string;
  defaultWidth?: ViewCardWidth;
  allowedWidths?: readonly ViewCardWidth[];
  takenTitles?: readonly string[];
  sources?: CustomModuleSectionSources;
  viewScope?: ViewScope;
  onSave: (card: ViewCardSpec) => void;
}

/** Props for the section YAML editor modal (`SectionYamlDialog`) opened during inline section editing. */
export interface SectionYamlModalProps {
  id: string;
  open: boolean;
  onClose: () => void;
  viewId: string;
  scope?: ViewScope;
  section: ViewSectionSpec;
  onApply: (next: ViewSectionSpec) => void;
}

export interface CustomModuleHost {
  /** The composer, drawn in the Edit dialog under its add slot, with no container. */
  Leaf: CustomModuleLeafComponent;
  /** A module's chart where the section's card has no part for it; default the composer's `Face`. */
  Face?: React.ComponentType<CustomModuleFaceProps>;
  /** Modal for adding or editing any card in a section (`CardConfigModal`), provided by `features/views`. */
  CardModal?: React.ComponentType<CardConfigModalProps>;
  /** Modal for editing a section's live configuration in YAML (`SectionYamlDialog`), provided by `features/views`. */
  YamlModal?: React.ComponentType<SectionYamlModalProps>;
}

const CustomModuleContext = createContext<CustomModuleHost | null>(null);

export const CustomModuleProvider: React.FC<{ value: CustomModuleHost; children: React.ReactNode }> = ({
  value,
  children,
}) => <CustomModuleContext.Provider value={value}>{children}</CustomModuleContext.Provider>;

/** The host, or null outside a view: a dialog with no host draws no "Add custom module" slot. */
export const useCustomModuleHost = (): CustomModuleHost | null => useContext(CustomModuleContext);

/** The host's module face, or null. */
export const useCustomModuleFace = (): React.ComponentType<CustomModuleFaceProps> | null => {
  const host = useCustomModuleHost();
  return host?.Face ?? host?.Leaf.Face ?? null;
};

/** The host's card configuration modal (`CardConfigModal`), or null outside a provider that supplies it. */
export const useCardConfigModal = (): React.ComponentType<CardConfigModalProps> | null => {
  const host = useCustomModuleHost();
  return host?.CardModal ?? null;
};

/** The host's section YAML modal (`SectionYamlDialog`), or null outside a provider that supplies it. */
export const useSectionYamlModal = (): React.ComponentType<SectionYamlModalProps> | null => {
  const host = useCustomModuleHost();
  return host?.YamlModal ?? null;
};

/**
 * A section's modules' readings, by card id. The section passes what it reads (`fleet`, `agents`, its own figures);
 * signals, extension metrics and the view telemetry are read here, signals and extension metrics only when a module
 * needs them. Call it only in a component mounted while the section holds a module.
 */
export function useCustomModuleReadings(
  cards: readonly ViewCardSpec[],
  sources?: CustomModuleSectionSources,
  scope: ViewScope = DEFAULT_VIEW_SCOPE,
): ReadonlyMap<string, ViewMetricReading | null> {
  const measures = cards.map(customModuleMeasureOf);
  const needsSignals = measures.includes('open_signals');
  const needsExtensions = measures.some((m) => m.startsWith(EXTENSION_MEASURE_PREFIX));
  const ownFleet = sources?.fleet !== undefined;
  const fleetScope = useFleetMetricsScope();
  const shared = useFleetMetrics(fleetScope.query, { enabled: !ownFleet && fleetScope.enabled });
  const signals = useSignals({ view: 'all' }, { enabled: needsSignals });
  const extensionMetrics = useHubMetrics(undefined, needsExtensions);
  const telemetry = useViewTelemetry(scope);
  const fleet: FleetMetricsDoc | null = ownFleet ? (sources?.fleet ?? null) : (shared.data ?? null);
  return useMemo(() => {
    const all: CustomModuleSources = { ...sources, fleet, telemetry, signals: signals.data ?? null, extensionMetrics };
    return new Map(cards.map((card) => [card.id, customModuleReading(card, all)]));
  }, [cards, sources, fleet, telemetry, signals.data, extensionMetrics]);
}

/** `useCustomModuleReadings` as a component, for a host that mounts it only while it holds a module. */
export const CustomModuleReadings: React.FC<{
  cards: readonly ViewCardSpec[];
  sources?: CustomModuleSectionSources;
  scope?: ViewScope;
  children: (readings: ReadonlyMap<string, ViewMetricReading | null>) => React.ReactNode;
}> = ({ cards, sources, scope, children }) => {
  const readings = useCustomModuleReadings(cards, sources, scope);
  return <>{children(readings)}</>;
};

const NO_CARDS: readonly ViewCardSpec[] = [];

/** A section's modules inside a view; none outside one (no host) or with no store key. */
export function useSectionCustomModules(scope: string | undefined): readonly ViewCardSpec[] {
  const host = useCustomModuleHost();
  const cards = useCustomModules(scope);
  return host && scope ? cards : NO_CARDS;
}

/** A module's title: its own, else the data point and breakdown ("Spend by model"). */
export const customModuleTitleOf = (card: ViewCardSpec): string =>
  card.title ?? customModuleDefaultTitle(customModuleMeasureOf(card), card.groupBy ?? 'none');

/**
 * A section's modules as entries of its status grid's catalog (`KeyMetricsEntry`, keyed `custom.<card id>`): read from
 * the section's sources, each face built by `customModuleStatus`, a Donut by the host's face.
 */
export const CustomModuleEntries: React.FC<{
  cards: readonly ViewCardSpec[];
  sources?: CustomModuleSectionSources;
  scope?: ViewScope;
  children: (entries: KeyMetricsEntry[]) => React.ReactNode;
}> = ({ cards, sources, scope, children }) => {
  const Face = useCustomModuleFace();
  const readings = useCustomModuleReadings(cards, sources, scope);
  const entries = useMemo(
    () =>
      cards.map((card) => {
        const reading = readings.get(card.id) ?? null;
        const title = customModuleTitleOf(card);
        const body = card.kind === 'donut_share' && reading && Face ? <Face card={card} title={title} reading={reading} /> : undefined;
        return { key: customModuleKey(card), status: customModuleStatus(card, title, reading, body) };
      }),
    [cards, readings, Face],
  );
  return <>{children(entries)}</>;
};

const InlineSectionSlotRow: React.FC<{ children: React.ReactNode; trailing?: React.ReactNode }> = ({ children, trailing }) => {
  const [keyboard, setKeyboard] = useState(false);
  return (
    <div
      className={ADD_SLOT}
      data-section-add-module-row=""
      data-keyboard-focus={keyboard ? '' : undefined}
      onFocus={() => setKeyboard(isFocusFromKeyboard())}
      onBlur={() => setKeyboard(false)}
    >
      <Icon aria-hidden size={20} className={ADD_SLOT_GLYPH}>
        add_2
      </Icon>
      {children}
      {trailing && <div className="-me-2 flex shrink-0 items-center gap-1">{trailing}</div>}
    </div>
  );
};

const sectionSlotRow = (field: React.ReactNode, trailing?: React.ReactNode) => (
  <InlineSectionSlotRow trailing={trailing}>{field}</InlineSectionSlotRow>
);

/**
 * Inline add-module composer rendered directly beneath a section's cards on the page (opened by the section header's
 * `+` "Add module" button). Uses the shared `CustomModuleLeaf` with no modal step, commits
 * immediately with an Undo toast, and closes cleanly on Escape or Close.
 */
export const SectionAddModuleInline: React.FC<{
  /** Section DOM prefix (`${id}-add-module-inline`). */
  id: string;
  open: boolean;
  onClose: () => void;
  scope: string;
  defaultMeasure?: string;
  takenTitles?: readonly string[];
  sources?: CustomModuleSectionSources;
  viewScope?: ViewScope;
  sizeOf?: string;
  /** Stores the card in the section and appends it to the shown list; returns an Undo callback. */
  onCommit: (card: ViewCardSpec) => () => void;
  className?: string;
}> = ({ id, open, onClose, scope, defaultMeasure, takenTitles, sources, viewScope, sizeOf, onCommit, className }) => {
  const host = useCustomModuleHost();
  const commitRef = useRef<(() => string | void) | null>(null);
  const clearRef = useRef<(() => void) | null>(null);
  const dirtyRef = useRef(false);
  // Gently scroll the page scroller just enough to keep the inline composer and its preview card visible when it
  // opens or expands near the bottom of the viewport (250ms standard curve, instant with reduced motion).
  useEffect(() => {
    if (!open || typeof ResizeObserver === 'undefined') return;
    const el = document.getElementById(id);
    const scroller = el?.closest<HTMLElement>('[data-sdk-part="page-scroller-viewport"], [data-acc-zoom-scroller]');
    if (!el || !scroller) return;
    let raf = 0;
    let run: { stop: () => void } | null = null;
    const reveal = () => {
      const room = scroller.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const past = box.bottom + 24 - room.bottom;
      const delta = Math.min(past, box.top - room.top - 16);
      if (delta <= 0.5) return;
      const from = scroller.scrollTop;
      const to = Math.min(from + delta, scroller.scrollHeight - scroller.clientHeight);
      if (to <= from + 0.5) return;
      run?.stop();
      if (prefersReducedMotion()) scroller.scrollTop = to;
      else run = animate(from, to, { duration: 0.25, ease: ACC_EASE_STANDARD, onUpdate: (v) => (scroller.scrollTop = v) });
    };
    let lastHeight = 0;
    const ro = new ResizeObserver(() => {
      const h = el.getBoundingClientRect().height;
      if (h <= lastHeight + 0.5) {
        lastHeight = h;
        return;
      }
      lastHeight = h;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(reveal);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      run?.stop();
    };
  }, [open, id]);
  const registerSubmit = useCallback((run: () => string | void) => {
    commitRef.current = run;
  }, []);
  const registerClear = useCallback((run: () => void) => {
    clearRef.current = run;
  }, []);
  const handleDraftChange = useCallback((status: CustomModuleDraftStatus) => {
    dirtyRef.current = status.dirty;
  }, []);
  const submit = useCallback(() => {
    commitRef.current?.();
  }, []);
  const handleAdd = useCallback(
    (card: ViewCardSpec) => {
      const undo = onCommit(card);
      const title = customModuleTitleOf(card);
      onClose();
      toast.show(accCustomModuleAddedToast(title), {
        action: { label: ACC_VIEW_SECTION_UNDO, onClick: undo },
      });
    },
    [onCommit, onClose],
  );
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape' || e.defaultPrevented || isComposing(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (dirtyRef.current && clearRef.current) {
      clearRef.current();
      return;
    }
    onClose();
  };
  const Leaf = host?.Leaf;
  if (!open || !Leaf) return null;
  return (
    <div
      id={id}
      role="group"
      aria-label={ACC_CUSTOM_MODULE_ADD}
      data-section-inline-add-module=""
      onKeyDown={handleKeyDown}
      className={cn('mt-3 w-full max-w-[560px]', className)}
    >
      <Leaf
        scope={scope}
        defaultMeasure={defaultMeasure}
        takenTitles={takenTitles}
        frameId={id}
        row={sectionSlotRow}
        registerSubmit={registerSubmit}
        registerClear={registerClear}
        onDraftChange={handleDraftChange}
        submit={submit}
        onAdd={handleAdd}
        mode="section"
        autoFocus
        onClose={onClose}
        sources={sources}
        viewScope={viewScope}
        sizeOf={sizeOf}
      />
    </div>
  );
};
