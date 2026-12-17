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

import type { FleetMetricUnit, FleetMetricsRange, MetricBasis, MetricBasisKind, MetricCoverage } from '../../../hub/index.ts';
import { compactNumber } from '../../core/format.ts';
import {
  ACC_MR_BASIS_ESTIMATED,
  ACC_MR_BASIS_MEASURED,
  ACC_MR_BASIS_REPORTED,
  ACC_MR_BASIS_UNMEASURED,
  ACC_MR_NO_VALUE,
  ACC_MR_PRIOR_1D,
  ACC_MR_PRIOR_1H,
  ACC_MR_PRIOR_30D,
  ACC_MR_PRIOR_6H,
  ACC_MR_PRIOR_7D,
  ACC_MR_VS_PRIOR_1D,
  ACC_MR_VS_PRIOR_1H,
  ACC_MR_VS_PRIOR_30D,
  ACC_MR_VS_PRIOR_6H,
  ACC_MR_VS_PRIOR_7D,
  ACC_MR_WINDOW_1D,
  ACC_MR_WINDOW_1H,
  ACC_MR_WINDOW_30D,
  ACC_MR_WINDOW_6H,
  ACC_MR_WINDOW_7D,
  accMrBasisLine,
  accMrCoverage,
  accMrPriorFact,
  accMrSubPct,
} from '../../../copy/metricsReadout.ts';

const BASIS_KIND_LABELS: Readonly<Record<MetricBasisKind, string>> = {
  measured: ACC_MR_BASIS_MEASURED,
  estimated: ACC_MR_BASIS_ESTIMATED,
  reported: ACC_MR_BASIS_REPORTED,
  unmeasured: ACC_MR_BASIS_UNMEASURED,
};

const WINDOW_LABELS: Readonly<Record<FleetMetricsRange, string>> = {
  '1h': ACC_MR_WINDOW_1H,
  '6h': ACC_MR_WINDOW_6H,
  '1d': ACC_MR_WINDOW_1D,
  '7d': ACC_MR_WINDOW_7D,
  '30d': ACC_MR_WINDOW_30D,
};

const VS_PRIOR_LABELS: Readonly<Record<FleetMetricsRange, string>> = {
  '1h': ACC_MR_VS_PRIOR_1H,
  '6h': ACC_MR_VS_PRIOR_6H,
  '1d': ACC_MR_VS_PRIOR_1D,
  '7d': ACC_MR_VS_PRIOR_7D,
  '30d': ACC_MR_VS_PRIOR_30D,
};

const PRIOR_LABELS: Readonly<Record<FleetMetricsRange, string>> = {
  '1h': ACC_MR_PRIOR_1H,
  '6h': ACC_MR_PRIOR_6H,
  '1d': ACC_MR_PRIOR_1D,
  '7d': ACC_MR_PRIOR_7D,
  '30d': ACC_MR_PRIOR_30D,
};

/** The prior window's figure as a fact in the hover card's bullets ("0.5% in the prior 7 days"). */
export function formatReadoutPrior(value: number, unit: FleetMetricUnit, range: FleetMetricsRange): string {
  return accMrPriorFact(formatReadoutValue(value, unit), PRIOR_LABELS[range]);
}

/** Formats a `fleet-metrics/v1` scalar according to its unit; returns an en-dash when unmeasured. */
export function formatReadoutValue(value: number | null | undefined, unit: FleetMetricUnit): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return ACC_MR_NO_VALUE;
  switch (unit) {
    case 'ratio': {
      if (value > 0 && value < 0.0005) return accMrSubPct;
      return `${(value * 100).toFixed(value > 0 && value < 0.1 ? 1 : 0)}%`;
    }
    case 'ms':
      return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`;
    case 'usd': {
      const abs = Math.abs(value);
      if (abs === 0) return '$0.00';
      const sign = value < 0 ? '-' : '';
      if (abs >= 10_000) return `${sign}$${compactNumber(abs)}`;
      if (abs >= 100) return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
      if (abs < 0.01) return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;
      if (abs < 0.1) return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;
      return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    case 'count':
    case 'tokens':
    case 'agents':
      return compactNumber(Math.round(value));
  }
}

/** True when `basis` carries both a known epistemic kind and a non-empty source identifier. */
export function hasExplicitBasis(basis: MetricBasis | null | undefined): basis is MetricBasis {
  return Boolean(basis && basis.kind in BASIS_KIND_LABELS && typeof basis.source === 'string' && basis.source.trim().length > 0);
}

/** Formats an explicit basis line (for example "Measured · Cloud Monitoring" or "Estimated · list price"). */
export function formatReadoutBasis(basis: MetricBasis): { kindLabel: string; sourceLabel: string; text: string } {
  const kindLabel = BASIS_KIND_LABELS[basis.kind];
  const label = basis.label?.trim();
  const sourceLabel = label || basis.source.trim();
  const alreadyPrefixed = label ? label.toLowerCase().startsWith(kindLabel.toLowerCase()) : false;
  const text = alreadyPrefixed ? label! : accMrBasisLine(kindLabel, sourceLabel);
  return { kindLabel, sourceLabel, text };
}

/** Formats fleet coverage ("31 of 40 agents measured"). */
export function formatReadoutCoverage(coverage: MetricCoverage): string {
  return accMrCoverage(coverage.measured, coverage.in_scope);
}

/** Formats the metric window label ("Last 7 days"). */
export function formatReadoutWindow(range: FleetMetricsRange): string {
  return WINDOW_LABELS[range];
}

/** Formats the comparison period label ("vs prior 7 days"). */
export function formatReadoutVsPrior(range: FleetMetricsRange): string {
  return VS_PRIOR_LABELS[range];
}
