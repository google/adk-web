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
 * The generic module: what an agent node no other module claims resolves to (`registry.ts`), so an
 * unknown kind (`live`) is never silently treated as another archetype. It claims nothing itself.
 * Wherever such an agent renders, it says so: a Playground panel section and the Traces run's kind
 * read "No dedicated support for {kind} yet" (its own copy). Core draws its nodes with its defaults.
 */
import type { ArchetypeModule } from '../contract.ts';
import { GENERIC_ARCHETYPE_LABEL, GENERIC_CATALOG_TITLE, GENERIC_PANEL_TITLE } from './copy.ts';
import { GenericPanelSection } from './GenericPanelSection.tsx';
import { GENERIC_ARCHETYPE_ID } from './id.ts';
import { genericLens } from './lens.ts';

export { GENERIC_ARCHETYPE_ID };

export const genericArchetype: ArchetypeModule = {
  id: GENERIC_ARCHETYPE_ID,
  label: GENERIC_ARCHETYPE_LABEL,
  catalog: { title: GENERIC_CATALOG_TITLE, version: '1.0.0', sampleApp: 'voice_concierge' },
  claims: () => false,
  build: {
    panelSections: [{ id: GENERIC_ARCHETYPE_ID, label: GENERIC_PANEL_TITLE, Component: GenericPanelSection }],
  },
  operate: { traces: genericLens },
};
