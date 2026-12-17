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

import React from 'react';
import type { FleetMetric, FleetMetricsRange, SourceStatusEntry } from '../../../hub/index.ts';
import { ACC_SOURCES_NOT_SET_UP, ACC_SOURCES_SET_UP, accSourcesSetupActionAria } from '../../../copy/sources.ts';
import { StatusCard, type Status, type StatusHover } from '../../shared/calm/StatusCard.tsx';
import { formatReadoutBasis, formatReadoutCoverage, formatReadoutPrior, formatReadoutValue, formatReadoutWindow } from './formatReadout.ts';
import { provenanceHoverOf } from './provenanceHover.ts';

export interface MetricReadoutSourceSetup {
  entry: SourceStatusEntry;
  actionLabel?: string;
  onOpen: () => void;
}

export interface MetricReadoutProps {
  metric: FleetMetric;
  range: FleetMetricsRange;
  sourceSetup?: MetricReadoutSourceSetup;
  className?: string;
}

/**
 * Builds the hover provenance card spec for a `fleet-metrics/v1` metric: the metric's label, the window as its subtitle,
 * then its facts as bullets: the basis ("Measured · 5xx / requests ·
 * Cloud Monitoring"), the coverage ("343 of 354 agents measured") and the prior window's figure ("0.5% in the prior 7
 * days"). The basis's caveats (such as Error rate's "Streaming requests report status on stream open.") stay off the
 * card. One builder draws the anatomy: `provenanceHoverOf`, here with the basis always stated, as the hub names one for every fleet metric.
 */
export function fleetMetricHoverOf(
  metric: FleetMetric,
  range: FleetMetricsRange,
  marker: `data-${string}` = 'data-acc-status-hovercard',
): StatusHover {
  const prior = metric.previous_value;
  const hover = provenanceHoverOf(
    {
      title: metric.label,
      window: formatReadoutWindow(range),
      basis: formatReadoutBasis(metric.basis).text,
      coverage: formatReadoutCoverage(metric.coverage),
      ...(prior !== null && prior !== undefined && Number.isFinite(prior) ? { prior: formatReadoutPrior(prior, metric.unit, range) } : {}),
    },
    marker,
  );
  // The basis and the coverage always state something, so the builder always returns a card.
  return hover ?? { title: metric.label, marker };
}

/** The status card's DOM id for a metric readout. */
export const metricReadoutId = (metric: Pick<FleetMetric, 'id'>): string => `acc-metric-readout-${metric.id.replace(/[^A-Za-z0-9_-]+/g, '-')}`;

/**
 * A `fleet-metrics/v1` metric as a `Status` for the one status card owner (`StatusCard`): its label and
 * value on the face, the window, basis, coverage and prior figure in the status card's hover card (marker
 * `data-acc-readout-hovercard`), and a source that is not set up as the detail with its setup action.
 */
export function metricReadoutStatusOf(metric: FleetMetric, range: FleetMetricsRange, sourceSetup?: MetricReadoutSourceSetup): Status {
  return {
    id: metricReadoutId(metric),
    title: metric.label,
    value: formatReadoutValue(metric.value, metric.unit),
    hover: fleetMetricHoverOf(metric, range, 'data-acc-readout-hovercard'),
    ...(sourceSetup
      ? {
          detail: ACC_SOURCES_NOT_SET_UP,
          detailAction: {
            id: `${metricReadoutId(metric)}-setup`,
            label: sourceSetup.actionLabel ?? ACC_SOURCES_SET_UP,
            ariaLabel: accSourcesSetupActionAria(sourceSetup.entry.label),
            onClick: sourceSetup.onOpen,
          },
        }
      : {}),
  };
}

/**
 * Renders a `fleet-metrics/v1` metric through the one status card (`StatusCard`): an adapter with its old props, so a
 * metric never gets a second card anatomy or hover card of its own.
 */
export const MetricReadout: React.FC<MetricReadoutProps> = ({ metric, range, sourceSetup, className }) => (
  // The wrapper draws nothing (`display: contents`): it keeps the readout's census attributes on the page.
  <div className="contents" data-acc-metric-readout={metric.id} data-basis-kind={metric.basis.kind} data-basis-source={metric.basis.source}>
    <StatusCard status={metricReadoutStatusOf(metric, range, sourceSetup)} layout={sourceSetup ? 'inline' : undefined} className={className} />
  </div>
);
