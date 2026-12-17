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

/**
 * Status column cell: the state is its words, with no glyph. An error or
 * warning state's words take its status ink (`STATUS_TONE_INK`); Healthy and Not deployed stay primary ink; a `+N`
 * overflow count stays primary ink. Agents with causes open an interactive `StatusCard` (`HoverHeader` +
 * `HoverBody` with `HoverBullets` + `HoverFoot` / `HoverAction`) to jump straight to Fix: plain-text body with no
 * icons, and one primary gray-pill action (for unregistered agents, `Register agent` alone, since `RegisterAgentDialog` already provides the copyable
 * CLI command).
 */
import React, { useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import type { AgentRow, SignalRecord } from '../../../hub/types.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { HoverAction, HoverBody, HoverBullets, HoverFoot, HoverHeader } from '../../../ui/shared/calm/hoverCard.tsx';
import type { FleetEvalFact } from '../../../platform/fleet/fleetModel.ts';
import { RegisterAgentDialog } from '../../../platform/fleet/RegisterAgentDialog.tsx';
import { ACC_REGISTER_AGENT_ICON } from '../../../platform/fleet/hubAddModel.ts';
import type { AgentGroup } from '../../../platform/fleet/allAgentsModel.ts';
import { HoverTrigger, useFleetHover } from './FleetHoverCard.tsx';
import { STATUS_TONE_INK, statusSummaryOf, type StatusCause } from './statusCauses.ts';
import {
  ACC_HEALTH_LABEL,
  ACC_HV2_STATUS_UNLISTED,
  accStatusCard,
  accO28tHealthName,
  accO28xMore,
} from '../../../copy.ts';

/** The card's measure inside the provider's frame: 224px to 300px with its 16px padding. */
const CARD_STYLE: React.CSSProperties = { minWidth: 192, maxWidth: 268 };

interface StatusCardProps {
  heading: string;
  causes: readonly StatusCause[];
  onFix: (cause: StatusCause) => void;
}

/** Interactive status hover card built strictly with `HoverHeader` / `HoverBody` (`HoverBullets`) / `HoverFoot` / `HoverAction`. */
export const StatusCard: React.FC<StatusCardProps> = ({ heading, causes, onFix }) => {
  const worst = causes[0];

  return (
    <div data-hovercard="status" className="flex min-w-0 flex-col" style={CARD_STYLE}>
      <HoverHeader title={heading} titleProps={{ 'data-hovercard-title': '' }} />
      <HoverBody>
        <HoverBullets items={causes.map((c) => ({ key: `${c.kind}:${c.words}`, text: c.words }))} />
      </HoverBody>
      {worst && (
        <HoverFoot className="flex-wrap">
          <HoverAction
            primary
            data-status-action=""
            icon={worst.kind === 'register' ? ACC_REGISTER_AGENT_ICON : worst.glyph}
            onClick={() => onFix(worst)}
          >
            {worst.task}
          </HoverAction>
        </HoverFoot>
      )}
    </div>
  );
};

export interface StatusCellProps {
  group: AgentGroup;
  evalFact?: FleetEvalFact;
  signals?: readonly SignalRecord[];
  onFix?: (cause: StatusCause) => void;
}

export const StatusCell: React.FC<StatusCellProps> = ({ group, evalFact, signals, onFix }) => {
  const navigate = useAppNavigate();
  const hover = useFleetHover();
  const [registerRow, setRegisterRow] = useState<AgentRow | null>(null);
  const summary = statusSummaryOf(group, evalFact, signals);
  const { causes } = summary;
  const worstSeverity = summary.severity === 'error' || summary.severity === 'warning' ? summary.severity : null;
  const heading =
    group.status === 'unlisted' ? ACC_HV2_STATUS_UNLISTED : worstSeverity ? ACC_HEALTH_LABEL[worstSeverity] : summary.word;
  const srText = accO28tHealthName(heading, causes.map((c) => c.words));

  const runFix = (cause: StatusCause) => {
    hover?.close(false);
    if (onFix) {
      onFix(cause);
      return;
    }
    if (cause.kind === 'register' && cause.unlistedRow) {
      setRegisterRow(cause.unlistedRow);
      return;
    }
    navigate(cause.route, cause.query);
  };

  const inner = (
    <span
      data-health={summary.severity}
      className="inline-flex min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap"
    >
      <span data-health-words="" className={cn('min-w-0 truncate', STATUS_TONE_INK[summary.severity])}>
        {summary.word}
      </span>
      {causes.length > 1 && (
        <span data-health-more="" className="shrink-0 tabular-nums text-ui-on-surface">
          {accO28xMore(causes.length - 1)}
        </span>
      )}
      <span className="sr-only">{srText}</span>
    </span>
  );

  if (causes.length === 0) return inner;

  return (
    <>
      <HoverTrigger
        hoverKey={`status-${group.agent}`}
        label={accStatusCard(group.agent)}
        card={() => <StatusCard heading={heading} causes={causes} onFix={runFix} />}
      >
        {inner}
      </HoverTrigger>
      {registerRow && (
        <div
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <RegisterAgentDialog open row={registerRow} onClose={() => setRegisterRow(null)} />
        </div>
      )}
    </>
  );
};
