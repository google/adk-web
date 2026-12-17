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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEPT_ROWS_KEY, saveKeptRows } from '../../../hub/lastGoodRows.ts';
import { fakeIndexedDb } from '../../../hub/__tests__/fakeIndexedDb.ts';
import { forgetKeptEvalRunsDb, loadKeptEvalRuns, saveKeptEvalRuns } from '../../../hub/keptEvalRuns.ts';
import type { EvalRunListDoc } from '../../../hub/index.ts';
import { signOutOfTeamInstance } from '../signOut.ts';

describe('signOutOfTeamInstance', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    document.body.innerHTML = '';
  });

  it('drops the rows kept for the person, so whoever signs in next on this tab never sees them', async () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => undefined);
    saveKeptRows('ann@example.com', { 'substrate\u0000p/z/c/n': [{ agent: 'bob-agent', target: 'substrate', where: 'p/z/c/n', state: 'awake', you_can: ['view'], stage: 'Dev' }] });

    signOutOfTeamInstance();

    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(sessionStorage.getItem(KEPT_ROWS_KEY)).toBeNull();
  });

  it('clears the kept eval run lists and rows right before the form posts, and keeps nothing saved after it starts', async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal('indexedDB', idb);
    forgetKeptEvalRunsDb();
    const who = { origin: 'https://hub.example', email: 'ann@example.com' };
    const list = { schema: 'eval-runs-list/v1', agent: 'a', runs: [] } as unknown as EvalRunListDoc;
    await saveKeptEvalRuns(who, 'a', undefined, list);
    saveKeptRows('ann@example.com', { x: [] });
    let atSubmit: unknown[] = [];
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {
      atSubmit = [sessionStorage.getItem(KEPT_ROWS_KEY), idb.stores.get('eval-runs')!.size, idb.stores.get('eval-runs-meta')!.size];
    });

    signOutOfTeamInstance();
    await saveKeptEvalRuns(who, 'b', undefined, list);
    await vi.waitFor(() => expect(atSubmit).toEqual([null, 0, 0]));
    expect(await loadKeptEvalRuns(who, 'b')).toBeNull();
    vi.unstubAllGlobals();
    forgetKeptEvalRunsDb();
  });
});
