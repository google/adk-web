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

import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ADK_GRAPH_GLYPH, ADK_STATE_GLYPH, ADK_TRACES_GLYPH } from '../../platform/core/glyphs.ts';
import { Icon } from '../../styles/Icons.tsx';
import { IconButton } from '../../ui/actions/IconButton.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { SettingsPanel } from '../../ui/shared/SettingsPanel.tsx';
import { ToggleRow } from '../../ui/shared/SettingsFields.tsx';
import { DisclosureChevron, useReveal } from '../../ui/shared/Disclosure.tsx';
import { ACC_ACTION_GLYPH, ACC_ACTION_INK } from '../../ui/shared/HeaderIconButton.tsx';
import { GetCodeSnippet } from '../../ui/shared/GetCodeSnippet.tsx';
import { PanelDivider, PanelSection, PANEL_ROW_INSET, PANEL_ROW_PAD, PANEL_STACK, PANEL_STACK_BOX, PANEL_STACK_CLASS } from '../../ui/shared/panel/PanelSection.tsx';
import { PanelEntryRow } from '../../ui/shared/panel/PanelEntryRow.tsx';
import { cn } from '../../ui/shared/conversation/threadParts.tsx';
import { ACC_ROW_HOVER } from '../../ui/shared/hoverInk.ts';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import type { AdkSession } from '../../platform/core/adkTypes.ts';
import type { AgentNodeFacts, CanvasTab, PanelSection as ArchetypePanelSection } from '../../archetypes/contract.ts';
import type { PlaygroundCanvasTab } from './canvas/canvasTabs.ts';
import { ARCHETYPES, archetypesFor, filterVisibleState, useArchetypeProbeRevision } from '../../archetypes/registry.ts';
import {
  ADK_PANEL_ARTIFACTS,
  ADK_PANEL_CLOSE,
  ADK_PANEL_COPIED,
  ADK_PANEL_COPY_ID,
  ADK_PANEL_EVENTS,
  ADK_PANEL_GRAPH,
  ADK_PANEL_SETTINGS_STREAMING,
  ADK_PANEL_STATE,
  ADK_PANEL_TITLE,
  ADK_PANEL_TRACE,
  adkArtifactVersionLabel,
  adkPanelOpenArtifact,
} from '../../copy.ts';
import { artifactKey, type AdkArtifactRef } from './adkArtifacts.ts';

export const ADK_PANEL_ID = 'adk-playground-panel';

/** The entry rows' values, each on its row's line; leave one out when there is nothing to say yet. */
interface PanelEntries {
  trace?: string;
  graph?: string;
  events?: string;
  /** A module canvas tab's row, by tab id (its `summary` until then). */
  [tab: string]: string | undefined;
}

export interface PlaygroundPanelProps {
  app?: string;
  envId?: string;
  probeEnabled?: boolean;
  onClose: () => void;
  entries: PanelEntries;
  onOpenTab: (tab: PlaygroundCanvasTab) => void;
  session: AdkSession | null;
  userId?: string;
  onUserChange?: (userId: string) => void;
  streaming: boolean;
  onStreamingChange: (on: boolean) => void;
  state: Record<string, unknown>;
  /** One per artifact, and one per version of a name saved more than once (`artifactRefs`). */
  artifacts: AdkArtifactRef[];
  onOpenArtifact: (ref: AdkArtifactRef) => void;
}

/** A state value with more to it than its row's line holds: a nested value with entries, or a long or multi-line string. */
const STATE_LONG = 24;
const stateValueOpens = (value: unknown) =>
  typeof value === 'string' ? value.length > STATE_LONG || value.includes('\n') : typeof value === 'object' && value !== null && Object.keys(value).length > 0;

const STATE_ROW = cn('flex w-full items-center gap-2 text-left', PANEL_ROW_INSET, PANEL_ROW_PAD);

/** The row's line: the glyph slot, 8px, the key in Body M (it keeps its width), then the value in code, muted, at the line's end (it truncates). */
const StateLine: React.FC<{ name: string; text: string | null }> = ({ name, text }) => (
  <>
    <span aria-hidden className="flex size-5 shrink-0 items-center justify-center text-ui-on-surface">
      <Icon size={20}>{ADK_STATE_GLYPH}</Icon>
    </span>
    <span className="min-w-0 max-w-[60%] shrink-0 truncate body-medium text-ui-on-surface">{name}</span>
    <span className="min-w-0 flex-1 truncate text-right text-[13px] leading-5 text-ui-on-surface-variant" style={{ fontFamily: CODE_FONT_FAMILY }}>
      {text}
    </span>
  </>
);

/**
 * A state key and its value on one row (Oct 20 spec S7.2): the panel's row anatomy, with the value where an entry
 * row's status sits, before a 20px slot at the line's end. A value its line can't hold (`stateValueOpens`) makes the
 * row a fold: the slot holds the chevron, and the row opens the whole value under it as JSON with Copy (`[session
 * panel]`). While open the block is the value, so the line's end shows none; a plain value is all on its line with an
 * empty slot kept so every value in the panel ends on one edge.
 */
