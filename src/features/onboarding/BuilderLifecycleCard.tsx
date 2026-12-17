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
 * Builder Step 2 onboarding body:
 * Pairs the 4 ADLC stages (`Build`, `Evaluate`, `Ship`, `Operate`) and their continuous-improvement return loop
 * (`Operate -> Build`: failed production traces feed back into evaluation datasets) on the left with the 4-segment
 * `<LifecycleRing>` flywheel on the right (`side: 'right'`). It is Step 1's Builder picture at full size:
 * the same shape (`ONB_RING_SHAPE`) and the same paints (`onbRingPaint`), in the ring's blue tiers.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { ROUTES } from '../../routes.ts';
import { Icon } from '../../styles/Icons.tsx';
import {
  ACC_CARD_DIVIDER_ABOVE,
  ACC_CARD_DIVIDER_START,
  ACC_CARD_INSET_FILL,
  ACC_CARD_MUTED,
  ACC_CARD_TITLE,
} from '../../ui/shared/card.ts';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { GetCodeSnippet } from '../../ui/shared/GetCodeSnippet.tsx';
import { LifecycleRing } from '../agent/overview/ring/LifecycleRing.tsx';
import {
  RING_STAGE_GLYPH,
  type RingStage,
  type RingStageId,
  type RingView,
} from '../agent/overview/ring/lifecycleRingView.ts';
import { RING_TUNE_DEFAULTS, type RingTune } from '../../platform/shared/ringTune.ts';
import { ONB_RING_SHAPE, onbRingPaint } from './onboardPaint.ts';
import {
  ACC_HV2_EMPTY_COMMAND,
  ACC_NAV_GROUP_OPERATE,
  ACC_ONB_NO_AGENTS_LINE,
  ACC_ONB_STAGE_BUILD,
  ACC_ONB_STAGE_BUILD_DESC,
  ACC_ONB_STAGE_EVALUATE,
  ACC_ONB_STAGE_EVALUATE_DESC,
  ACC_ONB_STAGE_OPERATE_DESC,
  ACC_ONB_STAGE_SHIP,
  ACC_ONB_STAGE_SHIP_DESC,
  ACC_OVERVIEW_STAGE_AHEAD,
  ACC_OVERVIEW_STAGE_CURRENT,
  ACC_OVERVIEW_STAGE_DONE,
  ACC_OVERVIEW_STAGE_SKIPPED,
  ACC_OVERVIEW_STAGES_LABEL,
  accRingName,
} from '../../copy.ts';

interface BuilderStageSummary {
  id: RingStageId;
  label: string;
  desc: string;
  state: RingStage['state'];
}

/** Exactly 4 counted stages in the flywheel, matching the Agent Overview (`Build`, `Evaluate`, `Ship`, `Operate`). */
export const ONB_BUILDER_STAGES: readonly BuilderStageSummary[] = [
  { id: 'Build', label: ACC_ONB_STAGE_BUILD, desc: ACC_ONB_STAGE_BUILD_DESC, state: 'done' },
  { id: 'Evaluate', label: ACC_ONB_STAGE_EVALUATE, desc: ACC_ONB_STAGE_EVALUATE_DESC, state: 'done' },
  { id: 'Ship', label: ACC_ONB_STAGE_SHIP, desc: ACC_ONB_STAGE_SHIP_DESC, state: 'current' },
  { id: 'Operate', label: ACC_NAV_GROUP_OPERATE, desc: ACC_ONB_STAGE_OPERATE_DESC, state: 'open' },
];

const ONB_RING_TUNE: RingTune = Object.freeze({
  ...RING_TUNE_DEFAULTS,
  ...ONB_RING_SHAPE,
  icon: 20,
});

const STATUS_WORD: Record<RingStage['state'], string> = {
  done: ACC_OVERVIEW_STAGE_DONE,
  current: ACC_OVERVIEW_STAGE_CURRENT,
  open: ACC_OVERVIEW_STAGE_AHEAD,
  skipped: ACC_OVERVIEW_STAGE_SKIPPED,
};

const STAGE_ROW_CLASS = [
  'rounded-medium px-3 py-2 text-left',
  'transition-colors duration-150 ease-standard motion-reduce:transition-none',
].join(' ');

