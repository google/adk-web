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

// A container or page treatment check passed a page that held an owner
// root and a hand-built copy beside it, because it read pattern roots only. It now finds the copy: an element that
// matches the contract's `copy` selector outside every root of the pattern, with no `data-sdk-*` mark of an SDK owner.
// The test marked "failed before" passed the copy on the earlier code.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Split } from '../../patterns/split/Split.tsx';
import { splitTreatment } from '../../patterns/split/treatment.ts';
import { auditTreatments, checkTreatment, findCopies, type TreatmentContract } from '../treatment.ts';

// Test fixtures, not product copy.
const T = { edge: 'Resize the list', list: 'List', detail: 'Detail', hand: 'Drag to resize' };
// What makes an element a resize edge: a separator a keyboard reaches (the WAI-ARIA window splitter).
const split = { ...splitTreatment, copy: '[role="separator"][tabindex]' } satisfies TreatmentContract;

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const mount = (beside = '') =>
  render(
    <div id="page">
      <Split id="s" label={T.edge} primary={T.list} secondary={T.detail} min={200} max={480} defaultSize={280} />
      <div dangerouslySetInnerHTML={{ __html: beside }} />
    </div>,
  );
const page = () => document.getElementById('page') as HTMLElement;
const copyIds = (results: { id: string }[]) => results.filter((r) => r.id.endsWith('/copy')).map((r) => r.id);

describe('P3-12: a treatment check fails a hand-built copy beside the owner', () => {
  it('the owner alone passes: no copy found on a page with one Split', () => {
    mount();
    expect(findCopies(page(), split)).toEqual([]);
    expect(copyIds(checkTreatment(page(), split).failures)).toEqual([]);
    const audit = auditTreatments(page(), [{ name: 'splitTreatment', contract: split }]);
    expect(audit.copies).toEqual([]);
  });

  it('fails a hand-built splitter beside a Split, in checkTreatment and auditTreatments (failed before: both passed)', () => {
    mount(`<div role="separator" tabindex="0" aria-orientation="vertical" title="${T.hand}" class="w-3 bg-ui-surface-dim cursor-col-resize"></div>`);
    const report = checkTreatment(page(), split);
    expect(report.passed).toBe(false);
    expect(copyIds(report.failures)).toEqual(['split/copy']);
    expect(report.copies[0]?.element?.getAttribute('title')).toBe(T.hand);
    const audit = auditTreatments(page(), [{ name: 'splitTreatment', contract: split }]);
    expect(audit.passed).toBe(false);
    expect(audit.copies).toHaveLength(1);
    expect(copyIds(audit.contracts[0]!.failures)).toEqual(['split/copy']);
  });

  it('leaves an edge an SDK hook rendered (a product edge on useResize carries data-sdk-resize)', () => {
    mount(`<div role="separator" tabindex="0" data-sdk-resize="" aria-orientation="vertical"></div>`);
    expect(findCopies(page(), split)).toEqual([]);
    expect(checkTreatment(page(), split).passed).toBe(true);
  });

  it('a contract with no copy selector looks for no copy', () => {
    mount(`<div role="separator" tabindex="0" title="${T.hand}"></div>`);
    const { copy: _copy, ...noCopy } = splitTreatment;
    expect(findCopies(page(), noCopy)).toEqual([]);
  });

  it('the split contract names the copy selector itself (K4 request 2, wave 4 integrator)', () => {
    expect(splitTreatment.copy).toBe(split.copy);
    mount(`<div role="separator" tabindex="0" title="${T.hand}"></div>`);
    expect(copyIds(findCopies(page(), splitTreatment))).toEqual(['split/copy']);
  });

  it('a root checked alone is not asked about its neighbours', () => {
    mount(`<div role="separator" tabindex="0" title="${T.hand}"></div>`);
    const root = document.getElementById('s') as HTMLElement;
    expect(checkTreatment(root, split).copies).toEqual([]);
  });
});
