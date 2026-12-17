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

// Human and external trajectory labels section on the eval case page.
// Kept visually distinct from automated metric `Score`s in `CaseHeader`.
import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { StatusBadge } from '../../../ui/foundation/StatusBadge.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { ACC_ROW_FOCUS, ACC_TEXT_ACTION_SMALL } from '../../../ui/shared/hoverInk.ts';
import { VIZ_TONE_INK } from '../../../ui/shared/dataviz/viz.ts';
import { Section, sectionDelay } from '../../../platform/shared/PageFrame.tsx';
import { EVAL_CODE_STYLE, fill } from '../../../platform/shared/evalFormat.ts';
import type { EvalLabelsListDoc, EvalTrajectoryLabel } from '../../../hub/index.ts';
import {
  anchorTextOf,
  formatProducer,
  originOfLabel,
  originText,
  shortAnnotationId,
  verdictLabelOf,
  verdictToneOf,
} from './evalLabels.ts';
import {
  ADK_EXP_LABELS_ADD,
  ADK_EXP_LABELS_BLIND_TAG,
  ADK_EXP_LABELS_CHILD_ANCHOR,
  ADK_EXP_LABELS_CHILD_TRAJECTORY,
  ADK_EXP_LABELS_CLI_OPEN,
  ADK_EXP_LABELS_EMPTY,
  ADK_EXP_LABELS_EXTERNAL,
  ADK_EXP_LABELS_FAILED,
  ADK_EXP_LABELS_HISTORY_HIDE,
  ADK_EXP_LABELS_HISTORY_SHOW,
  ADK_EXP_LABELS_LOADING,
  ADK_EXP_LABELS_REVISE,
  ADK_EXP_LABELS_ROLE_ADJUDICATOR,
  ADK_EXP_LABELS_SECTION,
  ADK_EXP_LABELS_STEP_JUMP,
  ADK_EXP_LABELS_SUPERSEDED,
  ADK_EXP_LABELS_SUPERSEDES,
} from '../../../copy.ts';

function formatTimestamp(iso: string | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + 'Z';
}

export interface TrajectoryLabelsSectionProps {
  id: string;
  labels: readonly EvalTrajectoryLabel[];
  supersededIds: ReadonlySet<string>;
  labelSources: EvalLabelsListDoc['label_sources'];
  notes: readonly string[];
  isLoading: boolean;
  error: Error | null;
  canWrite: boolean;
  onAdd: () => void;
  onRevise: (label: EvalTrajectoryLabel) => void;
  onJumpStep: (stepNumber: number) => void;
}

