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

// Guards `[table kit only]` (`rules/table-treatment.md`): every `<table>` a product file draws is drawn by
// the kit: `useTable` (or `useTableColumns`) for its columns, so widths fit the content and never hide, inside
// `ScrollX`, which gives it the keyboard (`[table keys]`). A new table uses the SDK `table` pattern
// (`sdk/patterns/table/Table.tsx`), which does all of it. The allow-list below names the hand-built tables left;
// it only shrinks.
import fs from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { PRODUCT_ROOTS, SRC, readSource, sourceFiles } from '../../../test/sourceIndex.ts';
import { internalAllowlist } from '../../../test/internalConfig.ts';
import { fitAccColumns, type ColumnSpec } from '../../ui/shared/table/tableColumns.ts';

const rel = (abs: string) => path.relative(SRC, abs).split(path.sep).join('/');

/** A file that draws a `<table>` element in JSX (not a comment that names one). */
export function drawsTable(text: string): boolean {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  return /<table[\s>]/.test(code);
}

/** A file whose table the kit draws: the column hook, or the SDK `table` pattern. */
export function usesKit(text: string): boolean {
  return /\buseTable(Columns)?\s*(<[^>()]*>)?\s*\(/.test(text) || /from\s+'[^']*sdk\/patterns\/table\/Table\.tsx'/.test(text);
}

const codeOf = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/** `<table>` elements a file draws in JSX. */
export function tableCount(text: string): number {
  return [...codeOf(text).matchAll(/<table[\s>]/g)].length;
}

