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

import type { AdkSession } from './adkTypes.ts';
import { SESSION_METADATA_KEY } from './runtimeScope.ts';

/** Origin of a session's explicit display name, supporting future async summarization without overwriting user renames. */
export type SessionDisplayNameSource = 'user' | 'auto';

const FENCE_RE = /^(?:```|~~~)/;
const LEADING_MARKDOWN_RE = /^(?:(?:#{1,6}|>+)\s+|(?:[-*+]|\d+[.)])\s+)+/;

function stripLeadingMarkdown(line: string): string {
  return line
    .replace(LEADING_MARKDOWN_RE, '')
    .replace(/^`+|`+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes a raw user prompt into a clean single-line fallback session title by taking the first non-empty line,
 * skipping leading code-fence openers, stripping common markdown list/heading prefixes, and collapsing whitespace.
 */
export function formatSessionPromptTitle(raw: string | null | undefined): string {
  if (!raw) return '';
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';

  const firstContent = lines.find((line) => !FENCE_RE.test(line));
  if (firstContent) {
    const cleaned = stripLeadingMarkdown(firstContent);
    if (cleaned) return cleaned;
  }

  return stripLeadingMarkdown(lines[0].replace(/^(?:```+|~~~+)\w*\s*/, ''));
}

/** Returns the provenance of `__session_metadata__.displayName`, defaulting explicit names without provenance to `'user'`. */
export function sessionDisplayNameSource(
  session: Pick<AdkSession, 'state'> | null | undefined,
): SessionDisplayNameSource | undefined {
  const metadata = session?.state?.[SESSION_METADATA_KEY];
  if (!metadata || typeof metadata !== 'object') return undefined;
  const record = metadata as Record<string, unknown>;
  if (record.displayNameSource === 'auto' || record.displayNameSource === 'user') {
    return record.displayNameSource;
  }
  return typeof record.displayName === 'string' && record.displayName.trim() ? 'user' : undefined;
}
