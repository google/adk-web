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

/** What the trajectory view derives for one run besides ATIF: the gated lens slots and the platforms' data. */
import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useExtensions } from '../../../platform/extensions/index.ts';
import type { ExtensionSpec } from '../../../platform/extensions/spec.ts';
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import type { Badge, RunRef, TimelineMark } from '../../../platform/traces/contract.ts';
import { lensScopes, resolveTraceContributions, rootKind as rootKindOf, type ResolvedTracePlatform, type TraceContributions } from '../registry.ts';
import { factSection, traceSlots, type RailSectionView, type TraceSlots } from '../run/traceRunModel.ts';

/** What the platform contributions return for one run (async: they may fetch). */
interface TracePlatformData {
  marks: TimelineMark[];
  facts: RailSectionView[];
  badges: Record<number, Badge[]>;
}

const NO_PLATFORM_DATA: TracePlatformData = { marks: [], facts: [], badges: {} };

const extensionTitle = (id: string, specs: readonly ExtensionSpec[]) =>
  specs.find((e) => e.id === id)?.displayName ?? id;

/** Calls the declared platform slots for `run`; a failing contributor contributes nothing. */
export function useTracePlatformData(run: RunRef, platform: readonly ResolvedTracePlatform[]): TracePlatformData {
  const extensions = useExtensions();
  const [data, setData] = useState<{ key: string; value: TracePlatformData } | null>(null);
  const key = `${run.app}|${run.runId}|${platform.map((p) => p.extensionId).join(',')}`;
  const getInputs = useEffectEvent(() => ({ run, platform, extensions }));
  useEffect(() => {
    const { run: currentRun, platform: currentPlatform, extensions: currentExtensions } = getInputs();
    if (!currentPlatform.length) return;
    let alive = true;
    const settle = <T,>(p: Promise<T> | undefined, fallback: T) => (p ? p.catch(() => fallback) : Promise.resolve(fallback));
    void Promise.all(
      currentPlatform.map(async (c) => {
        const [marks, facts, badges] = await Promise.all([
          settle(c.timelineMarks?.(currentRun), [] as TimelineMark[]),
          settle(c.runFacts?.(currentRun), []),
          settle(c.stepBadges?.(currentRun), {} as Record<number, Badge>),
        ]);
        return { c, marks, facts, badges };
      }),
    ).then((all) => {
      if (!alive) return;
      const value: TracePlatformData = { marks: [], facts: [], badges: {} };
      for (const { c, marks, facts, badges } of all) {
        const title = extensionTitle(c.extensionId, currentExtensions);
        value.marks.push(...marks.map((m) => ({ ...m, source: title })));
        const sec = factSection(c.extensionId, title, facts);
        if (sec) value.facts.push(sec);
        for (const [i, b] of Object.entries(badges)) (value.badges[Number(i)] ??= []).push(b);
      }
      setData({ key, value });
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return platform.length && data?.key === key ? data.value : NO_PLATFORM_DATA;
}

/** Everything the trajectory view derives for one run: the gated slots and the platforms' data. */
export interface TraceViewData {
  slots: TraceSlots;
  platform: TracePlatformData;
  contributions: TraceContributions;
  /** Core's and the platforms' run sections for the panel's overview. */
  rail: RailSectionView[];
  /** The agent's root node kind, what a span without its own falls back to (`rootKind`). */
  rootKind: string | undefined;
}

export function useTraceViewData(app: string, run: RunRef, model: AtifModel, contributions?: TraceContributions): TraceViewData {
  const extensions = useExtensions();
  const resolved = useMemo(
    () => contributions ?? resolveTraceContributions(app, extensions),
    [app, contributions, extensions],
  );
  const rootKind = rootKindOf(app);
  const slots = useMemo(() => {
    const scopes = lensScopes(model, resolved.lenses, app);
    return traceSlots(model, resolved, scopes, rootKind);
  }, [model, resolved, app, rootKind]);
  const platform = useTracePlatformData(run, resolved.platform);
  const rail = useMemo(() => [...slots.rail, ...platform.facts], [slots.rail, platform.facts]);
  return { slots, platform, contributions: resolved, rail, rootKind };
}

/** In-app routes (`/ext/…`) navigate in the app; anything else opens in a new tab. */
export function useOpenLink() {
  const navigate = useNavigate();
  return (href: string) => (href.startsWith('/') ? navigate(href) : window.open(href, '_blank', 'noopener,noreferrer'));
}
