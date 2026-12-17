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
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { GetCodeSnippet } from '../../../ui/shared/GetCodeSnippet.tsx';
import {
  PANEL_ROW_INSET,
  PANEL_STACK,
  PANEL_STACK_BOX,
  PANEL_STACK_CLASS,
  PanelDivider,
  PanelSection,
} from '../../../ui/shared/panel/PanelSection.tsx';
import { PanelEntryRow } from '../../../ui/shared/panel/PanelEntryRow.tsx';
import { PanelFactRow } from '../../../ui/shared/panel/PanelFactRow.tsx';
import { PanelTextBox } from '../../../ui/shared/panel/PanelTextBox.tsx';
import { isToolNode, toolNodeId, visibleTools, type GraphAgentNode, type GraphNode, type GraphPath, type PathStep } from './graphModel.ts';
import {
  ADK_GRAPH_AGENT,
  ADK_GRAPH_ARGUMENTS,
  ADK_GRAPH_CALL_FAILED,
  ADK_GRAPH_CALL_OK,
  ADK_GRAPH_IN_RUN,
  ADK_GRAPH_INSTRUCTION,
  ADK_GRAPH_MODEL,
  ADK_GRAPH_NOT_CALLED,
  ADK_GRAPH_NOT_REACHED,
  ADK_GRAPH_RESULT,
  ADK_GRAPH_TOOLS,
  adkGraphStep,
} from '../../../copy.ts';
import { ADK_INSPECTOR_INSTRUCTION_COLLAPSE, ADK_INSPECTOR_INSTRUCTION_EXPAND } from '../../../copy/inspector.ts';

const asJson = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2));

/** A call's outcome: the status color on its small mark only, the word in ink (UI kit "Quiet status"). */
export const CallStatusMark: React.FC<{ status: 'success' | 'error'; size?: number }> = ({ status, size = 16 }) => (
  <Icon size={size} aria-hidden className={status === 'error' ? 'shrink-0 text-ui-error' : 'shrink-0 text-ui-positive'}>
    {status === 'error' ? 'error' : 'check_circle'}
  </Icon>
);

/** The node's description, the panel's first line on the content edge, as the Inspector's Details draws it. */
const Description: React.FC<{ text?: string }> = ({ text }) =>
  text ? <p className={cn(PANEL_ROW_INSET, 'body-small text-ui-on-surface')}>{text}</p> : null;

/** One tool call of the run, a section: its step, its outcome on the title's line, then the arguments and the result. */
const ToolCall: React.FC<{ step: Extract<PathStep, { kind: 'tool' }>; index: number }> = ({ step, index }) => (
  <PanelSection
    id={`adk-graph-call-${step.spanId}`}
    title={adkGraphStep(index)}
    meta={
      <span className="inline-flex items-center gap-1">
        <CallStatusMark status={step.status} />
        {step.status === 'error' ? ADK_GRAPH_CALL_FAILED : ADK_GRAPH_CALL_OK}
      </span>
    }
    stack="spaced"
  >
    <div className={PANEL_STACK_BOX}>
      <GetCodeSnippet code={asJson(step.args)} language="json" label={ADK_GRAPH_ARGUMENTS} />
    </div>
    <div className={PANEL_STACK_BOX}>
      <GetCodeSnippet code={asJson(step.result)} language="json" label={ADK_GRAPH_RESULT} />
    </div>
  </PanelSection>
);

export interface GraphDetailsProps {
  app: string;
  node: GraphNode;
  path: GraphPath | null;
  /** Opens a canvas tab by id, for a module's section (the harness's Open Workspace). */
  onOpenTab?: (tab: string) => void;
  /** Opens another node's details (a tool row opens its tool, as in the Inspector). */
  onSelectNode?: (nodeId: string) => void;
}

/** The node's module's details sections that apply to it, each drawn as the module wrote it. */
const moduleSectionsOf = (node: GraphAgentNode) =>
  (node.module.build?.nodeDetails ?? []).filter((section) => !section.matches || section.matches(node.node));

