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

import { afterEach, describe, expect, it } from 'vitest';
import { setSdkStrict } from '../../kernel/dev.ts';
import {
  figureRepeatsHeaderUnit,
  redundantHoverBulletReason,
  redundantSubtextReason,
  repeatsFigure,
  restTextOf,
  sanitizeRedundantSubtext,
  stripLeadingFigure,
  stripRedundantFigureUnit,
  type RestText,
} from '../restText.ts';

afterEach(() => {
  setSdkStrict(false);
});

describe('restTextOf (`[provenance in hover]`, `[figure subtext no repeat]`)', () => {
  it('joins the change, the context and the counts in that order, and drops empty parts', () => {
    expect(restTextOf({ counts: ['343 agents', 'top agent 16%'] })).toBe('343 agents, top agent 16%');
    expect(restTextOf({ context: 'of 358 agents', change: 'Up 2%', counts: [null, '', ' ', false, undefined, '3 runs'] })).toBe(
      'Up 2%, of 358 agents, 3 runs',
    );
    expect(restTextOf({})).toBe('');
  });

  it('has no field for a basis, a window or a coverage: those are the hover card builder\'s', () => {
    // @ts-expect-error a rest line takes no basis
    const basis: RestText = { basis: 'Estimated · list price' };
    // @ts-expect-error a rest line takes no window
    const window: RestText = { window: 'Last 7 days' };
    // @ts-expect-error a rest line takes no coverage
    const coverage: RestText = { coverage: '343 of 354 agents measured' };
    expect([basis, window, coverage].map((t) => restTextOf(t))).toEqual(['', '', '']);
  });

  it('detects redundant leading figures while allowing denominators, sub-counts, and distinct contexts', () => {
    // Violations
    expect(repeatsFigure('2', '2 agents with issues')).toBe(true);
    expect(repeatsFigure('1', '1 agent with issues')).toBe(true);
    expect(repeatsFigure('3', '3 approvals waiting')).toBe(true);
    expect(repeatsFigure('2', '2 in last 7 days')).toBe(true);
    expect(repeatsFigure('42', '42 finished')).toBe(true);
    expect(repeatsFigure('3', '3 GCP projects · 8 active targets')).toBe(true);
    expect(repeatsFigure('1,200', '1,200 agents with issues')).toBe(true);
    expect(repeatsFigure('1,200', '1200 agents with issues')).toBe(true);
    expect(repeatsFigure('$4.10', '$4.10 of the $20.00 daily cap per person.')).toBe(true);
    expect(repeatsFigure('2', '2 of 5')).toBe(true);
    expect(repeatsFigure('5.1 s', '5.1 s average')).toBe(true);
    expect(repeatsFigure('97.4%', '97.4% of runs')).toBe(true);
    expect(repeatsFigure('0.94', '94% passed, threshold 0.80')).toBe(true);
    expect(repeatsFigure('0.98', '98% passed, threshold 0.80')).toBe(true);
    expect(repeatsFigure('1.00', '100% passed')).toBe(true);
    expect(repeatsFigure('Healthy', 'Healthy')).toBe(true);

    // Legitimate non-redundant subtexts
    expect(repeatsFigure('0.88', '75% passed, threshold 1.00')).toBe(false);
    expect(repeatsFigure('1', '100% healthy')).toBe(false);
    expect(repeatsFigure('0', '0% errors')).toBe(false);
    expect(repeatsFigure('2', 'agents with issues')).toBe(false);
    expect(repeatsFigure('1', 'agent with issues')).toBe(false);
    expect(repeatsFigure('4', 'of 4 agents')).toBe(false);
    expect(repeatsFigure('4', 'Of 4 cloud agents')).toBe(false);
    expect(repeatsFigure('$20.00', 'of $20.00')).toBe(false);
    expect(repeatsFigure('2', 'in 2 projects')).toBe(false);
    expect(repeatsFigure('5', '2 in last 7 days')).toBe(false);
    expect(repeatsFigure('42', '38 finished')).toBe(false);
    expect(repeatsFigure('3', '2 agents with issues · 1 approval waiting')).toBe(false);
    expect(repeatsFigure('2', '20 agents')).toBe(false);
    expect(repeatsFigure('2', '2% of requests')).toBe(false);
    expect(repeatsFigure('2%', '2 agents')).toBe(false);
    expect(repeatsFigure('2', '2nd run')).toBe(false);
    expect(repeatsFigure('2', '2d ago')).toBe(false);
    expect(repeatsFigure('2', '2-step flow')).toBe(false);
    expect(repeatsFigure('\u2013', '\u2013')).toBe(false);
    expect(repeatsFigure('5.1 s', '240 of 343 agents')).toBe(false);
  });

  it('strips a redundant leading figure cleanly and warns in strict SDK mode via restTextOf', () => {
    expect(stripLeadingFigure('2', '2 agents with issues')).toBe('agents with issues');
    expect(stripLeadingFigure('1', '1 agent with issues')).toBe('agent with issues');
    expect(stripLeadingFigure('2', 'of 5')).toBe('of 5');
    expect(stripLeadingFigure('2', '2')).toBe('');

    setSdkStrict(true);
    expect(() => restTextOf({ figure: '2', context: 'agents with issues' })).not.toThrow();
    expect(() => restTextOf({ figure: '4', context: 'of 4 agents' })).not.toThrow();
    expect(() => restTextOf({ figure: '2', context: '2 agents with issues' })).toThrow(/\[figure subtext no repeat\]/);
    expect(() => restTextOf({ title: 'Turns (24 h)', figure: '5,215', context: '5193 ok · 22 failed' })).toThrow(/\[figure subtext no redundant\]/);
    expect(() => restTextOf({ title: 'People reached (24 h)', figure: '1,252', context: 'Across every channel' })).toThrow(/\[figure subtext no redundant\]/);
    expect(() => restTextOf({ title: 'Undelivered replies (24 h)', figure: '0', context: 'Every reply delivered' })).toThrow(/\[figure subtext no redundant\]/);
  });

  it('detects and strips counted units repeated from the card header (`[figure unit no header repeat]`)', () => {
    expect(figureRepeatsHeaderUnit('People reached (24 h)', '1,252 people')).toBe('people');
    expect(figureRepeatsHeaderUnit('People reached (24 h)', '1,252', 'people')).toBe('people');
    expect(figureRepeatsHeaderUnit('People reached (24 h)', '1', 'person')).toBe('person');
    expect(figureRepeatsHeaderUnit('Published agents', '3 agents')).toBe('agents');
    expect(figureRepeatsHeaderUnit('Published agents', '1', 'agent')).toBe('agent');
    expect(figureRepeatsHeaderUnit('Turns (24 h)', '5,215', 'turns')).toBe('turns');
    expect(figureRepeatsHeaderUnit('Undelivered replies (24 h)', '0', 'replies')).toBe('replies');
    expect(figureRepeatsHeaderUnit('Undelivered replies (24 h)', '1 reply')).toBe('reply');

    // Non-redundant units and measurement suffixes stay intact.
    expect(figureRepeatsHeaderUnit('First reply', '1.3 s', 'p50')).toBeNull();
    expect(figureRepeatsHeaderUnit('p95 latency', '5.1 s')).toBeNull();
    expect(figureRepeatsHeaderUnit('Pass rate', '92', '%')).toBeNull();
    expect(figureRepeatsHeaderUnit('Active reach', '353', 'users')).toBeNull();
    expect(figureRepeatsHeaderUnit('Runs read, last 7 days', '48.2K')).toBeNull();
    expect(figureRepeatsHeaderUnit('Model', 'gemini-2.5-pro')).toBeNull();

    expect(stripRedundantFigureUnit('People reached (24 h)', '1,252', 'people')).toEqual({ value: '1,252' });
    expect(stripRedundantFigureUnit('People reached (24 h)', '1,252 people')).toEqual({ value: '1,252' });
    expect(stripRedundantFigureUnit('Published agents', '3', 'agents')).toEqual({ value: '3' });
    expect(stripRedundantFigureUnit('First reply', '1.3 s', 'p50')).toEqual({ value: '1.3 s', unit: 'p50' });
    expect(stripRedundantFigureUnit('Pass rate', '92', '%')).toEqual({ value: '92', unit: '%' });
    expect(stripRedundantFigureUnit('Active reach', '353', 'users')).toEqual({ value: '353', unit: 'users' });
  });

  it('detects redundant subtexts and redundant hover bullets while keeping valid context and provenance (`[figure subtext no redundant]`)', () => {
    // Violations in subtext (exact cases)
    expect(redundantSubtextReason('Published agents', '3', '3 reachable now')).toBe('repeats-figure');
    expect(redundantSubtextReason('Published agents', '3 agents', '3 reachable now')).toBe('repeats-figure');
    expect(redundantSubtextReason('Turns (24 h)', '5,215', '5193 ok · 22 failed')).toBe('outcome-partition');
    expect(redundantSubtextReason('Turns (24 h)', '1,470', '1461 ok · 9 failed')).toBe('outcome-partition');
    expect(redundantSubtextReason('People reached (24 h)', '1,252', 'Across every channel')).toBe('generic-scope');
    expect(redundantSubtextReason('Undelivered replies (24 h)', '0', 'Every reply delivered')).toBe('zero-restatement');
    expect(redundantSubtextReason('Published agents', '0', 'None yet')).toBe('zero-restatement');
    expect(redundantSubtextReason('Turns (24 h)', '0', 'No turns in the last 24 h')).toBe('zero-restatement');

    // Non-redundant subtexts stay allowed.
    expect(redundantSubtextReason('Active deployments', '343', 'of 354 agents')).toBeNull();
    expect(redundantSubtextReason('First reply', '1.3 s p50', 'p95 2.8 s')).toBeNull();
    expect(redundantSubtextReason('Success rate', '99.4%', '9 errors')).toBeNull();
    expect(redundantSubtextReason('Active reach', '353 users', '88 spaces (53 DMs · 35 channels)')).toBeNull();
    expect(redundantSubtextReason('Needs attention', '3', '2 agents with issues · 1 approval waiting')).toBeNull();
    expect(redundantSubtextReason('Environments', '0', 'Not deployed')).toBeNull();
    expect(redundantSubtextReason('Runs today', '1,284', 'Across 12 agents')).toBeNull();
    expect(redundantSubtextReason('Agents', '24', 'on every agent')).toBeNull();

    // Hover bullet checks catch the same redundant copy while permitting provenance coverage lines.
    expect(redundantHoverBulletReason('Published agents', '3', '3 reachable now')).toBe('repeats-figure');
    expect(redundantHoverBulletReason('Turns (24 h)', '5,215', '5193 ok · 22 failed')).toBe('outcome-partition');
    expect(redundantHoverBulletReason('People reached (24 h)', '1,252', 'Across every channel')).toBe('generic-scope');
    expect(redundantHoverBulletReason('Undelivered replies (24 h)', '0', 'Every reply delivered')).toBe('zero-restatement');
    expect(redundantHoverBulletReason('Active deployments', '343', '343 of 354 agents measured')).toBeNull();
    expect(redundantHoverBulletReason('Requests', '1.1M', 'Prior 7 days: 1.09M')).toBeNull();

    // Boundary sanitizer drops redundant copy outright and preserves valid subtext.
    expect(sanitizeRedundantSubtext('Published agents', '3', '3 reachable now')).toBeUndefined();
    expect(sanitizeRedundantSubtext('Turns (24 h)', '5,215', '5193 ok · 22 failed')).toBeUndefined();
    expect(sanitizeRedundantSubtext('People reached (24 h)', '1,252', 'Across every channel')).toBeUndefined();
    expect(sanitizeRedundantSubtext('Undelivered replies (24 h)', '0', 'Every reply delivered')).toBeUndefined();
    expect(sanitizeRedundantSubtext('First reply', '1.3 s p50', 'p95 2.8 s')).toBe('p95 2.8 s');
    expect(sanitizeRedundantSubtext('Pass rate', '92 %', 'last run')).toBe('last run');
  });
});
