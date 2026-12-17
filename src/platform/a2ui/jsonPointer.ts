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

import type { A2uiCallDirective, A2uiDynamicValue, A2uiPathBinding } from './types.ts';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unescapeToken(token: string): string {
  return token.replace(/~([01])/g, (_, digit: string) => (digit === '1' ? '/' : '~'));
}

/** Parses an RFC 6901 JSON Pointer into unescaped path segments. */
export function parsePointer(pointer: string): string[] {
  if (!pointer || pointer === '/') {
    return [];
  }
  const trimmed = pointer.startsWith('/') ? pointer.slice(1) : pointer;
  return trimmed.split('/').map(unescapeToken);
}

/** Reads the value at an RFC 6901 JSON Pointer from `root`. */
export function getAtPointer(root: Readonly<Record<string, unknown>>, pointer: string): unknown {
  const tokens = parsePointer(pointer);
  if (tokens.length === 0) {
    return root;
  }

  let current: unknown = root;
  for (const token of tokens) {
    if (Array.isArray(current)) {
      const idx = Number(token);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) {
        return undefined;
      }
      current = current[idx];
      continue;
    }
    if (isPlainRecord(current)) {
      if (!Object.prototype.hasOwnProperty.call(current, token)) {
        return undefined;
      }
      current = current[token];
      continue;
    }
    return undefined;
  }
  return current;
}

function setAtTokens(
  current: unknown,
  tokens: readonly string[],
  depth: number,
  value: unknown,
): Record<string, unknown> {
  const key = tokens[depth]!;
  const container: Record<string, unknown> = isPlainRecord(current) ? { ...current } : {};

  if (depth === tokens.length - 1) {
    if (value === null) {
      delete container[key];
      return container;
    }
    container[key] = value;
    return container;
  }

  const nextChild = Object.prototype.hasOwnProperty.call(container, key) ? container[key] : undefined;
  container[key] = setAtTokens(nextChild, tokens, depth + 1, value);
  return container;
}

/** Immutably sets or deletes (`value === null`) a value at `pointer`, upserting missing containers. */
export function setAtPointer(
  root: Readonly<Record<string, unknown>>,
  pointer: string,
  value: unknown,
): Record<string, unknown> {
  if (pointer === '' || pointer === '/') {
    if (value === null) {
      return {};
    }
    if (isPlainRecord(value)) {
      return { ...value };
    }
    return { ...root };
  }

  const tokens = parsePointer(pointer);
  if (tokens.length === 0) {
    return isPlainRecord(value) ? { ...value } : { ...root };
  }

  return setAtTokens(root, tokens, 0, value);
}

/** Type guard for an A2UI `@path` binding object. */
export function isPathBinding(v: unknown): v is A2uiPathBinding {
  return isPlainRecord(v) && typeof v['@path'] === 'string';
}

function isCallDirective(v: unknown): v is A2uiCallDirective {
  return isPlainRecord(v) && typeof v['@call'] === 'string';
}

/** Resolves a static value or `@path` binding against `dataModel`. */
export function resolveDynamicValue<T>(
  value: A2uiDynamicValue<T>,
  dataModel: Readonly<Record<string, unknown>>,
): T | undefined {
  if (isPathBinding(value)) {
    return getAtPointer(dataModel, value['@path']) as T | undefined;
  }
  if (isCallDirective(value)) {
    return undefined;
  }
  return value;
}
