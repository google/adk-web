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

// The object-card pattern: its contract passes on the gallery demo and fails a
// subtitle, a table and a second line under the title; the gallery is one connected group; a key moves focus into an
// item's card, which is the hover card form; and the screens import the pattern, with every gallery on
// `ObjectCardGallery`.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { internalAllowlist } from '../../../../../test/internalConfig.ts';
import { SDK_OBJECT_CARD_DEMO } from '../../../../copy/sdkObjectCard.ts';
import { ACC_TILE_GROUP } from '../../../../ui/shared/calm/tileGroup.ts';
import { expectHoverAnatomy } from '../../../../ui/shared/calm/__tests__/hoverAnatomy.ts';
import { resetAccHoverForTests } from '../../../../ui/shared/calm/hover.ts';
import { ObjectCardDemo } from '../../../gallery/demos/objectCard.demo.tsx';
import { press } from '../../../testing/input.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { SRC, readSource, sourcePaths } from '../../../../../test/sourceIndex.ts';
import { OBJECT_CARD_PATTERN } from '../ObjectCard.tsx';
import { objectCardTreatment } from '../treatment.ts';

const run = (step: () => Promise<void>) => act(step);
const messages = (r: ReturnType<typeof checkTreatment>) => r.failures.map((f) => `${f.id}: ${f.message}`);

beforeEach(() => resetAccHoverForTests());
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('the object card contract', () => {
  it('passes on every card of the gallery demo', () => {
    const { container } = render(<ObjectCardDemo />);
    const cards = container.querySelectorAll(`[data-sdk-pattern="${OBJECT_CARD_PATTERN}"]`);
    expect(cards).toHaveLength(SDK_OBJECT_CARD_DEMO.length);
    const report = checkTreatment(container, objectCardTreatment);
    expect(messages(report)).toEqual([]);
    expect(report.results.filter((r) => r.status === 'pass').length).toBeGreaterThan(20);
  });

  it('fails a subtitle under the title, a word beside the dot, a table in the body and a second CTA row after the footer', () => {
    const { container } = render(<ObjectCardDemo />);
    const card = container.querySelector<HTMLElement>('[data-sdk-pattern="object-card"]')!;
    const header = card.querySelector('[data-sdk-part="object-card-header"]')!;

    const subtitle = document.createElement('p');
    subtitle.textContent = SDK_OBJECT_CARD_DEMO[0].kind;
    header.after(subtitle);
    expect(messages(checkTreatment(card, objectCardTreatment)).join('\n')).toContain('no subtitle');
    subtitle.remove();

    const tag = document.createElement('span');
    tag.textContent = SDK_OBJECT_CARD_DEMO[0].status.label;
    header.querySelector('[data-sdk-part="object-card-title"]')!.after(tag);
    expect(messages(checkTreatment(card, objectCardTreatment)).join('\n')).toContain('rules 1, 2');
    tag.remove();

    const table = document.createElement('table');
    card.querySelector('[data-sdk-part="object-card-list"]')!.after(table);
    expect(messages(checkTreatment(card, objectCardTreatment)).join('\n')).toContain('never a table');
    table.remove();

    const extra = document.createElement('div');
    card.appendChild(extra);
    expect(messages(checkTreatment(card, objectCardTreatment)).join('\n')).toContain('header, then the list, then the footer');
  });
});

describe('the gallery and the items', () => {
  it('lays the cards on one tile group with fill: each card takes the group corners from its slot', () => {
    const { container } = render(<ObjectCardDemo />);
    const gallery = container.querySelector<HTMLElement>('[data-sdk-object-card-gallery]')!;
    expect(gallery.className).toBe(ACC_TILE_GROUP);
    const cards = [...gallery.querySelectorAll<HTMLElement>('[data-sdk-pattern="object-card"]')];
    expect(cards.every((c) => c.parentElement === gallery)).toBe(true);
    // Every card carries a corner class of the group (outer or inner), never only the lone card corner.
    expect(cards.every((c) => /rounded-/.test(c.className))).toBe(true);
  });

  it('opens an item card with a key, focus on its action, as the hover card form; Escape hands focus back', async () => {
    render(<ObjectCardDemo />);
    const [first] = SDK_OBJECT_CARD_DEMO;
    const row = document.getElementById(`demo-oc-${first.id}-item-${first.items[0].id}`) as HTMLButtonElement;
    row.focus();
    await press(document, 'Enter', run);
    const card = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-hovercard="object-item"]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(card.parentElement?.getAttribute('role')).toBe('dialog');
    expect(card.parentElement?.getAttribute('aria-label')).toBe(first.items[0].label);
    expectHoverAnatomy(card);
    await waitFor(() => expect(document.activeElement?.textContent).toContain(first.items[0].action));
    await press(document, 'Escape', run);
    expect(document.querySelector('[data-hovercard="object-item"]')).toBeNull();
    expect(document.activeElement).toBe(row);
  });
});

describe('guard: screens build object cards through the pattern', () => {
  const product = () =>
    sourcePaths(SRC)
      .filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f))
      .map((f) => [path.relative(SRC, f).split(path.sep).join('/'), readSource(f)] as const);

  it('imports the object card from the pattern, never from the kit file, outside the kit and the pattern', () => {
    const kitImport = /from\s+'[^']*ui\/shared\/ObjectCard\.tsx'/;
    const offenders = product()
      .filter(([file]) => !file.startsWith('ui/') && file !== 'sdk/patterns/object-card/ObjectCard.tsx')
      .filter(([, code]) => kitImport.test(code))
      .map(([file]) => file);
    expect(offenders, 'import ObjectCard from src/sdk/patterns/object-card/ObjectCard.tsx (src/sdk/docs/patterns-object-card.md)').toEqual([]);
  });

  it('lays every gallery of object cards on ObjectCardGallery, never on a tile group of its own', () => {
    const offenders = product()
      .filter(([file]) => file !== 'sdk/patterns/object-card/ObjectCard.tsx')
      .filter(([, code]) => /<ObjectCard\b/.test(code) && /\buseTileGroup\b/.test(code))
      .map(([file]) => file);
    expect(offenders, 'a gallery of object cards is ObjectCardGallery ([connected columns] rule 4b)').toEqual([]);
    const galleries = product().filter(([, code]) => /<ObjectCardGallery\b/.test(code)).map(([file]) => file);
    const expected = [
      'features/sources/DataSourcesPage.tsx',
      'features/agent/overview/AgentBindingsOverview.tsx',
      ...(fs.existsSync(path.join(SRC, '_internal'))
        ? internalAllowlist<string[]>('objectCardPattern', 'GALLERY_PAGES', [])
        : []),
    ];
    expect(galleries).toEqual(expect.arrayContaining(expected));
  });
});
