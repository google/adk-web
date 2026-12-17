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

import { runPattern, type CheckPatternOptions, type PatternDefinition, type PatternReport } from './engine.ts';

// Each pattern is one file in ./patterns/ exporting `pattern`. A new pattern adds a file; nothing here changes.
const modules = import.meta.glob<{ pattern: PatternDefinition }>('./patterns/*.ts', { eager: true });
const registry = new Map<string, PatternDefinition>(
  Object.values(modules).map((module) => [module.pattern.name, module.pattern] as const),
);

/** The pattern names the kit can check now. */
export const supportedPatterns = (): string[] => [...registry.keys()].sort();

/**
 * Checks a rendered widget against its WAI-ARIA pattern the way a keyboard and screen reader user meets it: roles,
 * names, states and references, then the pattern's keys pressed on the focused element. Returns a report with one
 * result per rule (`id`, `pass`, `message`, `element`); `throwOnFailure` throws instead. Open a popup before
 * checking it. Runs in jsdom under Vitest and in a real browser; it needs no Node API.
 */
export async function checkPattern(root: Element, pattern: string, options: CheckPatternOptions = {}): Promise<PatternReport> {
  const definition = registry.get(pattern);
  if (!definition) {
    throw new Error(`[acc-sdk] checkPattern has no "${pattern}" pattern yet. It has: ${supportedPatterns().join(', ')}.`);
  }
  return runPattern(root, definition, options);
}
