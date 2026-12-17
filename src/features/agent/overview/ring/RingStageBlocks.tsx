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
 * The lifecycle ring's stage items:
 * one item per stage (`Build`, `Evaluate`, `Ship`, `Operate`) inside the Stages column, followed by the continuous-improvement
 * return-loop row (`Operate -> Build`, led by `autorenew`), matching the onboarding flywheel.
 */
import React from 'react';
import { cn } from '../../../../lib/utils.ts';
import { Icon } from '../../../../styles/Icons.tsx';
import { ACC_CARD_DIVIDER_ABOVE } from '../../../../ui/shared/card.ts';
import { ACC_META } from '../../../../ui/shared/calm/calm.ts';
import { NextBestActionRow } from '../AgentLifecycle.tsx';
import type { RingStage, RingStageId, RingStep, RingView } from './lifecycleRingView.ts';
import { ROUTES } from '../../../../routes.ts';
import {
  ACC_OVERVIEW_STAGES_LABEL,
  ACC_OVERVIEW_STAGE_NA,
  ACC_RING_STEP_DONE,
  ACC_RING_STEP_FAILING,
  ACC_RING_STEP_MISSING,
  accRingSteps,
} from '../../../../copy.ts';
import {
  ACC_BM_LOOP_HINT_CLOSED,
  ACC_BM_LOOP_HINT_OPEN,
  ACC_BM_LOOP_OPEN,
  ACC_BM_LOOP_TITLE,
  accBmLoopStatus,
} from '../../../../copy/builderMetrics.ts';

/** The name's x after the 20px stage glyph and its 8px. */
const AFTER_GLYPH = 'ps-7';

/** A Body S row: 17px line + 4px top/bottom = 25px min-height. */
const ROW = 'flex min-h-[25px] min-w-0 items-start gap-2 py-1';
const ROW_TEXT = 'min-w-0 flex-1 break-words body-small text-ui-on-surface';
/** 16px trailing state mark centred on the 17px Body S first line. */
const ROW_MARK = 'flex h-[17px] shrink-0 items-center';

/**
 * A finished stage's status, a visually balanced check mark:
 * a 20px `check`, the leading stage glyph's size, centred on the 24px title line. Its ink sits 4.4px inside its box, so
 * `-me-1` puts it on the end edge the other statuses' words end on.
 */
const FINISHED_MARK = 'flex h-6 shrink-0 items-center self-start -me-1';

const LIT_LAYER = [
  'relative isolate',
  'rounded-medium',
  "after:pointer-events-none after:absolute after:-inset-2 after:-z-10 after:rounded-[inherit] after:content-['']",
  'after:transition-colors after:duration-short3 after:ease-standard',
].join(' ');

const STEP_GLYPH: Record<RingStep['state'], { glyph: string; ink: string; filled: boolean; word: string }> = {
  done: { glyph: 'check_circle', ink: 'text-ui-on-surface', filled: true, word: ACC_RING_STEP_DONE },
  missing: { glyph: 'radio_button_unchecked', ink: 'text-ui-on-surface-variant', filled: false, word: ACC_RING_STEP_MISSING },
  failing: { glyph: 'error', ink: 'text-ui-error', filled: false, word: ACC_RING_STEP_FAILING },
};

const finishedOf = (s: RingStage) => s.total > 0 && s.done === s.total;

const StepRow: React.FC<{ step: RingStep }> = ({ step }) => {
  const g = STEP_GLYPH[step.state];
  return (
    <li data-ring-step={step.id} data-step-state={step.state} data-step-filled={g.filled ? 'true' : 'false'} className={ROW}>
      <span className={ROW_TEXT}>
        <span data-ring-step-label>
          {step.label}
          <span className="sr-only"> {g.word}</span>
        </span>
      </span>
      <span aria-hidden className={ROW_MARK}>
        <Icon size={16} filled={g.filled} className={g.ink}>
          {g.glyph}
        </Icon>
      </span>
    </li>
  );
};

