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
 * Configurable-columns contract for ACC tables:
 *
 * When a table lets the person configure its columns (`PickOrderDialog`), every available non-fixed column — built-in
 * fields, dynamic metric columns, and extension-contributed columns such as Channels — must appear in the configure
 * modal's catalog. No non-fixed column may bypass the catalog or be appended unconditionally outside it. Only fixed
 * structural columns (the leading row-identity column(s), row selection checkboxes, and trailing row actions) are
 * excluded from the configure modal.
 */
import { sdkTableUnconfiguredColumns } from '../../../copy/sdkTable.ts';
import { sdkWarn } from '../../core/kernel/dev.ts';

/** Structural columns that never appear in a table's Configure Columns modal. */
export const TABLE_STRUCTURAL_COLUMN_KEYS: ReadonlySet<string> = new Set(['select', 'actions']);

/** Minimal column metadata needed to derive a table's Configure Columns catalog and default selection. */
export interface ConfigurableColumnSpec {
  key: string;
  label: string;
  /** Fixed identifying or structural column omitted from the configure modal (such as the leading Name/Agent column). */
  fixed?: boolean;
  /** Whether the column shows by default before the person edits columns. Defaults to `true`; set `false` for opt-in columns (such as extension columns). */
  defaultVisible?: boolean;
}

/**
 * Declares a configurable table's Configure Columns modal contract:
 * - `catalogKeys`: every column key listed in the table's Configure Columns dialog (`PickOrderDialog`).
 * - `fixedKeys`: leading identity or contextual structural column keys intentionally excluded from the dialog.
 * - `availableKeys`: every non-fixed column key currently available for this table (including hidden opt-in columns).
 */
export interface TableColumnConfig {
  catalogKeys: readonly string[];
  fixedKeys?: readonly string[];
  availableKeys?: readonly string[];
}

/** Derives the Configure Columns dialog's catalog from every non-fixed, non-structural column, preserving order. */
export function configurableColumnCatalogOf<T extends ConfigurableColumnSpec>(
  columns: readonly T[],
): { key: T['key']; label: string }[] {
  return columns
    .filter((c) => !c.fixed && !TABLE_STRUCTURAL_COLUMN_KEYS.has(c.key))
    .map((c) => ({ key: c.key, label: c.label }));
}

/** Derives the default visible configurable column keys (non-fixed columns where `defaultVisible !== false`). */
export function defaultConfigurableColumnKeys<T extends ConfigurableColumnSpec>(columns: readonly T[]): T['key'][] {
  return columns
    .filter((c) => !c.fixed && !TABLE_STRUCTURAL_COLUMN_KEYS.has(c.key) && c.defaultVisible !== false)
    .map((c) => c.key);
}

/**
 * Returns every non-fixed, non-structural column key that is rendered in the table or listed in `availableKeys` yet
 * missing from `catalogKeys`.
 */
export function missingConfigurableColumns(spec: {
  renderedKeys: readonly string[];
  catalogKeys: readonly string[];
  fixedKeys?: readonly string[];
  availableKeys?: readonly string[];
}): string[] {
  const catalog = new Set(spec.catalogKeys);
  const fixed = new Set<string>([...TABLE_STRUCTURAL_COLUMN_KEYS, ...(spec.fixedKeys ?? [])]);
  const missing: string[] = [];
  const check = (key: string) => {
    if (!key || fixed.has(key) || catalog.has(key) || missing.includes(key)) return;
    missing.push(key);
  };
  for (const key of spec.renderedKeys) check(key);
  for (const key of spec.availableKeys ?? []) check(key);
  return missing;
}

/**
 * Checks that every column is configurable and warns through `sdkWarn` (throwing under `setSdkStrict(true)`) if any
 * rendered or available non-fixed column is missing from the table's Configure Columns catalog.
 */
export function checkConfigurableColumns(spec: {
  renderedKeys: readonly string[];
  catalogKeys: readonly string[];
  fixedKeys?: readonly string[];
  availableKeys?: readonly string[];
}): readonly string[] {
  const missing = missingConfigurableColumns(spec);
  if (missing.length > 0) sdkWarn(sdkTableUnconfiguredColumns(missing));
  return missing;
}

/** Standard `data-table-*` attributes stamped onto a configurable `<table>` so `tableTreatment` and guards can audit it. */
export function tableColumnConfigData(config: TableColumnConfig): Record<`data-${string}`, string> {
  const data: Record<`data-${string}`, string> = {
    'data-table-column-catalog': config.catalogKeys.join(','),
  };
  if (config.fixedKeys?.length) data['data-table-fixed-columns'] = config.fixedKeys.join(',');
  if (config.availableKeys?.length) data['data-table-available-columns'] = config.availableKeys.join(',');
  return data;
}
