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

import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import type { AdkEvent } from '../../platform/core/adkTypes.ts';
import { createFakeHubClient } from '../../hub/testing/index.ts';
import type { ArchetypeModule, PlaygroundBackend } from '../contract.ts';
import {
  ARCHETYPES,
  isSyntheticUserEvent,
  parentSessionFromState,
  registerArchetype,
  replacesUserEvent,
  resolvePlaygroundBackend,
  setAppHasLocalRepo,
  useArchetypeProbeRevision,
  useArchetypeProbesAnswered,
  useArchetypeProbesSettled,
} from '../registry.ts';
import { buildTurns, type ThreadUnit } from '../../features/traces/thread.ts';
import { isChildSession, sessionFirstMessage } from '../../features/traces/useSessionLists.ts';
import { Thread } from '../../features/playground/Thread.tsx';
import { ARCH, SRC, runtimeImports, sources } from './sourceScan.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ArchetypeModule probe lifecycle seam', () => {
  it('routes probe detection, revision subscription, answered state, and local availability through registered modules', async () => {
    let revision = 0;
    const listeners = new Set<() => void>();
    const answered = new Set<string>();
    const localFlags = new Map<string, boolean>();
    const detected: string[] = [];
    let backendActive = false;

    const fakeBackend = { ownsApp: (app: string) => backendActive && app === 'probe-app' } as unknown as PlaygroundBackend;

    const notify = () => {
      revision += 1;
      for (const fn of listeners) fn();
    };

    const probeModule: ArchetypeModule = {
      id: 'test-probe',
      label: 'Test Probe',
      claims: (n) => n.kind === 'test-probe',
      probe: {
        detect: async (_client, app) => {
          detected.push(app);
          backendActive = true;
          answered.add(app);
          notify();
        },
        subscribe: (fn) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
        getRevision: () => revision,
        isAnswered: (app) => answered.has(app),
        setLocalAvailable: (app, available) => {
          localFlags.set(app, available);
        },
      },
      playground: {
        backend: fakeBackend,
      },
    };

    const unregister = registerArchetype(probeModule);
    try {
      setAppHasLocalRepo('probe-app', false);
      expect(localFlags.get('probe-app')).toBe(false);

      // Probe hook starts detection and re-renders when revision increments.
      const ProbeConsumer: React.FC<{ app: string; start?: boolean }> = ({ app, start = false }) => {
        const rev = useArchetypeProbeRevision();
        const ans = useArchetypeProbesAnswered(app);
        const settled = useArchetypeProbesSettled(start ? app : '');
        return <div data-testid="probe-state">{`${rev}:${ans}:${settled}`}</div>;
      };

      const { rerender, unmount } = render(<ProbeConsumer app="probe-app" start={false} />);
      const [revBefore, ansBefore, settledBefore] = screen.getByTestId('probe-state').textContent!.split(':');
      expect(ansBefore).toBe('false');
      expect(settledBefore).toBe('true');
      expect(detected).toEqual([]);

      // Starting probe via useArchetypeProbesSettled detects and flips answered + settled to true.
      rerender(<ProbeConsumer app="probe-app" start={true} />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(detected).toContain('probe-app');
      const [revAfter, ansAfter, settledAfter] = screen.getByTestId('probe-state').textContent!.split(':');
      expect(Number(revAfter)).toBeGreaterThan(Number(revBefore));
      expect(ansAfter).toBe('true');
      expect(settledAfter).toBe('true');

      unmount();

      // resolvePlaygroundBackend awaits probe.detect before checking playgroundBackendFor.
      backendActive = false;
      const resolved = await resolvePlaygroundBackend(createFakeHubClient(), 'probe-app');
      expect(resolved).toBe(fakeBackend);
    } finally {
      unregister();
    }
  });
});

