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
 * Bounded, debounced ATIF trajectory hydration pool for extension lens columns and filters.
 * Opens at most `LENS_OPEN_CAP` distinct rows per list load, `LENS_OPEN_CONCURRENCY` at a time.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { useRowScope } from '../../platform/core/state.ts';
import type { AtifModel } from '../../platform/traces/atifModel.ts';
import { analyze } from './atif/analyze.ts';
import type { TraceListItem } from './data/traceList.ts';
import { traceSourceFor, type TraceSourceContext } from './data/traceSource.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { lensModelGet, lensModelPut } from './list/lensModelCache.ts';
import type { RowModels } from './list/TracesListParts.tsx';

const NO_MODELS: RowModels = new Map();
/** Most rows opened for lens columns, and how many opens run at once. */
const LENS_OPEN_CAP = 10;
const LENS_OPEN_CONCURRENCY = 4;
const LENS_OPEN_DEBOUNCE_MS = 250;

/** The opens of one list load: what was opened (the cap counts distinct ids), what runs and what waits. */
interface LensPool {
  key: string;
  ctl: AbortController;
  opened: Set<string>;
  attempts: Map<string, number>;
  inflight: Set<string>;
  queue: string[];
  active: number;
  source: ReturnType<typeof traceSourceFor>;
}

interface UseExtensionLensModelsArgs {
  app: string;
  loadKey: string;
  needsModels: boolean;
  searched: readonly TraceListItem[];
  sourceCtx: TraceSourceContext;
  scope: ReturnType<typeof useRowScope>;
}

export function useExtensionLensModels({
  app,
  loadKey,
  needsModels,
  searched,
  sourceCtx,
  scope,
}: UseExtensionLensModelsArgs): RowModels {
  const hub = useHubClient();
  const [hydrated, setHydrated] = useState<{ key: string; models: RowModels }>({
    key: '',
    models: NO_MODELS,
  });

  const hydrateIds = useMemo(
    () => (needsModels ? searched.slice(0, LENS_OPEN_CAP).map((r) => r.ref.runId) : []),
    [needsModels, searched],
  );
  const hydrateKey = hydrateIds.join(',');
  const pool = useRef<LensPool | null>(null);
  const latestRef = useRef({ hydrateIds, hydrated, searched, sourceCtx, scope });

  useEffect(() => {
    latestRef.current = { hydrateIds, hydrated, searched, sourceCtx, scope };
  });

  // A new list load (or unmount) aborts the old pool's opens before anything else starts.
  useEffect(
    () => () => {
      pool.current?.ctl.abort();
      pool.current = null;
    },
    [loadKey],
  );

  useEffect(() => {
    if (!hydrateKey) return;
    // Debounced: typing a search moves the first rows on every keystroke.
    const timer = setTimeout(() => {
      const {
        hydrateIds: ids,
        hydrated: currentHydrated,
        searched: currentSearched,
        sourceCtx: currentSourceCtx,
        scope: currentScope,
      } = latestRef.current;
      let p = pool.current;
      if (!p || p.key !== loadKey || p.ctl.signal.aborted) {
        p?.ctl.abort();
        p = pool.current = {
          key: loadKey,
          ctl: new AbortController(),
          opened: new Set(),
          attempts: new Map(),
          inflight: new Set(),
          queue: [],
          active: 0,
          source: traceSourceFor(hub, currentSourceCtx),
        };
      }
      const pl = p;
      const have = currentHydrated.key === loadKey ? currentHydrated.models : NO_MODELS;
      const cached: [string, AtifModel][] = [];
      pl.queue = [];
      for (const id of ids) {
        if (have.has(id)) continue;
        const hit = lensModelGet(`${loadKey}:${id}`);
        if (hit) cached.push([id, hit]);
        else if (!pl.inflight.has(id) && (pl.attempts.get(id) ?? 0) < 2) pl.queue.push(id);
      }
      const store = (entries: [string, AtifModel][]) =>
        setHydrated((cur) => ({
          key: loadKey,
          models: new Map([...(cur.key === loadKey ? cur.models : NO_MODELS), ...entries]),
        }));
      if (cached.length) store(cached);
      const runningIds = new Set(
        currentSearched.filter((r) => r.outcome === 'running').map((r) => r.ref.runId),
      );
      const pump = () => {
        while (pl.active < LENS_OPEN_CONCURRENCY && pl.queue.length && !pl.ctl.signal.aborted) {
          const id = pl.queue.shift()!;
          if (!pl.opened.has(id)) {
            if (pl.opened.size >= LENS_OPEN_CAP) {
              pl.queue = [];
              break;
            }
            pl.opened.add(id);
          }
          pl.attempts.set(id, (pl.attempts.get(id) ?? 0) + 1);
          pl.active++;
          pl.inflight.add(id);
          void pl.source
            .getTrace(app, id, { scope: currentScope, signal: pl.ctl.signal })
            .catch(() => null)
            .then((raw) => {
              pl.active--;
              pl.inflight.delete(id);
              if (pl.ctl.signal.aborted) return;
              const result = raw ? analyze(raw) : null;
              if (result?.ok) {
                // A running run still grows: show it, but don't keep it.
                if (!runningIds.has(id)) lensModelPut(`${loadKey}:${id}`, result.model);
                store([[id, result.model]]);
              }
              pump();
            });
        }
      };
      pump();
    }, LENS_OPEN_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [hub, hydrateKey, app, loadKey]);

  return hydrated.key === loadKey ? hydrated.models : NO_MODELS;
}
