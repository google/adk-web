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

// checkPattern's switch and checkbox rules against the UI kit's Switch and Checkbox (all pass) and against
// hand-rolled controls that break named rules.
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { Switch } from '../../../ui/switches-controls/Switch.tsx';
import { Checkbox } from '../../../ui/switches-controls/Checkbox.tsx';
import { checkPattern, supportedPatterns } from '../checkPattern.ts';
import { formatReport } from '../engine.ts';

const run = (step: () => Promise<void>) => act(step);

// Test-only names for the controls, kept out of JSX literals.
const NAMES = {
  deploy: 'Auto-deploy',
  paused: 'Paused',
  locked: 'Locked',
  columns: 'Columns',
  owner: 'Owner',
  team: 'Team',
  all: 'All columns',
  lockedColumn: 'Locked column',
  clickOnly: 'Click only',
  readOnly: 'Read only',
} as const;

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

function KitSwitches() {
  const [on, setOn] = useState(false);
  const [paused, setPaused] = useState(true);
  return (
    <div>
      <Switch aria-label={NAMES.deploy} checked={on} onCheckedChange={setOn} />
      <Switch aria-label={NAMES.paused} checked={paused} onCheckedChange={setPaused} size="small" />
      <Switch aria-label={NAMES.locked} checked disabled onCheckedChange={() => undefined} />
    </div>
  );
}

function KitCheckboxes() {
  const [a, setA] = useState(false);
  const [b, setB] = useState(true);
  const [mixed, setMixed] = useState(true);
  return (
    <div role="group" aria-labelledby="columns-label">
      <span id="columns-label">{NAMES.columns}</span>
      <label htmlFor="col-owner">{NAMES.owner}</label>
      <Checkbox id="col-owner" checked={a} onChange={setA} />
      <label htmlFor="col-team">{NAMES.team}</label>
      <Checkbox id="col-team" checked={b} onChange={setB} size="s" />
      <label htmlFor="col-all">{NAMES.all}</label>
      <Checkbox
        id="col-all"
        checked={false}
        indeterminate={mixed}
        onChange={() => {
          setMixed(false);
        }}
      />
      <label htmlFor="col-locked">{NAMES.lockedColumn}</label>
      <Checkbox id="col-locked" checked disabled onChange={() => undefined} />
    </div>
  );
}

describe('checkPattern("switch")', () => {
  it('lists the switch and checkbox patterns', () => {
    expect(supportedPatterns()).toEqual(expect.arrayContaining(['switch', 'checkbox']));
  });

  it('passes every rule on the UI kit Switch', async () => {
    const { container } = render(<KitSwitches />);
    const report = await checkPattern(container, 'switch', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.map((result) => result.id)).toEqual([
      'switch/present',
      'switch/name',
      'switch/state',
      'switch/references',
      'switch/focusable',
      'switch/space-toggles',
      'switch/disabled-stays',
      'switch/readonly-stays',
      'switch/focus-kept',
    ]);
    expect(report.results.find((result) => result.id === 'switch/space-toggles')?.status).toBe('pass');
    expect(report.results.find((result) => result.id === 'switch/disabled-stays')?.status).toBe('pass');
  });

  it('names the rules a hand-rolled switch breaks', async () => {
    document.body.innerHTML = `
      <div id="root">
        <div role="switch"></div>
        <button role="switch" aria-checked="mixed" aria-describedby="gone">Wifi</button>
      </div>`;
    const report = await checkPattern(document.getElementById('root') as HTMLElement, 'switch');
    const failed = report.failures.map((result) => result.id);
    expect(failed).toEqual(expect.arrayContaining(['switch/name', 'switch/state', 'switch/references', 'switch/focusable']));
    expect(report.results.find((result) => result.id === 'switch/space-toggles')?.status).toBe('skip');
  });

  it('fails a switch that Space does not toggle, and a read-only switch that changes', async () => {
    function Broken() {
      const [on, setOn] = useState(false);
      const [locked, setLocked] = useState(false);
      return (
        <div>
          <span role="switch" tabIndex={0} aria-checked={on} aria-label={NAMES.clickOnly} onClick={() => setOn(!on)} />
          <button type="button" role="switch" aria-readonly="true" aria-checked={locked} aria-label={NAMES.readOnly} onClick={() => setLocked(!locked)} />
        </div>
      );
    }
    const { container } = render(<Broken />);
    const report = await checkPattern(container, 'switch', { run });
    expect(report.failures.map((result) => result.id)).toEqual(expect.arrayContaining(['switch/space-toggles', 'switch/readonly-stays']));
  });

  it('says there is no switch in an empty root', async () => {
    document.body.innerHTML = '<div id="empty"></div>';
    const report = await checkPattern(document.getElementById('empty') as HTMLElement, 'switch');
    expect(report.failures.map((result) => result.id)).toEqual(['switch/present']);
  });
});

describe('checkPattern("checkbox")', () => {
  it('passes every rule on the UI kit Checkbox, mixed state and labelled group included', async () => {
    const { container } = render(<KitCheckboxes />);
    const report = await checkPattern(container, 'checkbox', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.map((result) => result.id)).toEqual([
      'checkbox/present',
      'checkbox/name',
      'checkbox/state',
      'checkbox/references',
      'checkbox/focusable',
      'checkbox/space-toggles',
      'checkbox/disabled-stays',
      'checkbox/readonly-stays',
      'checkbox/native-state',
      'checkbox/group-name',
      'checkbox/focus-kept',
    ]);
  });

  it('names the rules a hand-rolled checkbox group breaks', async () => {
    document.body.innerHTML = `
      <div id="root" role="group">
        <div role="checkbox" aria-checked="yes"></div>
        <input type="checkbox" aria-checked="true" aria-label="Disagrees" />
      </div>`;
    const report = await checkPattern(document.getElementById('root') as HTMLElement, 'checkbox');
    const failed = report.failures.map((result) => result.id);
    expect(failed).toEqual(expect.arrayContaining(['checkbox/name', 'checkbox/state', 'checkbox/focusable', 'checkbox/native-state', 'checkbox/group-name']));
  });

  it('reads a native checkbox state from its own checked and indeterminate properties', async () => {
    document.body.innerHTML = `
      <fieldset id="root"><legend>Notify</legend>
        <label><input type="checkbox" id="mail" /> Mail</label>
      </fieldset>`;
    const box = document.getElementById('mail') as HTMLInputElement;
    box.indeterminate = true;
    const report = await checkPattern(document.getElementById('root') as HTMLElement, 'checkbox');
    expect(report.failures, formatReport(report)).toEqual([]);
  });
});
