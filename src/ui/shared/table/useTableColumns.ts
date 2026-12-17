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
 * A table's column widths (`accTableColumns.ts` decides them): measured once per change of what the rows are (never their
 * order), loaded fonts, columns or the gear's table style (its labels change size), fitted to the room on every resize of
 * the window, and resized by the person, whose widths persist per table in localStorage.
 *
 * Measuring: while `measuring` is true the table renders every column at its content's width (`<table>`: `w-max`,
 * `table-auto`, no colgroup widths; a grid: one `max-content` track per column) and every row the table can show (the
 * rows before a filter or a page, when it has them). The measure runs in a layout effect before paint, so that pass never
 * shows, and a measure never loops (rule 14 of "Home: generative overview").
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import {
  columnMax,
  columnResizable,
  fitAccColumns,
  resizeAccColumns,
  settleAccColumns,
  type ColumnFitOptions,
  type ColumnMeasure,
  type ColumnSpec,
  type StoredWidths,
} from './tableColumns.ts';

/** Counts finished font loads, so a width read in the fallback font is read again in the real one. */
function useAccFontsLoaded(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const set = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!set) return;
    let live = true;
    const bump = () => live && setN((x) => x + 1);
    void set.ready.then(bump);
    set.addEventListener?.('loadingdone', bump);
    return () => {
      live = false;
      set.removeEventListener?.('loadingdone', bump);
    };
  }, []);
  return n;
}

/**
 * Counts style updates in the 3 seconds after `key` changes. Runtime Tailwind (index.html) styles a class the first time
 * it appears, after the commit that added it, so a measure in that commit can read unstyled cells (a dataset's
 * Reference column measured 883px for about 700ms): a style update in that window measures again.
 */
function useAccStylesSettled(key: string): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
    let timer: number | undefined;
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setN((x) => x + 1), 50);
    });
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    const stop = window.setTimeout(() => observer.disconnect(), 3000);
    return () => {
      observer.disconnect();
      window.clearTimeout(stop);
      window.clearTimeout(timer);
    };
  }, [key]);
  return n;
}

const storageKey = (id: string) => `acc.table.v1.${id}`;

function readStored(id: string): StoredWidths | null {
  if (typeof window === 'undefined') return null;
  try {
    const v = JSON.parse(window.localStorage.getItem(storageKey(id)) ?? 'null');
    return v && typeof v.room === 'number' && v.widths && typeof v.widths === 'object' ? v : null;
  } catch {
    return null;
  }
}

function writeStored(id: string, v: StoredWidths | null) {
  if (typeof window === 'undefined') return;
  try {
    if (v) window.localStorage.setItem(storageKey(id), JSON.stringify(v));
    else window.localStorage.removeItem(storageKey(id));
  } catch {
    // Storage full or blocked: the widths last for the visit.
  }
}

/** The content-box width of `el`, less `inset`. */
const contentWidth = (el: HTMLElement, inset: number) => {
  const cs = getComputedStyle(el);
  const edges = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'] as const;
  return Math.max(0, el.getBoundingClientRect().width - edges.reduce((t, k) => t + (parseFloat(cs[k] || '0') || 0), 0) - inset);
};

/** One column edge's resize: what `AccColumnResizeHandle` needs. */
export interface ColumnHandle {
  key: string;
  width: number;
  min: number;
  max: number;
  /** A drag starts: the widths it moves from. */
  start: () => void;
  /** The pointer is `delta` px from where the drag started. */
  drag: (delta: number) => void;
  /** The drag ends: keep the widths. */
  end: () => void;
  /** A key press moves the edge `delta` px and keeps the widths. */
  step: (delta: number) => void;
  /** Double-click or Enter: the column takes its content's width, as far as the columns after it allow. */
  fit: () => void;
}

interface UseAccTableColumnsOptions {
  /** The table's id: its widths persist under it. */
  id: string;
  specs: readonly ColumnSpec[];
  /** What the rows are (their ids, sorted), never their order: a new value measures again. */
  signature: string;
  /**
   * The element the measure reads (the `<table>`, a grid table's root); `measure` gets it. Pass the element itself (held
   * in state by a callback ref) when the table can mount after the hook: its arrival measures.
   */
  target?: HTMLElement | null | RefObject<HTMLElement | null>;
  /** Reads the columns while they render at their content's width (`measureAccTable`, `measureAccGrid`). */
  measure: (el?: HTMLElement) => ColumnMeasure | null;
  fitOptions?: ColumnFitOptions;
  /** Px the room loses inside the observed element (a grid's gaps, a row's own padding). */
  inset?: number;
}

