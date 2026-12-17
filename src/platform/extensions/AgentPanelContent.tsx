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
 * One panel's body (route 20) in whatever frame holds it: a sub-tab of an extension's entry or agent tab. While it
 * loads, placeholder rows; a failed read says why with Try again (a hook the hub could not read names the extension); a panel the extension doesn't send is an empty
 * state, which says the extension has no such page only when the hub's notes don't say why (it refused it, as an
 * admin-only page for someone else). The notes (dropped blocks, cut rows, the extension's own remarks, its refusal)
 * follow.
 */
import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import type { UseQueryResult } from '@tanstack/react-query';
import { cn } from '../../lib/utils.ts';
import { ACC_CARD_LIST, ACC_CARD_MUTED } from '../../ui/shared/card.ts';
import { cardClass } from '../../ui/shared/motion.ts';
import { QueryReadError } from './ExtensionReadError.tsx';
import { EmptyState, PageLoading, Section, sectionDelay } from '../shared/PageFrame.tsx';
import { AgentPanelBlocks, type PanelBlockActionFor, type PanelRowActionFor, type PanelRowLinkOpener, type PanelTabLinkFor } from './AgentPanelBlocks.tsx';
import type { PanelPageLinkOpener, PanelRead } from './agentPanelsSource.ts';
import {
  ACC_EMPTY_REFRESH,
  ACC_PANEL_EMPTY,
  ACC_PANEL_LOADING,
  ACC_PANEL_NOTES,
  ACC_PANEL_NOT_FOUND_TITLE,
  accPanelLoadFailed,
  accPanelNotFoundBody,
} from '../../copy.ts';

export const AgentPanelContent: React.FC<{
  /** Prefix of every element id: `<id>-loading`, `-error`, `-not-found`, `-blocks`, `-notes`. */
  id: string;
  read: UseQueryResult<PanelRead>;
  /** The extension's label, for the empty state. */
  label: string;
  /** The row's name, for the empty state. */
  agent: string;
  /** What a table's row action runs on this page; unset: no row actions. */
  rowAction?: PanelRowActionFor;
  /** Opens a table row's link, told the extension of the body the row sits in; unset: rows open nothing. */
  openLink?: PanelPageLinkOpener;
  /** What a notice's or kv item's action runs on this page; unset: no buttons beside lines. */
  blockAction?: PanelBlockActionFor;
  /** Builds a figure drill link when a meter or scorecard targets another tab on this extension page. */
  openTab?: PanelTabLinkFor;
  /** Optional cache-bypassing refresh handler for extension-scoped panels; falls back to `read.refetch`. */
  onRefresh?: () => void;
}> = ({ id, read, label, agent, rowAction, openLink, blockAction, openTab, onRefresh }) => {
  const retry = onRefresh ?? (() => void read.refetch());
  const bodyExtension = read.data?.panel?.extension ?? '';
  const openRowLink = useMemo<PanelRowLinkOpener | undefined>(
    () => (openLink ? (link) => openLink(link, bodyExtension) : undefined),
    [openLink, bodyExtension],
  );
  if (read.isLoading) return <PageLoading id={`${id}-loading`} label={ACC_PANEL_LOADING} />;
  if (read.isError || !read.data)
    return (
      <motion.div variants={cardClass} custom={sectionDelay(0)}>
        <QueryReadError id={`${id}-error`} error={read.error} fallback={accPanelLoadFailed} onRetry={retry} />
      </motion.div>
    );
  const { panel, notes } = read.data;
  const extraNotes = !panel ? notes.slice(1) : notes;
  return (
    <>
      {!panel ? (
        <motion.div variants={cardClass} custom={sectionDelay(0)}>
          {/* With notes, surface the first note as the body line (a refusal is no missing page). */}
          <EmptyState
            id={`${id}-not-found`}
            scene="extensions"
            scope="page"
            title={ACC_PANEL_NOT_FOUND_TITLE}
            body={notes[0] ?? accPanelNotFoundBody(label, agent)}
            action={{ label: ACC_EMPTY_REFRESH, onClick: retry }}
          />
        </motion.div>
      ) : panel.blocks.length ? (
        <AgentPanelBlocks
          id={`${id}-blocks`}
          blocks={panel.blocks}
          rowAction={rowAction}
          openLink={openRowLink}
          blockAction={blockAction}
          openTab={openTab}
          reorderable={panel.reorderable}
          ranges={panel.ranges}
          defaultRange={panel.default_range}
          rangeStyle={panel.range_style}
          rangePlacement={panel.range_placement}
          panelStorageKey={`${panel.extension}:${panel.id}`}
        />
      ) : (
        <motion.p variants={cardClass} custom={sectionDelay(0)} className={ACC_CARD_MUTED}>
          {ACC_PANEL_EMPTY}
        </motion.p>
      )}
      {extraNotes.length > 0 && (
        <Section id={`${id}-notes`} title={ACC_PANEL_NOTES} delay={sectionDelay(1)}>
          <ul className={cn(ACC_CARD_LIST, 'gap-1')}>
            {extraNotes.map((note, i) => (
              <li key={i} className={cn(ACC_CARD_MUTED, 'break-words')}>
                {note}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
};