export const BuilderLifecycleCard: React.FC<{ hasAgents: boolean }> = ({ hasAgents }) => {
  const [hovered, setHovered] = useState<RingStageId | null>(null);
  const [twoCol, setTwoCol] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= 680));

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = () => setTwoCol(window.innerWidth >= 680);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const ringView = useMemo<RingView>(() => {
    const stages: RingStage[] = ONB_BUILDER_STAGES.map((s) => {
      const done = s.state === 'done' ? 1 : 0;
      return {
        id: s.id,
        label: s.label,
        glyph: RING_STAGE_GLYPH[s.id],
        state: s.state,
        failing: false,
        steps: [],
        done,
        total: 1,
        share: done,
        status: STATUS_WORD[s.state],
        lead: s.desc,
        route: ROUTES.DEV_TOOLS_ADK_HOME,
      };
    });
    return {
      agent: 'agent',
      stages,
      current: 'Ship',
      name: accRingName('agent', 'Ship', 2, stages.length),
      next: { kind: 'monitor', route: ROUTES.DEV_TOOLS_ADK_HOME },
    };
  }, []);

  return (
    <div className="mx-auto flex w-full max-w-[752px] flex-col gap-4" data-onb-builder-body="">
      <SectionCard id="onb-builder-lifecycle-card">
        <div
          className="grid w-full items-center"
          style={{ gridTemplateColumns: twoCol ? 'minmax(0, 1fr) auto' : 'minmax(0, 1fr)' }}
          data-onb-lifecycle-card=""
        >
        <div
          data-onb-builder-stages-col=""
          className="flex min-w-0 flex-col"
          style={twoCol ? { paddingInlineEnd: 24 } : { paddingBottom: 20 }}
        >
          <ul
            aria-label={ACC_OVERVIEW_STAGES_LABEL}
            data-onb-stages=""
            className="flex min-w-0 flex-col gap-1"
          >
            {ONB_BUILDER_STAGES.map((s) => {
              const finished = s.state === 'done';
              const active = hovered === s.id;
              return (
                <li
                  key={s.id}
                  data-onb-stage-row={s.id}
                  data-stage-state={s.state}
                  onPointerEnter={() => setHovered(s.id)}
                  onPointerLeave={() => setHovered((cur) => (cur === s.id ? null : cur))}
                  style={{ paddingBlock: 8, paddingInline: 12 }}
                  className={cn(
                    STAGE_ROW_CLASS,
                    active ? ACC_CARD_INSET_FILL : 'hover:bg-ui-surface-dim',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center text-ui-on-surface">
                      <Icon size={20} filled={finished} aria-hidden>
                        {RING_STAGE_GLYPH[s.id]}
                      </Icon>
                    </span>
                    <span className={ACC_CARD_TITLE}>{s.label}</span>
                  </div>
                  <p className={cn('mt-0.5', ACC_CARD_MUTED)} style={{ paddingInlineStart: 30 }}>{s.desc}</p>
                </li>
              );
            })}
          </ul>
        </div>

        <div
          data-onb-builder-ring-col=""
          className={cn(
            'flex shrink-0 items-center justify-center',
            twoCol ? ACC_CARD_DIVIDER_START : ACC_CARD_DIVIDER_ABOVE,
          )}
          style={twoCol ? { paddingInlineStart: 24 } : { paddingTop: 20 }}
        >
          <div data-onb-builder-ring-wrap="" className="shrink-0">
            <LifecycleRing
              view={ringView}
              tune={ONB_RING_TUNE}
              paintOf={onbRingPaint}
              size="full"
              selected={hovered}
              hovered={hovered}
              onHover={setHovered}
            />
          </div>
        </div>
        </div>
      </SectionCard>

      {!hasAgents && (
        <div
          data-onb-no-agents=""
          className="mx-auto flex w-full max-w-[520px] flex-col gap-2 text-left"
        >
          <p className="body-medium text-ui-on-surface-variant">{ACC_ONB_NO_AGENTS_LINE}</p>
          <GetCodeSnippet code={ACC_HV2_EMPTY_COMMAND} language="shell" />
        </div>
      )}
    </div>
  );
};
