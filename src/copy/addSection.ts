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

// The add slot at the end of every view, its inline list and preview, and shared section YAML copy.

/** The add slot's label: the placeholder of its field, and the field's accessible name. */
export const ACC_ADD_SECTION_LABEL = 'Add new section';
/** The inline list's accessible name. */
export const ACC_ADD_SECTION_LIST_LABEL = 'Sections to add';
/** The inline list when nothing matches what the person typed. */
export const accAddSectionNoMatch = (query: string): string => `No sections match “${query}”`;
/** The toast after a section was added, named by its title; its action is the views' one Undo. */
export const accSectionAddedToast = (label: string): string => `${label} added`;
/** A second copy of a section the view already shows, by name: "Cost & usage 2", then "Cost & usage 3". */
export const accSectionNumberedTitle = (name: string, n: number): string => `${name} ${n}`;
/** The word at the end of a preview's title line (not added yet). */
export const ACC_ADD_SECTION_PREVIEW_LABEL = 'Preview';
/** The muted word at the end of an option whose section type the view shows now. */
export const ACC_ADD_SECTION_ADDED = 'Added';
/** An "Added" option's accessible name: its name, then the mark ("Cost & usage, added"). */
export const accAddSectionOptionAdded = (label: string): string => `${label}, added`;

/** A section document with no `type`. */
export const ACC_ADD_SECTION_YAML_NO_TYPE =
  'Missing required "type": key_metrics, agents_table, fleet_map, inventory, cost, issues, governance, extension_module, a2ui_block or board.';

/** A board card whose chart kind does not fit its data point and breakdown (`customModuleKinds`). */
export const accAddSectionYamlPairError = (
  kind: string,
  metric: string,
  groupBy: string,
  sectionId: string,
  allowed: readonly string[],
): string =>
  allowed.length > 0
    ? `Card kind "${kind}" does not fit metric "${metric}" with groupBy "${groupBy}" in "${sectionId}". Use ${allowed.join(' or ')}.`
    : `Metric "${metric}" with groupBy "${groupBy}" has no chart in "${sectionId}".`;
