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

// Guards the agent readings: an agent's per-agent figures come from the hub's one fleet read (`agentReadingsOf` over
// `fleet-metrics/v1`), not from a trace-series read per agent that a surface rolls up in the browser. A trace-series
// read stays where a surface needs the series itself: an agent's own Monitoring charts.
// The list below may only shrink: the trace-series Key metrics catalog (`fleetKpis.ts` `useKpiSeries`, behind Manager
// Home's cards, the navigation picks and the agent Overview) is the last surface to move onto the readings.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, sourceFiles } from '../../../../test/sourceIndex.ts';

const READS_TRACE_SERIES = /\.getTraceSeries\s*\(/;

const ALLOWED_READERS = [
  // An agent's own Monitoring turn charts draw the series.
  'features/monitoring/turns/turnSeries.ts',
  // Ratchet: the trace-series Key metrics catalog, to move onto the readings.
  'platform/metrics/fleetKpis.ts',
];

describe('per-agent readings own per-agent figures (`[agent readings]`)', () => {
  it('reads trace series only where a surface draws the series itself', () => {
    const readers = sourceFiles(SRC)
      .map((f) => ({ file: path.relative(SRC, f.abs).split(path.sep).join('/'), text: f.text }))
      .filter((f) => !f.file.startsWith('hub/') && !f.file.startsWith('_internal/scenario/') && READS_TRACE_SERIES.test(f.text))
      .map((f) => f.file)
      .sort();

    expect(readers.length).toBeGreaterThan(0);
    expect(readers).toEqual([...ALLOWED_READERS].sort());
  });
});
