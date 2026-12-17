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
 * A table's header: the header Builder Home's agents table wears,
 * for any table that shares its page with other blocks. The title in Headline S, the table's row count after it, and
 * the table's icon-only actions (search, edit columns) at the line's end, resting hidden until the pointer is in the
 * section or focus is inside it; a search holding a query keeps them shown. Never a
 * filter toggle or quick-filter button: every table filter lives in its column header.
 * 16px to the table's card (the section owner's gap, `ACC_SECTION`).
 *
 * The count is the section count's figure: muted Body M, 8px after the
 * title's last glyph, on its baseline, grouped in en-US. It simply shows the number of rows currently in the table
 * (after any active column filters or search); 0 draws nothing.
 *
 * The owner is the SDK's `table` pattern (`sdk/patterns/table/Table.tsx`, `TableSectionFrame`); this adapter keeps the
 * pages' props and adds the page's heading level and content delay. A new table uses the pattern's `Table`, which
 * draws this header, its card and the table in one.
 */
import React from 'react';
import { TableSectionFrame } from '../../sdk/patterns/table/Table.tsx';
import { ADK_CONTENT_DELAY } from './pageTiming.ts';
import { useSectionLevel } from './PageSection.tsx';

export { TableTitleCount } from '../../sdk/patterns/table/Table.tsx';

export const TableSection: React.FC<{
  id: string;
  title: string;
  /** The number of rows currently in the table (following active column filters and search; 0 draws nothing). */
  count?: number | null;
  /** What a screen reader hears for the row count ("88 conversations"). */
  countLabel?: (count: number) => string;
  /** The table's icon-only actions (search, edit columns), in that order. Never filter buttons. */
  actions?: React.ReactNode;
  /** Keeps header actions visible at rest (e.g. reorder controls on a reorderable panel). */
  actionsShown?: boolean;
  delay?: number;
  children: React.ReactNode;
}> = ({ id, title, count, countLabel, actions, actionsShown, delay = ADK_CONTENT_DELAY, children }) => {
  const level = useSectionLevel();
  return (
    <TableSectionFrame id={id} title={title} count={count} countLabel={countLabel} actions={actions} actionsShown={actionsShown} level={level} delay={delay}>
      {children}
    </TableSectionFrame>
  );
};
