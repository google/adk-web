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

// [metricsReadout] Copy for `platform/metrics/readout/`.
// Kept separate from `copy.ts`.

export const ACC_MR_NO_VALUE = '\u2013';

export const ACC_MR_BASIS_MEASURED = 'Measured';
export const ACC_MR_BASIS_ESTIMATED = 'Estimated';
export const ACC_MR_BASIS_REPORTED = 'Reported';
export const ACC_MR_BASIS_UNMEASURED = 'Unmeasured';

export const ACC_MR_WINDOW_1H = 'Last 1 hour';
export const ACC_MR_WINDOW_6H = 'Last 6 hours';
export const ACC_MR_WINDOW_1D = 'Last 24 hours';
export const ACC_MR_WINDOW_7D = 'Last 7 days';
export const ACC_MR_WINDOW_30D = 'Last 30 days';

// The hover card states its facts as bullets, with no label column: the prior window's figure
// names its window in its own words ("0.5% in the prior 7 days").
export const ACC_MR_PRIOR_1H = 'the prior hour';
export const ACC_MR_PRIOR_6H = 'the prior 6 hours';
export const ACC_MR_PRIOR_1D = 'the prior 24 hours';
export const ACC_MR_PRIOR_7D = 'the prior 7 days';
export const ACC_MR_PRIOR_30D = 'the prior 30 days';
export const accMrPriorFact = (value: string, period: string) => `${value} in ${period}`;
export const ACC_MR_VS_PRIOR_1H = 'vs prior 1 hour';
export const ACC_MR_VS_PRIOR_6H = 'vs prior 6 hours';
export const ACC_MR_VS_PRIOR_1D = 'vs prior 24 hours';
export const ACC_MR_VS_PRIOR_7D = 'vs prior 7 days';
export const ACC_MR_VS_PRIOR_30D = 'vs prior 30 days';
export const accMrBasisLine = (kindLabel: string, sourceLabel: string) => `${kindLabel}: ${sourceLabel}`;
export const accMrCoverage = (measured: number, inScope: number) =>
  `${measured} of ${inScope} ${inScope === 1 ? 'agent' : 'agents'} measured`;
export const accMrSubPct = '<0.1%';
