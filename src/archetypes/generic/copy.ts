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

// User-facing copy for the generic module (agents whose kind no module claims).
// Allowed outside src/copy.ts by the copy rule (root AGENTS.md): import it from here.

/** The generic module's name, as surfaces that list modules show it. */
export const GENERIC_ARCHETYPE_LABEL = 'Generic';
/** Its row among the Extensions page's built-in archetypes. */
export const GENERIC_CATALOG_TITLE = 'Generic agent view';

/** The Playground panel section's title over the note below. */
export const GENERIC_PANEL_TITLE = 'Agent type';

/** What ACC says where it draws an agent (or a node) whose kind no module claims: the kinds, as agents-cli reports them. */
export const genericNoSupport = (kinds: readonly string[]): string =>
  kinds.length ? `No dedicated support for ${kinds.join(', ')} yet` : 'No dedicated support for this agent type yet';
