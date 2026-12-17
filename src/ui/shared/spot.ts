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
 * Action spots: a page you land on to act says "this is what happened and
 * here's what you should do". A link that sends someone somewhere to act carries `spot=<id>`; the page reads it once,
 * the key leaves the URL, and the `AccSpot` that owns the id lands (`AccSpot.tsx`).
 *
 * Adapted: keeps ACC's route vocabulary while dropping unused standing-strip assumptions.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

/** The query key a sending link uses. */
export const ACC_SPOT_PARAM = 'spot';

/** Every spot, `<page>:<thing>`. A receiver with no matching element ignores the key. */
const ACC_SPOTS = [
  'eval-runs:run',
  'eval-runs:compare',
  'eval-runs:gap',
  'datasets:new',
  'deployments:prod',
  'deployments:failed',
  'deployments:promote',
  'monitoring:error-rate',
  'monitoring:latency',
  'monitoring:incidents',
  'logs:alerts',
  'issues:open',
  'sessions:failed',
  'contract:write',
  'contract:gap',
  'overview:attention',
  'overview:identity',
  'overview:registry',
  'overview:gateway',
  'overview:channels',
  // An extension's details page: its agents that need the person.
  'extension:attention',
] as const;
export type SpotId = (typeof ACC_SPOTS)[number];

export const isAccSpot = (v: string | null | undefined): v is SpotId => !!v && (ACC_SPOTS as readonly string[]).includes(v);

/** Adds the spot to a link's query (`navigate(route, accSpotQuery(spot, { app }))`). */
export const spotQuery = (spot: SpotId | undefined, query: Record<string, string> = {}): Record<string, string> =>
  spot ? { ...query, [ACC_SPOT_PARAM]: spot } : query;

/**
 * The page's half: the spot a link asked for, read once on mount, then dropped from the URL (`replace`).
 */
export function useSpot(): { spot: SpotId | null; clear: () => void } {
  const [params, setParams] = useSearchParams();
  const [spot, setSpot] = useState<SpotId | null>(() => {
    const v = params.get(ACC_SPOT_PARAM);
    return isAccSpot(v) ? v : null;
  });
  const inUrl = params.has(ACC_SPOT_PARAM);
  useEffect(() => {
    if (!inUrl) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete(ACC_SPOT_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [inUrl, setParams]);
  return { spot, clear: () => setSpot(null) };
}