export const TrajectoryLabelsSection: React.FC<TrajectoryLabelsSectionProps> = ({
  id,
  labels,
  supersededIds,
  labelSources,
  notes,
  isLoading,
  error,
  canWrite,
  onAdd,
  onRevise,
  onJumpStep,
}) => {
  const [showSuperseded, setShowSuperseded] = useState(false);

  const { activeLabels, supersededLabels } = useMemo(() => {
    const active: EvalTrajectoryLabel[] = [];
    const superseded: EvalTrajectoryLabel[] = [];
    for (const row of labels) {
      if (supersededIds.has(row.annotation_id)) superseded.push(row);
      else active.push(row);
    }
    // Newest first so the latest judgment is immediately visible.
    const byTimeDesc = (a: EvalTrajectoryLabel, b: EvalTrajectoryLabel) =>
      (b.create_time ?? '').localeCompare(a.create_time ?? '') || b.annotation_id.localeCompare(a.annotation_id);
    active.sort(byTimeDesc);
    superseded.sort(byTimeDesc);
    return { activeLabels: active, supersededLabels: superseded };
  }, [labels, supersededIds]);

  const visibleLabels = showSuperseded ? [...activeLabels, ...supersededLabels] : activeLabels;

  const endControls = (
    <div className="flex flex-wrap items-center gap-3">
      {supersededLabels.length > 0 && (
        <button
          id={`${id}-toggle-history`}
          type="button"
          className={ACC_TEXT_ACTION_SMALL}
          aria-expanded={showSuperseded}
          onClick={() => setShowSuperseded((v) => !v)}
        >
          {fill(showSuperseded ? ADK_EXP_LABELS_HISTORY_HIDE : ADK_EXP_LABELS_HISTORY_SHOW, {
            count: String(supersededLabels.length),
          })}
        </button>
      )}
      <Button
        id={`${id}-add`}
        variant="tonal-kit"
        size="ui-small"
        icon={<Icon size={16}>{canWrite ? 'add' : 'terminal'}</Icon>}
        onClick={onAdd}
      >
        {canWrite ? ADK_EXP_LABELS_ADD : ADK_EXP_LABELS_CLI_OPEN}
      </Button>
    </div>
  );

  return (
    <Section id={id} title={ADK_EXP_LABELS_SECTION} end={endControls} endRun delay={sectionDelay(1)}>
      {isLoading ? (
        <p id={`${id}-loading`} className="body-small text-ui-on-surface-variant">
          {ADK_EXP_LABELS_LOADING}
        </p>
      ) : !error && visibleLabels.length === 0 && notes.length === 0 ? (
        <p id={`${id}-empty`} className="body-small text-ui-on-surface-variant">
          {ADK_EXP_LABELS_EMPTY}
        </p>
      ) : (
        <SectionCard id={`${id}-card`} innerClassName="flex flex-col gap-3">
          {error ? (
            <p id={`${id}-error`} role="alert" className="body-small text-ui-error">
              {fill(ADK_EXP_LABELS_FAILED, { message: error.message })}
            </p>
          ) : visibleLabels.length === 0 ? (
            <p id={`${id}-empty`} className="body-small text-ui-on-surface-variant">
              {ADK_EXP_LABELS_EMPTY}
            </p>
          ) : (
            <ul id={`${id}-list`} className="flex flex-col divide-y divide-ui-on-surface-low">
              {visibleLabels.map((row) => {
                const isSuperseded = supersededIds.has(row.annotation_id);
                const origin = originOfLabel(labelSources[row.annotation_id]);
                const originWord = originText(origin);
                const sourceList = labelSources[row.annotation_id] ?? [];
                const anchorText = anchorTextOf(row);
                const stepNumber = row.step_number;
                const when = formatTimestamp(row.create_time);
                const supersedesId = row.references?.supersedes;
                return (
                  <li
                    key={row.annotation_id}
                    data-label-id={row.annotation_id}
                    data-superseded={isSuperseded ? 'true' : 'false'}
                    className={cn('flex flex-col gap-1.5 py-2.5 first:pt-0.5 last:pb-0.5', isSuperseded && 'opacity-70')}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        {row.verdict && (
                          <StatusBadge
                            variant="label"
                            label={
                              <span className="inline-flex items-center gap-1.5">
                                <span
                                  aria-hidden
                                  className="size-2 shrink-0 rounded-extra-small"
                                  style={{ background: VIZ_TONE_INK[verdictToneOf(row.verdict)] }}
                                />
                                {verdictLabelOf(row.verdict)}
                              </span>
                            }
                          />
                        )}
                        <span className="body-medium-emphasized text-ui-on-surface" style={EVAL_CODE_STYLE}>
                          {row.key}
                        </span>
                        {typeof row.score === 'number' && (
                          <span className="body-medium tabular-nums text-ui-on-surface">{row.score}</span>
                        )}
                        <span className="body-small text-ui-on-surface-variant">{formatProducer(row.producer.identifier)}</span>
                        {row.producer.type === 'EXTERNAL' && <StatusBadge variant="outline" compact label={ADK_EXP_LABELS_EXTERNAL} />}
                        {row.data?.role === 'ADJUDICATOR' && (
                          <StatusBadge variant="label" compact label={ADK_EXP_LABELS_ROLE_ADJUDICATOR} />
                        )}
                        {row.data?.judge_visible === false && (
                          <StatusBadge variant="outline" compact label={ADK_EXP_LABELS_BLIND_TAG} />
                        )}
                        {originWord && (
                          <Tooltip content={sourceList.join('\n')} placement="top" align="start">
                            <span>
                              <StatusBadge variant="outline" compact label={originWord} />
                            </span>
                          </Tooltip>
                        )}
                        {isSuperseded && <StatusBadge variant="grey" compact label={ADK_EXP_LABELS_SUPERSEDED} />}
                      </div>
                      {!isSuperseded && row.producer.type === 'HUMAN' && (
                        <button
                          type="button"
                          data-revise-label={row.annotation_id}
                          className={ACC_TEXT_ACTION_SMALL}
                          onClick={() => onRevise(row)}
                        >
                          {ADK_EXP_LABELS_REVISE}
                        </button>
                      )}
                    </div>
                    {row.comment && <p className="whitespace-pre-wrap break-words body-medium text-ui-on-surface">{row.comment}</p>}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 body-small text-ui-on-surface-variant">
                      {row.data?.child_trajectory_id ? (
                        <span
                          data-child-trajectory={row.data.child_trajectory_id}
                          className="inline-flex items-center gap-1 rounded-medium bg-ui-surface-dim px-2 py-0.5 body-small text-ui-on-surface-variant"
                          style={EVAL_CODE_STYLE}
                        >
                          {anchorText
                            ? fill(ADK_EXP_LABELS_CHILD_ANCHOR, { id: row.data.child_trajectory_id, anchor: anchorText })
                            : fill(ADK_EXP_LABELS_CHILD_TRAJECTORY, { id: row.data.child_trajectory_id })}
                        </span>
                      ) : anchorText && typeof stepNumber === 'number' ? (
                        <button
                          type="button"
                          data-jump-step={String(stepNumber)}
                          aria-label={fill(ADK_EXP_LABELS_STEP_JUMP, { anchor: anchorText })}
                          onClick={() => onJumpStep(stepNumber)}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-medium bg-ui-surface-dim px-2 py-0.5 body-small text-ui-on-surface hover:bg-ui-state-hover',
                            ACC_ROW_FOCUS,
                          )}
                          style={EVAL_CODE_STYLE}
                        >
                          <Icon size={14} aria-hidden>
                            subdirectory_arrow_right
                          </Icon>
                          {anchorText}
                        </button>
                      ) : anchorText ? (
                        <span
                          data-action-anchor={row.action_id}
                          className="inline-flex items-center gap-1 rounded-medium bg-ui-surface-dim px-2 py-0.5 body-small text-ui-on-surface-variant"
                          style={EVAL_CODE_STYLE}
                        >
                          {anchorText}
                        </span>
                      ) : null}
                      {row.tags && row.tags.length > 0 && (
                        <span className="inline-flex flex-wrap items-center gap-1">
                          {row.tags.map((tag) => (
                            <StatusBadge key={tag} variant="label" compact label={`#${tag}`} />
                          ))}
                        </span>
                      )}
                      {supersedesId && (
                        <span title={supersedesId} style={EVAL_CODE_STYLE}>
                          {fill(ADK_EXP_LABELS_SUPERSEDES, { id: shortAnnotationId(supersedesId) })}
                        </span>
                      )}
                      {when && <span className="tabular-nums">{when}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {notes.length > 0 && (
            <p id={`${id}-notes`} className="body-small text-ui-on-surface-variant">
              {notes.join(' ')}
            </p>
          )}
        </SectionCard>
      )}
    </Section>
  );
};
