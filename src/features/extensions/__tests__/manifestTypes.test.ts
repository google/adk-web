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

// ACC's TypeScript manifest types (manifest.ts) against the draft JSON Schema they mirror
// (schemas/extensions/agents-cli-extension.acc.schema.json): each object's keys, required keys and enums agree, so
// changing one without the other fails here. (A compile-time check in manifest.ts keeps each key list complete.)
import { describe, expect, it } from 'vitest';
import { readJson, type Schema } from '../../../hub/testing/jsonSchema.ts';
import {
  ACC_KEYS,
  COMMAND_EFFECTS,
  COMMAND_KEYS,
  COMMAND_REQUIRED,
  ENTRY_KEYS,
  ENTRY_PLACEMENT_KEYS,
  FLEET_KEYS,
  INPUT_KEYS,
  INPUT_OPTION_KEYS,
  INPUT_OPTION_REQUIRED,
  INPUT_TYPES,
  LINK_KEYS,
  MANIFEST_KEYS,
  MANIFEST_REQUIRED,
  REQUIRES_KEYS,
  SERVES_KEYS,
  TAB_GROUPS,
  TAB_KEYS,
  TAB_REQUIRED,
  VIEW_KEYS,
} from '../../../platform/extensions/manifest.ts';

const schema = readJson('schemas/extensions/agents-cli-extension.acc.schema.json') as Schema;
const def = (name: string) => schema.$defs![name];
const keys = (s: Schema) => Object.keys(s.properties ?? {});
const sorted = (xs: readonly string[]) => [...xs].sort();

describe('manifest types mirror the schema', () => {
  it.each([
    ['manifest', schema, MANIFEST_KEYS, MANIFEST_REQUIRED],
    ['requires', def('Requires'), REQUIRES_KEYS, []],
    ['command', def('CommandEntry'), COMMAND_KEYS, COMMAND_REQUIRED],
    ['command input', def('CommandInput'), INPUT_KEYS, ['type']],
    ['input option', def('InputOption'), INPUT_OPTION_KEYS, INPUT_OPTION_REQUIRED],
    ['acc', def('Acc'), ACC_KEYS, []],
    ['serves', def('Serves'), SERVES_KEYS, []],
    ['entry', def('Entry'), ENTRY_KEYS, ENTRY_KEYS],
    ['entry placement', def('EntryPlacement'), ENTRY_PLACEMENT_KEYS, ['group']],
    ['fleet', def('Fleet'), FLEET_KEYS, ['facts']],
    ['tab', def('Tab'), TAB_KEYS, TAB_REQUIRED],
    ['view', def('View'), VIEW_KEYS, []],
    ['link', def('Link'), LINK_KEYS, []],
  ] as const)('%s: keys and required keys', (_name, s, typeKeys, required) => {
    expect(s.additionalProperties).toBe(false);
    expect(sorted(keys(s))).toEqual(sorted(typeKeys));
    expect(sorted(s.required ?? [])).toEqual(sorted(required));
  });

  it('enums: tab groups, command effects and input types', () => {
    expect(def('Tab').properties!.group.enum).toEqual([...TAB_GROUPS]);
    expect(def('CommandEntry').properties!.effects.enum).toEqual([...COMMAND_EFFECTS]);
    expect(def('CommandInput').properties!.type.enum).toEqual([...INPUT_TYPES]);
  });
});
