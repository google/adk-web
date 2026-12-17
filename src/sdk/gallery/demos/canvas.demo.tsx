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

import React, { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import {
  SDK_DEMO_CANVAS_FIT,
  SDK_DEMO_CANVAS_NODES,
  SDK_DEMO_CANVAS_SURFACE,
  SDK_DEMO_CANVAS_TITLE,
  SDK_DEMO_CANVAS_ZOOM,
  SDK_DEMO_CANVAS_ZOOM_IN,
  SDK_DEMO_CANVAS_ZOOM_OUT,
  sdkDemoCanvasLinks,
  sdkDemoCanvasPort,
} from '../../../copy/sdkManipulation.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { ACC_GRAPH_VIEWPORT } from '../../core/canvas/viewport.ts';
import { createConnect, type ConnectDraft } from '../../core/canvas/connect.ts';
import { createStore, type Store } from '../../core/kernel/store.ts';
import { createMove, type MoveDraft, type MovePoint } from '../../core/manipulation/move.ts';
import { styleObject } from '../../react/reactProps.ts';
import { useDestroyOnUnmount } from '../../react/useDestroyOnUnmount.ts';
import { useViewport } from '../../react/useViewport.ts';
import type { SdkDemo } from '../registry.ts';

type NodeKey = keyof typeof SDK_DEMO_CANVAS_NODES;
const NODES = Object.keys(SDK_DEMO_CANVAS_NODES) as NodeKey[];
const NODE_W = 160;
const NODE_H = 64;
const START: Record<string, MovePoint> = { planner: { x: 0, y: 80 }, search: { x: 260, y: 0 }, writer: { x: 260, y: 160 } };

type GraphState = { positions: Record<string, MovePoint>; draft: MoveDraft | null; link: ConnectDraft | null; links: [string, string][] };

const ICON_BUTTON =
  'flex h-9 w-9 items-center justify-center rounded-full text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover disabled:text-ui-on-surface-variant disabled:opacity-[0.38] disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const PORT =
  'absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border-2 border-ui-on-surface bg-ui-surface-bright focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface data-[connect=candidate]:bg-ui-surface-dim data-[connect=target]:bg-ui-on-surface data-[connect=source]:bg-ui-on-surface';

const nodeOf = (port: string) => port.split(':')[0] as NodeKey;
const portPoint = (at: MovePoint, side: 'in' | 'out') => ({ x: at.x + (side === 'out' ? NODE_W : 0), y: at.y + NODE_H / 2 });

/**
 * ACC's agent graph stage on the SDK: `useViewport` with the graph's numbers (0.4 to 1.6, buttons step 0.2, a 4px
 * slop so a click on empty space stays a click), nodes on `createMove` (drag a node's name, or Alt with an arrow),
 * and wires on `createConnect` (drag from an output port, or press Enter on it, then arrows and Enter).
 */
const CanvasDemo: React.FC = () => {
  const vp = useViewport({ minZoom: ACC_GRAPH_VIEWPORT.minZoom, maxZoom: ACC_GRAPH_VIEWPORT.maxZoom, zoomStep: ACC_GRAPH_VIEWPORT.zoomStep, threshold: ACC_GRAPH_VIEWPORT.threshold });
  const viewApi = vp.api;
  const [kit] = useState(() => {
    const store: Store<GraphState> = createStore<GraphState>({ positions: START, draft: null, link: null, links: [['planner:out', 'search:in']] });
    const destroyers: (() => void)[] = [];
    const context = { store, onDestroy: (cleanup: () => void) => void destroyers.push(cleanup) };
    const move = createMove(context, {
      key: 'positions',
      draft: 'draft',
      step: () => 8,
      scale: () => viewApi.get().zoom,
      label: (key) => SDK_DEMO_CANVAS_NODES[key as NodeKey],
    });
    const connect = createConnect(context, {
      draft: 'link',
      point: (x, y) => viewApi.toCanvas(x, y),
      canConnect: (from, to) =>
        from.endsWith(':out') && to.endsWith(':in') && nodeOf(from) !== nodeOf(to) && !store.get().links.some(([a, b]) => a === from && b === to),
      connect: (from, to) => (store.set({ links: [...store.get().links, [from, to]] }), true),
      label: (key) => sdkDemoCanvasPort(SDK_DEMO_CANVAS_NODES[nodeOf(key)], key.endsWith(':out') ? 'out' : 'in'),
    });
    return { store, move, connect, destroy: () => destroyers.splice(0).forEach((fn) => fn()) };
  });
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);
  useDestroyOnUnmount(kit.destroy);
  const { move, connect } = kit;

  const bounds = () => {
    const points = Object.values(kit.store.get().positions);
    return {
      left: Math.min(...points.map((p) => p.x)),
      top: Math.min(...points.map((p) => p.y)),
      right: Math.max(...points.map((p) => p.x + NODE_W)),
      bottom: Math.max(...points.map((p) => p.y + NODE_H)),
    };
  };
  useLayoutEffect(() => {
    viewApi.fit(bounds(), { padding: 32 });
    // Fits once, on mount; a person's pan or zoom wins after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const at = (key: string) => move.pointOf(state, key);
  const link = state.link;
  const portAt = (port: string) => portPoint(at(nodeOf(port)), port.endsWith(':out') ? 'out' : 'in');

  return (
    <div className="flex flex-col gap-3" data-sdk-part="canvas-demo">
      <div
        {...vp.surfaceProps({ 'data-sdk-part': 'canvas-demo-surface' })}
        role="region"
        aria-label={SDK_DEMO_CANVAS_SURFACE}
        tabIndex={0}
        className="relative h-80 w-full max-w-2xl cursor-grab select-none overflow-hidden rounded-card bg-ui-surface-dim focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface data-[panning]:cursor-grabbing"
      >
        <div {...vp.worldProps()} className="absolute left-0 top-0" data-sdk-part="canvas-demo-world">
          <svg aria-hidden className="pointer-events-none absolute left-0 top-0 overflow-visible" width="1" height="1">
            {state.links.map(([from, to]) => {
              const a = portAt(from);
              const b = portAt(to);
              return <line key={`${from}-${to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-ui-on-surface-variant" strokeWidth={2} />;
            })}
            {link ? <line x1={portAt(link.from).x} y1={portAt(link.from).y} x2={link.x} y2={link.y} className="stroke-ui-on-surface" strokeWidth={2} strokeDasharray="4 4" /> : null}
          </svg>
          {NODES.map((key) => {
            const point = state.positions[key] ?? { x: 0, y: 0 };
            const name = SDK_DEMO_CANVAS_NODES[key];
            return (
              <div
                key={key}
                data-sdk-canvas-item
                data-sdk-part="canvas-demo-node"
                className="absolute flex h-16 w-40 items-center rounded-medium bg-ui-surface-bright data-[dragging]:shadow-ui-1"
                data-dragging={move.dragging(state, key) ? '' : undefined}
                style={{ left: point.x, top: point.y, ...styleObject(move.style(state, key) ?? {}) }}
              >
                <button
                  type="button"
                  className="mx-4 flex-1 cursor-grab touch-none truncate rounded-small text-start body-medium text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface"
                  data-sdk-part="canvas-demo-node-handle"
                  onPointerDown={(event) => move.pointerdown(event.nativeEvent, key, event.currentTarget)}
                  onKeyDown={(event) => void move.keydown(event.nativeEvent, key)}
                >
                  {name}
                </button>
                {(['in', 'out'] as const).map((side) => {
                  const port = `${key}:${side}`;
                  return (
                    <button
                      key={side}
                      type="button"
                      ref={(el) => (el ? connect.bindPort(el, port) : undefined)}
                      aria-label={sdkDemoCanvasPort(name, side)}
                      data-sdk-part="canvas-demo-port"
                      data-connect={connect.role(state, port)}
                      className={`${PORT} ${side === 'in' ? '-start-2' : '-end-2'}`}
                      onPointerDown={(event) => {
                        if (side === 'out') connect.pointerdown(event.nativeEvent, port, event.currentTarget);
                      }}
                      onKeyDown={(event) => {
                        if (connect.keydown(event.nativeEvent)) return;
                        if (side === 'out' && (event.key === 'Enter' || event.key === ' ')) {
                          event.preventDefault();
                          connect.start(port);
                        }
                      }}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
        <div data-sdk-canvas-item className="absolute bottom-4 start-4 flex items-center gap-1 rounded-full bg-ui-surface-bright p-1" role="group" aria-label={SDK_DEMO_CANVAS_ZOOM}>
          <button type="button" className={ICON_BUTTON} aria-label={SDK_DEMO_CANVAS_ZOOM_OUT} disabled={!vp.canZoomOut} onClick={vp.zoomOut} data-sdk-part="canvas-demo-zoom-out">
            <Icon size={20} aria-hidden>
              remove
            </Icon>
          </button>
          <span className="w-12 text-center body-small tabular-nums text-ui-on-surface" data-sdk-part="canvas-demo-zoom">
            {`${Math.round(vp.viewport.zoom * 100)}%`}
          </span>
          <button type="button" className={ICON_BUTTON} aria-label={SDK_DEMO_CANVAS_ZOOM_IN} disabled={!vp.canZoomIn} onClick={vp.zoomIn} data-sdk-part="canvas-demo-zoom-in">
            <Icon size={20} aria-hidden>
              add
            </Icon>
          </button>
          <button type="button" className={ICON_BUTTON} aria-label={SDK_DEMO_CANVAS_FIT} onClick={() => vp.fit(bounds(), { padding: 32 })} data-sdk-part="canvas-demo-fit">
            <Icon size={20} aria-hidden>
              fit_screen
            </Icon>
          </button>
        </div>
      </div>
      <p className="body-small text-ui-on-surface-variant" data-sdk-part="canvas-demo-links">
        {sdkDemoCanvasLinks(state.links.length)}
      </p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'canvas',
  kind: 'behavior',
  family: 'canvas',
  title: SDK_DEMO_CANVAS_TITLE,
  helpers: ['createViewport', 'useViewport', 'createMove', 'createConnect'],
  Component: CanvasDemo,
};
