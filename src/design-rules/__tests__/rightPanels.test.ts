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

// Guards "Every right panel is the Playground Session panel" (`[right panels]`, `rules/right-panels.md`): one frame
// (the title and a back glyph on the content edge, by default), one stack (sections, never a card), one row anatomy.
// On Nov 17 the Inspector's Details drew a card, text-pill links and a summary line, three hosts padded their own titles
// and `AdkPanelHost` set its own 20px body inset.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSource, sourcePaths, PRODUCT_ROOTS, SRC } from '../../../test/sourceIndex.ts';
import { internalAllowlist } from '../../../test/internalConfig.ts';

const ROOT = SRC;
const HAS_INTERNAL = fs.existsSync(path.join(SRC, '_internal'));
const rel = (file: string) => path.relative(ROOT, file);

/** Panel bodies built on the card-panel stack, each as the slice of its file between two markers (the rest is page UI). */
const PANEL_BODIES: { file: string; from?: string; to?: string }[] = [
  // From the top: the panel's row helpers (once `NodeChipButton`) sit above the panel body.
  { file: 'features/inspector/InspectorView.tsx', to: 'const AdkInspectorShell' },
  { file: 'features/inspector/graph/GraphDetails.tsx' },
  { file: 'features/monitoring/MonitoringWindowInspector.tsx' },
  { file: 'features/playground/PlaygroundPanel.tsx' },
];
const allPanelBodies = [
  ...PANEL_BODIES,
  ...internalAllowlist<{ file: string; from?: string; to?: string }[]>('rightPanels', 'PANEL_BODIES', []),
];

const bodyOf = ({ file, from, to }: (typeof PANEL_BODIES)[number]) => {
  const src = readSource(path.join(ROOT, file));
  const start = from ? src.indexOf(from) : 0;
  const end = to ? src.indexOf(to, start) : src.length;
  if (start < 0 || end < 0) throw new Error(`${file}: marker not found (${from} … ${to})`);
  return src.slice(start, end);
};

/** The JSX opening tag that starts at `start`, braces and quotes respected (an arrow's `>` doesn't end it). */
function openingTag(src: string, start: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start + 1; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (depth === 0 && (c === '"' || c === "'")) quote = c;
    else if (c === '{') depth += 1;
    else if (c === '}') depth -= 1;
    else if (c === '>' && depth === 0) return src.slice(start, i + 1);
  }
  return src.slice(start);
}

