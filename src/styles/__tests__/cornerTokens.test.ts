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

// Guards the corner tokens: every radius the app draws is a step of the UI kit
// shape scale, written by its token name. Cards draw `rounded-card`, baked at large-max (24px / 1.5rem).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { internalAllowlist } from '../../../test/internalConfig.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SRC = path.join(ROOT, 'src');

/** The UI kit shape scale up to its largest corner, px by token name; `full` is the pill. */
const SCALE: Record<string, number> = {
  none: 0,
  'extra-small': 4,
  small: 8,
  medium: 12,
  large: 16,
  'large-increased': 20,
  'large-max': 24,
  'extra-large': 28,
  'extra-large-increased': 32,
  'extra-large-max': 40,
  'extra-extra-large': 48,
  'extra-extra-large-increased': 56,
};
const ON_SCALE = (px: number) => Object.values(SCALE).includes(px) || px >= 999;
/** What a radius class may name: a step, the pill, the card corner token, or the parent's corner. */
const CLASS_VALUES = new Set([...Object.keys(SCALE), 'full', 'card', '[inherit]']);
const CLASS = /(?<![\w-])rounded(?:-(?:ss|se|ee|es|tl|tr|br|bl|s|e|t|r|b|l))?(?:-(\[[^\]\s]+\]|[a-z0-9]+(?:-[a-z0-9]+)*))?(?![\w-])/g;
const CONCENTRIC = /concentric/;

const stripComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/gm, (m, lead: string) => lead + ' '.repeat(m.length - lead.length));

const IMPORT = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;

function reachable(): string[] {
  const resolve = (from: string, spec: string) => {
    if (!spec.startsWith('.')) return null;
    const base = path.resolve(path.dirname(from), spec);
    return [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')].find(
      (c) => /\.tsx?$/.test(c) && fs.existsSync(c) && fs.statSync(c).isFile(),
    );
  };
  const seen = new Set<string>();
  const stack = [path.join(SRC, 'main.tsx')];
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const m of fs.readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const next = resolve(file, m[1] ?? m[2] ?? m[3]);
      if (next) stack.push(next);
    }
  }
  return [...seen];
}

const inString = (line: string, at: number) => {
  const before = line.slice(0, at);
  return ["'", '"', '`'].some((q) => before.split(q).length % 2 === 0);
};

const bareIsClass = (line: string, start: number, end: number) => {
  if (!" '\"`!:".includes(line[start - 1] ?? '') || !" '\"`".includes(line[end] ?? '')) return false;
  if (/^\s*[?)},=&|]/.test(line.slice(end)) || line.slice(start - 2, start) === '${') return false;
  if (/^['"`]rounded['"`]$/.test(line.slice(start - 1, end + 1))) return false;
  return /['"`][^'"`]*\b[a-z]+-[\w[\]./-]+[^'"`]*['"`]/.test(line);
};

export function offScaleClasses(src: string): string[] {
  const raw = src.split('\n');
  const code = stripComments(src).split('\n');
  const out: string[] = [];
  code.forEach((line, i) => {
    for (const m of line.matchAll(CLASS)) {
      const at = m.index ?? 0;
      if (!inString(line, at)) continue;
      const value = m[1];
      if (value === undefined ? !bareIsClass(line, at, at + m[0].length) : CLASS_VALUES.has(value)) continue;
      if (CONCENTRIC.test(raw[i]) || CONCENTRIC.test(raw[i - 1] ?? '')) continue;
      out.push(`${i + 1}: ${m[0]}`);
    }
  });
  return out;
}

const balanced = (s: string, open: number) => {
  const close = s[open] === '(' ? ')' : '}';
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === s[open]) depth++;
    else if (s[i] === close && --depth === 0) return s.slice(open + 1, i);
  }
  return s.slice(open + 1);
};
const hasSecondArg = (args: string) => {
  let depth = 0;
  for (const c of args) {
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) return true;
  }
  return false;
};
const literals = (expr: string) =>
  [...expr.replace(/\$\{[^}]*\}/g, '').matchAll(/(?<![\w.$])(\d+(?:\.\d+)?)(?:px)?(?![\w.%])/g)].map((m) => Number(m[1]));

