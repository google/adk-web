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

import { describe, expect, it } from 'vitest';
import { HubError, type AgentActionSpec, type AgentRow } from '../../../hub/index.ts';
import {
  actionFailure,
  asksForApprovals,
  choiceLabel,
  confirmQuestion,
  decisionsOf,
  dialogParams,
  hasActions,
  initialParamValues,
  isApprovalAction,
  isMultiChoice,
  isParamEnabled,
  missingParams,
  needsDialog,
  paramBody,
  paramWarnings,
  primaryAction,
  textProblem,
  waitingItems,
  type ApprovalAction,
} from '../../../platform/fleet/agentActionsModel.ts';
import { sinceTime } from '../../../platform/core/format.ts';

const spec = (over: Partial<AgentActionSpec> = {}): AgentActionSpec => ({ extension: 'substrate', id: 'open', title: 'Open', destructive: false, result: 'url', params: [], ...over });

describe('agent actions model', () => {
  it("finds the row's primary action, the first one marked, and none when nothing is", () => {
    expect(primaryAction([spec(), spec({ id: 'end' })])).toBeNull();
    expect(primaryAction([spec(), spec({ id: 'new', primary: true }), spec({ id: 'other', primary: true })])?.id).toBe('new');
  });

  it('asks the hook for any row with a fleet, the group row too: the hook decides what fits', () => {
    const row: AgentRow = { agent: 'a', target: 'substrate', where: 'p/z/c/n', state: 'asleep', you_can: [], stage: 'Dev' };
    expect(hasActions({ ...row })).toBe(false);
    expect(hasActions({ ...row, fleet: 'p/z/c/n', kind: 'fleet' })).toBe(true);
    expect(hasActions({ ...row, fleet: 'p/z/c/n', kind: 'group' })).toBe(true);
    expect(hasActions({ ...row, fleet: 'p/z/c/n' })).toBe(true);
  });

  it('asks first for a destructive action and one with parameters, and runs a plain one at once', () => {
    expect(needsDialog(spec())).toBe(false);
    expect(needsDialog(spec({ destructive: true }))).toBe(true);
    expect(needsDialog(spec({ params: [{ name: 'approval', choices: ['a'] }] }))).toBe(true);
    // A parameter with neither choices nor text is not typed in: it asks nothing, needs nothing and sends nothing.
    const free = spec({ params: [{ name: 'note', required: true }] });
    expect(needsDialog(free)).toBe(false);
    expect(missingParams(free, {})).toEqual([]);
  });

  it('asks for a text parameter in the dialog and holds the run until a required one has a value', () => {
    const text = spec({ params: [{ name: 'reason', required: true, text: true, max_length: 80 }, { name: 'note', text: true }] });
    expect(needsDialog(text)).toBe(true);
    expect(dialogParams(text).map((p) => p.name)).toEqual(['reason', 'note']);
    expect(missingParams(text, {})).toEqual(['reason']);
    expect(missingParams(text, { reason: 'lunch' })).toEqual([]);
  });

  it('checks a text value against the hook’s length and pattern, in the hint’s words when it has one', () => {
    const NAME = { name: 'name', text: true, max_length: 31, pattern: '[a-z0-9][a-z0-9-]{0,30}', hint: 'lowercase letters, digits and hyphens' };
    expect(textProblem(NAME, 'ana-1')).toBeNull();
    // Empty is the required check's business: nothing to say yet.
    expect(textProblem(NAME, '')).toBeNull();
    expect(textProblem(NAME, 'Ana')).toBe('Must be lowercase letters, digits and hyphens.');
    expect(textProblem(NAME, '-ana')).toBe('Must be lowercase letters, digits and hyphens.');
    // The pattern matches the whole value, as core does.
    expect(textProblem({ ...NAME, max_length: 100 }, 'a'.repeat(40))).toBe('Must be lowercase letters, digits and hyphens.');
    expect(textProblem(NAME, 'a'.repeat(32))).toBe('Must be at most 31 characters.');
    expect(textProblem({ name: 'x', text: true, pattern: '[a-z]+' }, 'A')).toBe('Must match [a-z]+.');
    // A pattern the browser can't compile is left to core.
    expect(textProblem({ name: 'x', text: true, pattern: '[' }, 'anything')).toBeNull();
    expect(textProblem({ name: 'x', text: true }, 'x'.repeat(1025))).toBe('Must be at most 1024 characters.');
    // Length in characters, as core counts it: an emoji is one.
    expect(textProblem({ name: 'x', text: true, max_length: 2 }, '😀😀')).toBeNull();
    expect(textProblem({ name: 'x', text: true, max_length: 2 }, '😀😀😀')).toBe('Must be at most 2 characters.');
    // More than one open-ended or ranged repeat could backtrack in the browser: core alone checks it.
    expect(textProblem({ name: 'x', text: true, pattern: '[a-z]+[0-9]*' }, 'A')).toBeNull();
    expect(textProblem({ name: 'x', text: true, pattern: 'a?b{2,3}' }, 'c')).toBeNull();
    // Fixed repeats, and quantifier characters in a class or escaped, are not counted.
    expect(textProblem({ name: 'x', text: true, pattern: '\\d{4}-\\d{2}[?*+]\\+?' }, '2026-11')).toBe('Must match \\d{4}-\\d{2}[?*+]\\+?.');
    // A picked choice is never checked as text.
    expect(textProblem({ name: 'approval', choices: ['ap-1'] }, 'ap-1')).toBeNull();
  });

  it('initializes param defaults (string and multi-choice array), checks multi-choice, and surfaces choice warnings', () => {
    const grant = spec({
      id: 'grant-google-access',
      result: 'url',
      same_tab: true,
      params: [
        {
          name: 'presets',
          required: true,
          multi: true,
          choices: ['storage-read', 'bigquery-read', 'everything'],
          default: ['storage-read', 'bigquery-read'],
          warnings: { everything: 'Bypasses gateway budgets.' },
        },
        { name: 'buckets', text: true, default: 'my-bucket' },
      ],
    });
    expect(isMultiChoice(grant.params[0])).toBe(true);
    expect(isMultiChoice(grant.params[1])).toBe(false);
    expect(initialParamValues(grant)).toEqual({ presets: 'storage-read,bigquery-read', buckets: 'my-bucket' });
    expect(initialParamValues(grant, { presets: 'everything' })).toEqual({ presets: 'everything', buckets: 'my-bucket' });
    expect(paramWarnings(grant.params[0], 'storage-read,bigquery-read')).toEqual([]);
    expect(paramWarnings(grant.params[0], 'storage-read,everything')).toEqual(['Bypasses gateway budgets.']);
  });

  it('checks enabled_when against current dialog values and skips disabled required params', () => {
    const buckets = {
      name: 'google_buckets',
      text: true,
      required: true,
      enabled_when: { google_storage: ['read', 'write'], google_bigquery: ['off'], google_other: ['off'] },
    };
    const action = spec({
      id: 'google-access',
      params: [
        { name: 'google_storage', choices: ['off', 'read', 'write'], default: 'off' },
        { name: 'google_bigquery', choices: ['off', 'read', 'write'], default: 'off' },
        { name: 'google_other', choices: ['off', 'on'], default: 'off' },
        buckets,
      ],
    });
    expect(isParamEnabled(buckets, { google_storage: 'off', google_bigquery: 'off', google_other: 'off' })).toBe(false);
    expect(isParamEnabled(buckets, { google_storage: 'read', google_bigquery: 'read', google_other: 'off' })).toBe(false);
    expect(isParamEnabled(buckets, { google_storage: 'read', google_bigquery: 'off', google_other: 'on' })).toBe(false);
    expect(isParamEnabled(buckets, { google_storage: 'read', google_bigquery: 'off', google_other: 'off' })).toBe(true);
    expect(missingParams(action, { google_storage: 'off', google_bigquery: 'off', google_other: 'off' })).toEqual([]);
    expect(missingParams(action, { google_storage: 'read', google_bigquery: 'off', google_other: 'off' })).toEqual(['google_buckets']);
  });

  it('handles a potentially backtracking pattern on long input without failing', () => {
    expect(textProblem({ name: 'x', text: true, pattern: 'a*a*a*a*a*b' }, 'a'.repeat(1024))).toBeNull();
  });

  it('asks the hub’s question, else a plain one, and only for a destructive action', () => {
    expect(confirmQuestion(spec({ destructive: true, confirm: 'End elia? This deletes its workspace.' }), 'elia')).toBe('End elia? This deletes its workspace.');
    expect(confirmQuestion(spec({ destructive: true, title: 'End' }), 'elia')).toBe('End elia? This can’t be undone.');
    expect(confirmQuestion(spec({ confirm: 'ignored' }), 'elia')).toBeNull();
  });

  it('lists the required parameters still empty, and sends only those with a value', () => {
    const action = spec({ params: [{ name: 'approval', required: true, choices: ['a'] }, { name: 'note' }] });
    expect(missingParams(action, {})).toEqual(['approval']);
    expect(missingParams(action, { approval: 'a' })).toEqual([]);
    expect(paramBody({ approval: 'a', note: '' })).toEqual({ approval: 'a' });
  });

  it.each([
    [new HubError('x', 403, 'writes_refused'), /team instance runs no actions/, false],
    [new HubError('Only the owner may.', 403, 'forbidden'), /^You can’t End elia\. Only the owner may\.$/, false],
    [new HubError('x', 400, 'unknown_action'), /no longer offers End/, true],
    [new HubError('approval is not one of a, b', 400, 'bad_param'), /needs a valid value\. approval is not one of a, b/, false],
    [new HubError('no such agent', 404, 'not_found'), /no agent elia any more\. no such agent/, true],
    [new HubError('elia is awake', 409, 'conflict'), /changed before End could run\. elia is awake/, true],
    // An agent on an older build that must move first: nothing changed, so nothing to read again.
    [new HubError('Use Move to latest.', 409, 'needs_update'), /^Update elia before End\. Use Move to latest\.$/, false],
    [new HubError('console said no', 502, 'action_failed'), /End failed\. console said no/, false],
    [new HubError('x', 504, 'command_timeout'), /End timed out\. Check elia, then try again\./, false],
    [new HubError('GET failed', 0, 'network'), /End didn’t finish\. GET failed/, false],
    [new Error('boom'), /End didn’t finish\. boom/, false],
  ])('words %o', (err, message, refresh) => {
    expect(actionFailure(err, { title: 'End' }, 'elia')).toEqual({ message: expect.stringMatching(message), refresh });
  });
});

