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
 * The model of a run opened from its outline (#672, Q12), with steps filled in as they are opened. A whole document
 * passes through unchanged. Each read is one aligned block of 100 step ids (route 8c's cap); the block of an opened step
 * and the one next to it when the step is near an edge are read, once, and kept as long as the run is open. Everything
 * here belongs to one outline document: a new one (another run, a refresh) starts clean, and a late answer for an old one is dropped.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { analyze } from '../atif/analyze.ts';
import type { AtifDocument, AtifModel } from '../../../platform/traces/atifModel.ts';
import { STEPS_PER_READ, blocksOf, fillDocument, type TraceStepsDoc } from '../atif/outlineDoc.ts';
import type { StepLoader } from '../data/openTrace.ts';

/** Ids this close to a block's edge also read the block next to it. */
const NEIGHBOUR = 10;
const NONE: ReadonlyMap<number, 'failed' | 'stale'> = new Map();

/** `failed`: the read failed (Retry). `stale`: the run changed since the outline was read (Reload). */
export type StepState = 'full' | 'loading' | 'failed' | 'stale';
/** The read of the whole run, for a download or an eval case. */
type WholeState = 'idle' | 'loading' | 'failed';

export interface StepFill {
  /** The model: the outline's, with every step read so far in full. */
  model: AtifModel;
  /** Reads what the steps need (a no-op on a whole document). */
  ensure: (stepIds: readonly number[]) => void;
  stateOf: (stepId: number) => StepState;
  /** Reads a failed step's block again. */
  retry: (stepId: number) => void;
  /** Reads the outline again (the run grew or changed while it was open); a no-op when the page gave no way. */
  reload: () => void;
  /** The document as route 8 gives it, for a download. Rejects when it can't be read: never the outline's rows. */
  document: () => Promise<unknown>;
  /** The whole run as a model, for what needs every step's content (an eval case). Rejects like `document`. */
  whole: () => Promise<AtifModel>;
  wholeState: WholeState;
}

const blockOf = (id: number): number => Math.floor((id - 1) / STEPS_PER_READ);

/**
 * What an answer for steps `first` to `last` says about the outline. A run that grew (more steps than the outline) is fine
 * while every asked-for id is there; fewer steps, or an id missing next to a different count, means the run changed: `stale`.
 * An id missing at the same count is a bad read: `failed`.
 */
function judge(doc: AtifDocument, answer: TraceStepsDoc, first: number, last: number): 'ok' | 'failed' | 'stale' {
  const rows = Array.isArray(doc.steps) ? doc.steps : [];
  const total = typeof answer.total_steps === 'number' ? answer.total_steps : rows.length;
  if (total < rows.length) return 'stale';
  const have = new Set(answer.steps.map((s) => (s && typeof s === 'object' ? (s as { step_id?: unknown }).step_id : undefined)));
  const missing = rows.some((s) => {
    const id = (s as { step_id?: number }).step_id;
    return typeof id === 'number' && id >= first && id <= last && !have.has(id);
  });
  return !missing ? 'ok' : total !== rows.length ? 'stale' : 'failed';
}

interface Held {
  base: AtifDocument | null;
  doc: AtifDocument | null;
  /** Blocks whose read did not give the outline's steps, and why. */
  failed: ReadonlyMap<number, 'failed' | 'stale'>;
}

export function useStepFill(initial: AtifModel, loader?: StepLoader, onReload?: () => void): StepFill;
/** A page that has no model yet (still loading) passes null and gets null back. */
export function useStepFill(initial: AtifModel | null, loader?: StepLoader, onReload?: () => void): Omit<StepFill, 'model'> & { model: AtifModel | null };
export function useStepFill(initial: AtifModel | null, loader?: StepLoader, onReload?: () => void): Omit<StepFill, 'model'> & { model: AtifModel | null } {
  const base: AtifDocument | null = initial?.partial?.doc ?? null;
  const [held, setHeld] = useState<Held>({ base, doc: base, failed: NONE });
  const cur: Held = held.base === base ? held : { base, doc: base, failed: NONE };
  const [wholeState, setWholeState] = useState<{ base: AtifDocument | null; state: WholeState }>({ base, state: 'idle' });
  const live = useRef({ base, loader, onReload });
  const requested = useRef(new Set<number>());
  const wholeRead = useRef<Promise<{ doc: AtifDocument; model: AtifModel }> | null>(null);
  const ctl = useRef<AbortController | null>(null);
  // A new document starts clean. Layout effects run before any child's effect, so a step opened on arrival reads into the new state.
  useLayoutEffect(() => {
    live.current = { base, loader, onReload };
  });
  useLayoutEffect(() => {
    requested.current = new Set();
    wholeRead.current = null;
    ctl.current = new AbortController();
    return () => ctl.current?.abort();
  }, [base]);
  useEffect(() => () => ctl.current?.abort(), []);

  const model = useMemo(() => {
    if (!base || !cur.doc || cur.doc === base) return initial;
    const next = analyze(cur.doc);
    return next.ok ? next.model : initial;
  }, [initial, base, cur.doc]);

  const total = initial?.steps.length ?? 0;
  const read = useCallback((block: number) => {
    const { base: at, loader: from } = live.current;
    if (!from || !at || requested.current.has(block)) return;
    requested.current.add(block);
    const first = block * STEPS_PER_READ + 1;
    const last = (block + 1) * STEPS_PER_READ;
    const signal = ctl.current?.signal;
    const mark = (why: 'failed' | 'stale' | null) =>
      setHeld((h) => {
        const mine: Held = h.base === at ? h : { base: at, doc: at, failed: NONE };
        const failed = new Map(mine.failed);
        if (why) failed.set(block, why);
        else failed.delete(block);
        return { ...mine, failed };
      });
    // A read in flight is loading, whatever failed before.
    mark(null);
    from
      .steps(first, last, signal)
      .then((answer) => {
        if (live.current.base !== at) return;
        const verdict = judge(at, answer, first, last);
        if (verdict === 'stale') return mark('stale');
        if (verdict === 'failed') throw new Error('The read does not match the outline');
        setHeld((h) => {
          const mine: Held = h.base === at ? h : { base: at, doc: at, failed: NONE };
          return { ...mine, doc: fillDocument(mine.doc ?? at, answer) };
        });
      })
      .catch(() => {
        if (live.current.base !== at || signal?.aborted) return;
        requested.current.delete(block);
        mark('failed');
      });
  }, []);

  const ensure = useCallback(
    (stepIds: readonly number[]) => {
      if (!live.current.base) return;
      const wanted = stepIds.flatMap((id) => [id, Math.max(1, id - NEIGHBOUR), Math.min(total, id + NEIGHBOUR)]);
      for (const [first] of blocksOf(wanted)) read(blockOf(first));
    },
    [read, total],
  );

  const stateOf = useCallback(
    (stepId: number): StepState => (!base || model?.partial?.loaded.has(stepId) ? 'full' : (cur.failed.get(blockOf(stepId)) ?? 'loading')),
    [base, model, cur.failed],
  );

  const retry = useCallback(
    (stepId: number) => {
      requested.current.delete(blockOf(stepId));
      read(blockOf(stepId));
    },
    [read],
  );
  const reload = useCallback(() => live.current.onReload?.(), []);

  // One read of route 8 per run, shared by a download and an eval case; a failure can be tried again.
  const readWhole = useCallback((): Promise<{ doc: AtifDocument; model: AtifModel }> => {
    const { base: at, loader: from } = live.current;
    if (wholeRead.current) return wholeRead.current;
    const p = (from ? from.whole() : Promise.resolve(null)).then((doc) => {
      const result = doc ? analyze(doc) : null;
      if (!doc || !result?.ok) throw new Error('The whole run could not be read');
      return { doc, model: result.model };
    });
    wholeRead.current = p;
    setWholeState({ base: at, state: 'loading' });
    p.then(
      () => setWholeState({ base: at, state: 'idle' }),
      () => {
        if (wholeRead.current === p) wholeRead.current = null;
        setWholeState({ base: at, state: 'failed' });
      },
    );
    return p;
  }, []);

  // A read that comes back after the run changed is dropped: it rejects, so nothing is handed over for the wrong run.
  const current = useCallback(async <T,>(value: Promise<T>): Promise<T> => {
    const at = live.current.base;
    const got = await value;
    if (live.current.base !== at) throw new Error('The run changed while it was read');
    return got;
  }, []);
  const document = useCallback(async (): Promise<unknown> => (base ? (await current(readWhole())).doc : initial ? (initial.native?.document ?? initial.raw) : null), [base, initial, readWhole, current]);
  const whole = useCallback(async (): Promise<AtifModel> => (base ? (await current(readWhole())).model : (initial as AtifModel)), [base, initial, readWhole, current]);

  return { model, ensure, stateOf, retry, reload, document, whole, wholeState: wholeState.base === base ? wholeState.state : 'idle' };
}
