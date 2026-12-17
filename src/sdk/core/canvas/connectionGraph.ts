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
 * Shared connection-graph highlight isolation and batched edge-geometry engine:
 * computes connected peer sets and incident edges on node hover/focus, orders active curves on top of dimmed curves,
 * and measures SVG edge anchors in a single O(V) `getBoundingClientRect` pass per layout frame.
 */

/** Visual highlight state of a node in a connection diagram when any node is hovered or focused. */
export type ConnectionNodeHighlight = 'none' | 'direct' | 'connected' | 'dimmed';

/** Pointer/focus target within a left-to-right (sources -> [via] -> targets) connection graph. */
export type ConnectionFocusTarget =
  | { role: 'source'; index: number }
  | { role: 'via' }
  | { role: 'target'; index: number };

/** Minimal logical edge shape consumed by the highlight and geometry helpers. */
export interface ConnectionLogicalEdge<TState extends string = string> {
  key: string;
  sourceIndex?: number;
  targetIndex?: number;
  via?: boolean;
  state: TState;
}

/** Measured SVG coordinates for a rendered connection edge. */
export interface MeasuredConnectionEdge<TState extends string = string> extends ConnectionLogicalEdge<TState> {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Active node/edge sets computed for the currently hovered or focused node. */
export interface ConnectionHighlightSets {
  activeEdges: Set<string>;
  activeSources: Set<number>;
  activeTargets: Set<number>;
  activeVia: boolean;
}

/** Canonical dimming opacity for unrelated nodes while another node is focused/hovered. */
export const CONNECTION_DIM_NODE_OPACITY = 0.3;
/** Canonical dimming opacity for unrelated edges while a node is focused/hovered. */
export const CONNECTION_DIM_EDGE_OPACITY = 0.14;
/** Stroke width boost (px) added to incident edges while a node is focused/hovered. */
export const CONNECTION_ACTIVE_EDGE_STROKE_DELTA = 0.75;

/**
 * Computes which edges and peer nodes are connected to `hovered` so unrelated nodes and edges dim cleanly.
 * When `hasVia` is true (sources -> gateway -> targets), traversing through the gateway prioritizes non-`available`
 * edges when any exist, falling back to all edges on the opposite side.
 */
export function computeConnectionHighlight<TState extends string>(
  hovered: ConnectionFocusTarget | null,
  edges: readonly ConnectionLogicalEdge<TState>[],
  hasVia: boolean,
): ConnectionHighlightSets | null {
  if (!hovered) return null;
  const activeEdges = new Set<string>();
  const activeSources = new Set<number>();
  const activeTargets = new Set<number>();
  let activeVia = false;

  if (hasVia) {
    if (hovered.role === 'source') {
      activeSources.add(hovered.index);
      activeVia = true;
      const targetEdges: ConnectionLogicalEdge<TState>[] = [];
      for (const e of edges) {
        if (e.sourceIndex === hovered.index) activeEdges.add(e.key);
        if (e.targetIndex !== undefined) targetEdges.push(e);
      }
      const connectedTargetEdges = targetEdges.filter((e) => e.state !== 'available');
      const chosen = connectedTargetEdges.length > 0 ? connectedTargetEdges : targetEdges;
      for (const e of chosen) {
        activeEdges.add(e.key);
        if (e.targetIndex !== undefined) activeTargets.add(e.targetIndex);
      }
    } else if (hovered.role === 'target') {
      activeTargets.add(hovered.index);
      activeVia = true;
      const sourceEdges: ConnectionLogicalEdge<TState>[] = [];
      for (const e of edges) {
        if (e.targetIndex === hovered.index) activeEdges.add(e.key);
        if (e.sourceIndex !== undefined) sourceEdges.push(e);
      }
      const connectedSourceEdges = sourceEdges.filter((e) => e.state !== 'available');
      const chosen = connectedSourceEdges.length > 0 ? connectedSourceEdges : sourceEdges;
      for (const e of chosen) {
        activeEdges.add(e.key);
        if (e.sourceIndex !== undefined) activeSources.add(e.sourceIndex);
      }
    } else {
      activeVia = true;
      const connectedEdges = edges.filter((e) => e.state !== 'available');
      const chosen = connectedEdges.length > 0 ? connectedEdges : edges;
      for (const e of chosen) {
        activeEdges.add(e.key);
        if (e.sourceIndex !== undefined) activeSources.add(e.sourceIndex);
        if (e.targetIndex !== undefined) activeTargets.add(e.targetIndex);
      }
    }
  } else if (hovered.role === 'source') {
    activeSources.add(hovered.index);
    for (const e of edges) {
      if (e.sourceIndex === hovered.index) {
        activeEdges.add(e.key);
        if (e.targetIndex !== undefined) activeTargets.add(e.targetIndex);
      }
    }
  } else if (hovered.role === 'target') {
    activeTargets.add(hovered.index);
    for (const e of edges) {
      if (e.targetIndex === hovered.index) {
        activeEdges.add(e.key);
        if (e.sourceIndex !== undefined) activeSources.add(e.sourceIndex);
      }
    }
  }

  return { activeEdges, activeSources, activeTargets, activeVia };
}

/** Resolves a node's highlight role (`'none' | 'direct' | 'connected' | 'dimmed'`) from the active highlight sets. */
export function connectionNodeHighlightOf(
  hovered: ConnectionFocusTarget | null,
  sets: ConnectionHighlightSets | null,
  role: 'source' | 'via' | 'target',
  index?: number,
): ConnectionNodeHighlight {
  if (!hovered || !sets) return 'none';
  if (role === 'via') {
    if (hovered.role === 'via') return 'direct';
    return sets.activeVia ? 'connected' : 'dimmed';
  }
  if (role === 'source' && index !== undefined) {
    if (hovered.role === 'source' && hovered.index === index) return 'direct';
    return sets.activeSources.has(index) ? 'connected' : 'dimmed';
  }
  if (role === 'target' && index !== undefined) {
    if (hovered.role === 'target' && hovered.index === index) return 'direct';
    return sets.activeTargets.has(index) ? 'connected' : 'dimmed';
  }
  return 'dimmed';
}

/** Orders dimmed edges before highlighted edges so active SVG curves paint cleanly on top. */
export function orderConnectionEdges<TEdge extends { key: string }>(
  edges: readonly TEdge[],
  activeEdges: ReadonlySet<string> | null | undefined,
): readonly TEdge[] {
  if (!activeEdges) return edges;
  const dimmed: TEdge[] = [];
  const active: TEdge[] = [];
  for (const edge of edges) {
    if (activeEdges.has(edge.key)) active.push(edge);
    else dimmed.push(edge);
  }
  return [...dimmed, ...active];
}

/**
 * Measures edge endpoints relative to `root` in a single O(V) `getBoundingClientRect` pass (each referenced node box
 * is read at most once regardless of edge density).
 */
export function measureConnectionEdges<TState extends string>(
  root: Element,
  logicalEdges: readonly ConnectionLogicalEdge<TState>[],
  sourceEls: ReadonlyMap<number, Element>,
  targetEls: ReadonlyMap<number, Element>,
  viaEl: Element | null,
): MeasuredConnectionEdge<TState>[] {
  const box = root.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return [];

  const sourceAnchors = new Map<number, { x: number; y: number }>();
  const targetAnchors = new Map<number, { x: number; y: number }>();
  const readRightMid = (index: number) => {
    let pt = sourceAnchors.get(index);
    if (pt) return pt;
    const el = sourceEls.get(index);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    pt = { x: r.right - box.left, y: r.top + r.height / 2 - box.top };
    sourceAnchors.set(index, pt);
    return pt;
  };
  const readLeftMid = (index: number) => {
    let pt = targetAnchors.get(index);
    if (pt) return pt;
    const el = targetEls.get(index);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    pt = { x: r.left - box.left, y: r.top + r.height / 2 - box.top };
    targetAnchors.set(index, pt);
    return pt;
  };

  let viaLeft: { x: number; y: number } | null = null;
  let viaRight: { x: number; y: number } | null = null;
  if (viaEl) {
    const r = viaEl.getBoundingClientRect();
    const midY = r.top + r.height / 2 - box.top;
    viaLeft = { x: r.left - box.left, y: midY };
    viaRight = { x: r.right - box.left, y: midY };
  }

  const next: MeasuredConnectionEdge<TState>[] = [];
  for (const edge of logicalEdges) {
    if (edge.via) {
      if (edge.sourceIndex !== undefined && viaLeft) {
        const p1 = readRightMid(edge.sourceIndex);
        if (p1) next.push({ ...edge, x1: p1.x, y1: p1.y, x2: viaLeft.x, y2: viaLeft.y });
      } else if (edge.targetIndex !== undefined && viaRight) {
        const p2 = readLeftMid(edge.targetIndex);
        if (p2) next.push({ ...edge, x1: viaRight.x, y1: viaRight.y, x2: p2.x, y2: p2.y });
      }
    } else if (edge.sourceIndex !== undefined && edge.targetIndex !== undefined) {
      const p1 = readRightMid(edge.sourceIndex);
      const p2 = readLeftMid(edge.targetIndex);
      if (p1 && p2) next.push({ ...edge, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
    }
  }
  return next;
}

/**
 * Observes `root` resize and web-font load, coalescing re-measurements into a single `requestAnimationFrame`.
 * Calls `onMeasure` synchronously once on attach so initial paint never flashes unmeasured edges.
 */
export function observeConnectionLayout(root: Element, onMeasure: () => void): () => void {
  onMeasure();
  const win = root.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  let rafId = 0;
  let cancelled = false;
  const schedule = () => {
    if (cancelled) return;
    if (!win || typeof win.requestAnimationFrame !== 'function') {
      onMeasure();
      return;
    }
    if (rafId) return;
    rafId = win.requestAnimationFrame(() => {
      rafId = 0;
      if (!cancelled) onMeasure();
    });
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
  ro?.observe(root);
  const fonts = root.ownerDocument?.fonts;
  if (fonts?.ready) {
    void fonts.ready.then(schedule);
  }
  return () => {
    cancelled = true;
    if (rafId && win) win.cancelAnimationFrame(rafId);
    ro?.disconnect();
  };
}
