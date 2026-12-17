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
 * Single loader for optional internal runtime modules under `src/_internal/` gated by build flags.
 *
 * Uses Vite `import.meta.glob` so deleting `ui/src/_internal/` for an OSS export compiles cleanly with zero broken
 * imports. In alpha hub builds (`vite build --mode hub`), `__ACC_OPTIONAL_MODULES__` is false and the Vite plugin
 * `dropOptionalModules` replaces this module with empty exports before Rollup resolves `src/_internal/`.
 */
import type { ComponentType, LazyExoticComponent } from 'react';
import type { ArchetypeModule } from '../archetypes/contract.ts';
import type { GearEntry } from '../ui/shared/gear/types.ts';

interface InternalArchetypeEntry {
  readonly INTERNAL_ARCHETYPES?: readonly ArchetypeModule[];
}

const internalArchetypeEntries: Record<string, InternalArchetypeEntry> = __ACC_OPTIONAL_MODULES__
  ? import.meta.glob<InternalArchetypeEntry>('../_internal/index.ts', { eager: true })
  : {};

export const OPTIONAL_ARCHETYPES: readonly ArchetypeModule[] = Object.values(internalArchetypeEntries).flatMap(
  (entry) => entry.INTERNAL_ARCHETYPES ?? [],
);

interface InternalGearEntry {
  readonly INTERNAL_GEAR?: readonly GearEntry[];
}

const internalGearEntries: Record<string, InternalGearEntry> = __ACC_OPTIONAL_MODULES__
  ? import.meta.glob<InternalGearEntry>('../_internal/gear.ts', { eager: true })
  : {};

export const OPTIONAL_INTERNAL_GEAR: readonly GearEntry[] = Object.values(internalGearEntries).flatMap(
  (entry) => entry.INTERNAL_GEAR ?? [],
);

export interface OptionalTunePages {
  readonly iconEffects?: LazyExoticComponent<ComponentType>;
  readonly iconSelected?: LazyExoticComponent<ComponentType>;
  readonly scenes?: LazyExoticComponent<ComponentType>;
}

const internalTuneEntries: Record<string, { readonly INTERNAL_TUNE_PAGES?: OptionalTunePages }> =
  import.meta.env.DEV && __ACC_OPTIONAL_MODULES__
    ? import.meta.glob<{ readonly INTERNAL_TUNE_PAGES?: OptionalTunePages }>('../_internal/tune.ts', { eager: true })
    : {};

export const OPTIONAL_TUNE_PAGES: OptionalTunePages = Object.values(internalTuneEntries)[0]?.INTERNAL_TUNE_PAGES ?? {};
