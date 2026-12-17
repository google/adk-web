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
 * The interim eval terms: an experiment is a folder of runs, a run has trials of cases scored by metrics.
 * "sample", "criterion" and "test case" are gone from eval copy, and Harbor's words (task, reward, job) appear only beside "Harbor".
 */
import { describe, expect, it } from 'vitest';
import * as copy from '../copy.ts';

const EVAL_NAME = /^(ADK_EXPS?_|ADK_EVAL_|ACC_EVAL_|ACC_EXPS?_|ADK_DATASETS_|ACC_DATASETS_|ACC_PAGE_ABOUT_|ADK_NAV_EVAL|ADK_CONTINUE_IN_PLAYGROUND|adkExp)/;

const evalStrings = Object.entries(copy)
  .filter(([name]) => EVAL_NAME.test(name))
  .flatMap(([name, value]): [string, string][] =>
    typeof value === 'string' ? [[name, value]] : typeof value === 'function' ? [1, 2].map((n): [string, string] => [name, String((value as (n: number) => unknown)(n))]) : [],
  );
const strings = new Map(Object.entries(copy).flatMap(([name, value]): [string, string][] => (typeof value === 'string' ? [[name, value]] : [])));
const text = (name: string) => strings.get(name);

describe('eval copy', () => {
  it('reads the eval strings it checks', () => {
    expect(evalStrings.length).toBeGreaterThan(200);
  });

  it.each([
    ['sample', /\bsamples?\b/i],
    ['criterion', /\bcriteri(on|a)\b/i],
    ['test case', /\btest cases?\b/i],
  ])('has no "%s"', (_word, pattern) => {
    expect(evalStrings.filter(([, s]) => pattern.test(s))).toEqual([]);
  });

  it('keeps Harbor words (task, reward, job) to strings that say Harbor', () => {
    expect(evalStrings.filter(([, s]) => /\b(tasks?|rewards?|jobs?)\b/i.test(s) && !/harbor/i.test(s))).toEqual([]);
  });

  it('names the runs table and its parts run, not experiment', () => {
    for (const name of ['ADK_EXP_RUNS_TITLE', 'ADK_EXP_COL_EXPERIMENT', 'ADK_EXP_COMPARE_TITLE', 'ADK_EXP_CHIP_EXPERIMENT', 'ADK_EXP_ADD', 'ADK_EXP_SEARCH', 'ADK_EXP_FILTER_COUNT']) {
      expect(text(name), name).toMatch(/\brun/i);
      expect(text(name), name).not.toMatch(/experiment/i);
    }
  });

  it('names the experiments list experiment', () => {
    expect(text('ADK_EXPS_COL_EXPERIMENT')).toBe('Experiment');
    expect(text('ADK_EXPS_SEARCH')).toMatch(/experiments/i);
  });
});
