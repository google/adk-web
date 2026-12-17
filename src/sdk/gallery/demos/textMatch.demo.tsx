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

import React, { useEffect, useMemo, useState } from 'react';
import {
  SDK_DEMO_TEXT_AGENTS,
  SDK_DEMO_TEXT_COMPOSER_LABEL,
  SDK_DEMO_TEXT_COMPOSER_PLACEHOLDER,
  SDK_DEMO_TEXT_HINT,
  SDK_DEMO_TEXT_MODE_GROUP,
  SDK_DEMO_TEXT_MODES,
  SDK_DEMO_TEXT_NOTHING_SENT,
  SDK_DEMO_TEXT_RESULTS_LABEL,
  SDK_DEMO_TEXT_SEARCH_LABEL,
  SDK_DEMO_TEXT_SEARCH_PLACEHOLDER,
  SDK_DEMO_TEXT_SENT_LABEL,
  SDK_DEMO_TEXT_TITLE,
  sdkDemoTextCount,
} from '../../../copy/sdkText.ts';
import { createResultAnnouncer, filterItems } from '../../core/text/fuzzy.ts';
import { createCommittedInput } from '../../core/text/committedInput.ts';
import { handleEnterKey } from '../../core/text/enterKey.ts';
import { inputHintProps } from '../../core/text/inputHints.ts';
import { matchSegments, type MatchMode } from '../../core/text/match.ts';
import { useInputHistory } from '../../react/useInputHistory.ts';
import type { SdkDemo } from '../registry.ts';

const MODES = Object.keys(SDK_DEMO_TEXT_MODES) as (keyof typeof SDK_DEMO_TEXT_MODES)[];
const AGENTS = SDK_DEMO_TEXT_AGENTS.map((name, index) => ({ id: `agent-${index}`, name }));

const FIELD =
  'h-9 w-full rounded-small border border-ui-on-surface-low bg-transparent px-3 body-medium text-ui-on-surface placeholder:text-ui-on-surface-variant focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const TEXTAREA =
  'min-h-[72px] w-full resize-none rounded-small border border-ui-on-surface-low bg-transparent px-3 py-2 body-medium text-ui-on-surface placeholder:text-ui-on-surface-variant focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const MARK = 'rounded-extra-small bg-ui-accent-container text-ui-on-surface';

/** Search with highlights: accents, ß, CJK word starts, emoji clusters and a typo; the filter waits for IME commits. */
const SearchDemo: React.FC = () => {
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<MatchMode>('fuzzy');
  const [committed] = useState(() => createCommittedInput({ onCommit: (value) => setQuery(value) }));
  const [announcer] = useState(() => createResultAnnouncer());
  const results = useMemo(() => filterItems(AGENTS, query, { text: (agent) => agent.name, mode }), [query, mode]);

  useEffect(() => {
    if (query.trim()) announcer.update({ count: results.length, first: results[0]?.item.name });
    else announcer.cancel();
  }, [announcer, query, results]);
  useEffect(() => () => announcer.destroy(), [announcer]);

  return (
    <div className="flex flex-col gap-3" data-sdk-part="text-match-search">
      <input
        type="text"
        aria-label={SDK_DEMO_TEXT_SEARCH_LABEL}
        placeholder={SDK_DEMO_TEXT_SEARCH_PLACEHOLDER}
        className={FIELD}
        {...inputHintProps('search')}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          committed.input(event, event.target.value);
        }}
        onCompositionStart={() => committed.compositionStart()}
        onCompositionEnd={(event) => committed.compositionEnd(event, event.currentTarget.value)}
      />
      <div role="group" aria-label={SDK_DEMO_TEXT_MODE_GROUP} className="flex flex-wrap gap-2">
        {MODES.map((name) => (
          <button key={name} type="button" className={TOGGLE} aria-pressed={mode === name} onClick={() => setMode(name)}>
            {SDK_DEMO_TEXT_MODES[name]}
          </button>
        ))}
      </div>
      <p className="body-small text-ui-on-surface-variant">{sdkDemoTextCount(results.length, AGENTS.length)}</p>
      <ul aria-label={SDK_DEMO_TEXT_RESULTS_LABEL} className="flex w-80 flex-col gap-1">
        {results.map((result) => (
          <li key={result.item.id} data-sdk-part="text-match-result" className="body-medium text-ui-on-surface">
            {matchSegments(result.item.name, result.ranges).map((segment, index) =>
              segment.match ? (
                <mark key={index} className={MARK}>
                  {segment.text}
                </mark>
              ) : (
                <span key={index}>{segment.text}</span>
              ),
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

/** A composer: Enter sends (never on an IME confirm), Shift+Enter adds a line, ArrowUp brings back what was sent. */
const ComposerDemo: React.FC = () => {
  const [sent, setSent] = useState<string[]>([]);
  const field = useInputHistory({ recall: 'unedited' });
  return (
    <div className="flex flex-col gap-2" data-sdk-part="text-match-composer">
      <textarea
        aria-label={SDK_DEMO_TEXT_COMPOSER_LABEL}
        placeholder={SDK_DEMO_TEXT_COMPOSER_PLACEHOLDER}
        className={TEXTAREA}
        {...inputHintProps('message')}
        {...field.inputProps}
        onKeyDown={(event) => {
          if (field.onKeyDown(event)) return;
          handleEnterKey(event, {
            policy: 'composer',
            submit: () => {
              if (!field.value.trim()) return;
              setSent((list) => [...list, field.value]);
              field.push();
              field.setValue('');
            },
          });
        }}
      />
      <p className="body-small text-ui-on-surface-variant">{SDK_DEMO_TEXT_HINT}</p>
      <ul aria-label={SDK_DEMO_TEXT_SENT_LABEL} className="flex flex-col gap-1">
        {sent.length ? (
          sent.map((message, index) => (
            <li key={index} className="whitespace-pre-wrap body-small text-ui-on-surface">
              {message}
            </li>
          ))
        ) : (
          <li className="body-small text-ui-on-surface-variant">{SDK_DEMO_TEXT_NOTHING_SENT}</li>
        )}
      </ul>
    </div>
  );
};

export const TextMatchDemo: React.FC = () => (
  <div className="flex flex-wrap gap-10">
    <SearchDemo />
    <div className="w-80">
      <ComposerDemo />
    </div>
  </div>
);

export const demo: SdkDemo = {
  id: 'text-match',
  kind: 'behavior',
  family: 'text',
  title: SDK_DEMO_TEXT_TITLE,
  helpers: ['filterItems', 'matchSegments', 'fuzzyScore', 'createCommittedInput', 'inputHints', 'createInputHistory', 'handleEnterKey', 'useInputHistory'],
  Component: TextMatchDemo,
};
