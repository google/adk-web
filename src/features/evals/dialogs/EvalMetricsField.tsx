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

// The metrics a new eval run scores (ported from the design prototype's `HubEvalMetricsField`):
// one 32px line per metric the hub lists (`GET /eval/metrics`), its name in code type as `agents-cli eval run
// --metrics` takes it, and at the line's end the bar it passes at in a box that says itself ("≥ 0.8"). The command takes
// names only (thresholds live in the repo's eval config), so the box is read-only and shows only the bar the metric's
// last run on the dataset held; a metric that never ran there shows none.
import React from 'react';
import { FieldHelp, FieldRow, scrollEdgeMask, useScrollEdges } from '../../../platform/shared/fields.tsx';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { isCustomMetric } from '../../../platform/evals/experimentStats.ts';
import type { EvalMetricDirection, EvalMetricExecution, EvalMetricKind } from '../../../hub/index.ts';
import { HelpTip, MetricLine, SrOnly } from './evalDialogParts.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { CODE_FONT_FAMILY } from '../../../ui/code/codeFont.ts';
import {
  ACC_EVAL_RUN_AT_LEAST,
  ACC_EVAL_RUN_EXEC_CUSTOM,
  ACC_EVAL_RUN_EXEC_LOCAL,
  ACC_EVAL_RUN_EXEC_VERTEX,
  ACC_EVAL_RUN_GROUP_CONFIG,
  ACC_EVAL_RUN_GROUP_LOCAL,
  ACC_EVAL_RUN_GROUP_VERTEX,
  ACC_EVAL_RUN_METRIC_CONFIG_BAR,
  ACC_EVAL_RUN_METRIC_CONFIG_BAR_LOWER,
  ACC_EVAL_RUN_METRIC_HELP,
  ACC_EVAL_RUN_METRIC_LAST_BAR,
  ACC_EVAL_RUN_METRIC_LAST_BAR_LOWER,
  ACC_EVAL_RUN_METRIC_NO_BAR,
  ACC_EVAL_RUN_SCALE_TIP,
  ACC_EVAL_RUN_THRESHOLD_HELP,
  accEvalRunMetricsSelected,
} from '../../../copy.ts';

/** The threshold's box: the dialog fields' fill and 8px corner at a line's 32px, compact so long metric names fit. */
const THRESHOLD_BOX =
  'flex h-8 min-w-[64px] shrink-0 items-center justify-center gap-1 rounded-small px-2.5 ' +
  'bg-[color-mix(in_srgb,var(--sys-color-surface-dim),var(--sys-color-surface-bright))]';

const EXECUTION_BADGE =
  'inline-flex shrink-0 items-center rounded-small px-1.5 py-0.5 label-small text-ui-on-surface-variant ' +
  'bg-[color-mix(in_srgb,var(--sys-color-surface-dim),var(--sys-color-surface-bright))]';

/** What the box shows: "0.8", "0.85", "1", or unbounded counts/durations like "500". */
const formatThreshold = (value: number) => String(Number(Math.max(0, value).toFixed(2)));

type EvalThresholdSource = 'last-run' | 'config';
export type EvalMetricGroup = 'config' | 'local' | 'vertex';

export interface EvalMetricOption {
  name: string;
  kind?: EvalMetricKind;
  custom?: boolean;
  /** The bar the metric's last run on the chosen dataset held, or the metric's config threshold. */
  threshold?: number | null;
  /** Where `threshold` came from, so the help text never claims a past run that did not happen. */
  thresholdSource?: EvalThresholdSource;
  execution?: EvalMetricExecution;
  direction?: EvalMetricDirection;
  scale?: readonly number[] | null;
  description?: string;
  group?: EvalMetricGroup;
}

const GROUP_ORDER: readonly EvalMetricGroup[] = ['config', 'local', 'vertex'];
const GROUP_LABEL: Record<EvalMetricGroup, string> = {
  config: ACC_EVAL_RUN_GROUP_CONFIG,
  local: ACC_EVAL_RUN_GROUP_LOCAL,
  vertex: ACC_EVAL_RUN_GROUP_VERTEX,
};

function groupOfMetric(m: EvalMetricOption): EvalMetricGroup {
  if (m.group) return m.group;
  if (isCustomMetric(m)) return 'config';
  return m.execution === 'vertex' ? 'vertex' : 'local';
}

function thresholdHelpText(bar: string | null, direction: EvalMetricDirection | undefined, source: EvalThresholdSource | undefined): string {
  if (!bar) return ACC_EVAL_RUN_METRIC_NO_BAR;
  const lower = direction === 'lower';
  if (source === 'last-run') return fill(lower ? ACC_EVAL_RUN_METRIC_LAST_BAR_LOWER : ACC_EVAL_RUN_METRIC_LAST_BAR, { value: bar });
  return fill(lower ? ACC_EVAL_RUN_METRIC_CONFIG_BAR_LOWER : ACC_EVAL_RUN_METRIC_CONFIG_BAR, { value: bar });
}

/**
 * The Metrics row of the New eval run dialog: a row of text on the dialog's two columns (`AdkRow`), its label centred
 * on the first metric's line, then one line per metric (`MetricLine`). Ids: the row `<baseId>-metrics`, a check
 * `<baseId>-metric-<name>`, a bar `<baseId>-threshold-<name>`. The "pick at least one" rule shows only when broken.
 */
