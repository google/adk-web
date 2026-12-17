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

// Guards the archetype boundaries (archetypes/README.md "Boundaries"), in the command-center guard-test style: exact counts per file, each allow-listed
// site with its reason and the phase that removes it, so the lists only shrink.
//
//   1. Core names no archetype. Module ids come from the registry at test time, so a new module is covered with no
//      edit here: no quoted module id, and no `has<Id>` / `is<Id>` identifier, in adk/ outside archetypes/<id>/
//      (tests and fixtures excepted).
//   2. ACC looks up no extension by id: no extension-id literal outside the extension catalogs and fixtures.
//   3. No import cycle through the registry: the data layer (runtimeScope.ts) loads alone, no module's import closure
//      reaches the registry, and no runtime import cycle passes through archetypes/.
//   4. Core names no tier-2 framework: the samples that provide only agents-cli's standard shapes
//      (dataAdapterSamples.ts) render through generic, so no framework, node kind, facts block or sample app from
//      their facts is quoted anywhere in src/ (tests and fixtures excepted). Read at test time, so a new sample is
//      covered with no edit here.
//
// The import rules themselves (a module imports only its folder and the module kit; core imports only the registry
// and the contract) are ESLint's: `acc/archetype-boundaries` in eslint.config.js, so they show in the editor.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DATA_ADAPTER_FACTS } from '../../platform/core/dataAdapterSamples.ts';
import { defaultExtensionSpecs } from '../../platform/extensions/index.ts';
import { ARCHETYPES } from '../registry.ts';
import { ADK_ROOTS, ARCH, SRC, adkRel, identifiers, importCycles, isFixture, isTest, runtimeClosure, sources, stringLiterals } from './sourceScan.ts';

vi.setConfig({ testTimeout: 60_000 });

const INTERNAL = path.join(SRC, '_internal');
const MODULE_IDS = ARCHETYPES.map((m) => m.id);
const moduleDirs = MODULE_IDS.map((id) => {
  const pub = path.join(ARCH, id);
  return (fs.existsSync(pub) ? pub : path.join(INTERNAL, id)) + path.sep;
});

/** adk/ outside archetypes/<id>/ and _internal/<id>/, without tests and fixtures: core, plus the registry and the contract. */
const CORE = sources(ADK_ROOTS).filter(
  (f) => !isTest(f) && !isFixture(f) && !f.startsWith(INTERNAL + path.sep) && !moduleDirs.some((dir) => f.startsWith(dir)),
);

/** `llm-agent` → `LlmAgent`. */
const pascal = (id: string) => id.replace(/(^|[-_])([a-z])/g, (_, __, c: string) => c.toUpperCase());

const countBy = (files: readonly string[], count: (file: string) => number) =>
  Object.fromEntries(files.map((f) => [adkRel(f), count(f)]).filter(([, n]) => (n as number) > 0));

/** Module ids quoted in core: none. */
const MODULE_ID_LITERALS: Record<string, number> = {};

/** `has<Id>` / `is<Id>` identifiers in core: none. */
const MODULE_ID_IDENTIFIERS: Record<string, number> = {};

/** Extension ids from the extension store at test time (its manifest files). */
const EXTENSION_IDS = defaultExtensionSpecs().map((e) => e.id);

/** Extension ids hard-coded outside the fixtures (all of src/, tests and fixtures excepted): none. */
const EXTENSION_ID_LITERALS: Record<string, number> = {};

describe('core names no archetype module', () => {
  it('has module ids to look for (from the registry)', () => {
    expect(MODULE_IDS.length).toBeGreaterThanOrEqual(fs.existsSync(INTERNAL) ? 4 : 3);
  });

  it('quotes no module id outside archetypes/<id>/', () => {
    const ids = new Set(MODULE_IDS);
    expect(countBy(CORE, (f) => stringLiterals(f).filter((l) => ids.has(l.text)).length)).toEqual(MODULE_ID_LITERALS);
  });

  it('has no has<Id> / is<Id> identifiers outside archetypes/<id>/', () => {
    const banned = new Set(MODULE_IDS.flatMap((id) => [`has${pascal(id)}`, `is${pascal(id)}`]));
    expect(countBy(CORE, (f) => identifiers(f).filter((name) => banned.has(name)).length)).toEqual(MODULE_ID_IDENTIFIERS);
  });
});

describe('ACC looks up no extension by id', () => {
  it('has extension ids to look for (from the extension store)', () => {
    expect(Array.isArray(EXTENSION_IDS)).toBe(true);
    if (fs.existsSync(INTERNAL)) {
      expect(EXTENSION_IDS).toEqual(expect.arrayContaining(['agent-channels', 'ax-substrate']));
    }
  });

  it('quotes no extension id outside the extension fixtures', () => {
    const ids = new Set(EXTENSION_IDS);
    const files = sources(SRC).filter((f) => !isTest(f) && !isFixture(f));
    const found = Object.fromEntries(
      files
        .map((f) => [path.relative(SRC, f).split(path.sep).join('/'), stringLiterals(f).filter((l) => ids.has(l.text)).length] as const)
        .filter(([, n]) => n > 0),
    );
    expect(found).toEqual(EXTENSION_ID_LITERALS);
  });
});

describe('no import cycle through the registry', () => {
  const API = path.join(SRC, 'platform/core/runtimeScope.ts');
  const REGISTRY = path.join(ARCH, 'registry.ts');

  it('loads the data layer (runtimeScope.ts) alone, without the registry or any module', async () => {
    vi.resetModules();
    await expect(import('../../platform/core/runtimeScope.ts')).resolves.toHaveProperty('listSessions');
    const loaded = [...runtimeClosure(API)].filter((f) => f.startsWith(ARCH + path.sep)).map(adkRel);
    expect(loaded).toEqual([]);
  });

  it('keeps the registry out of every module’s import closure', () => {
    for (const dir of moduleDirs) {
      const index = path.join(dir, 'index.ts');
      expect(fs.existsSync(index), adkRel(index)).toBe(true);
      expect(runtimeClosure(index).has(REGISTRY), adkRel(index)).toBe(false);
    }
  });

  it('has no runtime import cycle that passes through archetypes/ or _internal/', () => {
    const cycles = importCycles(sources(ADK_ROOTS).filter((f) => !isTest(f)))
      .filter((cycle) => cycle.some((f) => f.startsWith(ARCH + path.sep) || f.startsWith(INTERNAL + path.sep)))
      .map((cycle) => cycle.map(adkRel).sort());
    expect(cycles).toEqual([]);
  });
});

describe('core names no tier-2 framework', () => {
  const names = new Set(
    DATA_ADAPTER_FACTS.flatMap((f) => [f.app, f.framework, ...f.nodes.map((n) => n.kind), ...Object.keys(f.blocks)]),
  );

  it('has tier-2 samples to look for (from their facts)', () => {
    expect(DATA_ADAPTER_FACTS.length).toBeGreaterThan(0);
    expect(names.size).toBeGreaterThan(DATA_ADAPTER_FACTS.length);
  });

  it('quotes no tier-2 framework, kind, block or app outside tests and fixtures', () => {
    const files = sources(SRC).filter((f) => !isTest(f) && !isFixture(f));
    const found = Object.fromEntries(
      files
        .map((f) => [path.relative(SRC, f).split(path.sep).join('/'), stringLiterals(f).filter((l) => names.has(l.text)).map((l) => l.text)] as const)
        .filter(([, hits]) => hits.length > 0),
    );
    expect(found).toEqual({});
  });
});
