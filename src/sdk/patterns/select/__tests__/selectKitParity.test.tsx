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

// Guard ("no change of look"): the select's popup is drawn with the kit menu's pieces, so its surface, its row
// box, its rows and its check mark carry the kit Menu's classes token for token. If the kit menu changes its look, this
// fails until the select follows (or the kit exports the class it uses).
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { Menu } from '../../../../ui/menu/Menu.tsx';
import { MenuItem } from '../../../../ui/menu/MenuItem.tsx';
import { Select } from '../Select.tsx';
import { pointer } from '../../../testing/input.ts';

const run = (step: () => Promise<void>) => act(step);
// Test fixtures, not product copy.
const OPTIONS = [
  { value: 'a', label: 'Alpha', supporting: 'First', icon: 'cloud' },
  { value: 'b', label: 'Beta' },
];
const LABEL = 'Pick';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const tokens = (el: Element | null) => new Set((el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean));
// The transform origin follows the placement in both; the select's popup adds its own data attributes only.
const comparable = (set: Set<string>) => [...set].filter((c) => !c.startsWith('origin-')).sort();

async function kitMenu() {
  const anchor = document.createElement('button');
  document.body.appendChild(anchor);
  render(
    <Menu anchorEl={anchor} open onClose={() => {}}>
      {OPTIONS.map((o) => (
        <MenuItem key={o.value} id={`kit-${o.value}`} headline={o.label} supportingText={o.supporting} leadingSymbol={o.icon} selectionType="single" selected={o.value === 'a'} />
      ))}
    </Menu>,
  );
  await act(async () => {});
  const surface = document.querySelector('[role="menu"]');
  return { surface, list: surface?.firstElementChild ?? null, row: document.getElementById('kit-a'), other: document.getElementById('kit-b') };
}

async function selectPopup() {
  render(
    <Select
      id="sel"
      label={LABEL}
      value="a"
      options={OPTIONS}
      onValueChange={() => {}}
      renderTrigger={(trigger) => <button {...trigger.props()}>{trigger.valueText}</button>}
    />,
  );
  // Opened by the pointer, as the pixel comparison does: no keyboard highlight is painted.
  await pointer(document.getElementById('sel')!, {}, run);
  const surface = document.querySelector('[data-sdk-part="select-popup"]');
  return {
    surface,
    list: document.querySelector('[data-sdk-part="select-list"]'),
    row: document.getElementById('sel-option-a'),
    other: document.getElementById('sel-option-b'),
  };
}

describe('the select popup is the kit menu, token for token', () => {
  it('surface, row box, the selected row, a plain row and the check mark match the kit Menu', async () => {
    const kit = await kitMenu();
    const kitCheck = kit.row?.querySelector('.text-\\[20px\\].text-ui-on-surface:not([class*="max-w"])');
    const kitHtml = { surface: comparable(tokens(kit.surface)), list: comparable(tokens(kit.list)), row: comparable(tokens(kit.row)), other: comparable(tokens(kit.other)), check: comparable(tokens(kitCheck ?? null)) };
    cleanup();
    document.body.innerHTML = '';
    const sel = await selectPopup();
    const selCheck = sel.row?.querySelector('[data-sdk-part="select-check"]');
    expect(comparable(tokens(sel.surface))).toEqual(kitHtml.surface);
    expect(comparable(tokens(sel.list))).toEqual(kitHtml.list);
    expect(comparable(tokens(sel.row))).toEqual(kitHtml.row);
    expect(comparable(tokens(sel.other))).toEqual(kitHtml.other);
    expect(comparable(tokens(selCheck ?? null))).toEqual(kitHtml.check);
    expect(kitHtml.check.length).toBeGreaterThan(0);
    // The same inline surface: the bright surface role and the menu layer.
    expect((sel.surface as HTMLElement).style.backgroundColor).toBe((kit.surface as HTMLElement | null)?.style.backgroundColor ?? 'missing');
  });
});