const StateRow: React.FC<{ id: string; name: string; value: unknown }> = ({ id, name, value }) => {
  const [open, setOpen] = useState(false);
  const reveal = useReveal();
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (!stateValueOpens(value)) {
    return (
      <div id={id} className={STATE_ROW} title={`${name}: ${text}`}>
        <StateLine name={name} text={text} />
        <span aria-hidden className="size-5 shrink-0" />
      </div>
    );
  }
  return (
    <div>
      <button id={id} type="button" aria-expanded={open} aria-controls={`${id}-value`} onClick={() => setOpen((was) => !was)} className={cn(ACC_ROW_HOVER, STATE_ROW)}>
        <StateLine name={name} text={open ? null : text} />
        <DisclosureChevron open={open} className="shrink-0 text-ui-on-surface-variant" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="value" id={`${id}-value`} data-state-value="" {...reveal}>
            {/* The block sits on the content edges (`PANEL_STACK_BOX`), 4px under its row and 8px over the next. */}
            <div className={cn('pb-2 pt-1', PANEL_STACK_BOX)}>
              <GetCodeSnippet code={JSON.stringify(value, null, 2)} language="json" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

const ModuleTabEntryRow: React.FC<{
  tab: CanvasTab;
  app: string;
  envId?: string;
  sessionId?: string | null;
  userId?: string;
  eventCount?: number;
  entry?: string;
  onOpen: () => void;
}> = ({ tab, app, envId, sessionId, userId, eventCount, entry, onOpen }) => {
  const dynamic = tab.useSummary?.(app, sessionId, userId, eventCount, envId);
  return (
    <PanelEntryRow
      id={`${ADK_PANEL_ID}-${tab.id}`}
      icon={tab.icon}
      title={tab.label}
      status={entry ?? dynamic ?? tab.summary}
      target={tab.label}
      onOpen={onOpen}
    />
  );
};

const ModulePanelSection: React.FC<{
  section: ArchetypePanelSection;
  app: string;
  nodes: readonly AgentNodeFacts[];
  session: AdkSession | null;
  userId?: string;
  state: Record<string, unknown>;
  envId?: string;
  probeEnabled?: boolean;
}> = ({ section, app, nodes, session, userId, state, envId, probeEnabled }) => {
  const header = section.useHeader?.({ app, envId, probeEnabled });
  const sectionId = `${ADK_PANEL_ID}-${section.id}`;
  const hasBody = header?.hasBody ?? true;
  return (
    <PanelSection
      id={sectionId}
      title={section.label}
      meta={header?.meta}
      headerHover={header?.hover}
      collapsible={header?.collapsible ?? true}
    >
      {hasBody ? (
        <section.Component
          app={app}
          id={sectionId}
          nodes={nodes}
          session={session}
          userId={userId}
          state={state}
          envId={envId}
          probeEnabled={probeEnabled}
        />
      ) : null}
    </PanelSection>
  );
};

/**
 * AdkPlaygroundPanel — the Playground's floating card panel (`AccSettingsPanel` + `PanelSection`), titled "Session":
 * entry rows first (Events, Trace, Graph and any module tabs), then the Stream responses
 * toggle row of its own, then State (with expandable JSON blocks) and Artifacts.
 */
export const PlaygroundPanel: React.FC<PlaygroundPanelProps> = ({
  app,
  envId,
  probeEnabled = true,
  onClose,
  entries,
  onOpenTab,
  session,
  userId,
  streaming,
  onStreamingChange,
  state,
  artifacts,
  onOpenArtifact,
}) => {
  const [copied, setCopied] = useState(false);
  const stateEntries = filterVisibleState(state);

  const probeRevision = useArchetypeProbeRevision();
  const resolution = useMemo(() => {
    void probeRevision;
    return archetypesFor(app, undefined, envId);
  }, [app, envId, probeRevision]);
  const modules = resolution.modules;
  const baseTabs = modules.flatMap((m) => m.build?.canvasTabs ?? []).filter((t) => !t.matches || t.matches(app ?? '', envId));
  const explicitTabs = ARCHETYPES.flatMap((m) => m.build?.canvasTabs ?? []).filter(
    (t) => entries[t.id] !== undefined && !baseTabs.some((b) => b.id === t.id),
  );
  const moduleTabs = [...baseTabs, ...explicitTabs];
  const moduleSections = modules.flatMap((m) => (m.build?.panelSections ?? []).map((section) => ({ section, module: m })));
  const nodesOf = (m: (typeof modules)[number]) => resolution.nodes.filter((n) => n.module === m).map((n) => n.node);

  const copyId = () => {
    if (!session) return;
    navigator.clipboard?.writeText(session.id).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      },
      () => {},
    );
  };

  const sections: React.ReactElement[] = [
    // Events first, then Trace, then Graph, then module tabs, each row named as its tab.
    <div key="entries" className="flex flex-col">
      <PanelEntryRow id={`${ADK_PANEL_ID}-events`} icon="list" title={ADK_PANEL_EVENTS} status={entries.events} target={ADK_PANEL_EVENTS} onOpen={() => onOpenTab('events')} />
      <PanelEntryRow id={`${ADK_PANEL_ID}-trace`} icon={ADK_TRACES_GLYPH} title={ADK_PANEL_TRACE} status={entries.trace} target={ADK_PANEL_TRACE} onOpen={() => onOpenTab('trace')} />
      <PanelEntryRow id={`${ADK_PANEL_ID}-graph`} icon={ADK_GRAPH_GLYPH} title={ADK_PANEL_GRAPH} status={entries.graph} target={ADK_PANEL_GRAPH} onOpen={() => onOpenTab('graph')} />
      {moduleTabs.map((tab) => (
        <ModuleTabEntryRow
          key={tab.id}
          tab={tab}
          app={app ?? ''}
          envId={envId}
          sessionId={session?.id ?? null}
          userId={userId}
          eventCount={session?.events?.length}
          entry={entries[tab.id]}
          onOpen={() => onOpenTab(tab.id)}
        />
      ))}
    </div>,
    ...moduleSections.map(({ section, module }) => (
      <ModulePanelSection
        key={section.id}
        section={section}
        app={app ?? ''}
        nodes={nodesOf(module)}
        session={session}
        userId={userId}
        state={state}
        envId={envId}
        probeEnabled={probeEnabled}
      />
    )),
    // The one run setting: Stream responses as a standalone toggle row. Its own 8px puts its label
    // on the content edge, with the section titles, and its switch's end on the right edge, with their chevrons.
    <div key="streaming">
      <ToggleRow id={`${ADK_PANEL_ID}-streaming`} label={ADK_PANEL_SETTINGS_STREAMING} checked={streaming} onCheckedChange={onStreamingChange} />
    </div>,
    <PanelSection
      key="state"
      id={`${ADK_PANEL_ID}-state`}
      title={ADK_PANEL_STATE}
      defaultOpen={false}
      meta={stateEntries.length > 0 ? String(stateEntries.length) : undefined}
    >
      {stateEntries.length > 0 && (
        <div className="flex flex-col">
          {stateEntries.map(([k, v]) => (
            <StateRow key={k} id={`${ADK_PANEL_ID}-state-key-${k}`} name={k} value={v} />
          ))}
        </div>
      )}
    </PanelSection>,
    <PanelSection key="artifacts" id={`${ADK_PANEL_ID}-artifacts`} title={ADK_PANEL_ARTIFACTS}>
      {artifacts.length > 0 && (
        <div className="flex flex-col">
          {artifacts.map((ref) => {
            const label = ref.version === undefined ? ref.name : adkArtifactVersionLabel(ref.name, ref.version);
            return (
            <button
              key={artifactKey(ref)}
              id={`${ADK_PANEL_ID}-artifact-${ref.name}${ref.version === undefined ? '' : `-v${ref.version}`}`}
              type="button"
              aria-label={adkPanelOpenArtifact(label)}
              onClick={() => onOpenArtifact(ref)}
              className={cn(
                ACC_ROW_HOVER,
                'flex w-full items-center gap-2 text-left',
                PANEL_ROW_INSET,
                PANEL_ROW_PAD,
              )}
            >
              <span aria-hidden className="flex size-5 shrink-0 items-center justify-center text-ui-on-surface">
                <Icon size={20}>draft</Icon>
              </span>
              <span className="min-w-0 flex-1 truncate body-medium text-ui-on-surface">{label}</span>
              <span
                aria-hidden
                className="flex size-5 shrink-0 items-center justify-center text-ui-on-surface-variant"
              >
                <Icon size={20}>chevron_right</Icon>
              </span>
            </button>
            );
          })}
        </div>
      )}
    </PanelSection>,
  ];

  return (
    <SettingsPanel
      id={ADK_PANEL_ID}
      title={ADK_PANEL_TITLE}
      closeLabel={ADK_PANEL_CLOSE}
      onClose={onClose}
      actions={
        session ? (
          <Tooltip content={copied ? ADK_PANEL_COPIED : ADK_PANEL_COPY_ID}>
            <IconButton
              id={`${ADK_PANEL_ID}-copy-id`}
              type="button"
              variant="on-surface"
              size="ui-small"
              aria-label={ADK_PANEL_COPY_ID}
              className={ACC_ACTION_INK}
              onClick={copyId}
            >
              <Icon size={ACC_ACTION_GLYPH}>{copied ? 'check' : 'content_copy'}</Icon>
            </IconButton>
          </Tooltip>
        ) : undefined
      }
    >
      <div className={cn(PANEL_STACK_CLASS, PANEL_STACK)}>
        {sections.map((node, i) => (
          <React.Fragment key={String(node.key)}>
            {i > 0 && <PanelDivider />}
            {node}
          </React.Fragment>
        ))}
      </div>
    </SettingsPanel>
  );
};
