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
 * A status card's provenance, for its hover card only, never as subtext under the figure. The window is the hover card's subtitle; the facts are its bullets, in one order: the counts a
 * ratio stands for ("277 of 354 agents covered"), the basis ("Estimated · list price"), the coverage ("343 of 354 agents
 * measured"), the prior window's figure ("0.5% in the prior 7 days"), then an optional signal reason (`reason`,
 * `data-acc-readout-reason`). The card's figure line prints none of them:
 * it keeps the figure, its change, or one line of context ("of 358 agents"). `fleetMetricHoverOf` draws the same anatomy
 * for a `fleet-metrics/v1` metric on Builder Home.
 */
import type { FleetMetric, FleetMetricsRange } from '../../../hub/index.ts';
import type { HoverBullet } from '../../../ui/shared/calm/hoverCard.tsx';
import type { StatusHover } from '../../shared/calm/StatusCard.tsx';
import { formatReadoutBasis, formatReadoutCoverage, formatReadoutPrior, hasExplicitBasis } from './formatReadout.ts';
import { ADK_METRICS_SAMPLE_DATA } from '../../../copy.ts';

export interface Provenance {
  /** The hover card's title when it is not the card's own. */
  title?: string;
  /** The window the figure covers ("Last 7 days"): the hover card's subtitle. */
  window?: string;
  /** The counts a ratio figure stands for ("277 of 354 agents covered"). */
  counts?: string;
  /** How the figure was measured ("Measured · 5xx / requests · Cloud Monitoring"). */
  basis?: string;
  /** How many agents the figure covers ("343 of 354 agents measured"). */
  coverage?: string;
  /** The prior window's figure ("0.5% in the prior 7 days"). */
  prior?: string;
  /** Why a signal or finding fired (distinct from agent coverage). */
  reason?: string;
  /** Optional `basis.caveats` (for example unpriced model names or catalog snapshot fallback). */
  caveats?: readonly string[];
}

/** The hover card that states a status's provenance, or nothing when it has no fact to state. */
export function provenanceHoverOf(p: Provenance, marker: `data-${string}` = 'data-acc-status-hovercard'): StatusHover | undefined {
  const bullets: HoverBullet[] = [];
  if (p.counts) bullets.push({ text: p.counts, attr: 'data-acc-readout-counts' });
  if (p.basis) bullets.push({ text: p.basis, attr: 'data-acc-readout-basis' });
  if (p.coverage) bullets.push({ text: p.coverage, attr: 'data-acc-readout-coverage' });
  if (p.prior) bullets.push({ text: p.prior, attr: 'data-acc-readout-prior' });
  if (p.reason) bullets.push({ text: p.reason, attr: 'data-acc-readout-reason' });
  if (p.caveats?.length) {
    const seen = new Set<string>(p.reason ? [p.reason.trim()] : []);
    for (const raw of p.caveats) {
      const text = raw.trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      bullets.push({ text, attr: 'data-acc-readout-caveat' });
    }
  }
  if (bullets.length === 0) return undefined;
  return {
    ...(p.title ? { title: p.title } : {}),
    ...(p.window ? { meta: p.window, metaAttr: 'data-acc-readout-window' as const } : {}),
    bullets,
    marker,
  };
}

/** A `fleet-metrics/v1` metric's basis (when the hub names one), coverage, prior figure, and caveats as provenance lines. */
export function metricProvenanceOf(
  metric: FleetMetric,
  range: FleetMetricsRange,
): Pick<Provenance, 'basis' | 'coverage' | 'prior' | 'caveats'> {
  const prior = metric.previous_value;
  const caveats = metric.basis.caveats?.map((c) => c.trim()).filter(Boolean);
  return {
    ...(hasExplicitBasis(metric.basis) ? { basis: formatReadoutBasis(metric.basis).text } : {}),
    coverage: formatReadoutCoverage(metric.coverage),
    ...(prior !== null && prior !== undefined && Number.isFinite(prior) ? { prior: formatReadoutPrior(prior, metric.unit, range) } : {}),
    ...(caveats && caveats.length > 0 ? { caveats } : {}),
  };
}

/**
 * The hover card of a demo figure whose rest line keeps only its count (Monitoring's Token volume caption, "37.1M tokens
 * over range"; the fleet group page's Spend tile, "628M tokens"): "Sample data" as its one bullet. The one reader of `ADK_METRICS_SAMPLE_DATA`; nothing outside the demo build.
 */
export function sampleDataHoverOf(marker: `data-${string}`): StatusHover | undefined {
  if (!__ACC_DEMO__) return undefined;
  return provenanceHoverOf({ basis: ADK_METRICS_SAMPLE_DATA }, marker);
}