export const EvalMetricsField: React.FC<{
  baseId: string;
  label: string;
  metrics: readonly EvalMetricOption[];
  picked: ReadonlySet<string>;
  onChange: (name: string, on: boolean) => void;
  error?: string;
}> = ({ baseId, label, metrics, picked, onChange, error }) => {
  const id = `${baseId}-metrics`;
  const thresholdHelp = `${id}-threshold-help`;
  const { ref, onScroll, edges } = useScrollEdges<HTMLDivElement>();
  return (
    <FieldRow
      label={
        <span className="flex flex-col">
          <span id={`${id}-label`} className="flex min-h-8 items-center">
            {label}
          </span>
          {metrics.length > 0 && (
            <span id={`${id}-count`} className="body-small tabular-nums text-ui-on-surface-variant">
              {accEvalRunMetricsSelected(picked.size)}
            </span>
          )}
        </span>
      }
    >
      <div className="relative flex min-w-0 flex-col">
        <div
          ref={ref}
          onScroll={onScroll}
          id={id}
          data-eval-metrics=""
          data-scroll-edges={[edges.top && 'top', edges.bottom && 'bottom'].filter(Boolean).join(' ') || undefined}
          style={scrollEdgeMask(edges)}
          role="group"
          aria-labelledby={`${id}-label`}
          className="scroll-thin relative -ms-2 flex max-h-[min(280px,32vh)] min-w-0 flex-col gap-2 overflow-y-auto py-0.5 pl-2 pr-1"
        >
          {(() => {
            const renderMetric = (m: EvalMetricOption) => {
              const bar = typeof m.threshold === 'number' ? formatThreshold(m.threshold) : null;
              const baseHelp = m.description || fill(ACC_EVAL_RUN_METRIC_HELP, { name: m.name });
              const scaleSentence =
                m.scale && (m.scale[0] !== 0 || m.scale[1] !== 1)
                  ? fill(ACC_EVAL_RUN_SCALE_TIP, { min: m.scale[0], max: m.scale[1] })
                  : null;
              const barSentence = thresholdHelpText(bar, m.direction, m.thresholdSource);
              const help = [baseHelp, scaleSentence, barSentence].filter(Boolean).join(' ');
              const execLabel = isCustomMetric(m)
                ? ACC_EVAL_RUN_EXEC_CUSTOM
                : m.execution === 'local'
                  ? ACC_EVAL_RUN_EXEC_LOCAL
                  : m.execution === 'vertex'
                    ? ACC_EVAL_RUN_EXEC_VERTEX
                    : null;
              return (
                <MetricLine
                  key={m.name}
                  id={`${baseId}-metric-${m.name}`}
                  checked={picked.has(m.name)}
                  onChange={(on) => onChange(m.name, on)}
                  label={
                    <span className="flex min-w-0 flex-1 items-center gap-1.5">
                      <code className="min-w-0 flex-1 body-small" style={{ fontFamily: CODE_FONT_FAMILY }}>
                        <TruncatedText text={m.name} tip={`${m.name}: ${help}`} focusable={false} />
                      </code>
                      {execLabel && (
                        <span data-metric-execution={m.execution} className={EXECUTION_BADGE}>
                          {execLabel}
                        </span>
                      )}
                    </span>
                  }
                  help={help}
                  trailing={
                    bar && picked.has(m.name) ? (
                      <HelpTip tip={barSentence ? `${barSentence} ${ACC_EVAL_RUN_THRESHOLD_HELP}` : ACC_EVAL_RUN_THRESHOLD_HELP}>
                        <span id={`${baseId}-threshold-${m.name}`} aria-describedby={thresholdHelp} className={THRESHOLD_BOX}>
                          {m.direction !== 'lower' && (
                            <span aria-hidden className="body-medium text-ui-on-surface-variant">
                              {ACC_EVAL_RUN_AT_LEAST}
                            </span>
                          )}
                          <span className="body-medium tabular-nums text-ui-on-surface">{bar}</span>
                        </span>
                      </HelpTip>
                    ) : undefined
                  }
                />
              );
            };
            const buckets = GROUP_ORDER.map((group) => ({
              group,
              items: metrics.filter((m) => groupOfMetric(m) === group),
            })).filter((b) => b.items.length > 0);
            if (buckets.length <= 1) return metrics.map(renderMetric);
            return buckets.map(({ group, items: groupItems }, idx) => (
              <div
                key={group}
                role="group"
                aria-labelledby={`${id}-group-${group}`}
                className={idx > 0 ? 'flex flex-col gap-2 pt-1.5' : 'flex flex-col gap-2'}
              >
                <span id={`${id}-group-${group}`} className="label-small text-ui-on-surface-variant">
                  {GROUP_LABEL[group]}
                </span>
                {groupItems.map(renderMetric)}
              </div>
            ));
          })()}
        </div>
        <SrOnly id={thresholdHelp}>{ACC_EVAL_RUN_THRESHOLD_HELP}</SrOnly>
        {error && <FieldHelp id={`${id}-error`} error={error} />}
      </div>
    </FieldRow>
  );
};
