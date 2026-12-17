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

// Guards UI kit color roles in the prototype (../AGENTS.md "Color: UI kit roles only").
// Scans string literals (comments don't count) in every command-center source for color
// utilities that either render nothing or bypass the UI kit roles:
//   - `ui-*` classes that don't exist in the Tailwind config (tailwind.config.cjs `colors`), which
//     render nothing (a border with no color falls back to Tailwind's gray-200);
//   - opacity modifiers on `ui-*` colors: they are plain var()s, so `bg-ui-surface-dim/50`
//     generates no CSS (only `ui-black/<n>` has a channel form);
//   - legacy GM3 / GE / Tailwind palette colors and raw hex/rgb arbitrary values;
//   - the accent FILL used as ink (`text-ui-accent`, `ring-ui-accent`): 1.5:1 on surface.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { PRODUCT_ROOTS, REPO, SRC, UI_KIT_ROOTS } from '../../../test/sourceIndex.ts';

const ROOT = SRC;
// REPO imported from test/sourceIndex.ts

function extractColorsBlock(source: string): string {
  const match = /\bcolors\s*:\s*\{/.exec(source);
  if (!match) return '';
  const start = match.index;
  const openBrace = start + match[0].length - 1;
  let depth = 0;
  let quote: string | null = null;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = openBrace; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return '';
}

const tailwindConfig = fs.readFileSync(path.join(REPO, 'tailwind.config.cjs'), 'utf8');
const colorsBlock = extractColorsBlock(tailwindConfig);
const CONFIG_COLORS = new Set([...colorsBlock.matchAll(/^\s*'?([a-z0-9-]+)'?:\s*'/gm)].map((m) => m[1]));

// Raw colors that are content, not chrome. Each entry says why.
const RAW_COLOR_ALLOWED: Record<string, string> = {
  'ui/shared/AccBackdrop.tsx': 'decorative glow hues (light/dark arrays), the backdrop identity',
  'platform/fleet/agentAvatarModel.ts': 'identity hues (Color rule 5), avatar brand palette',
  'platform/brand/BrandMascot.tsx': 'the Google ADK brand logo asset (public/images/logos/adk.svg): brand logo artwork is content, not chrome ([hero mascot])',
};

// Raw colors in UI-kit primitives outside PRODUCT_ROOTS that are content/artwork, not chrome.
const KIT_RAW_COLOR_ALLOWED: Record<string, string> = {
  'ui/feedback/ConfettiBurst.tsx': 'celebration confetti particle hues (content, not chrome)',
};

// Legacy UI-kit files outside PRODUCT_ROOTS that still carry Material 3 role utilities; shrinks only.
const LEGACY_KIT_COLOR_ALLOWED: Record<string, string> = {
  'ui/foundation/Button.tsx': 'legacy GM2/M3 button variants',
  'ui/foundation/Scrollbar.tsx': 'legacy jump-to-bottom FAB surface-container-high / on-surface-variant',
  'ui/menu/MenuItem.tsx': 'legacy M3 selected row tokens',
  'ui/progress-indicators/LinearProgress.tsx': 'legacy bg-primary active bar',
  'ui/switches-controls/Slider.tsx': 'legacy M3 slider track/thumb/value-label roles',
  'ui/switches-controls/Switch.tsx': 'legacy M3 switch roles',
  'ui/text-fields/TextField.tsx': 'legacy M3 text field roles',
};

// The only files that read the UI kit categorical hues (`--color-ge-agents-*`, `ge-agents-*`
// classes). Each entry says why; everything else takes a hue from VIZ_CATEGORICAL.
const CATEGORICAL_ALLOWED: Record<string, string> = {
  'ui/shared/dataviz/viz.ts':
    'VIZ_CATEGORICAL: trace segment hues (user call 2026-10-30, AGENTS.md "Traces"); red stays for failures',
  'ui/shared/conversation/PersonAvatar.tsx': 'identity monograms, content not chrome (Color rule 5)',
};

function sources(dir: string | readonly string[] = PRODUCT_ROOTS): string[] {
  if (Array.isArray(dir)) return dir.flatMap((d) => sources(d));
  const single = dir as string;
  if (fs.statSync(single).isFile()) return [single];
  return fs.readdirSync(single, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '__tests__' || e.name === 'node_modules') return [];
    const p = path.join(single, e.name);
    return e.isDirectory() ? sources(p) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });
}
const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join('/');

/** Text of every string literal and template chunk (comments and identifiers excluded). */
function literals(code: string, fileName: string): string[] {
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) out.push(node.text);
    else if (ts.isJsxText(node)) return;
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

const COLOR_UTILITY =
  /(?<![\w-])(?:[\w-]+:|\[[^\]\s]+\]:)*!?(bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|divide|placeholder|decoration|caret|accent)-((?:\[[^\]\s]+\])|(?:[a-z][a-z0-9-]*(?:\/(?:\d{1,3}|\[[^\]\s]+\]))?))/g;
