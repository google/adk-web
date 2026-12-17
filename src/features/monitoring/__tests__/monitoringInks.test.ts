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

// Monitoring charts paint amounts in the accent family; ink stays for the 2xx volume under
// the status codes and for the frame. These pin the canvas probes, the turn chart inks and the series mapping.
import { describe, expect, it } from 'vitest';
import { VIZ_INK, VIZ_SERIES } from '../../../ui/shared/dataviz/viz.ts';
import { CHART_INKS } from '../live/chartCanvas.ts';
import { metricSeriesInks } from '../MetricChartCard.tsx';
import { turnCharts } from '../turns/turnSeries.ts';
import type { TraceSeriesDoc } from '../../../hub/index.ts';
import {
  ADK_TURNS_SERIES_ERRORS,
  ADK_TURNS_SERIES_INPUT,
  ADK_TURNS_SERIES_OUTPUT,
  ADK_TURNS_SERIES_TURNS,
} from '../../../copy.ts';

const doc: TraceSeriesDoc = {
  schema: 'trace-series/v1',
  agent: 'gear_advisor',
  env: 'run',
  source: 'cloud_trace',
  since: '2026-11-03T00:00:00Z',
  until: '2026-11-03T02:00:00Z',
  bucket_seconds: 3600,
  tokens: true,
  complete: true,
  buckets: [
    { start: '2026-11-03T00:00:00Z', turns: 4, errors: 1, p50_ms: 800, p95_ms: 2400, input_tokens: 1200, output_tokens: 300 },
    { start: '2026-11-03T01:00:00Z', turns: 2, errors: 0, p50_ms: 700, p95_ms: 1900, input_tokens: 600, output_tokens: 150 },
  ],
} as TraceSeriesDoc;

describe('Monitoring chart inks', () => {
  it('lets the canvas probes resolve the four accent inks', () => {
    expect(CHART_INKS.accent).toBe(VIZ_INK.accent);
    expect(CHART_INKS.accentStep).toBe(VIZ_INK.accentStep);
    expect(CHART_INKS.accentSoft).toBe(VIZ_INK.accentSoft);
    expect(CHART_INKS.accentWash).toBe(VIZ_INK.accentWash);
  });

  it('paints turns and tokens in the blue steps and keeps errors in bad ink', () => {
    const charts = turnCharts(doc, '1d');
    const inksOf = (id: string) => charts.find((c) => c.chart.id === id)!.inks;
    expect(inksOf('turns')).toEqual({ [ADK_TURNS_SERIES_TURNS]: VIZ_SERIES[1] });
    expect(inksOf('errors')).toEqual({ [ADK_TURNS_SERIES_ERRORS]: VIZ_INK.bad });
    expect(inksOf('tokens')).toEqual({ [ADK_TURNS_SERIES_INPUT]: VIZ_SERIES[0], [ADK_TURNS_SERIES_OUTPUT]: VIZ_SERIES[1] });
  });

  it('keeps the status codes in their inks over the volume', () => {
    expect(metricSeriesInks(['2xx', '4xx', '5xx'], true, null)).toEqual(['context', 'warning', 'bad']);
  });

  it('steps non-status stacks through the accent family, a lone series in accentStep', () => {
    expect(metricSeriesInks(['Prompt', 'Output'], true, null)).toEqual(['accent', 'accentStep']);
    expect(metricSeriesInks(['a', 'b', 'c', 'd'], true, null)).toEqual(['accent', 'accentStep', 'accentSoft', 'accentSoft']);
    expect(metricSeriesInks(['Solo'], true, null)).toEqual(['accentStep']);
    // A custom ink paints over its slot and does not take a step.
    expect(metricSeriesInks(['Custom', 'Prompt', 'Output'], true, null, { Custom: 'red' })).toEqual(['context', 'accent', 'accentStep']);
  });

  it('keeps no dead ink: every probe is a series ink or a frame ink the canvas reads', () => {
    // Frame inks that AdkMetricChart reads by name from the resolved probes (grid lines, baselines, the over-target
    // stroke, the latest point, the line wash and the hover dots' ring).
    const FRAME_INKS = ['grid', 'baseline', 'bad', 'accent', 'accentWash', 'surface'];
    const seriesInks = new Set([
      ...metricSeriesInks(['2xx', '4xx', '5xx'], true, null),
      ...metricSeriesInks(['a', 'b', 'c'], true, null),
      ...metricSeriesInks(['Custom'], true, null, { Custom: 'red' }),
      ...metricSeriesInks(['p50', 'p95'], false, 'p95'),
    ]);
    for (const key of Object.keys(CHART_INKS)) {
      expect(seriesInks.has(key as never) || FRAME_INKS.includes(key), key).toBe(true);
    }
  });

  it('draws the tracked line in accent and every other line in accentStep', () => {
    expect(metricSeriesInks(['p50', 'p95'], false, 'p95')).toEqual(['accentStep', 'accent']);
    expect(metricSeriesInks(['Error rate'], false, 'Error rate')).toEqual(['accent']);
  });
});