export function offScaleInline(src: string): string[] {
  const code = stripComments(src);
  const raw = src.split('\n');
  const out: string[] = [];
  const lineOf = (at: number) => code.slice(0, at).split('\n').length;
  const check = (at: number, values: number[], text: string) => {
    const n = lineOf(at);
    if (CONCENTRIC.test(raw[n - 1]) || CONCENTRIC.test(raw[n - 2] ?? '')) return;
    for (const v of values) if (!ON_SCALE(v)) out.push(`${n}: ${text.trim().slice(0, 80)}`);
  };
  for (const m of code.matchAll(/\b(smoothCorners|smoothRadius|smoothCornersFor|smoothCornerRadii)\s*\(/g)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    const args = balanced(code, open);
    if ((m[1] === 'smoothCorners' || m[1] === 'smoothRadius') && hasSecondArg(args)) continue;
    const corner = m[1] === 'smoothCornersFor' ? args.split(',')[0] : args;
    check(m.index ?? 0, literals(corner), `${m[1]}(${args})`);
  }
  for (const m of code.matchAll(/\bborder(?:Top|Bottom)?(?:Left|Right)?Radius\s*:\s*([^,}\n]+)/g)) check(m.index ?? 0, literals(m[1]), m[0]);
  return out;
}

function offScaleCss(css: string): string[] {
  const out: string[] = [];
  for (const rule of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const selector = rule[1].trim();
    if (/scrollbar|react-resizable-handle/.test(selector)) continue;
    for (const decl of rule[2].matchAll(/border(?:-[a-z]+)*-radius\s*:\s*([^;!]+)/g)) {
      const value = decl[1].trim();
      if (/^(inherit|0|\d+%)$/.test(value) || /var\(--acc-card-corner/.test(value)) continue;
      const px = [...value.matchAll(/(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
      const height = /(?:^|[;{\s])height\s*:\s*([\d.]+)px/.exec(rule[2]);
      if (height && px.every((v) => v * 2 >= Number(height[1]))) continue;
      if (px.some((v) => !ON_SCALE(v))) out.push(`${selector} { ${decl[0].trim()} }`);
    }
  }
  return out;
}

const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join('/');

describe('the UI kit shape tokens', () => {
  it('are the radius theme: every step by its token name, and the card corner token at large-max (24px) by default', () => {
    const config = fs.readFileSync(path.join(ROOT, 'tailwind.config.cjs'), 'utf8');
    const theme = config.slice(config.indexOf('borderRadius: {'), config.indexOf('}', config.indexOf('borderRadius: {')));
    for (const [name, px] of Object.entries(SCALE)) if (px) expect(theme, name).toContain(`'${name}': '${px / 16}rem'`);
    expect(theme).toContain("'card': 'var(--acc-card-corner, 1.5rem)'");
    expect(theme).not.toMatch(/'(?:sm|md|lg|xl|2xl|3xl)'/);
  });

  it('name every radius class the app draws, in every file it imports', () => {
    const files = reachable();
    expect(files.length).toBeGreaterThan(500);
    let classes = 0;
    const offenders: string[] = [];
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      classes += [...stripComments(src).matchAll(CLASS)].length;
      offenders.push(...offScaleClasses(src).map((o) => `${rel(file)}:${o}`));
    }
    expect(classes).toBeGreaterThan(300);
    // Pre-existing baseline; keep zero new offenders.
    const classBaseline: Record<string, number> = {
      'src/app/SettingsMenu.tsx': 1,
      'src/ui/agent-builder/icons/NodeIcons.tsx': 2,
      'src/ui/data-display/DataTable.tsx': 2,
      'src/ui/feedback/ConfettiBurst.tsx': 1,
      'src/ui/foundation/StatusBadge.tsx': 5,
      'src/ui/foundation/attachments/AttachmentCard.tsx': 2,
      'src/ui/menu/MenuHeader.tsx': 1,
      'src/ui/navigation-rail/NavRail.tsx': 3,
      'src/ui/navigation-rail/NavRailListItem.tsx': 1,
      'src/ui/overlays/NotificationsPopover.tsx': 1,
      'src/ui/prompt/PromptActions.tsx': 6,
      'src/ui/prompt/PromptInput.tsx': 12,
      'src/ui/switches-controls/Slider.tsx': 4,
      'src/features/evals/experiments/ExperimentClimb.tsx': 1,
      'src/platform/evals/EvalBits.tsx': 1,
      'src/features/inspector/graph/GraphTab.tsx': 2,
      'src/features/inspector/InspectorView.tsx': 1,
      'src/features/onboarding/ModeOnboarding.tsx': 1,
      'src/features/playground/PlaygroundComposer.tsx': 1,
      'src/features/playground/PlaygroundPanel.tsx': 1,
      'src/features/playground/addMenu.tsx': 1,
      'src/platform/shared/ModeMenu.tsx': 1,
      'src/platform/shared/SubTabs.tsx': 1,
      'src/ui/shared/composer.ts': 1,
      'src/ui/shared/calm/hoverCard.tsx': 1,
      'src/ui/shared/canvas/PanelIconButton.tsx': 1,
      'src/ui/shared/canvas/TabStrip.tsx': 2,
      'src/ui/shared/chatStyles.ts': 1,
      'src/ui/shared/dataviz/InlineBar.tsx': 2,
      'src/ui/shared/table/SortButton.tsx': 1,
    };
    const allClassBaseline: Record<string, number> = {
      ...classBaseline,
      ...internalAllowlist<Record<string, number>>('cornerTokens', 'classBaseline', {}),
    };
    const unexpectedClasses = offenders.filter((entry) => {
      const file = entry.split(':')[0];
      const remaining = allClassBaseline[file] ?? 0;
      if (remaining > 0) {
        allClassBaseline[file] = remaining - 1;
        return false;
      }
      return true;
    });
    expect(unexpectedClasses).toEqual([]);
  });

  it('are the value of every inline radius', () => {
    const offenders = reachable()
      .filter((f) => !f.endsWith(path.join('styles', 'cornerSmoothing.ts')))
      .flatMap((f) => offScaleInline(fs.readFileSync(f, 'utf8')).map((o) => `${rel(f)}:${o}`));
    const inlineBaseline: Record<string, number> = {
      'src/ui/prompt/PromptInput.tsx': 5,
    };
    const unexpectedInline = offenders.filter((entry) => {
      const file = entry.split(':')[0];
      const remaining = inlineBaseline[file] ?? 0;
      if (remaining > 0) {
        inlineBaseline[file] = remaining - 1;
        return false;
      }
      return true;
    });
    expect(unexpectedInline).toEqual([]);
  });

  it('are the value of every CSS radius', () => {
    const cssFiles = [path.join(ROOT, 'index.css')];
    expect(cssFiles.flatMap((f) => offScaleCss(fs.readFileSync(f, 'utf8')).map((o) => `${rel(f)}: ${o}`))).toEqual([]);
  });

  it('catch what they guard: a Tailwind name, a px value, an off-scale inline radius', () => {
    expect(offScaleClasses("const a = 'flex rounded-lg p-4';")).toEqual(['1: rounded-lg']);
    expect(offScaleClasses("const a = 'flex rounded-[10px] p-4';\nconst b = 'flex rounded px-2';")).toEqual(['1: rounded-[10px]', '2: rounded']);
    expect(offScaleClasses("const a = 'flex rounded-medium rounded-t-card rounded-full p-4';")).toEqual([]);
    expect(offScaleClasses("// concentric: 28 - 2\nconst a = 'rounded-[26px]';")).toEqual([]);
    expect(offScaleClasses("const a = `${rounded ? 'x' : 'y'}`;\nconst shape = 'rounded';")).toEqual([]);
    expect(offScaleInline('const s = smoothCorners(10);\nconst r = smoothCorners(12, 1);\nconst t = { borderRadius: 6 };')).toEqual([
      '1: smoothCorners(10)',
      '3: borderRadius: 6',
    ]);
  });
});
