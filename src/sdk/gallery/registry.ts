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

import type { ComponentType } from 'react';

/** One live demo on the SDK gallery page. A lane adds a demo by adding one `demos/<name>.demo.tsx` that exports `demo`. */
export interface SdkDemo {
  /** Kebab case, unique: the section's anchor (`#/tune/sdk` lists it by id). */
  id: string;
  kind: 'behavior' | 'pattern';
  /** The family folder: `focus`, `popups`, `drag-and-drop`, or a pattern name. */
  family: string;
  /** From the copy lane file. */
  title: string;
  /** The public names it shows, listed at the end of the title line. */
  helpers: readonly string[];
  /** Sorts demos inside a family. Defaults to 0. */
  order?: number;
  Component: ComponentType;
}

// Every demo file in ./demos/ registers itself by exporting `demo`; nothing here changes when a lane adds one.
const modules = import.meta.glob<{ demo: SdkDemo }>('./demos/*.demo.tsx', { eager: true });

const byFamily = (a: SdkDemo, b: SdkDemo) =>
  a.family.localeCompare(b.family) || (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id);

/** Every registered demo, behaviors and patterns, sorted by family then order. */
export const SDK_DEMOS: readonly SdkDemo[] = Object.values(modules)
  .map((module) => module.demo)
  .sort(byFamily);