describe('every right panel is the Playground Session panel (`[right panels]`)', () => {
  const hosts = sourcePaths(PRODUCT_ROOTS, { ext: /\.tsx$/ }).filter((file) => !file.includes('__tests__') && /<SettingsPanel\b/.test(readSource(file)));
  const tags = hosts.flatMap((file) => {
    const src = readSource(file);
    return [...src.matchAll(/<SettingsPanel\b/g)].map((m) => ({ file: rel(file), tag: openingTag(src, m.index ?? 0) }));
  });

  it('finds the panel hosts (Playground, Inspector, Graph details, AdkPanelHost, harness)', () => {
    expect(tags.length).toBeGreaterThanOrEqual(HAS_INTERNAL ? 6 : 4);
  });

  it('leaves the title on the content edge: no host pads it, and only a form body keeps it on the header inset', () => {
    const bad = tags.flatMap(({ file, tag }) => [
      ...(/titleClassName=(["'{])[^"'}]*\bp[lx]-/.test(tag) ? [`${file}: titleClassName pads the title`] : []),
      // `AdkPanelHost` forwards its own prop; a value set here replaces the body's inset.
      ...(/bodyClassName=(?!\{bodyClassName\})/.test(tag) && !/titleAxis="header"/.test(tag)
        ? [`${file}: replaces the body inset off the header axis`]
        : []),
    ]);
    expect(bad).toEqual([]);
  });

  it('keeps AdkPanelHost on the shell’s body inset', () => {
    expect(readSource(path.join(ROOT, 'platform/shared/PanelHost.tsx'))).not.toMatch(/bodyClassName\s*=\s*['"]/);
  });

  const activePanelBodies = () => allPanelBodies.filter((b) => HAS_INTERNAL || !b.file.startsWith('_internal/'));

  it('draws no card, text-pill action, summary line or owner row in a panel body', () => {
    const bad = activePanelBodies().flatMap((body) => {
      const src = bodyOf(body);
      return [
        ...(/\bACC_CARD\b/.test(src) ? [`${body.file}: ACC_CARD`] : []),
        ...(/\bACC_TEXT_ACTION\b/.test(src) ? [`${body.file}: ACC_TEXT_ACTION`] : []),
        ...(/adk-inspector-node-(summary|owner)/.test(src) ? [`${body.file}: summary or owner row`] : []),
      ];
    });
    expect(bad).toEqual([]);
  });

  // `rules/right-panels.md`: a row that opens something is the 36px entry row, never a chip button with a sub-pill.
  // The scan reads every button and text size across the panel files.
  // control shape (a button, a link, an element with role button, the kit `Chip`) and every panel body's text.
  it('draws no chip and no text under 13px in a panel body', () => {
    const bad = activePanelBodies().flatMap((body) => {
      const src = bodyOf(body);
      const controls = [...src.matchAll(/<(button|a|span|div)\b/g)]
        .map((m) => openingTag(src, m.index ?? 0))
        .filter((tag) => /^<(button|a)\b/.test(tag) || /role="button"/.test(tag));
      const chips = controls.filter((tag) => /\brounded-full\b/.test(tag) && /\bbg-ui-[a-z-]+/.test(tag));
      return [
        ...chips.map((tag) => `${body.file}: chip ${tag.replace(/\s+/g, ' ').slice(0, 100)}`),
        ...(/<Chip\b/.test(src) ? [`${body.file}: kit Chip`] : []),
        ...[...src.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)]
          .filter((m) => Number(m[1]) < 13)
          .map((m) => `${body.file}: text-[${m[1]}px] under 13px`),
      ];
    });
    expect(bad).toEqual([]);
  });

  it('catches a chip drawn as a link, a role-button span or the kit Chip, and a 12px text (the scan is not blind)', () => {
    const probe = (src: string) => {
      const controls = [...src.matchAll(/<(button|a|span|div)\b/g)]
        .map((m) => openingTag(src, m.index ?? 0))
        .filter((tag) => /^<(button|a)\b/.test(tag) || /role="button"/.test(tag));
      return controls.some((tag) => /\brounded-full\b/.test(tag) && /\bbg-ui-[a-z-]+/.test(tag)) || /<Chip\b/.test(src) || /text-\[(9|10|11|12)px\]/.test(src);
    };
    expect(probe('<a href="#" className="rounded-full bg-ui-surface-dim px-2">x</a>')).toBe(true);
    expect(probe('<span role="button" className="h-6 rounded-full bg-ui-surface-dim">x</span>')).toBe(true);
    expect(probe('<Chip label="x" />')).toBe(true);
    expect(probe('<span className="text-[12px]">x</span>')).toBe(true);
    expect(probe('<span className="text-[13px] leading-5">x</span>')).toBe(false);
  });

  // `rules/right-panels.md`: the panel's views go through the SDK panel pattern on TabStrip's shared tab pill.
  it('draws the Inspector views through the panel pattern, never a hand-built tablist', () => {
    const src = readSource(path.join(ROOT, 'features/inspector/InspectorView.tsx'));
    expect(src).toContain("from '../../sdk/patterns/panel/Panel.tsx'");
    expect(src).not.toMatch(/role="tablist"|role="tab"/);
    expect(src).not.toMatch(/rounded-\[10px\]/);
    const panel = readSource(path.join(ROOT, 'sdk/patterns/panel/Panel.tsx'));
    expect(panel).toContain('<TabPill');
    expect(panel).toContain('useTabRoving');
  });
});
