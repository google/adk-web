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

// A dataset case's inspector, rendered inline inside an expanded Cases row (or standalone).
// Uses pure left-aligned hierarchy with progressive disclosure and zero empty boilerplate.
import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { ROUTES } from '../../../routes.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import { TR_DIVIDER_BELOW } from '../../../ui/foundation/Divider.tsx';
import { Fact, FactList } from '../../../ui/shared/FactList.tsx';
import { GetCodeSnippet } from '../../../ui/shared/GetCodeSnippet.tsx';
import { SegmentedSwitch } from '../../../ui/shared/SegmentedSwitch.tsx';
import { useReveal } from '../../../ui/shared/Disclosure.tsx';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { EVAL_CODE_STYLE, fill } from '../../../platform/shared/evalFormat.ts';
import { DatasetVersionText } from '../experiments/ExperimentBits.tsx';
import {
  callText,
  effectiveCaseSource,
  extraMetaKeysOf,
  formatMetaScalar,
  nonScalarMetaEntriesOf,
  type DatasetCase,
  type DatasetTurn,
} from './datasetDetailModel.ts';
import {
  ACC_DS_CASE_ADDITIONAL_METADATA,
  ACC_DS_CASE_CONVERSATION,
  ACC_DS_CASE_DETAILS,
  ACC_DS_CASE_EXPECTED_FINAL_STATE,
  ACC_DS_CASE_EXPECTED_TOOLS,
  ACC_DS_CASE_PROMPT,
  ACC_DS_CASE_REFERENCE,
  ACC_DS_CASE_REMOVE_ACTION,
  ACC_DS_CASE_RUBRICS,
  ACC_DS_CASE_SCENARIO,
  ACC_DS_CASE_SPLIT,
  ACC_DS_CASE_SOURCE,
  ACC_DS_CASE_STATE,
  ACC_DS_CASE_TAGS,
  ACC_DS_CASE_TURN,
  ACC_DS_CASE_VERSION,
  ACC_DS_CASE_VIEW_EVALS,
  ACC_DS_CASE_VIEW_FORMATTED,
  ACC_DS_CASE_VIEW_JSON,
} from '../../../copy/eval.ts';

type CaseInspectorMode = 'formatted' | 'json';

const TurnSection: React.FC<{ turn: DatasetTurn; index: number; multi: boolean }> = ({ turn, index, multi }) => (
  <div className={cn('flex flex-col gap-3', multi && index > 0 && 'border-t border-ui-on-surface-low pt-4')}>
    {multi && <h4 className="body-medium-emphasized text-ui-on-surface">{fill(ACC_DS_CASE_TURN, { n: index + 1 })}</h4>}
    {turn.user && (
      <div className="flex flex-col gap-1">
        <span className="body-small text-ui-on-surface-variant">{ACC_DS_CASE_PROMPT}</span>
        <p className="whitespace-pre-wrap body-medium text-ui-on-surface">{turn.user}</p>
      </div>
    )}
    {turn.toolCalls.length > 0 && (
      <div className="flex flex-col gap-1.5">
        <span className="body-small text-ui-on-surface-variant">{ACC_DS_CASE_EXPECTED_TOOLS}</span>
        <div className="flex flex-col gap-1.5">
          {turn.toolCalls.map((call, idx) => (
            <code
              key={`${call.name}-${idx}`}
              style={EVAL_CODE_STYLE}
              className="block w-full overflow-x-auto rounded-small bg-ui-surface px-3 py-2 text-ui-on-surface"
            >
              {callText(call)}
            </code>
          ))}
        </div>
      </div>
    )}
    {turn.response && (
      <div className="flex flex-col gap-1">
        <span className="body-small text-ui-on-surface-variant">{ACC_DS_CASE_REFERENCE}</span>
        <p className="whitespace-pre-wrap body-medium text-ui-on-surface">{turn.response}</p>
      </div>
    )}
    {turn.rubrics.length > 0 && (
      <div className="flex flex-col gap-1">
        <span className="body-small text-ui-on-surface-variant">{ACC_DS_CASE_RUBRICS}</span>
        <ul className="list-disc space-y-1 pl-5 body-medium text-ui-on-surface">
          {turn.rubrics.map((r, idx) => (
            <li key={idx}>{r}</li>
          ))}
        </ul>
      </div>
    )}
  </div>
);

