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
 * The section registry: the one map from a view section's type to the body
 * that already draws it, so every view (Builder, Manager, a custom view, a pinned extension's tab) is built from the
 * same blocks and the same `HomeGroup` frame. A body is self-contained: it reads its data from the view's scopes
 * (`ViewCanvas`: Manager Home data, Needs attention's queue, the A2UI surface), never from a host's props.
 *
 * | Type | Body |
 * | :--- | :--- |
 * | `key_metrics` | By the section's flavor (`keyMetricsFlavorOf`), never by the view: Builder's `BuilderKeyMetricsSection`, or Manager's `KeyMetricsGroupBody` |
 * | `agents_table` | `ViewAgentsBody` on `AllAgentsTable`, 10 rows first, mounted lazily; the title counts the agents |
 * | `fleet_map`, `inventory`, `cost`, `issues`, `governance` | The Manager Home bodies (`HOME_GROUPS`) |
 * | `extension_module` | `ExtensionDetailsView` (shared extension details content; legacy YAML fallback only — pinned extensions render directly in `ViewCanvas`) |
 * | `board`, `a2ui_block` | `AnalyticsBoardSection` (body only) and `A2uiOperationalBlockBody` |
 *
 * Every section carries its scope (`SectionScope`, code review #4): its body keys its picks, custom modules and DOM ids
 * by the view and section it sits in, so an edit stays where the person made it. Builder's and Manager's own sections
 * keep the keys and ids they always had (`isOwnSection`).
 *
 * Every section that holds data folds to one line through the one slot (`HomeGroup`'s folded line, UI review 3, K3):
 * Manager's sections from the Manager Home data, Builder's Key metrics to its picked values, Needs attention to its open
 * count, Agents to its count after the title.
 *
 * `SectionPreview` draws one section spec without interaction, for the add slot's preview (solid, with dashed card edges
 * and "Preview" at its title line's end), the YAML dialog and `/views/new`.
 */
import React, { createContext, useContext, useMemo, useState } from 'react';
import { AllAgentsTable, HOME_GROUPS, type HomeGroupSpec } from '../fleet/index.ts';
import { BuilderKeyMetricsSection, useBuilderKeyMetricsFolded } from '../metrics/index.ts';
import { ExtensionDetailsView } from '../extensions/index.ts';
import { SectionHeader } from '../../sdk/patterns/section-header/SectionHeader.tsx';
import { HeaderControlSlot } from '../../platform/shared/HeaderControl.tsx';
import {
  DEFAULT_VIEW_SCOPE,
  SectionScopeProvider,
  isOwnSection,
  keyMetricsFlavorOf,
  useSectionDomId,
  useSectionScope,
  type SectionScope,
  type ViewScope,
  type ViewSectionSpec,
  type ViewSpec,
} from '../../platform/views/index.ts';
import { ACC_ADD_SECTION_PREVIEW_LABEL, ACC_KM_TITLE, ACC_PICK_AGENTS } from '../../copy.ts';
import { A2uiOperationalBlockBody, ViewSurfaceProvider, labelForSection, readsViewSurface, useViewSurface } from './A2uiSurfaceRenderer.tsx';
import { ManagerScopeBoundary, ViewAgentsBody } from './OperationalBlock.tsx';
import { AnalyticsBoardSection } from './widgets/AnalyticsBoardSection.tsx';
import { DEFAULT_FLEET_METRICS_QUERY, FleetMetricsScopeProvider, useFleetMetricsScope } from '../../platform/metrics/readout/index.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { envKeyOf } from '../../ui/shared/environment.ts';
import { PREVIEW_EDGES } from '../../ui/shared/addSlot.ts';
import { VIEW_ENV_ALL, scopeWithEnv } from '../../platform/views/viewEnvironment.ts';
import { defaultViewSectionTitle, unnamedViewSection } from '../../platform/views/viewStore.ts';

/** The Manager Home group each Manager section type draws (`HOME_GROUPS`, `features/fleet/HomeGroups.tsx`). */
const MANAGER_GROUP_ID: Readonly<Partial<Record<ViewSectionSpec['type'], string>>> = {
  fleet_map: 'fleet',
  key_metrics: 'kpis',
  inventory: 'inventory',
  cost: 'cost',
  issues: 'issues',
  governance: 'governance',
};
const MANAGER_GROUPS = new Map(HOME_GROUPS.map((g) => [g.id, g]));

/** The Manager Home group a section draws: a Manager type, or a Key metrics of the Manager flavor. */
const managerGroupOf = (section: ViewSectionSpec): HomeGroupSpec | undefined => {
  if (section.type === 'key_metrics' && keyMetricsFlavorOf(section) === 'builder') return undefined;
  const id = MANAGER_GROUP_ID[section.type];
  return id ? MANAGER_GROUPS.get(id) : undefined;
};

/** Whether a section's body reads the Manager Home data (`ManagerScopeBoundary`). */
export const sectionNeedsManagerData = (section: ViewSectionSpec): boolean => Boolean(managerGroupOf(section));

export { readsViewSurface };

/** A section's title: its own, else the name its body has on Builder and Manager (the same in every view). */
export function sectionLabel(_viewId: string, section: ViewSectionSpec): string {
  if ('title' in section && section.title) return section.title;
  const manager = managerGroupOf(section);
  if (manager) return manager.label;
  if (section.type === 'key_metrics') return ACC_KM_TITLE;
  if (section.type === 'agents_table') return ACC_PICK_AGENTS;
  return labelForSection(section);
}

/** The scope a view's bodies read (its agents and environment): the view canvas provides it. */
const ViewScopeContext = createContext<ViewScope>(DEFAULT_VIEW_SCOPE);
export const ViewScopeProvider = ViewScopeContext.Provider;
const useViewScope = () => useContext(ViewScopeContext);

/**
 * Optional spec updater provided around a staged (unconfirmed) section in `AddSectionSlot`:
 * allows a staged `board` section (`AnalyticsBoardSection`) to mutate its draft cards, sizes,
 * sources, and YAML directly in staging state before the section is committed to `viewStore`.
 */
export type StagedSectionUpdater = (updater: (prev: ViewSectionSpec) => ViewSectionSpec) => void;
const StagedSectionUpdaterContext = createContext<StagedSectionUpdater | null>(null);
export const StagedSectionUpdaterProvider = StagedSectionUpdaterContext.Provider;

/**
 * One scope object per section spec and view (and default name), so a re-render hands the same value to the section's
 * provider. It names the section as the view shows it and by its default name (`defaultViewSectionTitle`: a copy's is
 * its numbered name), which its Edit dialog's name field gives back on an empty name and on Reset to default.
 * A copy's default name depends on the view's other sections, so it is read on every call,
 * and a new scope object stands for a new default name. `base` is a pinned tab's spec sections.
 */
const scopes = new WeakMap<ViewSectionSpec, Map<string, SectionScope>>();
/** The spec each scope object names, for the body that draws it (`useScopedSection`). The pair never changes. */
const sectionOfScope = new WeakMap<SectionScope, ViewSectionSpec>();
function sectionScopeOf(viewId: string, section: ViewSectionSpec, base?: readonly ViewSectionSpec[]): SectionScope {
  let perView = scopes.get(section);
  if (!perView) {
    perView = new Map();
    scopes.set(section, perView);
  }
  const nameOf = (s: ViewSectionSpec) => sectionLabel(viewId, s);
  const defaultTitle = defaultViewSectionTitle(viewId, section, nameOf, base);
  let scope = perView.get(viewId);
  if (!scope || scope.defaultTitle !== defaultTitle) {
    scope = {
      viewId,
      sectionId: section.id,
      own: isOwnSection(viewId, section),
      title: nameOf(section),
      defaultTitle,
      defaultIsTitle: defaultTitle !== nameOf(unnamedViewSection(viewId, section, base)),
    };
    perView.set(viewId, scope);
    sectionOfScope.set(scope, section);
  }
  return scope;
}

/**
 * The section the body around the caller draws, as the view holds it now: the spec its section's scope names (one scope
 * per spec object), else `made`, the spec the body was made for (outside a view's scope). A pure read: nothing a render
 * writes reaches a committed body.
 */
function useScopedSection<T extends ViewSectionSpec>(made: T): T {
  const scope = useSectionScope();
  const now = scope ? sectionOfScope.get(scope) : undefined;
  return now && now.id === made.id && now.type === made.type ? (now as T) : made;
}

// Builder's bodies take their DOM ids from the section's scope: Builder's own ids (`acc-home-kpis`, `acc-home-attention`,
// `acc-home-all`) in Builder, ids of their own anywhere else (a custom view, a second copy, the add slot's preview).

const BuilderKeyMetricsBody: React.FC = () => {
  const id = useSectionDomId('acc-home-kpis');
  return <BuilderKeyMetricsSection id={id} />;
};

const AgentsBody: React.FC = () => {
  const id = useSectionDomId('acc-home-all');
  const scope = useViewScope();
  return <ViewAgentsBody id={id} scope={scope} />;
};

const BoardBody: React.FC<{ viewId: string; section: Extract<ViewSectionSpec, { type: 'board' }> }> = ({ viewId, section }) => {
  const surface = useViewSurface();
  const scope = useViewScope();
  const stagedUpdater = useContext(StagedSectionUpdaterContext);
  return (
    <AnalyticsBoardSection
      bare
      viewId={viewId}
      sectionId={section.id}
      title={section.title}
      cards={section.cards}
      sources={section.sources}
      reported={section.reported === true}
      scope={scope}
      store={surface?.store}
      descriptors={surface?.descriptors}
      customizing={false}
      editable={false}
      onUpdateSectionSpec={stagedUpdater ?? undefined}
    />
  );
};

/** A section's body component, and the spec it was made for (never changed: the body reads the section from its scope). */
interface BodyEntry {
  readonly made: ViewSectionSpec;
  readonly Body: React.FC;
}

/** Whether two specs of one section differ at most by their name. */
function sameButTitle(a: ViewSectionSpec, b: ViewSectionSpec): boolean {
  if (a === b) return true;
  const ra = a as unknown as Readonly<Record<string, unknown>>;
  const rb = b as unknown as Readonly<Record<string, unknown>>;
  const keys = new Set([...Object.keys(ra), ...Object.keys(rb)]);
  keys.delete('title');
  for (const key of keys) if (ra[key] !== rb[key]) return false;
  return true;
}

/**
 * One body component per view and section, kept while the section's content stays: `HomeGroup` renders `<Body />`, so a
 * new component would remount the section's content. A rename makes a new spec object that differs only by its
 * `title`: the body stays mounted and draws the section as the view holds it now, read from its scope
 * (`useScopedSection`), never from this cache, so a render writes nothing a committed body reads. For `type === 'board'`, the body stays stable across card, source, and title edits so inline card editing,
 * resizing, adding, or deleting never remounts `AnalyticsBoardSection` or drops inline edit mode. `keepSectionBodies`
 * forgets the bodies of sections a view no longer holds.
 */
const bodies = new Map<string, BodyEntry>();
function bodyOf(viewId: string, section: ViewSectionSpec): React.FC {
  const manager = managerGroupOf(section);
  if (manager) return manager.Body;
  if (section.type === 'key_metrics') return BuilderKeyMetricsBody;
  if (section.type === 'agents_table') return AgentsBody;
  const key = `${viewId}\n${section.id}`;
  const known = bodies.get(key);
  if (known && (sameButTitle(known.made, section) || (known.made.type === 'board' && section.type === 'board'))) {
    return known.Body;
  }
  let Body: React.FC = () => null;
  if (section.type === 'extension_module') Body = () => <ExtensionDetailsView id={section.extensionId} table={AllAgentsTable} />;
  else if (section.type === 'board') {
    const made = section;
    Body = function BoardSectionBody() {
      return <BoardBody viewId={viewId} section={useScopedSection(made)} />;
    };
  } else if (section.type === 'a2ui_block') {
    const made = section;
    Body = function BlockSectionBody() {
      return <A2uiOperationalBlockBody viewId={viewId} section={useScopedSection(made)} />;
    };
  }
  Body.displayName = `ViewSection(${section.type})`;
  bodies.set(key, { made: section, Body });
  return Body;
}

/**
 * Forgets the bodies of the sections a view no longer holds (a delete once its Undo can no longer run, a view's YAML
 * that dropped one), so the cache holds no spec the page left. The view canvas runs it after each commit of its
 * sections; a section that comes back (Undo) mounts anew anyway.
 */
export function keepSectionBodies(viewId: string, ids: readonly string[]): void {
  const keep = new Set(ids);
  const prefix = `${viewId}\n`;
  for (const key of bodies.keys()) if (key.startsWith(prefix) && !keep.has(key.slice(prefix.length))) bodies.delete(key);
}

export interface SectionGroupContext {
  viewId: string;
  /** The agents the view's Agents section lists, for its title's count; null while unknown. */
  agentsCount: number | null;
  /** The spec's sections of a view the store does not hold, for the default names. */
  base?: readonly ViewSectionSpec[];
}

/** A view section as a `HomeGroup` of the one stack (`HomeGroupStack`): its id, title, body, count, folded line, scope. */
export function sectionGroupOf(section: ViewSectionSpec, { viewId, agentsCount, base: specBase }: SectionGroupContext): HomeGroupSpec {
  const manager = managerGroupOf(section);
  const label = sectionLabel(viewId, section);
  const scope = sectionScopeOf(viewId, section, specBase);
  if (manager) return { ...manager, id: section.id, label, scope };
  const base: HomeGroupSpec = { id: section.id, label, Body: bodyOf(viewId, section), scope };
  if (section.type === 'key_metrics') return { ...base, useFoldedSummary: useBuilderKeyMetricsFolded };
  if (section.type === 'agents_table') return { ...base, count: agentsCount, digest: false };
  if (section.type === 'extension_module') return { ...base, digest: false };
  if (section.type === 'board' || section.type === 'a2ui_block') {
    return { ...base, digest: false };
  }
  return base;
}

/**
 * Whether the Manager Home data is in scope here (a `ViewSectionScopes` above provides it, or the canvas's Manager
 * states do). A preview reads that data instead of mounting a scope of its own, so it shows the same figures as the
 * section will (`?env=` included) and a list of previews mounts no data scope per option (code review M2).
 */
const ManagerDataInScopeContext = createContext(false);
export const useManagerDataInScope = (): boolean => useContext(ManagerDataInScopeContext);

/**
 * Asks the view canvas to mount its Manager Home data now, before a Manager section joins (the add control calls it
 * while a Manager option is lit), so the add itself pays for no data scope. Null outside a canvas.
 */
export const ManagerDataWarmContext = createContext<(() => void) | null>(null);
export const useWarmManagerData = (): (() => void) | null => useContext(ManagerDataWarmContext);

/** One Manager Home data scope for a host that has none (the add slot's open list on Builder), marked as in scope. */
export const PreviewManagerScope: React.FC<{ env?: string; children: React.ReactNode }> = ({ env, children }) => (
  <ManagerScopeBoundary env={env}>
    <ManagerDataInScopeContext.Provider value>{children}</ManagerDataInScopeContext.Provider>
  </ManagerScopeBoundary>
);

/** The agents with a row in environment `env` (a key), sorted: what an agent-level read narrows to. */
const useAgentsInEnv = (env: string): string[] => {
  const rows = useHubAgents().data?.rows;
  return useMemo(
    () => [...new Set((rows ?? []).filter((r) => r.env && envKeyOf(r.env) === env).map((r) => r.agent))].sort(),
    [rows, env],
  );
};

/**
 * Builder's Key metrics in a view narrowed to one environment: its fleet read asks for that environment's agents only
 * (`FleetMetricsQuery.agent`), so its figures are that environment's. Manager's
 * sections narrow through the Manager Home data instead (`ManagerScopeBoundary env`).
 */
const EnvFleetMetricsScope: React.FC<{ env: string; on: boolean; children: React.ReactNode }> = ({ env, on, children }) => {
  const outer = useFleetMetricsScope();
  const agents = useAgentsInEnv(env);
  const query = useMemo(() => ({ ...DEFAULT_FLEET_METRICS_QUERY, agent: agents }), [agents]);
  // Off, it passes the scope above through: it stays in place, so an environment pick mounts nothing again.
  return (
    <FleetMetricsScopeProvider query={on ? query : outer.query} enabled={on ? agents.length > 0 : outer.enabled}>
      {children}
    </FleetMetricsScopeProvider>
  );
};

/** Whether a section is Builder's Key metrics, which reads the fleet metrics scope. */
const readsFleetMetricsScope = (section: ViewSectionSpec): boolean => section.type === 'key_metrics' && !managerGroupOf(section);

/**
 * The data scopes a set of sections reads, mounted once above them. `env` is the view's environment (`all` or a key,
 * `useViewEnv`): it replaces the spec's `scope.env`, so every body that reads the view's scope (Needs attention, Agents,
 * boards, custom modules, Builder's Key metrics) and the Manager Home data show that environment only.
 */
export const ViewSectionScopes: React.FC<{
  view: ViewSpec;
  sections: readonly ViewSectionSpec[];
  env?: string;
  /**
   * The host owns the Manager Home data (the view canvas mounts it beside the stack and reads it for its own states):
   * never mount a scope here. `managerReady`: the host's data is in scope now (else the host holds its Manager sections
   * back until it is).
   */
  managerProvided?: boolean;
  managerReady?: boolean;
  children: React.ReactNode;
}> = ({ view, sections, env, managerProvided = false, managerReady = true, children }) => {
  const inScope = useManagerDataInScope();
  const needsManager = !managerProvided && !inScope && sections.some(sectionNeedsManagerData);
  // The surface scope is always in place and only turns on, so adding a board or block never remounts the stack.
  const [keptSurface, setKeptSurface] = useState(false);
  const needsSurface = keptSurface || sections.some(readsViewSurface);
  if (needsSurface && !keptSurface) setKeptSurface(true);
  const scope = useMemo(() => scopeWithEnv(view.scope, env), [view.scope, env]);
  const narrowsMetrics = scope.env !== VIEW_ENV_ALL && sections.some(readsFleetMetricsScope);
  const surfaceView = useMemo(() => ({ ...view, scope, sections }), [view, scope, sections]);
  let node = <ViewScopeProvider value={scope}>{children}</ViewScopeProvider>;
  node = (
    <EnvFleetMetricsScope env={scope.env} on={narrowsMetrics}>
      {node}
    </EnvFleetMetricsScope>
  );
  // Always in place, so a host's data arriving or leaving changes a value and mounts nothing under it again.
  node = (
    <ManagerDataInScopeContext.Provider value={inScope || needsManager || (managerProvided && managerReady)}>
      {node}
    </ManagerDataInScopeContext.Provider>
  );
  node = (
    <ViewSurfaceProvider view={surfaceView} enabled={needsSurface}>
      {node}
    </ViewSurfaceProvider>
  );
  // Only a host without the Manager data (a preview, whose sections never change) mounts it here, so this never
  // changes the tree of a view canvas.
  if (needsManager) node = <ManagerScopeBoundary env={scope.env}>{node}</ManagerScopeBoundary>;
  return node;
};

/**
 * A board as a narrow preview draws it: every card a row of its own. The YAML dialog's preview pane is about as wide as
 * one third of the view's column (~400px; a third card in the 1152px column is 384px), so each card keeps its real size
 * and stays readable, where the view's thirds and halves squeezed three cards into one row there: cut titles, a label
 * broken inside a word, a sparkline over its figure. Order and anatomy stay; only the row
 * packing differs. Every other section draws as it is.
 */
export const stackedPreviewOf = (section: ViewSectionSpec): ViewSectionSpec =>
  section.type === 'board' ? { ...section, cards: section.cards.map((c) => ({ ...c, width: 'full' as const })) } : section;

/**
 * A preview is a picture: the controls a section shows at rest on a small screen or a touch screen (its cards' Move
 * grips, a nested header's actions) are hidden in it, keeping their room so nothing reflows.
 */
const PREVIEW_PICTURE = '[&_[data-sdk-reorder-handle]]:invisible [&_[data-sdk-part=section-header-actions]]:invisible';

/**
 * One section spec drawn as it would show in a view, title included, with no interaction (`inert`): the add slot's
 * preview (full width), the YAML dialog's preview and `/views/new`'s live preview. `narrow`: the host's pane is about
 * one card wide, so a board's cards take a row each (`stackedPreviewOf`). `notAdded`: the section is not added yet (the
 * add slot's preview): solid, at full opacity, with no container; each outermost card draws its edge
 * dashed and a body with no card one dashed outline (`PREVIEW_EDGES`), and the muted word "Preview" stands beside the
 * section name on the left (`SectionHeader` `mark`). `solid`: the
 * add's hand-over, the dashes turn into the solid edge and the word fades out (150ms). It reads the Manager data in
 * scope when a host provides it (`useManagerDataInScope`), else mounts its own.
 */
export const SectionPreview: React.FC<{
  viewId?: string;
  scope?: ViewScope;
  section: ViewSectionSpec;
  id?: string;
  narrow?: boolean;
  notAdded?: boolean;
  solid?: boolean;
}> = ({ viewId = 'preview', scope = DEFAULT_VIEW_SCOPE, section, id, narrow = false, notAdded = false, solid = false }) => {
  const shown = useMemo(() => (narrow ? stackedPreviewOf(section) : section), [narrow, section]);
  const view = useMemo<ViewSpec>(
    () => ({ id: viewId, name: '', description: '', category: 'custom', scope, sections: [shown] }),
    [viewId, scope, shown],
  );
  const group = sectionGroupOf(shown, { viewId, agentsCount: null });
  return (
    <div
      inert
      data-view-section-preview={section.type}
      data-preview-solid={notAdded && solid ? '' : undefined}
      className={notAdded ? `${PREVIEW_PICTURE} ${PREVIEW_EDGES}` : PREVIEW_PICTURE}
    >
      <PreviewContent
        view={view}
        scope={group.scope ?? null}
        headerId={id ?? `${viewId}-${section.id}-preview`}
        title={group.label}
        mark={notAdded ? ACC_ADD_SECTION_PREVIEW_LABEL : undefined}
        Body={group.Body}
      />
    </div>
  );
};

/**
 * The preview's section, memoized on what it draws: its host renders again on every change of the add control (a lit
 * option, the press that adds, the solid hand-over), and the section's charts and tables need none of it (else each
 * press re-renders the whole previewed section, twice, before the add).
 */
const PreviewContent = React.memo(function PreviewContent({
  view,
  scope,
  headerId,
  title,
  mark,
  Body,
}: {
  view: ViewSpec;
  scope: SectionScope | null;
  headerId: string;
  title: string;
  mark: string | undefined;
  Body: React.FC;
}) {
  return (
    <ViewSectionScopes view={view} sections={view.sections}>
      <SectionScopeProvider value={scope}>
        <SectionHeader id={headerId} title={title} mark={mark}>
          {/* The preview's header is the title line: a body draws no title or header control of its own there, as under
              a view's `HomeGroup` (else Key metrics showed its title twice, with its sources glyph between). */}
          <HeaderControlSlot host={null}>
            <Body />
          </HeaderControlSlot>
        </SectionHeader>
      </SectionScopeProvider>
    </ViewSectionScopes>
  );
});