describe('approval actions', () => {
  const FLEET = 'p/z/c/n';
  const row = (agent: string, over: Partial<AgentRow> = {}): AgentRow & { fleet: string } => ({
    agent,
    target: 'substrate',
    extension: 'substrate',
    where: FLEET,
    fleet: FLEET,
    state: 'asleep',
    you_can: ['view'],
    stage: 'Dev',
    ...over,
  });
  const approve = (waiting: { id: string; title: string; since: number }[], over: Partial<AgentActionSpec> = {}): ApprovalAction => ({
    ...spec({
      id: 'approve',
      title: 'Approve',
      result: 'state',
      params: [
        { name: 'approval', required: true, choices: waiting.map((w) => w.id) },
        { name: 'decision', required: true, choices: ['allow', 'deny'] },
      ],
      ...over,
    }),
    kind: 'approval',
    waiting,
  });

  it('knows an approval action by its kind and its waiting list, and nothing else', () => {
    expect(isApprovalAction(approve([{ id: 'a', title: 'Write', since: 1 }]))).toBe(true);
    expect(isApprovalAction(spec({ id: 'approve', params: [{ name: 'approval', choices: ['a'] }] }))).toBe(false);
    expect(isApprovalAction(spec({ kind: 'approval' }))).toBe(false);
  });

  it('asks only rows with a fleet whose extension says approvals wait there', () => {
    expect(asksForApprovals(row('a', { approvals_waiting: 2 }))).toBe(true);
    expect(asksForApprovals(row('a', { approvals_waiting: 0, attention: '1 approval waiting' }))).toBe(false);
    expect(asksForApprovals(row('a', { attention: true }))).toBe(false);
    expect(asksForApprovals({ ...row('a', { approvals_waiting: 1 }), fleet: undefined })).toBe(false);
  });

  it('lists every waiting approval once, oldest first, with its row and action', () => {
    const a = row('task-1');
    const b = row('reviewer');
    const items = waitingItems([
      { row: a, actions: [spec(), approve([{ id: 'ap2', title: 'Run git push', since: 20 }, { id: 'ap1', title: 'Write REVIEW.md', since: 10 }])] },
      // The same approval listed twice (a hook that matched it to two rows): shown once, on the first.
      { row: b, actions: [approve([{ id: 'ap1', title: 'Write REVIEW.md', since: 10 }])] },
      // Another extension's action on the row is not the row's own.
      { row: a, actions: [approve([{ id: 'x', title: 'X', since: 1 }], { extension: 'other' })] },
    ]);
    expect(items.map((i) => [i.row.agent, i.approval.id, i.approval.title])).toEqual([
      ['task-1', 'ap1', 'Write REVIEW.md'],
      ['task-1', 'ap2', 'Run git push'],
    ]);
  });

  it('offers the decisions the hook lists, Approve before Deny', () => {
    expect(decisionsOf(approve([{ id: 'a', title: 'x', since: 1 }]))).toEqual(['allow', 'deny']);
    const denyOnly = approve([{ id: 'a', title: 'x', since: 1 }]);
    denyOnly.params[1] = { name: 'decision', required: true, choices: ['deny'] };
    expect(decisionsOf(denyOnly)).toEqual(['deny']);
  });

  it("labels an approval's choices with what waits and the decisions in words, and any other choice as sent", () => {
    const act = approve([{ id: 'ap1', title: 'Write REVIEW.md', since: 1 }]);
    expect(choiceLabel(act, 'approval', 'ap1')).toBe(`Write REVIEW.md (waiting since ${sinceTime(1)})`);
    expect(choiceLabel(act, 'decision', 'allow')).toBe('Approve');
    expect(choiceLabel(act, 'decision', 'deny')).toBe('Deny');
    expect(choiceLabel(spec({ params: [{ name: 'decision', choices: ['allow'] }] }), 'decision', 'allow')).toBe('allow');
    expect(choiceLabel(spec(), 'template', 'adk')).toBe('adk');
  });
});

describe('since when an approval waits', () => {
  const at = (iso: string) => Date.parse(iso) / 1000;
  it('says a time of day today, and the day too before today', () => {
    const now = Date.parse('2026-11-06T15:00:00');
    expect(sinceTime(at('2026-11-06T09:05:00'), now)).toBe(new Date(at('2026-11-06T09:05:00') * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }));
    expect(sinceTime(at('2026-11-04T09:05:00'), now)).toMatch(/^Nov 4, /);
  });
});
