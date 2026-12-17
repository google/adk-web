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
 * Pure leaf optional extension catalog files and demo fixtures under `src/_internal/extensions/`.
 *
 * Kept separate from `optionalModules.ts` (which eagerly loads `_internal/index.ts` and `_internal/gear.ts`)
 * because those internal modules transitively import `platform/extensions/`, which would otherwise cycle at module
 * initialization time.
 */

export interface TraceEvalModule {
  parseTraceTables: (texts: Readonly<Record<string, string>>) => unknown;
  traceCommandEvents: (
    tables: unknown,
    app: string,
    extension: string,
    command: string,
    args?: readonly string[],
    inputs?: Readonly<Record<string, unknown>>,
  ) => string | null;
}

export const OPTIONAL_CATALOG_FILES: Readonly<Record<string, string>> = __ACC_OPTIONAL_MODULES__
  ? import.meta.glob<string>('../_internal/extensions/catalog/*/catalog.yaml', {
      query: '?raw',
      import: 'default',
      eager: true,
    })
  : {};

export const OPTIONAL_HERO_FILES: Readonly<Record<string, string>> = __ACC_OPTIONAL_MODULES__
  ? import.meta.glob<string>('../_internal/extensions/catalog/*/ui/hero.svg', {
      query: '?url',
      import: 'default',
      eager: true,
    })
  : {};

export const OPTIONAL_LOGO_FILES: Readonly<Record<string, string>> = __ACC_OPTIONAL_MODULES__
  ? import.meta.glob<string>('../_internal/extensions/catalog/*/ui/logo.{svg,png}', {
      query: '?url',
      import: 'default',
      eager: true,
    })
  : {};

export const OPTIONAL_EXTENSION_MANIFESTS: Readonly<Record<string, string>> =
  __ACC_DEMO__ && __ACC_OPTIONAL_MODULES__
    ? import.meta.glob<string>('../_internal/extensions/fixtures/*/agents-cli-extension.yaml', {
        query: '?raw',
        import: 'default',
        eager: true,
      })
    : {};

export const OPTIONAL_EXTENSION_PROJECT_RECORDS: Readonly<Record<string, string>> =
  __ACC_DEMO__ && __ACC_OPTIONAL_MODULES__
    ? import.meta.glob<string>('../_internal/extensions/fixtures/projects/*/agents-cli-extensions.yaml', {
        query: '?raw',
        import: 'default',
        eager: true,
      })
    : {};

export const OPTIONAL_COMMAND_FILES: Readonly<Record<string, string>> =
  __ACC_DEMO__ && __ACC_OPTIONAL_MODULES__
    ? import.meta.glob<string>('../_internal/extensions/fixtures/ext-commands/*/*.jsonl', {
        query: '?raw',
        import: 'default',
        eager: true,
      })
    : {};

export const OPTIONAL_TRACE_FILES: Readonly<Record<string, string>> =
  __ACC_DEMO__ && __ACC_OPTIONAL_MODULES__
    ? import.meta.glob<string>('../_internal/extensions/fixtures/ext-traces/*.jsonl', {
        query: '?raw',
        import: 'default',
        eager: true,
      })
    : {};

const TRACE_EVAL_MODULES: Record<string, TraceEvalModule> =
  __ACC_DEMO__ && __ACC_OPTIONAL_MODULES__
    ? import.meta.glob<TraceEvalModule>('../_internal/extensions/fixtures/extTraces.ts', {
        eager: true,
      })
    : {};

export const OPTIONAL_TRACE_EVAL: TraceEvalModule | null = Object.values(TRACE_EVAL_MODULES)[0] ?? null;
