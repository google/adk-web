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

import React from 'react';
import { motion } from 'framer-motion';
import { CircularProgressIndicator } from '../../ui/progress-indicators/CircularProgressIndicator.tsx';
import { cardClass } from '../../ui/shared/motion.ts';
import { TableSkeleton, type TableSkeletonColumn } from '../../sdk/patterns/table/Table.tsx';
import { ADK_CONTENT_DELAY } from './pageTiming.ts';

/** The table a view will show, as the table pattern's skeleton draws it (`TableSkeleton`): its title and its columns. */
export interface PageLoadingTable {
  /** The loaded table's title, when it has one. */
  title?: string;
  /** The loaded table's accessible name when it has no title (never the loading words: the status says those). */
  label?: string;
  /** The loaded table's columns, in its order: their header labels, alignment and fit. */
  columns: readonly TableSkeletonColumn[];
  /** Rows of bones. Default 3. */
  rows?: number;
}

/** What comes, by shape: a table names its columns, cards bring their skeleton; the label alone needs nothing. */
export type PageLoadingContent =
  | { shape?: 'none' | 'canvas'; table?: undefined; lead?: undefined; skeleton?: undefined }
  | {
      shape: 'table';
      table: PageLoadingTable;
      /** The blocks the page shows above the table, in their skeleton form (a Key metrics row). */
      lead?: React.ReactNode;
      skeleton?: undefined;
    }
  | {
      shape: 'cards';
      /** The view's cards and sections in their skeleton form, drawn by their owners (`KeyMetricsSkeleton`, `SectionSkeleton`). */
      skeleton: React.ReactNode;
      table?: undefined;
      lead?: undefined;
    };

export type PageLoadingProps = {
  id: string;
  label: string;
  /** Inside a block that already enters on the timeline: no entrance of its own. */
  nested?: boolean;
} & PageLoadingContent;

/**
 * A page's content while its data loads, on the content slot of the entrance: a skeleton of what is coming when `shape`
 * says, and never words on screen: the skeleton shows that it loads, and `role="status"` names what loads (`label`, also its
 * screen-reader-only text) for a screen reader. The skeleton is the layout the data will fill: the
 * table with its header and lines, the cards and sections with their titles, drawn by their owners, with a bone for each
 * run of words; the glint runs inside the bones only, never across a block. The data replaces it where it stands
 * (`AdkPage`), so the page keeps its frame from the first frame instead of a centered spinner, then a second entrance. It
 * shows after a short wait (`.acc-loading-wait`), so a quick read shows nothing.
 */
export const PageLoading: React.FC<PageLoadingProps> = (props) => {
  const { id, label, shape = 'none', nested = false } = props;
  const said = <span className="sr-only">{label}</span>;
  const body =
    shape === 'canvas' ? (
      <div className="acc-loading-wait h-full min-h-40 w-full" />
    ) : (
      <div className="acc-loading-wait flex flex-col">
        {props.shape === 'table' && (
          // The page's blocks keep the page's gap (`PageFrame`'s 24px), so each takes its place when the data comes.
          <div aria-hidden data-page-loading-table="" className="flex flex-col gap-6">
            {props.lead}
            {/* `table` is required by the type; a stale caller (a hot reload mid-edit) draws no table, never a crash. */}
            {props.table && <TableSkeleton id={`${id}-table`} title={props.table.title} label={props.table.label} columns={props.table.columns} rows={props.table.rows} />}
          </div>
        )}
        {props.shape === 'cards' && (
          <div aria-hidden data-page-loading-cards="" className="flex flex-col gap-6">
            {props.skeleton}
          </div>
        )}
      </div>
    );
  return nested || shape === 'canvas' ? (
    <div id={id} role="status" aria-label={label} data-page-loading={shape} className={shape === 'canvas' ? 'h-full w-full' : undefined}>
      {said}
      {body}
    </div>
  ) : (
    <motion.div id={id} variants={cardClass} custom={ADK_CONTENT_DELAY} role="status" aria-label={label} data-page-loading={shape}>
      {said}
      {body}
    </motion.div>
  );
};

export const Loading: React.FC<{ label: string }> = ({ label }) => (
  <div className="flex items-center justify-center gap-3 py-12 body-medium text-ui-on-surface-variant" role="status">
    <CircularProgressIndicator isIndeterminate size={20} strokeWidth={2} className="text-[var(--sys-color-accent-fixed)]" />
    {label}
  </div>
);
