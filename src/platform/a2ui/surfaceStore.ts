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

import { parsePointer, setAtPointer } from './jsonPointer.ts';
import {
  ACC_A2UI_CATALOG_ID,
  type A2uiComponentNode,
  type A2uiCreateSurfaceMessage,
  type A2uiMessage,
  type A2uiSurfaceState,
  type DataSourceId,
  type ExtractedSurfaceQuery,
} from './types.ts';

export interface A2uiSurfaceStore {
  dispatch(message: A2uiMessage): void;
  getSnapshot(): A2uiSurfaceState;
  subscribe(listener: () => void): () => void;
  subscribePath(pointer: string, listener: () => void): () => void;
  extractSurfaceQueries(): ExtractedSurfaceQuery[];
  extractActiveSources(): ReadonlySet<DataSourceId>;
}

function pointersOverlap(aTokens: readonly string[], bTokens: readonly string[]): boolean {
  if (aTokens.length === 0 || bTokens.length === 0) {
    return true;
  }
  const minLen = Math.min(aTokens.length, bTokens.length);
  for (let i = 0; i < minLen; i++) {
    if (aTokens[i] !== bTokens[i]) {
      return false;
    }
  }
  return true;
}

function buildComponentsMap(
  nodes: readonly A2uiComponentNode[] | undefined,
): Record<string, A2uiComponentNode> {
  const next: Record<string, A2uiComponentNode> = {};
  if (!nodes) {
    return next;
  }
  for (const node of nodes) {
    next[node.id] = node;
  }
  return next;
}

/** Creates an isolated A2UI v1.0 surface store with path-scoped subscriptions. */
export function createA2uiSurfaceStore(initial?: A2uiCreateSurfaceMessage): A2uiSurfaceStore {
  let state: A2uiSurfaceState = initial
    ? {
        surfaceId: initial.createSurface.surfaceId,
        catalogId: initial.createSurface.catalogId,
        components: buildComponentsMap(initial.createSurface.components),
        dataModel: initial.createSurface.dataModel ? { ...initial.createSurface.dataModel } : {},
      }
    : {
        surfaceId: '',
        catalogId: ACC_A2UI_CATALOG_ID,
        components: {},
        dataModel: {},
      };

  const surfaceListeners = new Set<() => void>();
  const pathListeners = new Map<() => void, readonly string[]>();

  function notifySurfaceListeners(): void {
    for (const listener of [...surfaceListeners]) {
      listener();
    }
  }

  function notifyAllPathListeners(): void {
    for (const listener of [...pathListeners.keys()]) {
      listener();
    }
  }

  function notifyOverlappingPathListeners(mutatedPointer: string): void {
    const mutatedTokens = parsePointer(mutatedPointer);
    for (const [listener, listenerTokens] of [...pathListeners.entries()]) {
      if (pointersOverlap(mutatedTokens, listenerTokens)) {
        listener();
      }
    }
  }

  function dispatch(message: A2uiMessage): void {
    if ('createSurface' in message) {
      const { surfaceId, catalogId, components, dataModel } = message.createSurface;
      state = {
        surfaceId,
        catalogId,
        components: buildComponentsMap(components),
        dataModel: dataModel ? { ...dataModel } : {},
      };
      notifySurfaceListeners();
      notifyAllPathListeners();
      return;
    }

    if ('updateComponents' in message) {
      const { surfaceId, components } = message.updateComponents;
      if (state.surfaceId && surfaceId !== state.surfaceId) {
        return;
      }
      // A full surface recompile carries `'root'`; replace components so deleted widgets stop firing queries.
      const replacesTree = components.some((node) => node.id === 'root');
      const nextComponents: Record<string, A2uiComponentNode> = replacesTree
        ? buildComponentsMap(components)
        : { ...state.components };
      if (!replacesTree) {
        for (const node of components) {
          nextComponents[node.id] = node;
        }
      }
      state = {
        ...state,
        components: nextComponents,
      };
      notifySurfaceListeners();
      return;
    }

    if ('updateDataModel' in message) {
      const { surfaceId, path, value } = message.updateDataModel;
      if (state.surfaceId && surfaceId !== state.surfaceId) {
        return;
      }
      const pointer = path ?? '/';
      const nextDataModel = setAtPointer(state.dataModel, pointer, value);
      state = {
        ...state,
        dataModel: nextDataModel,
      };
      notifyOverlappingPathListeners(pointer);
      return;
    }

    if ('deleteSurface' in message) {
      const { surfaceId } = message.deleteSurface;
      if (state.surfaceId && surfaceId !== state.surfaceId) {
        return;
      }
      state = {
        ...state,
        components: {},
        dataModel: {},
      };
      notifySurfaceListeners();
      notifyAllPathListeners();
    }
  }

  function getSnapshot(): A2uiSurfaceState {
    return state;
  }

  function subscribe(listener: () => void): () => void {
    surfaceListeners.add(listener);
    return () => {
      surfaceListeners.delete(listener);
    };
  }

  function subscribePath(pointer: string, listener: () => void): () => void {
    pathListeners.set(listener, parsePointer(pointer));
    return () => {
      pathListeners.delete(listener);
    };
  }

  function extractSurfaceQueries(): ExtractedSurfaceQuery[] {
    const queries: ExtractedSurfaceQuery[] = [];
    for (const node of Object.values(state.components)) {
      if (node.binding?.['@call'] === 'acc.query') {
        queries.push({
          componentId: node.id,
          binding: node.binding,
        });
      }
    }
    return queries;
  }

  function extractActiveSources(): ReadonlySet<DataSourceId> {
    const sources = new Set<DataSourceId>();
    for (const q of extractSurfaceQueries()) {
      sources.add(q.binding.args.source);
    }
    return sources;
  }

  return {
    dispatch,
    getSnapshot,
    subscribe,
    subscribePath,
    extractSurfaceQueries,
    extractActiveSources,
  };
}
