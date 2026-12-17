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
import { ADK_DEPLOY_STATE_DEPLOYING } from '../../copy.ts';
import { cn } from '../../lib/utils.ts';
import type { Deployment } from '../core/adkTypes.ts';
import { classifyDeploymentState, rowStateMeta, type RowStateKind, type RowStateTone } from '../fleet/rowState.ts';

export type PageStatusTone = RowStateTone;

const MARK_TONE: Record<PageStatusTone, string> = {
  positive: 'bg-ui-positive',
  error: 'bg-ui-error',
  warning: 'bg-ui-warning',
  busy: 'bg-ui-on-surface-variant animate-pulse motion-reduce:animate-none',
  neutral: 'bg-ui-on-surface-variant',
};

/**
 * A status as UI kit draws it: an 8px status-colored mark beside the
 * word in ink, Body M. The word carries the state; the color backs it up.
 */
export const PageStatusMark: React.FC<{ tone: PageStatusTone; label: string; id?: string }> = ({ tone, label, id }) => (
  <span id={id} data-tone={tone} className="inline-flex items-center gap-2 whitespace-nowrap body-medium text-ui-on-surface">
    <span aria-hidden className={cn('size-2 shrink-0 rounded-full', MARK_TONE[tone])} />
    {label}
  </span>
);

/** A deployment's state: Live, Deployment missing, Unhealthy, Deploying, or Updating (a pulsing muted mark). */
export const StateMark: React.FC<{
  state?: Deployment['state'];
  stateKind?: RowStateKind;
  rawState?: string | null;
}> = ({ state, stateKind, rawState }) => {
  const kind = classifyDeploymentState({ state, stateKind });
  const { tone, label } = rowStateMeta(kind);
  const resolvedLabel =
    kind === 'updating' && rawState?.toLowerCase() === 'deploying' ? ADK_DEPLOY_STATE_DEPLOYING : label;
  return <PageStatusMark tone={tone} label={resolvedLabel} />;
};