const TW_PALETTE = /^(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}$/;

function colorProblems(text: string, allowRaw: boolean): string[] {
  const problems: string[] = [];
  for (const m of text.matchAll(COLOR_UTILITY)) {
    const [whole, util, raw] = m;
    if (raw.startsWith('[')) {
      const inner = raw.slice(1, -1).replace(/^color:/, '');
      if (!allowRaw && /^(#|rgba?\(|hsla?\()/.test(inner)) problems.push(`${whole}: raw color, use a lumi role`);
      if (/var\(--color-/.test(inner)) problems.push(`${whole}: legacy GM3/GE variable, use --sys-color-*`);
      continue;
    }
    const [name, opacity] = raw.split('/');
    if (name.startsWith('ui-')) {
      if (!CONFIG_COLORS.has(name)) problems.push(`${whole}: no such Tailwind color (renders nothing)`);
      else if (opacity && name !== 'ui-black') problems.push(`${whole}: opacity modifier on a lumi var renders nothing`);
      else if (name === 'ui-accent' && /^(text|ring|outline|decoration|caret)/.test(util))
        problems.push(`${whole}: accent is a fill; accent ink is var(--sys-color-accent-fixed)`);
    } else if (name.startsWith('ge-agents-')) {
      continue; // the categorical-hue check below owns these
    } else if (CONFIG_COLORS.has(name)) {
      problems.push(`${whole}: legacy GM3/GE color, use the lumi role`);
    } else if (!allowRaw && (name === 'white' || name === 'black' || TW_PALETTE.test(name))) {
      problems.push(`${whole}: Tailwind palette color, use a lumi role (or ui-black/<n> for a scrim)`);
    }
  }
  if (!allowRaw && /(^#[0-9a-f]{3,8}$)|((?<![\w-])rgba?\(\s*\d)/i.test(text.trim())) problems.push(`'${text.trim().slice(0, 60)}': raw color literal`);
  return problems;
}

let cachedFileLiterals: Array<{ name: string; texts: string[] }> | null = null;
function allFileLiterals(): Array<{ name: string; texts: string[] }> {
  if (cachedFileLiterals) return cachedFileLiterals;
  cachedFileLiterals = sources().map((file) => ({
    name: rel(file),
    texts: literals(fs.readFileSync(file, 'utf8'), file),
  }));
  return cachedFileLiterals;
}

describe('command-center colors use UI kit roles', () => {
  it('finds the Tailwind color config', () => {
    expect(CONFIG_COLORS.has('ui-surface')).toBe(true);
    expect(CONFIG_COLORS.has('ui-on-surface-low')).toBe(true);
    expect(CONFIG_COLORS.has('on-surface')).toBe(true); // a GM3 name, so legacy detection works
  });

  it('stops parsing colors at the balanced closing brace when other blocks follow', () => {
    const sample = [
      'module.exports = {',
      '  theme: {',
      '    extend: {',
      '      colors: {',
      "        'ui-surface': 'var(--sys-color-surface)',",
      '        /* comment with } brace */',
      "        'ui-brace': 'var(--fake-brace-}-token)',",
      '      },',
      '      spacing: {',
      "        'not-a-color': '1rem',",
      '      },',
      '    },',
      '  },',
      '};',
    ].join('\n');
    const block = extractColorsBlock(sample);
    const parsed = new Set([...block.matchAll(/^\s*'?([a-z0-9-]+)'?:\s*'/gm)].map((m) => m[1]));
    expect(parsed.has('ui-surface')).toBe(true);
    expect(parsed.has('ui-brace')).toBe(true);
    expect(parsed.has('not-a-color')).toBe(false);
    expect(colorsBlock.endsWith('}')).toBe(true);
  });

  it('flags the patterns it guards against', () => {
    expect(colorProblems('border-ui-outline-variant', false)).toHaveLength(1);
    expect(colorProblems('hover:bg-ui-surface-dim/50', false)).toHaveLength(1);
    expect(colorProblems('text-on-surface placeholder:text-outline bg-scrim', false)).toHaveLength(3);
    expect(colorProblems('bg-white text-gray-500 bg-[#F0FDF4]', false)).toHaveLength(3);
    expect(colorProblems('text-ui-accent', false)).toHaveLength(1);
    expect(colorProblems('bg-ui-accent text-ui-on-surface bg-ui-black/40 text-sm border-2', false)).toHaveLength(0);
    expect(colorProblems('text-[color:var(--sys-color-accent-fixed)] bg-ui-state-hover', false)).toHaveLength(0);
  });

  it('no source uses a color utility that renders nothing or bypasses the lumi roles', { timeout: 20_000 }, () => {
    const offenders: string[] = [];
    for (const { name, texts } of allFileLiterals()) {
      const allowRaw = name in RAW_COLOR_ALLOWED;
      for (const text of texts) {
        for (const p of colorProblems(text, allowRaw)) offenders.push(`${name}: ${p}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('guards UI_KIT_ROOTS against unallowlisted raw or legacy colors', { timeout: 20_000 }, () => {
    const offenders: string[] = [];
    for (const file of sources(UI_KIT_ROOTS)) {
      const name = rel(file);
      if (name in LEGACY_KIT_COLOR_ALLOWED) continue;
      const allowRaw = name in RAW_COLOR_ALLOWED || name in KIT_RAW_COLOR_ALLOWED;
      for (const text of literals(fs.readFileSync(file, 'utf8'), file)) {
        for (const p of colorProblems(text, allowRaw)) offenders.push(`${name}: ${p}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('only allowlisted files read the categorical hues', { timeout: 20_000 }, () => {
    const offenders = allFileLiterals()
      .filter(({ name }) => !(name in CATEGORICAL_ALLOWED))
      .filter(({ texts }) => texts.some((t) => t.includes('ge-agents-')))
      .map(({ name }) => name);
    expect(offenders).toEqual([]);
  });
});

export const REFERENCE_FACE =
  /(?<![\w-])(Inter(?: Display| Variable)?|SF Pro(?: Display| Text)?|-apple-system|BlinkMacSystemFont|system-ui|Segoe UI|Helvetica(?: Neue)?|Arial|Roboto|Geist(?: Mono)?|JetBrains Mono|Berkeley Mono|SF Mono|Menlo|IBM Plex(?: Sans| Mono)?)(?![\w-])/;

export function referenceFaces(text: string): string[] {
  const m = text.match(REFERENCE_FACE);
  return m ? [m[1]] : [];
}

describe('references give patterns, UI kit gives every value', () => {
  it('catches a borrowed face', () => {
    expect(referenceFaces("font-['Inter'] text-[13px]")).toEqual(['Inter']);
    expect(referenceFaces('font-family: -apple-system, BlinkMacSystemFont')).toEqual(['-apple-system']);
    expect(referenceFaces('body-medium text-ui-on-surface')).toEqual([]);
  });

  it('uses only Google Sans Flex and Google Sans Code in command-center sources', { timeout: 20_000 }, () => {
    const files = allFileLiterals();
    expect(files.length).toBeGreaterThan(100);
    const problems = files.flatMap(({ name, texts }) =>
      texts.flatMap((t) => referenceFaces(t).map((face) => `${name}: ${face}`)),
    );
    expect(problems).toEqual([]);
  });
});
