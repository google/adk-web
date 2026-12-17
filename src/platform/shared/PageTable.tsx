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
import { DataTableHeaderCell } from '../../ui/data-display/DataTable.tsx';

/**
 * A table's horizontal scroller, with the table's keyboard. It lives in the table kit
 * (`ui/shared/table/ScrollX.tsx`) so the SDK's `table` pattern draws it too; this name stays for the pages.
 */
export { ScrollX } from '../../ui/shared/table/ScrollX.tsx';

/** A head cell: its label, optional classes, and `hidden` to name it for assistive tech only (a column of buttons). */
export type PageTableColumn = string | { label: React.ReactNode; className?: string; hidden?: boolean; numeric?: boolean };

/**
 * The head row every ADK table shares: 32px, its labels Emphasized Body S in on-surface on its top line
 * (`DataTableHeaderCell`). No line under it: a table's lines run only
 * between two body rows.
 */
export const PageTableHead: React.FC<{ columns: PageTableColumn[] }> = ({ columns }) => (
  <thead>
    <tr className="whitespace-nowrap">
      {columns.map((c, i) => {
        const col: Exclude<PageTableColumn, string> = typeof c === 'string' ? { label: c } : c;
        return (
          <DataTableHeaderCell key={i} numeric={col.numeric} className={col.className}>
            {col.hidden ? <span className="sr-only">{col.label}</span> : col.label}
          </DataTableHeaderCell>
        );
      })}
    </tr>
  </thead>
);