describe('ArchetypeModule Playground record hooks seam', () => {
  it('delegates replacesUserEvent, isSyntheticUserEvent, parentSessionFromState, and custom-record rendering to registered modules', () => {
    const CustomRecordView: React.FC<{ id: string; record: { type: string } }> = ({ id, record }) => (
      <div data-testid="custom-record-view" id={id}>
        {record.type}
      </div>
    );

    const recordModule: ArchetypeModule = {
      id: 'test-records',
      label: 'Test Records',
      claims: (n) => n.kind === 'test-records',
      playground: {
        records: {
          parseRecords: (ev) => {
            const custom = ev.customMetadata?.custom as { kind?: string } | undefined;
            return custom?.kind ? [{ type: custom.kind }] : [];
          },
          replacesUserEvent: (ev) => {
            const custom = ev.customMetadata?.custom as { replaces?: string } | undefined;
            return custom?.replaces ? { replaces: custom.replaces } : null;
          },
          isSyntheticUserEvent: (ev) => Boolean((ev.customMetadata?.custom as { synthetic?: boolean } | undefined)?.synthetic),
          parentSessionFromState: (state) => {
            const p = state?.['custom.parent'] as { id?: string; tag?: string } | undefined;
            return p?.id ? { sessionId: p.id, key: p.tag } : null;
          },
          isCard: (rec) => rec.type === 'CustomCard',
          RecordView: CustomRecordView,
        },
      },
    };

    const unregister = registerArchetype(recordModule);
    try {
      const replacementEv: AdkEvent = {
        id: 'e-rep',
        author: 'user',
        customMetadata: { custom: { replaces: 'e-plain' } },
      };
      expect(replacesUserEvent(replacementEv)).toEqual({ replaces: 'e-plain' });
      expect(replacesUserEvent({ id: 'e-normal', author: 'user' })).toBeNull();

      const syntheticEv: AdkEvent = {
        id: 'e-syn',
        invocationId: 'inv-1',
        author: 'user',
        content: { role: 'user', parts: [{ text: 'system wake' }] },
        customMetadata: { custom: { synthetic: true } },
      };
      const humanEv: AdkEvent = {
        id: 'e-human',
        invocationId: 'inv-1',
        author: 'user',
        content: { role: 'user', parts: [{ text: 'real question' }] },
      };
      const recordEv: AdkEvent = {
        id: 'e-rec',
        invocationId: 'inv-1',
        author: 'agent',
        customMetadata: { custom: { kind: 'CustomCard' } },
      };

      expect(isSyntheticUserEvent(syntheticEv)).toBe(true);
      expect(isSyntheticUserEvent(humanEv)).toBe(false);
      expect(sessionFirstMessage({ events: [syntheticEv, humanEv] })).toBe('real question');

      expect(parentSessionFromState({ 'custom.parent': { id: 'p-42', tag: 'worker-1' } })).toEqual({
        sessionId: 'p-42',
        key: 'worker-1',
      });
      expect(isChildSession({ state: { 'custom.parent': { id: 'p-42' } } })).toBe(true);
      expect(isChildSession({ state: {} })).toBe(false);

      const turns = buildTurns([syntheticEv, humanEv, recordEv], false);
      expect(turns).toHaveLength(1);
      expect(turns[0].user?.text).toBe('real question');
      const customUnit = turns[0].units.find(
        (u): u is Extract<ThreadUnit, { kind: 'custom-record' }> => u.kind === 'custom-record',
      );
      expect(customUnit).toBeDefined();
      expect(customUnit?.record.type).toBe('CustomCard');

      render(
        <Thread
          turns={turns}
          selectedEventId={null}
          onInspect={vi.fn()}
          onOpenMessage={vi.fn()}
          onViewGraph={vi.fn()}
          onViewTrace={vi.fn()}
        />,
      );
      expect(screen.getByTestId('custom-record-view').textContent).toBe('CustomCard');
    } finally {
      unregister();
    }
  });
});