const RingStageItem: React.FC<{
  stage: RingStage;
  view: RingView;
  first: boolean;
  lit: boolean;
  onHover: (id: RingStageId | null) => void;
}> = ({ stage: s, view, first, lit, onHover }) => {
  const current = s.id === view.current;
  const finished = finishedOf(s);
  return (
    <li
      data-ring-item={s.id}
      aria-current={current ? 'step' : undefined}
      data-ring-current={current ? 'true' : 'false'}
      data-ring-finished={finished ? 'true' : 'false'}
      data-ring-state={s.state}
      className={cn('min-w-0 pb-4', !first && cn(ACC_CARD_DIVIDER_ABOVE, 'pt-4'))}
      onPointerEnter={() => onHover(s.id)}
      onPointerLeave={() => onHover(null)}
    >
      <div data-ring-item-body data-ring-lit={lit ? '' : undefined} className={cn('flex min-w-0 flex-col', LIT_LAYER, lit && 'after:bg-ui-state-hover')}>
        <div data-ring-head className="flex min-w-0 items-baseline gap-2">
          <span className="flex h-6 w-5 shrink-0 items-center self-center">
            <Icon size={20} aria-hidden filled={finished} className="shrink-0 text-ui-on-surface">
              {s.glyph}
            </Icon>
          </span>
          <h3 data-ring-name className="min-w-0 flex-1 break-words body-large-emphasized text-ui-on-surface">
            {s.label}
          </h3>
          {finished ? (
            <>
              <span data-ring-status-mark="" aria-hidden className={FINISHED_MARK}>
                <Icon size={20} className="text-ui-on-surface">
                  check
                </Icon>
              </span>
              <span data-ring-status className="sr-only">
                {s.status}
              </span>
            </>
          ) : (
            <p className={cn('shrink-0', ACC_META)}>
              <span data-ring-status className={cn(current && 'text-ui-on-surface')}>
                {s.status}
              </span>
            </p>
          )}
        </div>
        {s.notApplicable && s.note && (
          <p data-ring-na-note="" className={cn('mt-1 text-pretty', ACC_META, AFTER_GLYPH)}>
            {s.note}
          </p>
        )}
        {s.steps.length > 0 && (
          <ul data-ring-rows aria-label={accRingSteps(s.label)} className={cn('mt-2 flex min-w-0 flex-col', AFTER_GLYPH)}>
            {s.steps.map((st) => (
              <StepRow key={st.id} step={st} />
            ))}
          </ul>
        )}
        {s.id === (view.nextAt ?? view.current) && view.next.route !== ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW && (
          <div data-ring-next className={cn('mt-3', AFTER_GLYPH)}>
            <NextBestActionRow nba={view.next} />
          </div>
        )}
      </div>
    </li>
  );
};

export const RingStageBlocks: React.FC<{
  view: RingView;
  lit: RingStageId | null;
  onHover: (id: RingStageId | null) => void;
  className?: string;
}> = ({ view, lit, onHover, className }) => {
  const loopActive = Boolean(view.improveActive);
  const operateNa = Boolean(view.stages.find((s) => s.id === 'Operate')?.notApplicable);
  return (
    <div className={cn('flex min-w-0 flex-col', className)}>
      <ul data-ring-blocks aria-label={ACC_OVERVIEW_STAGES_LABEL} className="flex min-w-0 flex-col">
        {view.stages.map((s, i) => (
          <RingStageItem
            key={s.id}
            stage={s}
            view={view}
            first={i === 0}
            lit={lit === s.id}
            onHover={onHover}
          />
        ))}
      </ul>

      {/* Production feeds evals return loop (`Operate -> Build`, [nov10 lifecycle loop]) */}
      <div
        data-ring-improve-loop=""
        data-improve-active={loopActive ? 'true' : 'false'}
        onPointerEnter={() => onHover('Operate')}
        onPointerLeave={() => onHover(null)}
        className={cn('min-w-0 pt-4', ACC_CARD_DIVIDER_ABOVE)}
      >
        <div className="flex min-w-0 flex-col">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="flex h-6 w-5 shrink-0 items-center self-center">
              <Icon size={20} aria-hidden className="shrink-0 text-ui-on-surface">
                autorenew
              </Icon>
            </span>
            <h3 className="min-w-0 flex-1 break-words body-large-emphasized text-ui-on-surface">
              {ACC_BM_LOOP_TITLE}
            </h3>
            <p className={cn('shrink-0', ACC_META)} data-ring-loop-status="">
              <span className={cn(loopActive && 'text-ui-on-surface')}>
                {loopActive
                  ? accBmLoopStatus(true, view.lap ?? 0)
                  : operateNa
                    ? ACC_OVERVIEW_STAGE_NA
                    : ACC_BM_LOOP_OPEN}
              </span>
            </p>
          </div>
          <p className={cn('mt-1 text-pretty', ACC_META, AFTER_GLYPH)}>
            {loopActive ? ACC_BM_LOOP_HINT_CLOSED : ACC_BM_LOOP_HINT_OPEN}
          </p>
        </div>
      </div>
    </div>
  );
};