/** Kit column hooks a file calls: each drawn `<table>` needs one. */
export function kitCount(text: string): number {
  return [...codeOf(text).matchAll(/\buseTable(Columns)?\s*(<[^>()]*>)?\s*\(/g)].length;
}

/** Hand-built tables still allowed, by file from `src/`, with why. The list only shrinks. */
const ALLOWED: Readonly<Record<string, string>> = {
  'ui/shared/conversation/MarkdownLite.tsx': 'chat markdown tables rendered inside conversation messages',
};

const population = () =>
  sourceFiles(PRODUCT_ROOTS, { ext: /\.tsx$/ })
    .filter((f) => !/__tests__/.test(f.abs) && drawsTable(f.text))
    .map((f) => ({ file: rel(f.abs), kit: usesKit(f.text) }));

describe('[table kit only] every table is drawn by the table kit', () => {
  it('reads tables and kit calls (canaries)', () => {
    expect(drawsTable('const x = <table id="a"><tbody /></table>;')).toBe(true);
    expect(drawsTable('/** `<table id>-filter-<key>` */ const y = 1;')).toBe(false);
    expect(usesKit('const t = useTable<Row>({ id });')).toBe(true);
    expect(usesKit('const w = useTableColumns({ id });')).toBe(true);
    expect(usesKit("import { Table } from '../../sdk/patterns/table/Table.tsx';")).toBe(true);
    expect(usesKit('<table><PageTableHead columns={c} /></table>')).toBe(false);
    // A second hand-built table in a file that calls the kit once.
    const two = 'const a = useTable({ id }); const x = <table ref={a.tableRef} />; const y = <table><tr /></table>;';
    expect(tableCount(two)).toBe(2);
    expect(kitCount(two)).toBe(1);
  });

  it('scans a real population', () => {
    const all = population();
    expect(all.length).toBeGreaterThanOrEqual(20);
    expect(all.filter((t) => t.kit).length).toBeGreaterThanOrEqual(10);
  });

  it('finds no hand-built table outside the allow-list', () => {
    const offenders = population()
      .filter((t) => !t.kit && !ALLOWED[t.file])
      .map((t) => t.file);
    expect(offenders).toEqual([]);
  });

  it('counts per table, not per file: each `<table>` in a kit file has its own column hook', () => {
    const offenders = sourceFiles(PRODUCT_ROOTS, { ext: /\.tsx$/ })
      .filter((f) => !/__tests__/.test(f.abs) && drawsTable(f.text) && usesKit(f.text) && !ALLOWED[rel(f.abs)])
      .filter((f) => !/sdk\/patterns\/table\/Table\.tsx'/.test(f.text) || kitCount(f.text) > 0)
      .filter((f) => tableCount(f.text) > kitCount(f.text))
      .map((f) => `${rel(f.abs)}: ${tableCount(f.text)} tables, ${kitCount(f.text)} kit hooks`);
    expect(offenders).toEqual([]);
  });

  it('keeps no stale allow-list entry: each still draws a hand-built table', () => {
    const byFile = new Map(population().map((t) => [t.file, t.kit]));
    const stale = Object.keys(ALLOWED).filter((file) => byFile.get(file) !== false);
    expect(stale).toEqual([]);
  });

  it('keeps the Fleet group page tables on the kit', () => {
    const byFile = new Map(population().map((t) => [t.file, t.kit]));
    expect(byFile.get('features/fleet/FleetMatrix.tsx')).toBe(true);
    expect(byFile.get('features/fleet/extensionRows/FleetExtensionRows.tsx')).toBe(true);
    expect(ALLOWED['features/fleet/FleetMatrix.tsx']).toBeUndefined();
    expect(ALLOWED['features/fleet/extensionRows/FleetExtensionRows.tsx']).toBeUndefined();
  });
});

// ---- Merged from tableCellHeight.test.ts: every kit row is 48px ----

export function kitCellTags(text: string): { line: number; tag: string }[] {
  const out: { line: number; tag: string }[] = [];
  for (const m of text.matchAll(/<DataTable(?:Cell|Row)\b/g)) {
    let depth = 0;
    for (let i = m.index; i < text.length; i++) {
      const c = text[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0 && text[i - 1] !== '=') {
        out.push({ line: text.slice(0, m.index).split('\n').length, tag: text.slice(m.index, i + 1) });
        break;
      }
    }
  }
  return out;
}

export function heightClasses(tag: string): string[] {
  const classes = [...tag.matchAll(/className=(?:"([^"]*)"|\{([^}]*)\})/g)].map((m) => m[1] ?? m[2]).join(' ');
  return [...classes.matchAll(/(?:^|[\s'"`])(!?(?:h-(?:\d+(?:\.\d+)?|\[[^\]]+\]|auto)|min-h-[\w.[\]-]+|py-(?:[1-9][\w.]*|\[[^\]]+\])|pt-[\w.[\]-]+|pb-[\w.[\]-]+|align-top))(?=$|[\s'"`])/g)]
    .map((m) => m[1] as string)
    .filter((c) => c !== 'h-12' && c !== '!h-12');
}

const HEIGHT_ALLOWED: Readonly<Record<string, string>> = {
  'ui/shared/conversation/MarkdownLite.tsx': 'chat markdown tables',
  'platform/extensions/AgentPanelBlocks.tsx': 'a wrapping column takes 8px above and below its second line, so its row grows to 56px',
  'features/fleet/tables/AllAgentsTable.tsx': 'the add row (h-9) under the agents table',
};

describe('[table treatment] every kit row is 48px: no cell or row sets its own height', () => {
  const cellPopulation = () =>
    sourceFiles(SRC, { ext: /\.tsx$/ })
      .filter((f) => !/__tests__|\/gallery\//.test(f.abs))
      .map((f) => ({ file: rel(f.abs), tags: kitCellTags(f.text) }))
      .filter((f) => f.tags.length > 0);

  it('reads tags and classes (canaries)', () => {
    expect(heightClasses(kitCellTags('<DataTableCell className="!h-16 px-4">')[0]!.tag)).toEqual(['!h-16']);
    expect(heightClasses(kitCellTags('<DataTableCell className={cn("py-4", a && "x")} onClick={(e) => e.x > 1}>')[0]!.tag)).toEqual(['py-4']);
    expect(heightClasses('<DataTableRow className="h-[56px]">')).toEqual(['h-[56px]']);
    expect(heightClasses('<DataTableCell className="!h-12 whitespace-nowrap py-0">')).toEqual([]);
  });

  it('the owner draws 48px cells with no block padding', () => {
    const owner = readSource(path.join(SRC, 'ui/data-display/DataTable.tsx'));
    expect(owner).toMatch(/'h-12 px-4 body-medium'/);
  });

  it('scans a real population', () => {
    expect(cellPopulation().length).toBeGreaterThanOrEqual(20);
  });

  it('finds no cell or row with its own height outside the list', () => {
    const offenders = cellPopulation()
      .filter((f) => !HEIGHT_ALLOWED[f.file])
      .flatMap((f) => f.tags.filter((t) => heightClasses(t.tag).length).map((t) => `${f.file}:${t.line} ${heightClasses(t.tag).join(' ')}`));
    expect(offenders).toEqual([]);
  });

  it('keeps no stale exception', () => {
    const byFile = new Map(cellPopulation().map((f) => [f.file, f.tags.some((t) => heightClasses(t.tag).length > 0)]));
    expect(Object.keys(HEIGHT_ALLOWED).filter((file) => !byFile.get(file))).toEqual([]);
  });
});

// ---- Merged from tableTreatment.test.ts: body text is Body M in primary ink ----

const TREATMENT_ROOTS = [...PRODUCT_ROOTS, path.join(SRC, 'ui/data-display'), path.join(SRC, 'sdk/patterns')];
const TREATMENT_BANNED: readonly (readonly [RegExp, string])[] = [
  [/(^|[\s:])text-ui-on-surface-variant(?=\s|$)/, 'muted ink'],
  [/(^|[\s:])body-small(-emphasized)?(?=\s|$)/, 'Body S'],
  [/(^|[\s:])text-\[(?:[0-9]|1[0-4])px\]/, 'text under Body M'],
  [/(^|[\s:])(text-xs|text-sm|label-small|caption)(?=\s|$)/, 'text under Body M'],
];
const STATUS_INK = /(^|[\s:])text-ui-(error|warning|positive)(?=\s|$)/;
const MUTED_NAME = /muted/i;
const STATUS_INK_OWNER = 'STATUS_TONE_INK';
const STATUS_WORD_CELLS = new Set(['features/fleet/tables/StatusCell.tsx']);
const TONE_NAME = /^(STATUS_TONE_INK|TONE_INK|STATE_INK|STATUS_INK|TROUBLE_INK|toneInk|stateInk)$/;
const CODE_NAME = /^(CODE_STYLE|CODE_FACE|CODE_FONT_FAMILY|MONO_STYLE)$/;
const CODE_TAGS = new Set(['Mono', 'code', 'pre', 'kbd']);
const TABLE_FILE = /<table[\s>]|DataTableCell|TableHead|useTable\(/;
const CELL_FILE = /(Cell|Cells|cells)\.tsx$/;
const CELL_RENDERER = /^([A-Z]\w*Cell|Fact[A-Z]\w*|Pick[A-Z]\w*)$/;
const TREATMENT_KNOWN: Readonly<Record<string, string>> = {};

export interface CellFinding {
  file: string;
  line: number;
  tag: string;
  reason: string;
}

const jsxTagName = (node: ts.JsxOpeningLikeElement): string => node.tagName.getText();

function classParts(expr: ts.Node): { strings: string[]; names: string[] } {
  const strings: string[] = [];
  const names: string[] = [];
  const walk = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) strings.push(n.text);
    else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) strings.push(n.text);
    else if (ts.isIdentifier(n)) names.push(n.text);
    ts.forEachChild(n, walk);
  };
  walk(expr);
  return { strings, names };
}

function styleBreaks(expr: ts.Node): string | null {
  let found: string | null = null;
  const walk = (n: ts.Node) => {
    if (found) return;
    if (ts.isIdentifier(n) && CODE_NAME.test(n.text)) found = 'code face';
    else if (ts.isPropertyAssignment(n) && n.name.getText() === 'fontFamily') found = 'code face';
    else if (ts.isPropertyAssignment(n) && n.name.getText() === 'fontSize' && ts.isNumericLiteral(n.initializer) && Number(n.initializer.text) < 15)
      found = 'text under Body M';
    ts.forEachChild(n, walk);
  };
  walk(expr);
  return found;
}

function elementBreaks(el: ts.JsxOpeningLikeElement, statusWords: boolean): string[] {
  const tag = jsxTagName(el);
  const out: string[] = [];
  if (CODE_TAGS.has(tag)) out.push('code face');
  for (const attr of el.attributes.properties) {
    if (!ts.isJsxAttribute(attr) || !attr.initializer) continue;
    const name = attr.name.getText();
    if (name === 'className') {
      const { strings, names } = classParts(attr.initializer);
      for (const s of strings) for (const [re, reason] of TREATMENT_BANNED) if (re.test(s)) out.push(reason);
      const statusLiteral = strings.some((s) => STATUS_INK.test(s));
      const statusName = names.some((n) => TONE_NAME.test(n));
      if (tag === 'Icon') {
        if (statusWords && (statusLiteral || statusName)) out.push('status glyph');
      } else if (statusLiteral || (statusName && !(statusWords && names.includes(STATUS_INK_OWNER)))) {
        out.push('status ink on words');
      }
      if (names.some((n) => MUTED_NAME.test(n))) out.push('muted ink');
    } else if (name === 'style') {
      const reason = styleBreaks(attr.initializer);
      if (reason) out.push(reason);
    }
  }
  return out;
}

export function scanTableCells(file: string, text: string): { cells: number; findings: CellFinding[] } {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const findings: CellFinding[] = [];
  let cells = 0;
  const seen = new Set<string>();
  const statusWords = STATUS_WORD_CELLS.has(file);
  const scanSubtree = (root: ts.Node) => {
    const walk = (n: ts.Node) => {
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
        for (const reason of elementBreaks(n, statusWords)) {
          const line = sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
          const key = `${line}|${reason}`;
          if (seen.has(key)) continue;
          seen.add(key);
          findings.push({ file, line, tag: jsxTagName(n), reason });
        }
      }
      ts.forEachChild(n, walk);
    };
    walk(root);
  };
  const visit = (n: ts.Node) => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const opening = ts.isJsxElement(n) ? n.openingElement : n;
      const tag = jsxTagName(opening);
      if (tag === 'DataTableCell' || tag === 'td') {
        cells++;
        scanSubtree(n);
        return;
      }
    }
    const named =
      (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && n.name.text) ||
      (ts.isFunctionDeclaration(n) && n.name?.text) ||
      '';
    if (named && CELL_RENDERER.test(named) && named !== 'DataTableCell' && named !== 'DataTableHeaderCell') {
      cells++;
      scanSubtree(n);
      return;
    }
    if (
      ts.isPropertyAssignment(n) &&
      n.name.getText() === 'cell' &&
      (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))
    ) {
      cells++;
      scanSubtree(n.initializer);
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { cells, findings };
}

describe('[table treatment] table body text is Body M in primary ink', () => {
  const productScan = () => {
    let cells = 0;
    let files = 0;
    const findings: CellFinding[] = [];
    for (const root of TREATMENT_ROOTS) {
      for (const f of sourceFiles(root, { ext: /\.tsx$/ })) {
        if (!TABLE_FILE.test(f.text) && !CELL_FILE.test(f.abs)) continue;
        const rPath = rel(f.abs);
        const r = scanTableCells(rPath, f.text);
        if (r.cells === 0) continue;
        files++;
        cells += r.cells;
        findings.push(...r.findings.filter((x) => !TREATMENT_KNOWN[`${x.file}:${x.reason}`]));
      }
    }
    return { cells, files, findings };
  };

  it('reads cells, cell renderers and their classes (canaries)', () => {
    const src = `
      const Row = () => (
        <tr>
          <DataTableCell><span className="text-ui-on-surface-variant">muted</span></DataTableCell>
          <DataTableCell><span className={cn('tabular-nums', 'body-small')}>small</span></DataTableCell>
          <td><span style={CODE_STYLE} className="text-[13px] leading-5">code</span></td>
          <td><Icon className="text-ui-error">error</Icon><span>Failed</span></td>
          <td><span className="text-ui-warning">Regressed</span></td>
          <td><span className={STATUS_TONE_INK.warning}>High latency</span></td>
          <DataTableCell><span className={ACC_CARD_MUTED}>x</span></DataTableCell>
          <DataTableCell className="tabular-nums">ok</DataTableCell>
        </tr>
      );
      const Outside = () => <p className="body-small text-ui-on-surface-variant">not a cell</p>;
      const OwnerCell = () => <span className="text-ui-on-surface-variant">owner</span>;
      const FactState = ({ tone }) => <span className={cn('truncate', TONE_INK[tone])}>word</span>;
      const columns = [{ key: 'rev', cell: (r) => <Mono>{r.rev}</Mono> }, { key: 'n', label: <span className="body-small">head</span> }];
    `;
    const r = scanTableCells('canary.tsx', src);
    expect(r.cells).toBe(11);
    expect(r.findings.map((f) => `${f.tag}:${f.reason}`).sort()).toEqual(
      [
        'span:muted ink',
        'span:Body S',
        'span:code face',
        'span:text under Body M',
        'span:status ink on words',
        'span:status ink on words',
        'span:muted ink',
        'span:muted ink',
        'span:status ink on words',
        'Mono:code face',
      ].sort(),
    );
  });

  it('reads the agents tables Status cell as words in their status ink, never a glyph (canaries)', () => {
    const src = `
      const StatusCell = ({ s }) => (
        <span>
          <Icon className={STATUS_TONE_INK[s.severity]}>{s.glyph}</Icon>
          <Icon className="text-ui-warning">warning</Icon>
          <span className={cn('min-w-0 truncate', STATUS_TONE_INK[s.severity])}>{s.word}</span>
          <span className="text-ui-error">Deploy failed</span>
          <span className={cn('truncate', TONE_INK[s.severity])}>{s.word}</span>
        </span>
      );
    `;
    const r = scanTableCells('features/fleet/tables/StatusCell.tsx', src);
    expect(r.cells).toBe(1);
    expect(r.findings.map((f) => `${f.line}:${f.tag}:${f.reason}`)).toEqual([
      '4:Icon:status glyph',
      '5:Icon:status glyph',
      '7:span:status ink on words',
      '8:span:status ink on words',
    ]);
  });

  it('scans a real population', () => {
    const { cells, files } = productScan();
    expect(files).toBeGreaterThanOrEqual(15);
    expect(cells).toBeGreaterThanOrEqual(80);
  });

  it('finds no muted, small, code-face or status-colored words in any table body, and no glyph in the Status column', () => {
    const { findings } = productScan();
    expect(findings.map((f) => `${f.file}:${f.line} <${f.tag}> ${f.reason}`)).toEqual([]);
  });
});

// ---- Merged from tableColumnsNeverHide.test.ts: no drop ranks and every table scrolls horizontally ----

const HOST_SCROLLER: Record<string, { host: string; component: string }> = {
  'features/deployments/logs/logRows.tsx': { host: 'features/deployments/logs/DeploymentLogs.tsx', component: 'LogsTable' },
  'features/evals/runs/RunCasesTable.tsx': { host: 'features/evals/runs/RunDetail.tsx', component: 'RunCasesTable' },
  'features/traces/list/TracesListParts.tsx': { host: 'features/traces/ExtensionTracesList.tsx', component: 'ExtensionRunsTable' },
};

describe('no column steps aside (`[table overflow]`)', () => {
  const productFiles = sourceFiles(PRODUCT_ROOTS);

  it('no source under command-center gives a column a `drop` rank, and ColumnSpec has no `drop`', () => {
    const offenders = productFiles.filter((f) => /\bdrop\??:\s*\d/.test(f.text)).map((f) => rel(f.abs));
    expect(offenders, 'a `drop: N` column rank').toEqual([]);
    const owner = readSource(path.join(SRC, 'ui/shared/table/tableColumns.ts'));
    const spec = owner.slice(owner.indexOf('export interface ColumnSpec'), owner.indexOf('export interface ColumnMeasure'));
    expect(spec).not.toMatch(/\bdrop\??:/);
    expect(owner).not.toMatch(/export\s+(const|function|let)\s+\w*drop/i);
    expect(owner).not.toMatch(/\.drop\b/);
  });

  it('the fit keeps every column at every room, and its widths reach the room or past it', () => {
    const specs: ColumnSpec[] = [
      { key: 'check', fixed: 36 },
      { key: 'name', shrink: true },
      { key: 'message', fill: true },
      { key: 'actions', fixed: true },
      { key: 'adk', wrap: true },
      { key: 'cost' },
    ];
    const m = { content: { check: 20, name: 240, message: 1800, actions: 84, adk: 160, cost: 64 }, least: { adk: 90 }, head: { message: 60 } };
    const keys = specs.map((s) => s.key);
    for (const room of [2000, 400, 100, 0]) {
      const fit = fitAccColumns(specs, m, room);
      expect(fit.shown, `room ${room}`).toEqual(keys);
      expect(Object.keys(fit.widths), `room ${room}`).toEqual(keys);
      const sum = Object.values(fit.widths).reduce((t, w) => t + w, 0);
      expect(sum, `room ${room}`).toBeGreaterThanOrEqual(room - 0.5);
      const need = 36 + 240 + 72 + 84 + 90 + 64 + 9 * 12;
      if (need > room) expect(sum, `room ${room}`).toBeGreaterThan(room);
      for (const k of keys) expect(fit.widths[k], `${k} at ${room}`).toBeGreaterThan(0);
    }
  });

  it('every table sits in a horizontal scroller: its own file draws `<ScrollX`, or a named host does', () => {
    const users = productFiles.filter((f) => /\buseTable(Columns)?\(/.test(f.text) && !rel(f.abs).startsWith('ui/shared/table/'));
    expect(users.length).toBeGreaterThanOrEqual(7);
    const missing: string[] = [];
    for (const f of users) {
      const p = rel(f.abs);
      if (f.text.includes('<ScrollX')) continue;
      const entry = HOST_SCROLLER[p];
      if (!entry) {
        missing.push(p);
        continue;
      }
      const host = readSource(path.join(SRC, entry.host));
      expect(host, `${entry.host} imports ${entry.component}`).toMatch(
        new RegExp(`import\\s*\\{[^}]*\\b${entry.component}\\b[^}]*\\}`),
      );
      expect(host, `${entry.host} wraps ${entry.component} in ScrollX`).toMatch(
        new RegExp(`<ScrollX[^>]*>[\\s\\S]*<${entry.component}\\b`),
      );
    }
    expect(missing).toEqual([]);
  });
});

// ---- Merged from evalTraceTablesKit.test.ts: eval, dataset and trace kit tables ----

const KIT_TABLES: Readonly<Record<string, { sorts: boolean }>> = {
  'features/evals/experiments/ExperimentsList.tsx': { sorts: true },
  'features/evals/experiments/SavedExperiments.tsx': { sorts: true },
  'features/evals/experiments/ExperimentTask.tsx': { sorts: false },
  'features/evals/experiments/ExperimentResults.tsx': { sorts: false },
  'features/evals/runs/AllAgentsRuns.tsx': { sorts: false },
  'features/evals/datasets/AllAgentsDatasets.tsx': { sorts: false },
  'features/evals/datasets/DatasetDetail.tsx': { sorts: true },
  'features/evals/datasets/DatasetsView.tsx': { sorts: true },
  'features/traces/list/TracesListParts.tsx': { sorts: false },
};
const allKitTables: Readonly<Record<string, { sorts: boolean }>> = {
  ...KIT_TABLES,
  ...internalAllowlist<Record<string, { sorts: boolean }>>('tableKitOnly', 'KIT_TABLES', {}),
};

const stripJsxComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

const EVAL_TRACE_BANNED: readonly { id: string; re: RegExp }[] = [
  { id: 'hand-built head (EvalTableHead, PageTableHead)', re: /<(?:EvalTableHead|PageTableHead)\b/ },
  { id: 'hand-built row or cell (<tr>, <td>, <th>)', re: /<(?:tr|td|th)[\s>]/ },
  { id: 'fixed-width colgroup', re: /<colgroup\b|<col\s/ },
  { id: 'table-fixed or a minimum width on the table', re: /table-fixed|minWidth:\s*tableMinWidth|min-w-\[\d+px\]/ },
  { id: 'header label cut at a fixed width', re: /max-w-\[100px\]\s+truncate/ },
  { id: 'sort without the kit (useTableSort)', re: /\buseTableSort\s*\(/ },
  { id: '56px rows', re: /!h-14\b/ },
  { id: 'top-aligned 12px cell padding', re: /py-3\s+align-top|px-4 py-3 align-top/ },
  { id: 'a solid line under every row', re: /<(?:tr|DataTableRow)\b[^>]*border-b border-ui-on-surface-low/ },
  { id: 'hand padding that makes rows taller than 48px', re: /<DataTableCell[^>]*\bpy-2\.5\b/ },
];

export function bannedIn(text: string): string[] {
  const c = stripJsxComments(text);
  return EVAL_TRACE_BANNED.filter((b) => b.re.test(c)).map((b) => b.id);
}

export function columnBlocks(text: string): string[] {
  const c = stripJsxComments(text);
  const out: string[] = [];
  const re = /TableColumn<[^>]+>\[\]\s*=\s*\[/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(c))) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < c.length && depth > 0; i++) {
      if (c[i] === '[') depth++;
      else if (c[i] === ']') depth--;
    }
    out.push(c.slice(m.index, i));
  }
  return out;
}

const useTableCalls = (text: string) => stripJsxComments(text).match(/\buseTable\s*(?:<[^>()]*>)?\s*\(\{[\s\S]*?\}\);/g) ?? [];

describe('[table kit only] the eval, dataset and trace tables are drawn by the kit', () => {
  const HAS_INTERNAL = fs.existsSync(path.join(SRC, '_internal'));
  const ACTIVE_KIT_TABLES = Object.keys(allKitTables).filter((file) => HAS_INTERNAL || !file.startsWith('_internal/'));
  const readRel = (file: string) => fs.readFileSync(path.join(SRC, file), 'utf8');

  it('reads the banned pieces and the column blocks (canaries)', () => {
    expect(bannedIn('<table className="w-full table-fixed border-collapse" style={{ minWidth: tableMinWidth }}>')).toContain('table-fixed or a minimum width on the table');
    expect(bannedIn('<DataTableCell className="!h-14 max-w-[52vw]">')).toEqual(['56px rows']);
    expect(bannedIn("const CELL = 'px-4 py-3 align-top';")).toEqual(['top-aligned 12px cell padding']);
    expect(bannedIn('<tr key={k} className="border-b border-ui-on-surface-low">')).toContain('a solid line under every row');
    expect(bannedIn('<EvalTableHead columns={c} />')).toEqual(['hand-built head (EvalTableHead, PageTableHead)']);
    expect(bannedIn('<span className="inline-block max-w-[100px] truncate align-bottom">')).toEqual(['header label cut at a fixed width']);
    expect(bannedIn('// a <td> in a comment, and EvalTableHead named\nconst ok = 1;')).toEqual([]);
    expect(columnBlocks("const columns: TableColumn<Row>[] = [{ key: 'a', label: A, value: (r) => r.a }];\nconst x = [1];")).toEqual([
      "TableColumn<Row>[] = [{ key: 'a', label: A, value: (r) => r.a }]",
    ]);
  });

  it.each(ACTIVE_KIT_TABLES)('%s draws its table with the kit and no hand-built piece', (file) => {
    const text = readRel(file);
    expect(/<table[\s>]/.test(stripJsxComments(text))).toBe(true);
    expect(text).toMatch(/\buseTable\s*(?:<[^>()]*>)?\s*\(/);
    expect(stripJsxComments(text)).toMatch(/<TableHead\b/);
    expect(stripJsxComments(text)).toMatch(/\{\.\.\.tableLayout\(/);
    expect(stripJsxComments(text)).toMatch(/<ColGroup\b/);
    expect(bannedIn(text)).toEqual([]);
  });

  it.each(ACTIVE_KIT_TABLES)('%s adds no resize edge and no sort its table did not have', (file) => {
    const text = readRel(file);
    const calls = useTableCalls(text);
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call).toMatch(/\bresize:\s*false\b/);
    const blocks = columnBlocks(text);
    expect(blocks.length).toBeGreaterThan(0);
    const sorted = blocks.some((b) => /\b(?:value|compare):/.test(b)) || /\.\.\.sort\b/.test(stripJsxComments(text));
    expect(sorted).toBe(allKitTables[file].sorts);
  });

  it('draws the hairline between two rows only, never under the last', () => {
    for (const file of ACTIVE_KIT_TABLES) {
      const c = stripJsxComments(readRel(file));
      const rows = c.split('<DataTableRow').slice(1).map((r) => r.split(/<DataTableCell|<RowCheckbox|\{cells\}|<\/DataTableRow>/)[0]);
      expect(rows.length, file).toBeGreaterThan(0);
      for (const row of rows) expect(row, file).toMatch(/divider=\{[^}]*<\s*[\w.]+\.length - 1\}|divider=\{divider\}/);
    }
  });
});
