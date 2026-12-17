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

// Copy for building and editing custom sections (data sources, modules, and live preview).

/** Option label in the "Add new section" dropdown. */
export const ACC_ADD_SECTION_CUSTOM_OPTION = 'Custom section';

/** Default section name when creating a new custom section. */
export const ACC_CUSTOM_SECTION_DEFAULT_TITLE = 'Custom section';

export const ACC_CUSTOM_SECTION_SOURCES_ALL = 'All data sources';
export const ACC_CUSTOM_SECTION_SOURCE_EXTENSIONS = 'Extension metrics';
export const accCustomSectionSourcesCount = (count: number): string => `${count} data sources`;
export const accCustomSectionSourcesSetupNote = (labels: readonly string[]): string =>
  labels.length === 1 ? `${labels[0]} needs setup.` : `${labels.join(', ')} need setup.`;

/** Preset module titles that differ from `<measure> by <breakdown>`. */
export const ACC_CUSTOM_SECTION_PRESET_SPEND_SERIES = 'Spend over time';

