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

// Guards `[pick order]` (rules/pick-order-dialogs.md) across the product: an edit dialog that picks what a surface
// shows and in what order is the one pick-and-order dialog (`AdkPickOrderDialog` on `AccPickOrderList`: the grip and then
// the check at each row's end, drag and keys to reorder). The family is the dialogs with a footer Reset to default; a new
// one fails here until it draws through the owner. Comments don't count; only code is scanned.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sourceFiles, SRC } from '../../../test/sourceIndex.ts';

const ROOT = SRC;
// SRC imported from test/sourceIndex.ts

/** The code with block and line comments removed; string literals are kept as they are. */
const stripComments = (code: string) =>
  code.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_m, str: string | undefined) => str ?? '');

const files = sourceFiles(SRC).map((f) => ({ rel: path.relative(ROOT, f.abs).split(path.sep).join('/'), code: stripComments(f.text) }));
const code = (rel: string) => files.find((f) => f.rel === rel)!.code;

const OWNER = 'platform/shared/PickOrderDialog.tsx';
const WRAPPERS = [
  'features/metrics/KeyMetricsDialog.tsx',
  'features/fleet/tables/AllAgentsColumnsDialog.tsx',
  // A view's Edit (requirements 2026-12-04 R2.2e): its sections, picked and ordered with the onboarding rows.
  'features/views/ViewSectionsDialog.tsx',
];