// A module's section brings its own 12px text inset (`DetailRow`), so it cancels the stack's 4px and lands on the
// content edge as before.
const ModuleSections: React.FC<{ app: string; node: GraphAgentNode; onOpenTab?: (tab: string) => void }> = ({ app, node, onOpenTab }) => (
  <div className="-mx-1 flex flex-col gap-4">
    {moduleSectionsOf(node).map(({ id, Component }) => (
      <Component key={id} app={app} node={node.node} badge={node.archetypeBadge ?? null} onOpenTab={onOpenTab} />
    ))}
  </div>
);

/**
 * What a node opens in the Details panel, on the Playground Session panel's treatment: the
 * card-panel stack, fact rows, sections parted by the hairline, every row one line.
 * - A tool: its description, its agent and, per call in the run, a section with the arguments and the result
 * - An agent card: description, run path and model, its tools (each opens its tool), its instruction, then its
 *   module's sections (the harness's Workspace and Capabilities buttons)
 * - A flow's step or start marker: its module's sections alone (a function's state handoff, a join's barrier)
 */
export const GraphDetails: React.FC<GraphDetailsProps> = ({ app, node, path, onOpenTab, onSelectNode }) => {
  const steps = path?.steps.flatMap((s, i) => (s.nodeId === node.id ? [{ step: s, index: i + 1 }] : [])) ?? [];

  if (isToolNode(node)) {
    return (
      <div className={cn(PANEL_STACK_CLASS, PANEL_STACK)}>
        <Description text={node.tool.description} />
        <div className="flex flex-col">
          <PanelFactRow label={ADK_GRAPH_AGENT} value={node.owner} />
          {path && steps.length === 0 && <PanelFactRow label={ADK_GRAPH_IN_RUN} value={ADK_GRAPH_NOT_CALLED} />}
        </div>
        {steps.map(
          ({ step, index }) =>
            step.kind === 'tool' && (
              <React.Fragment key={step.spanId}>
                <PanelDivider />
                <ToolCall step={step} index={index} />
              </React.Fragment>
            ),
        )}
      </div>
    );
  }

  if (node.view.shape !== 'card') {
    return (
      <div className={cn(PANEL_STACK_CLASS, PANEL_STACK)}>
        <ModuleSections app={app} node={node} onOpenTab={onOpenTab} />
      </div>
    );
  }

  const { agent } = node;
  const tools = visibleTools(agent);

  return (
    <div className={cn(PANEL_STACK_CLASS, PANEL_STACK)}>
      <Description text={agent.description} />
      {(path || agent.model) && (
        <div className="flex flex-col">
          {path && (
            <PanelFactRow
              label={ADK_GRAPH_IN_RUN}
              value={steps.length ? steps.map((s) => adkGraphStep(s.index)).join(', ') : ADK_GRAPH_NOT_REACHED}
            />
          )}
          {agent.model && <PanelFactRow label={ADK_GRAPH_MODEL} value={agent.model} mono />}
        </div>
      )}
      {tools.length > 0 && (
        <>
          <PanelDivider />
          <PanelSection id="adk-graph-details-tools" title={ADK_GRAPH_TOOLS}>
            <div className="flex flex-col">
              {tools.map((t) =>
                onSelectNode ? (
                  <PanelEntryRow
                    key={t.name}
                    id={`adk-graph-details-tool-${t.name}`}
                    icon="build"
                    title={t.name}
                    target={t.name}
                    onOpen={() => onSelectNode(toolNodeId(agent.name, t.name))}
                  />
                ) : (
                  <PanelFactRow key={t.name} icon="build" label={t.name} value={t.description} />
                ),
              )}
            </div>
          </PanelSection>
        </>
      )}
      {agent.instruction && (
        <>
          <PanelDivider />
          <PanelSection id="adk-graph-details-instruction-section" title={ADK_GRAPH_INSTRUCTION} stack="spaced">
            <div className={PANEL_STACK_BOX}>
              <PanelTextBox
                id="adk-graph-details-instruction"
                text={agent.instruction}
                moreLabel={ADK_INSPECTOR_INSTRUCTION_EXPAND}
                lessLabel={ADK_INSPECTOR_INSTRUCTION_COLLAPSE}
              />
            </div>
          </PanelSection>
        </>
      )}
      {moduleSectionsOf(node).length > 0 && (
        <>
          <PanelDivider />
          <ModuleSections app={app} node={node} onOpenTab={onOpenTab} />
        </>
      )}
    </div>
  );
};