export const DatasetCaseView: React.FC<{
  id: string;
  c: DatasetCase;
  datasetId: string;
  datasetFormat?: string;
  onRemove?: () => void;
}> = ({ id, c, datasetId, datasetFormat, onRemove }) => {
  const navigate = useAppNavigate();
  const [mode, setMode] = useState<CaseInspectorMode>('formatted');
  const source = effectiveCaseSource(c, datasetFormat);
  const scalarMetaKeys = useMemo(() => extraMetaKeysOf([c]), [c]);
  const nonScalarMeta = useMemo(() => nonScalarMetaEntriesOf(c), [c]);
  const populatedTurns = useMemo(
    () => c.turns.filter((t) => Boolean(t.user || t.response || t.toolCalls.length > 0 || t.rubrics.length > 0)),
    [c.turns],
  );
  const hasFacts = Boolean(c.version || c.split || source || c.tags.length > 0 || scalarMetaKeys.length > 0);
  const modeOptions = useMemo(
    () => [
      { id: 'formatted' as const, label: ACC_DS_CASE_VIEW_FORMATTED },
      { id: 'json' as const, label: ACC_DS_CASE_VIEW_JSON },
    ],
    [],
  );

  return (
    <div id={id} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-ui-on-surface-low pb-3">
        {hasFacts ? (
          <FactList layout="inline">
            {c.version && (
              <Fact label={ACC_DS_CASE_VERSION} data={c.version}>
                <DatasetVersionText version={c.version} className="tabular-nums" />
              </Fact>
            )}
            {c.split && <Fact label={ACC_DS_CASE_SPLIT}>{c.split}</Fact>}
            {source && <Fact label={ACC_DS_CASE_SOURCE}>{source}</Fact>}
            {c.tags.length > 0 && <Fact label={ACC_DS_CASE_TAGS}>{c.tags.join(', ')}</Fact>}
            {scalarMetaKeys.map((key) => (
              <Fact key={key} label={key}>
                {formatMetaScalar(c.metadata[key] as string | number | boolean)}
              </Fact>
            ))}
          </FactList>
        ) : (
          <span className="body-small text-ui-on-surface-variant">{c.id}</span>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedSwitch<CaseInspectorMode>
            id={`${id}-mode`}
            label={ACC_DS_CASE_DETAILS}
            options={modeOptions}
            value={mode}
            onChange={setMode}
          />
          <button
            id={`${id}-view-evals`}
            type="button"
            className={ACC_TEXT_ACTION}
            onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, { datasetName: datasetId, task: c.id })}
          >
            {ACC_DS_CASE_VIEW_EVALS}
            <Icon size={18} className="shrink-0 text-ui-on-surface-variant" aria-hidden>
              chevron_right
            </Icon>
          </button>
          {onRemove && (
            <Button
              id={`${id}-remove`}
              type="button"
              variant="on-surface"
              size="ui-small"
              icon={<Icon>delete</Icon>}
              onClick={onRemove}
            >
              {ACC_DS_CASE_REMOVE_ACTION}
            </Button>
          )}
        </div>
      </div>

      {mode === 'json' ? (
        <GetCodeSnippet code={JSON.stringify(c.raw, null, 2)} language="json" label={`${c.id}.json`} bounded />
      ) : (
        <div className="flex flex-col gap-5">
          {populatedTurns.length > 0 && (
            <section aria-label={ACC_DS_CASE_CONVERSATION} className="flex flex-col gap-4">
              {populatedTurns.map((turn, idx) => (
                <TurnSection key={idx} turn={turn} index={idx} multi={populatedTurns.length > 1} />
              ))}
            </section>
          )}

          {c.rubricGroups.length > 0 && (
            <section aria-label={ACC_DS_CASE_RUBRICS} className="flex flex-col gap-2.5 border-t border-ui-on-surface-low pt-4">
              <h4 className="body-small-emphasized text-ui-on-surface-variant">{ACC_DS_CASE_RUBRICS}</h4>
              <div className="flex flex-col gap-3">
                {c.rubricGroups.map((group) => (
                  <div key={group.name} className="flex flex-col gap-1">
                    <span className="body-small text-ui-on-surface-variant">{group.name}</span>
                    <ul className="list-disc space-y-1 pl-5 body-medium text-ui-on-surface">
                      {group.rubrics.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}

          {c.finalState !== undefined && (
            <GetCodeSnippet
              code={JSON.stringify(c.finalState, null, 2)}
              language="json"
              label={ACC_DS_CASE_EXPECTED_FINAL_STATE}
              bounded
            />
          )}

          {c.initialState && (
            <GetCodeSnippet
              code={JSON.stringify(c.initialState, null, 2)}
              language="json"
              label={ACC_DS_CASE_STATE}
              bounded
            />
          )}

          {c.userScenario && (
            <GetCodeSnippet
              code={JSON.stringify(c.userScenario, null, 2)}
              language="json"
              label={ACC_DS_CASE_SCENARIO}
              bounded
            />
          )}

          {nonScalarMeta.length > 0 && (
            <GetCodeSnippet
              code={JSON.stringify(Object.fromEntries(nonScalarMeta), null, 2)}
              language="json"
              label={ACC_DS_CASE_ADDITIONAL_METADATA}
              bounded
            />
          )}
        </div>
      )}
    </div>
  );
};

export const CaseDetailRow: React.FC<{
  id: string;
  open: boolean;
  colSpan: number;
  divider: boolean;
  c: DatasetCase;
  datasetId: string;
  datasetFormat?: string;
  onRemove?: () => void;
}> = ({ id, open, colSpan, divider, c, datasetId, datasetFormat, onRemove }) => {
  const reveal = useReveal('quick');
  return (
    <AnimatePresence initial={false}>
      {open && (
        <tr id={`${id}-detail`} className={cn(divider && TR_DIVIDER_BELOW)}>
          <td colSpan={colSpan} className="px-0 pb-4 pt-1">
            <motion.div {...reveal} className={cn(reveal.className, 'w-0 min-w-full')}>
              <div className="rounded-medium bg-ui-surface-dim px-4 py-4">
                <DatasetCaseView id={id} c={c} datasetId={datasetId} datasetFormat={datasetFormat} onRemove={onRemove} />
              </div>
            </motion.div>
          </td>
        </tr>
      )}
    </AnimatePresence>
  );
};