describe('__ACC_OPTIONAL_MODULES__ build gate', () => {
  it('omits optional internal archetypes from ARCHETYPES when __ACC_OPTIONAL_MODULES__ is false', async () => {
    vi.stubGlobal('__ACC_OPTIONAL_MODULES__', false);
    vi.resetModules();
    const reg = await import('../registry.ts');
    expect(reg.ARCHETYPES.map((m) => m.id)).toEqual(['workflow', 'llm-agent', 'generic']);
    expect(reg.replacesUserEvent({ id: 'e1', author: 'user', customMetadata: { harness: { record: 'User', replaces: 'e0' } } })).toBeNull();
    expect(reg.parentSessionFromState({ 'harness.parent': { session_id: 'p1' } })).toBeNull();
    expect(reg.isSyntheticUserEvent({ id: 'e2', author: 'user', customMetadata: { harness: { record: 'User', origin: { kind: 'child' } } } })).toBe(false);
    await expect(reg.resolvePlaygroundBackend(createFakeHubClient(), 'reference_harness')).resolves.toBeUndefined();
  });

  it('includes optional internal archetypes in ARCHETYPES under Vitest defaults when ui/src/_internal/ is present', () => {
    const hasInternal = fs.existsSync(path.join(SRC, '_internal', 'index.ts'));
    if (hasInternal) expect(ARCHETYPES.map((m) => m.id)).toContain('harness');
    else expect(ARCHETYPES.map((m) => m.id)).toEqual(['workflow', 'llm-agent', 'generic']);
  });
});

describe('zero internal or harness imports in shared code', () => {
  const internalDir = path.join(SRC, '_internal') + path.sep;

  it('keeps archetypes/registry.ts and archetypes/contract.ts free of harness or _internal imports', () => {
    for (const file of [path.join(ARCH, 'registry.ts'), path.join(ARCH, 'contract.ts')]) {
      const imports = runtimeImports(file);
      expect(imports.filter((imp) => imp.startsWith(internalDir)), file).toEqual([]);
      const src = fs.readFileSync(file, 'utf8');
      expect(src, file).not.toMatch(/from\s+['"][^'"]*(_internal|harness)/);
    }
  });

  it(
    'keeps ALL shared files outside ui/src/_internal/ (including tests) free of imports from _internal/',
    () => {
      const sharedFiles = sources(SRC).filter((f) => !f.startsWith(internalDir));
      const offenders: string[] = [];
      for (const file of sharedFiles) {
        const rel = path.relative(SRC, file).split(path.sep).join('/');
        const staticHits = runtimeImports(file).filter((imp) => imp.startsWith(internalDir));
        if (staticHits.length > 0) offenders.push(`${rel} -> ${staticHits.join(', ')}`);
        const src = fs.readFileSync(file, 'utf8');
        // Static import/export or dynamic import(...) referencing _internal/ (import.meta.glob in optionalModules.ts is optional discovery).
        if (/(?:from|import\s*\()\s*['"][^'"]*_internal(?:\/|['"])/.test(src)) {
          offenders.push(`${rel} (import of _internal)`);
        }
      }
      expect(offenders).toEqual([]);
    },
    30_000,
  );

  it('keeps features/playground/ files (including tests) free of internal archetype imports', () => {
    const playgroundFiles = sources(path.join(SRC, 'features/playground'));
    for (const file of playgroundFiles) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src, file).not.toMatch(/(?:archetypes\/(?!registry|contract)|_internal\/)/);
    }
  });

  it('keeps hub/ and platform/core/runtimeScope.ts free of getHarnessCapability, HARNESS_ROUTE_PREFIX, and harnessPath', async () => {
    const hubMod = await import('../../hub/index.ts');
    const runtimeScopeMod = await import('../../platform/core/runtimeScope.ts');
    expect('HARNESS_ROUTE_PREFIX' in hubMod).toBe(false);
    expect('harnessPath' in hubMod).toBe(false);
    expect('HARNESS_ROUTE_PREFIX' in runtimeScopeMod).toBe(false);
    expect('harnessPath' in runtimeScopeMod).toBe(false);
    const httpClient = new hubMod.HttpHubClient('/api/v1');
    expect('getHarnessCapability' in httpClient).toBe(false);
  });
});