describe('pick-and-order dialogs', () => {
  it('draws the footer Reset to default in one dialog only, the owner', () => {
    const family = files.filter((f) => /\bACC_KM_DIALOG_RESET\b/.test(f.code) && /<(?:FormDialog|Dialog)\b/.test(f.code)).map((f) => f.rel);
    expect(family).toEqual([OWNER]);
  });

  it('routes the table columns, Key metrics and view sections dialogs through the owner, with no check rows of their own', () => {
    for (const rel of WRAPPERS) {
      expect(code(rel), rel).toMatch(/<PickOrderDialog\b/);
      expect(code(rel), rel).not.toMatch(/<(?:Checkbox|FormDialog|Dialog)\b|<input\b/);
    }
    expect(code(OWNER)).toMatch(/<PickOrderList\b/);
    expect(code(OWNER)).not.toMatch(/<Checkbox\b/);
  });

  it('opens at the frame’s form width, 560px, never the 420px question dialog (page feedback 2026-11-16: "very narrow")', () => {
    expect(code(OWNER)).toMatch(/\bwidth=\{560\}/);
    for (const rel of WRAPPERS) expect(code(rel), rel).not.toMatch(/\bwidth=/);
  });

  it('reaches every table/view dialog host and guards inline editing + Ghost Card + resize across every card section', () => {
    const dialogHosts = files.filter((f) => /<(?:AllAgentsColumnsDialog|ViewSectionsDialog)\b/.test(f.code)).map((f) => f.rel);
    expect(dialogHosts).toEqual(
      expect.arrayContaining([
        'features/fleet/tables/AllAgentsTable.tsx',
        'features/views/ViewTabMenu.tsx',
      ]),
    );
    const cardSections = [
      'features/metrics/KeyMetricsSection.tsx',
      'features/fleet/home/groups/ManagerDomainCardsSection.tsx',
      'features/views/widgets/AnalyticsBoardSection.tsx',
    ];
    for (const rel of cardSections) {
      const src = code(rel);
      expect(src, `${rel}: inline section edit`).toMatch(/\buseSectionInlineEdit\(/);
      expect(src, `${rel}: registers inline edit body actions`).toMatch(/\buseSyncSectionInlineEdit\(/);
      expect(src, `${rel}: tail Ghost Card`).toMatch(/<SectionGhostCard\b/);
      expect(src, `${rel}: no section edit modal`).not.toMatch(/<KeyMetricsDialog\b/);
    }
    // Card resizing lives on the shared owners.
    expect(code('features/metrics/KeyMetricsSection.tsx')).toMatch(/<CardResizeHandle\b/);
    expect(code('features/fleet/home/groups/ManagerDomainCardsSection.tsx')).toMatch(/<CardResizeHandle\b/);
    expect(code('features/views/widgets/BoardCards.tsx')).toMatch(/<CardResizeHandle\b/);
  });

  // Page feedback 2026-12-07: expose custom modules inline with no collapsed button step, no container frame, and no
  // nested Discard step. The owner renders the inline composer directly under the list using `ADD_SLOT`; the composer
  // uses compact SDK `Select` pickers, `ADD_SLOT_INPUT`, the real `StatusCard`, `PREVIEW_EDGES` and `ADD_SLOT_PREVIEW_WORD`.
  it('draws the inline composer in the owner alone, from the add-slot owner, with no collapsed button step, frame, leaf page or Back', () => {
    const owner = code(OWNER);
    const leaf = code('features/views/CustomModuleLeaf.tsx');
    expect(owner).toMatch(/data-pick-order-add-custom/);
    expect(owner).toMatch(/data-pick-order-composer/);
    expect(owner).toMatch(/\bADD_SLOT\b/);
    expect(owner).toMatch(/className=\{ADD_SLOT\}\s+data-pick-order-composer-row/);
    for (const [rel, src] of [[OWNER, owner], ['features/views/CustomModuleLeaf.tsx', leaf]] as const) {
      expect(src, rel).not.toMatch(/\bADD_SLOT_(?:BLEED_)?FRAME(?:_ROW)?\b|\bADD_SLOT_BLEED_ROW\b|border-dashed/);
    }
    // "Not added yet" is one word on the card, drawn by the composer in the slot family's style.
    expect(leaf).toMatch(/\bADD_SLOT_PREVIEW_WORD\b/);
    expect(leaf).toMatch(/data-custom-module-preview-word/);
    expect(owner).not.toMatch(/icon="arrow_back"|data-pick-order-leaf|\bDIVIDER_ABOVE\b|\bSLOT_BUTTON\b|\bACC_CUSTOM_MODULE_DISCARD\b/);
    const slots = files.filter((f) => /data-pick-order-add-custom|data-pick-order-composer\b/.test(f.code) && !f.rel.includes('__tests__')).map((f) => f.rel);
    expect(slots).toEqual([OWNER]);
    for (const rel of WRAPPERS) expect(code(rel), rel).not.toMatch(/arrow_back|\bADD_SLOT/);
  });

  it('builds the composer from SDK Select pickers, the add slot’s field and the section’s real card, reached through the view host', () => {
    const leaves = files.filter((f) => /export const CustomModuleLeaf\b/.test(f.code));
    expect(leaves).toHaveLength(1);
    const leaf = leaves[0]!.code;
    // Compact PillSelect pickers (over SDK Select), the describe line as the slot's own field, and the real card.
    expect(leaf).toMatch(/<PillSelect\b/);
    expect(leaf).toMatch(/\bADD_SLOT_INPUT\b/);
    expect(leaf).toMatch(/<StatusCard\b/);
    expect(leaf).toMatch(/\bcustomModuleStatus\(/);
    // No heavy filled FormSelectField boxes, no separate Title field, no leaf page parts.
    expect(leaf).not.toMatch(/<(?:FormSelectField|FormTextField|TextArea|select|textarea|Dialog|FormDialog|Checkbox)\b/);
    // The Key metrics wrapper reaches the composer through the view host.
    expect(code(WRAPPERS[0]!)).toMatch(/useCustomModuleHost\(\)/);
    const reachIn = files
      .filter((f) => /^features\/(?:metrics|fleet)\//.test(f.rel) && !f.rel.includes('__tests__') && /from '[^']*features\/views\/|from '\.\.\/(?:\.\.\/)*views\//.test(f.code))
      .map((f) => f.rel);
    expect(reachIn).toEqual([]);
  });

  // The designer's words 9 of 2026-12-05: a section's Edit dialog deletes the section, one owner for the control. Follow-up 7 of
  // the same day: that control is the inline delete confirmation (`[inline delete]`), never a one-press delete. Words 6 and 7
  // of 2026-12-06: the dialog edits the section's name too, and the delete leaves the title line for the footer's start.
  it('draws the section’s delete in the owner alone; the section dialogs pass the view’s section through `useSectionEdit()`', () => {
    expect(code(OWNER)).toMatch(/<InlineDeleteButton\b/);
    expect(code(OWNER)).not.toMatch(/icon="delete"/);
    for (const rel of WRAPPERS) expect(code(rel), rel).not.toMatch(/icon="delete"/);
    for (const rel of WRAPPERS) expect(code(rel), rel).not.toMatch(/<InlineDeleteButton\b|useSectionDelete\(\)/);
    // Key metrics (and the Manager sections and boards through it) and a table's columns: the section dialogs.
    for (const rel of WRAPPERS.slice(0, 2)) {
      expect(code(rel), rel).toMatch(/useSectionEdit\(\)/);
      expect(code(rel), rel).toMatch(/section=\{section\}/);
    }
  });

  // `[pick order]` rules 12 and 13, `[section rename]`: the title is the section's name as a field and holds nothing else;
  // the footer starts with the delete, then Reset to default. The name-only dialog (E3) is the same owner.
  it('puts the name field in the title, the delete at the footer’s start before Reset, and nothing on the title line', () => {
    const owner = code(OWNER);
    expect(owner).not.toMatch(/\bheaderEnd\b/);
    expect(code('platform/shared/fields.tsx')).not.toMatch(/\bheaderEnd\b|data-dialog-header-end/);
    expect(owner).toMatch(/titleContent=\{/);
    expect(owner).toMatch(/<SectionNameField\b/);
    expect(owner).toMatch(/data-section-edit-footer-start/);
    expect(owner).toMatch(/!section\.delete\.disabled/);
    expect(owner).toMatch(/onArmedChange=\{setArmed\}/);
    expect(owner).toMatch(/export const SectionNameDialog\b/);
    // The footer's start: the delete first, then Reset to default.
    const start = owner.slice(owner.indexOf('const SectionEditFooterStart'));
    expect(start.indexOf('<InlineDeleteButton')).toBeLessThan(start.indexOf('{children}'));
    expect(owner).not.toMatch(/\bACC_SECTION_DELETE_LABEL\b|aria-disabled:text-ui-state-disabled-label|\babsolute inset-x-0 top-6\b/);
    // One field owner for the name, outside the wrappers.
    const fields = files.filter((f) => /aria-label=\{ACC_SECTION_NAME_FIELD\}/.test(f.code) && !f.rel.includes('__tests__')).map((f) => f.rel);
    expect(fields).toEqual(['platform/shared/SectionNameField.tsx']);
  });

  // Keeps the dialog's top edge while the inline preview grows and shrinks, and avoids a second Cancel/Discard button.
  it('keeps the dialog’s top while the inline composer grows and shrinks, and uses no scrollIntoView or Discard button', () => {
    const owner = code(OWNER);
    expect(owner).toMatch(/<FormDialog\b[^>]*\bkeepTop\b/);
    expect(owner).not.toMatch(/\bACC_CUSTOM_MODULE_DISCARD\b/);
    expect(owner).not.toMatch(/scrollIntoView\(/);
  });

  it('exposes card adding via Ghost Card + CardConfigModal, omits header + / YAML / Reset in inline editing, and shares SectionInlineEditBar', () => {
    const hosts = [
      'features/metrics/KeyMetricsSection.tsx',
      'features/fleet/home/groups/ManagerDomainCardsSection.tsx',
      'features/views/widgets/AnalyticsBoardSection.tsx',
    ];
    for (const rel of hosts) {
      const src = code(rel);
      expect(src, rel).toMatch(/<SectionGhostCard\b/);
      expect(src, rel).toMatch(/<(?:CardModal|CardConfigModal)\b/);
      expect(src, rel).not.toMatch(/<(?:YamlModal|SectionYamlDialog)\b|-add-module['"`}]/);
    }
    expect(code('features/views/ViewCanvas.tsx')).toMatch(/CardModal:\s*CardConfigModal/);
    expect(code('features/views/ViewCanvas.tsx')).not.toMatch(/YamlModal:/);
    expect(code('features/fleet/HomeGroups.tsx')).toMatch(/<SectionInlineEditBar\b/);
    expect(code('features/metrics/KeyMetricsSection.tsx')).toMatch(/<SectionInlineEditBar\b/);
    expect(code('features/views/widgets/AnalyticsBoardSection.tsx')).toMatch(/<SectionInlineEditBar\b/);
  });

  it('answers which chart fits a data point in one function, the fit table (`customModuleKinds`)', () => {
    const defs = files.filter((f) => /function customModuleKinds\b|const customModuleKinds\b/.test(f.code));
    expect(defs).toHaveLength(1);
    expect(defs[0]!.code).toMatch(/CUSTOM_MODULE_MEASURES\b/);
  });
});

