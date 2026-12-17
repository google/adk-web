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
 * An agent's latest eval score in a fleet table (CUJ-2.2): the pass rate, then when that run ran ("92% · 3d"),
 * the score a link that opens that run on Eval runs (`?run=<id>`, the same target Home's score opens). A press on the
 * link opens the run, never the row (`ROW_PRESS_GUARD`); the row keys still reach the table.
 */
import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { stopRowPress } from '../../../ui/shared/table/cellKeys.ts';
import { compactTime, relativeTime } from '../../../platform/core/format.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { PAGE_ROUTE } from '../../../platform/core/pageRoute.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { formatEvalSummaryScore } from '../../../platform/evals/evalVerdict.ts';
import type { FleetEvalFact } from '../../../platform/fleet/fleetModel.ts';
import { ACC_EVAL_SCORE_OPEN_RUN, ACC_EVAL_SCORE_WHEN } from '../../../copy.ts';

export const EvalScoreCell: React.FC<{
  /** The link's id: `<id>-run`. */
  id: string;
  app: string;
  fact: FleetEvalFact | undefined;
}> = ({ id, app, fact }) => {
  const navigate = useAppNavigate();
  const latest = fact?.latest;
  if (!latest || !Number.isFinite(latest.passRate)) return null;
  const score = formatEvalSummaryScore(latest.passRate, latest.scoreFormat);
  const when = latest.at > 0 ? compactTime(latest.at) : '';
  const label = fill(ACC_EVAL_SCORE_OPEN_RUN, { run: latest.name || latest.id, when: latest.at > 0 ? relativeTime(latest.at) : '' });
  const text = when ? fill(ACC_EVAL_SCORE_WHEN, { score, when }) : score;
  // Sample and hub facts name a run Eval runs can open; a fact with no source names none.
  if (fact?.source === 'none' || !latest.id) return <span className="text-ui-on-surface">{text}</span>;
  return (
    <Tooltip content={label}>
      <button
        id={`${id}-run`}
        type="button"
        aria-label={label}
        data-eval-run={latest.id}
        className={cn(ACC_TEXT_ACTION, 'mx-0 !h-7 whitespace-nowrap tabular-nums')}
        onClick={(e) => {
          e.stopPropagation();
          navigate(PAGE_ROUTE['eval-runs'], { app, run: latest.id });
        }}
        onKeyDown={stopRowPress}
      >
        {text}
      </button>
    </Tooltip>
  );
};
