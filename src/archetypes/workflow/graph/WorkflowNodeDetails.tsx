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

// The Graph tab's details for a workflow's own nodes: the entry point, a join's barrier, and a
// function's state handoff. Sample state until ADK reports it per node.
import React from 'react';
import { Icon } from '../../../styles/Icons.tsx';
import { StatusBadge } from '../../../ui/foundation/StatusBadge.tsx';
import { CODE_FONT_FAMILY } from '../../../ui/code/codeFont.ts';
import { DetailRow } from '../../../ui/shared/canvas/DetailRow.tsx';
import { GetCodeSnippet } from '../../../ui/shared/GetCodeSnippet.tsx';
import { ADK_GRAPH_AGENT } from '../../../copy.ts';
import type { DetailSection, InspectorNodeSection, InspectorNodeSectionProps } from '../../contract.ts';
import {
  ADK_GRAPH_BARRIER_TITLE,
  ADK_GRAPH_START_SUBTITLE,
  ADK_GRAPH_WAITING_PREDECESSORS,
  ADK_WORKFLOW_BARRIER_DETAIL,
  ADK_WORKFLOW_COLLISION_CHECK,
  ADK_WORKFLOW_FILE_INPUT_STATE,
  ADK_WORKFLOW_FILE_STATE_DELTA,
  ADK_WORKFLOW_INPUT_STATE,
  ADK_WORKFLOW_JOIN_BARRIER,
  ADK_WORKFLOW_STATE_DELTA,
} from '../copy.ts';
import { START_NODE, workflowType } from './nodes.ts';

const SAMPLE_STATE_DELTAS: Record<string, { input: Record<string, unknown>; delta: Record<string, unknown> }> = {
  intake_classifier: {
    input: { order_id: 'A1003', member_tier: 'plus', channel: 'web_chat' },
    delta: { category: 'refund_request', priority: 'high', order_id: 'A1003' },
  },
  fraud_check: {
    input: { order_id: 'A1003', amount: 89.99, user_id: 'usr_4921' },
    delta: { risk_score: 14, fraud_flag: false, passed: true },
  },
  issue_refund: {
    input: { approved: true, refund_amount: 89.99, invoice_id: 'INV-1987' },
    delta: { refund_id: 'ref_90412', status: 'issued', amount: 89.99 },
  },
  check_slo_metrics: {
    input: { service: 'checkout-api', window: '5m', target_error_rate: 0.005 },
    delta: { service: 'checkout-api', p99_latency_ms: 1420, error_rate: 0.14, alert_id: 'slo_breach_p99_spike', mitigation_required: true },
  },
  verify_rollout: {
    input: { canary_revision: 'hotfix_a91', traffic_step_pct: 100 },
    delta: { status: 'healthy', traffic_shifted_pct: 100, error_rate: 0.001, incident_resolved: true },
  },
};

const asJson = (value: unknown) => JSON.stringify(value ?? null, null, 2);

/** What these sections read. Both the node details panel and the Inspector pass it: the Inspector may leave `badge` out. */
type WorkflowDetailsProps = Pick<InspectorNodeSectionProps, 'node' | 'badge'>;

const StartDetails: React.FC<WorkflowDetailsProps> = ({ node, badge }) => (
  <>
    <p className="pl-3 body-medium text-ui-on-surface-variant">{node.name === START_NODE ? ADK_GRAPH_START_SUBTITLE : node.name}</p>
    <DetailRow label={ADK_GRAPH_AGENT}>{badge ?? node.name}</DetailRow>
  </>
);

const JoinDetails: React.FC<WorkflowDetailsProps> = ({ node }) => (
  <DetailRow label={ADK_GRAPH_BARRIER_TITLE}>
    <div className="flex flex-col gap-2">
      {node.predecessors && node.predecessors.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="body-small text-ui-on-surface-variant">{ADK_GRAPH_WAITING_PREDECESSORS}</span>
          <span className="font-mono text-[13px]">{node.predecessors.join(', ')}</span>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <span className="body-small text-ui-on-surface-variant">{ADK_WORKFLOW_JOIN_BARRIER}</span>
        <span className="body-small text-ui-on-surface-variant" style={{ fontFamily: CODE_FONT_FAMILY }}>{ADK_WORKFLOW_BARRIER_DETAIL}</span>
      </div>
      <div className="flex items-center gap-1.5 pt-1 body-small text-ui-positive">
        <Icon size={16}>check_circle</Icon>
        <span>{ADK_WORKFLOW_COLLISION_CHECK}</span>
      </div>
    </div>
  </DetailRow>
);

const FunctionDetails: React.FC<WorkflowDetailsProps> = ({ node, badge }) => {
  const sample = SAMPLE_STATE_DELTAS[node.name];
  return (
    <>
      {badge && (
        <div className="pl-3">
          <StatusBadge variant="label" label={badge} />
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <span className="pl-3 body-small text-ui-on-surface-variant">{ADK_WORKFLOW_INPUT_STATE}</span>
        <GetCodeSnippet code={asJson(sample?.input ?? {})} language="json" label={ADK_WORKFLOW_FILE_INPUT_STATE} />
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="pl-3 body-small text-ui-on-surface-variant">{ADK_WORKFLOW_STATE_DELTA}</span>
        <GetCodeSnippet code={asJson(sample?.delta ?? {})} language="json" label={ADK_WORKFLOW_FILE_STATE_DELTA} />
      </div>
    </>
  );
};

export const WORKFLOW_NODE_DETAILS: DetailSection[] = [
  { id: 'entry-point', matches: (node) => workflowType(node) === 'start', Component: StartDetails },
  { id: 'join-barrier', matches: (node) => workflowType(node) === 'join', Component: JoinDetails },
  { id: 'state-handoff', matches: (node) => workflowType(node) === 'function', Component: FunctionDetails },
];

export const WORKFLOW_INSPECTOR_NODE_SECTIONS: InspectorNodeSection[] = [
  { id: 'entry-point', matches: (node) => workflowType(node) === 'start', Component: StartDetails },
  { id: 'join-barrier', matches: (node) => workflowType(node) === 'join', Component: JoinDetails },
  {
    id: 'state-handoff',
    matches: (node) =>
      workflowType(node) === 'function' || Object.prototype.hasOwnProperty.call(SAMPLE_STATE_DELTAS, node.name),
    Component: FunctionDetails,
  },
];