export interface TableColumns {
  /**
   * A ref callback for the element whose content box is the table's room (a `<table>`'s scroller: its parent). Take it out
   * of the object before passing it to `ref` (`const { roomRef } = widths`), so the rest of the object reads as data.
   */
  roomRef: (el: HTMLElement | null) => void;
  /** Render every column at its content's width, and every row the table can show. */
  measuring: boolean;
  /** The keys that show, in order (every key while measuring or before the first measure). */
  shown: readonly string[];
  /** Each shown column's width, px; null while measuring or before the first measure. */
  widths: Readonly<Record<string, number>> | null;
  /** The cell padding on each padded side, px. */
  pad: number;
  /** The edge after column `key`, when it can move. */
  handle: (key: string) => ColumnHandle | undefined;
}

export function useTableColumns({ id, specs, signature, target, measure, fitOptions, inset = 0 }: UseAccTableColumnsOptions): TableColumns {
  const fonts = useAccFontsLoaded();
  const keys = specs.map((s) => s.key).join(',');
  const styles = useAccStylesSettled(`${keys}|${signature}`);
  const full = `${fonts}|${styles}|${keys}|${signature}`;
  const [measured, setMeasured] = useState<{ signature: string; m: ColumnMeasure } | null>(null);
  const measuring = measured?.signature !== full;

  // The latest inset and measure, for the observer and the measure (kept after each render, never during it).
  const latest = useRef({ inset, measure });
  useLayoutEffect(() => {
    latest.current = { inset, measure };
  });

  const [room, setRoom] = useState(0);
  const roomEl = useRef<HTMLElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const roomRef = useCallback((node: HTMLElement | null) => {
    // A grid table's root takes its tracks' width once fitted (`accGridLayout`'s `minWidth`), so its own box would follow
    // the fit and never shrink back: its scroller's content box is the room.
    const el = node?.classList.contains(ACC_GRID_TABLE) ? node.parentElement : node;
    roomEl.current = el;
    observer.current?.disconnect();
    if (!el || typeof ResizeObserver === 'undefined') return;
    observer.current = new ResizeObserver(() => setRoom(Math.floor(contentWidth(el, latest.current.inset))));
    observer.current.observe(el);
  }, []);
  useEffect(() => () => observer.current?.disconnect(), []);

  useLayoutEffect(() => {
    const el: HTMLElement | null | undefined = !target || target instanceof HTMLElement ? (target as HTMLElement | null | undefined) : (target as RefObject<HTMLElement | null>).current;
    if (!measuring || (target !== undefined && !el)) return;
    const m = latest.current.measure(el ?? undefined);
    if (!m) return;
    // The room is read here too, so the first paint is already fitted (the observer's first report comes after it).
    if (roomEl.current) setRoom(Math.floor(contentWidth(roomEl.current, latest.current.inset)));
    setMeasured({ signature: full, m });
  }, [measuring, full, target]);

  const [stored, setStored] = useState<StoredWidths | null>(() => readStored(id));
  const fit = useMemo(() => (measured && room > 0 ? fitAccColumns(specs, measured.m, room, fitOptions) : null), [measured, room, specs, fitOptions]);
  const widths = useMemo(() => (fit ? settleAccColumns(fit, specs, stored, room) : null), [fit, specs, stored, room]);

  // What a gesture reads when it moves: the fit and widths of the last render.
  const dragFrom = useRef<Record<string, number> | null>(null);
  const live = useRef({ fit, widths, room });
  useLayoutEffect(() => {
    live.current = { fit, widths, room };
  });
  const apply = useCallback(
    (key: string, delta: number, from: Readonly<Record<string, number>>, persist: boolean) => {
      const { fit: f, room: r } = live.current;
      if (!f) return;
      const next: StoredWidths = { room: r, widths: resizeAccColumns({ shown: f.shown, widths: { ...from }, mins: f.mins }, specs, key, delta) };
      setStored(next);
      if (persist) writeStored(id, next);
    },
    [id, specs],
  );

  const handle = useCallback(
    (key: string): ColumnHandle | undefined => {
      if (measuring || !fit || !widths || !columnResizable(fit, specs, key)) return undefined;
      const now = () => live.current.widths ?? widths;
      return {
        key,
        width: widths[key],
        min: fit.mins[key],
        max: columnMax({ shown: fit.shown, widths, mins: fit.mins }, specs, key),
        start: () => {
          dragFrom.current = { ...now() };
        },
        drag: (delta) => apply(key, delta, dragFrom.current ?? now(), false),
        end: () => {
          dragFrom.current = null;
          const { widths: w, room: r } = live.current;
          if (w) writeStored(id, { room: r, widths: { ...w } });
        },
        step: (delta) => apply(key, delta, now(), true),
        fit: () => apply(key, fit.natural[key] - now()[key], now(), true),
      };
    },
    [measuring, fit, widths, specs, apply, id],
  );

  return {
    roomRef,
    measuring,
    shown: !measuring && fit ? fit.shown : specs.map((s) => s.key),
    widths: !measuring ? widths : null,
    pad: fit?.pad ?? 16,
    handle,
  };
}

/**
 * Reads a `<table>`'s columns from its header cells (`th[data-col]`) while it renders at its content's width: each
 * column's content width (the cell padding taken out), its header's own width (`[data-acc-head]`), and, for the keys
 * that wrap, their two-line width (the table squeezed to 1px for one read).
 */
export function measureAccTable(table: HTMLElement | null | undefined, wrapKeys: readonly string[] = []): ColumnMeasure | null {
  if (!table) return null;
  const read = () => {
    const content: Record<string, number> = {};
    const head: Record<string, number> = {};
    table.querySelectorAll<HTMLElement>(':scope > thead > tr > [data-col]').forEach((th) => {
      const cs = getComputedStyle(th);
      content[th.dataset.col!] = Math.ceil(th.getBoundingClientRect().width - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0'));
      const h = th.querySelector<HTMLElement>('[data-acc-head]');
      if (h) {
        const hs = getComputedStyle(h);
        head[th.dataset.col!] = Math.ceil(h.getBoundingClientRect().width + parseFloat(hs.marginLeft || '0') + parseFloat(hs.marginRight || '0'));
      }
    });
    return { content, head };
  };
  const first = read();
  if (!Object.keys(first.content).length) return null;
  let least: Record<string, number> | undefined;
  if (wrapKeys.length) {
    const prev = table.style.width;
    table.style.width = '1px';
    least = Object.fromEntries(Object.entries(read().content).filter(([k]) => wrapKeys.includes(k)));
    table.style.width = prev;
  }
  return { content: first.content, head: first.head, least };
}

/**
 * Reads a grid table's columns (`role="table"` built from rows that share one track list) while every track is
 * `max-content`: each column's widest cell (`[data-col]`, header included, its padding taken out) and its header's own
 * width.
 */
export function measureAccGrid(root: HTMLElement | null | undefined): ColumnMeasure | null {
  if (!root) return null;
  const content: Record<string, number> = {};
  const head: Record<string, number> = {};
  root.querySelectorAll<HTMLElement>('[data-col]').forEach((cell) => {
    const k = cell.dataset.col!;
    const cs = getComputedStyle(cell);
    const width = cell.getBoundingClientRect().width - (parseFloat(cs.paddingLeft || '0') || 0) - (parseFloat(cs.paddingRight || '0') || 0);
    content[k] = Math.max(content[k] ?? 0, Math.ceil(width));
    const h = cell.querySelector<HTMLElement>('[data-acc-head]');
    if (h) head[k] = Math.max(head[k] ?? 0, Math.ceil(h.getBoundingClientRect().width));
  });
  return Object.keys(content).length ? { content, head } : null;
}

/**
 * A grid table (`role="table"` built from `div` rows) laid out as `accTableLayout` lays out a `<table>` (every row with a
 * consistent height and padding): its container takes
 * `ACC_GRID_TABLE` and `style`, so every `[data-col]` cell pads `--acc-cell-pad` on each side but a row's outer ends
 * (index.css), and each row takes `tracks` as its `gridTemplateColumns`, with no gap of its own.
 * Fit it with the table's defaults (no `pad` or `flush` option, no `inset` for gaps): the columns then sit as far apart
 * as a table's, 32px, 24px when short of room. Once the widths are set the root is at least as wide as its tracks
 * (`minWidth`, their sum in px: the root carries no padding), so when the columns take more than the room
 * the root, its block rows, their hairlines and fills span every column and the `AdkScrollX`
 * around it scrolls sideways, rather than the cells overflowing a narrower row box. A number, not `max-content`: an open
 * row's code block (a log entry's JSON) scrolls its own long lines and must not widen the table.
 */
export const ACC_GRID_TABLE = 'acc-grid-table';
export function gridLayout(c: TableColumns, count: number): { tracks: string | undefined; style: CSSProperties } {
  const tracks = c.measuring ? `repeat(${count}, max-content)` : c.widths ? c.shown.map((k) => `${c.widths![k]}px`).join(' ') : undefined;
  const style = { ['--acc-cell-pad' as string]: `${c.measuring || !c.widths ? 16 : c.pad}px` } as CSSProperties;
  if (!c.measuring && c.widths) style.minWidth = c.shown.reduce((t, k) => t + (c.widths![k] ?? 0), 0);
  return { tracks, style };
}

/** The order-free signature of a set of rows: their keys, sorted. */
export const rowsSignature = (keys: readonly string[]) => [...keys].sort().join('\u0001');
