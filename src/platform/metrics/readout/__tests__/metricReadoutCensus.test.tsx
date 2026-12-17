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

// Hub-mode census test: verifies every `MetricReadout` and `fleet-metrics/v1` KPI card
// carries an explicit basis in its hover card (never inline on the card face), across all basis
// kinds, hub transports, and source render sites.
import fs from 'node:fs';
import path from 'node:path';
import React, { useEffect } from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../../app/Routes.tsx';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ACC_KM_NO_LATENCY } from '../../../../copy/keyMetrics.ts';
import { ACC_MM_EVAL_COVERAGE_WINDOW } from '../../../../copy/managerMetrics.ts';
import { HttpHubClient, clearAgentsListCache, type FleetMetric, type FleetMetricsDoc, type MetricBasisKind } from '../../../../hub/index.ts';
import { createFakeFleetHubClient, createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { resetAccModeForTests, setAccMode, type Mode } from '../../../shared/mode.ts';
import { resetKeyMetricsForTests } from '../../../shared/keyMetricsStore.ts';
import { resetHomeGroupStores } from '../../../fleet/homeGroupStores.ts';
import { resetAccHoverForTests } from '../../../../ui/shared/calm/hover.ts';
import { resetHoverForTests } from '../../../../sdk/core/popups/hover.ts';
import { hover as hoverOn, leave } from '../../../../sdk/testing/input.ts';
import { ManagerHomeProvider, useBuildManagerHomeData, type ManagerHomeData } from '../../../../features/fleet/home/managerHomeContext.tsx';
import type { ManagerDomainCardItem } from '../../../../features/fleet/home/groups/ManagerDomainCardsSection.tsx';
import { buildCostModel } from '../../../../features/fleet/home/groups/costModel.ts';
import { buildGovernanceModel } from '../../../../features/fleet/home/groups/governanceModel.ts';
import { buildInventoryCardItems } from '../../../../features/fleet/home/groups/inventoryModel.ts';
import { useIssuesModel } from '../../../../features/fleet/home/groups/issuesModel.ts';
import { PRODUCT_ROOTS, SRC, readSource, sourcePaths } from '../../../../../test/sourceIndex.ts';
import { MetricReadout, formatReadoutBasis, formatReadoutCoverage, formatReadoutWindow, hasExplicitBasis } from '../index.ts';
import { PlatformQueryProvider } from '../../../query/index.ts';

beforeEach(() => {
  resetAccHoverForTests();
});

afterEach(() => {
  cleanup();
  resetAccHoverForTests();
});

const BASIS_KINDS: readonly MetricBasisKind[] = ['measured', 'estimated', 'reported', 'unmeasured'];

describe('MetricReadout hub-mode basis census', () => {
  it('always keeps basis off the card face at rest and exposes non-empty basis on hover across all basis kinds', () => {
    for (const kind of BASIS_KINDS) {
      for (const value of [0, 42.5, null] as const) {
        const metric: FleetMetric = {
          id: `metric_${kind}`,
          label: `Metric ${kind}`,
          unit: 'count',
          kind: 'count',
          value,
          basis: { kind, source: 'cloud_monitoring' },
          coverage: { measured: value === null ? 0 : 12, in_scope: 15 },
        };
        const { container, unmount } = render(<MetricReadout metric={metric} range="7d" />);
        const rootEl = container.querySelector<HTMLElement>('[id^="acc-metric-readout-"]')!;
        // The face is the status card's: the label, then a value (a dash when unmeasured).
        expect(rootEl.textContent?.replace(metric.label, '').trim().length).toBeGreaterThan(0);
        expect(container.querySelector('[data-acc-readout-basis]')).toBeNull();

        fireEvent.pointerEnter(rootEl.querySelector<HTMLElement>('[data-acc-status-hover-trigger="figure"]')!, { pointerType: 'mouse' });
        const basisEl = document.querySelector('[data-acc-readout-hovercard] [data-acc-readout-basis]');
        expect(basisEl?.textContent?.trim().length).toBeGreaterThan(0);
        expect(hasExplicitBasis(metric.basis)).toBe(true);
        unmount();
        resetAccHoverForTests();
      }
    }
  });

  it('enforces explicit basis on every metric returned by HttpHubClient in hub mode', async () => {
    const doc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-16T00:00:00Z',
      end: '2026-11-23T00:00:00Z',
      metrics: [
        {
          id: 'requests',
          label: 'Requests',
          unit: 'count',
          kind: 'count',
          value: 1200,
          basis: { kind: 'measured', source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' },
          coverage: { measured: 31, in_scope: 40 },
        },
        {
          id: 'spend',
          label: 'Spend',
          unit: 'usd',
          kind: 'flow',
          value: 84.5,
          basis: { kind: 'estimated', source: 'catalog', label: 'Estimated · list price' },
          coverage: { measured: 31, in_scope: 40 },
        },
        {
          id: 'substrate_runs',
          label: 'Runs',
          unit: 'count',
          kind: 'count',
          value: 19,
          basis: { kind: 'reported', source: 'substrate', label: 'Reported · Substrate' },
          coverage: { measured: 4, in_scope: 4 },
        },
        {
          id: 'turn_latency_p95',
          label: 'Turn p95',
          unit: 'ms',
          kind: 'percentile',
          value: null,
          basis: { kind: 'unmeasured', source: 'cloud_trace', label: 'No timed turns' },
          coverage: { measured: 0, in_scope: 40 },
        },
      ],
      agents: [
        {
          agent: 'billing_assistant',
          env: 'prod',
          target: 'cloud_run',
          values: {
            requests: { value: 1200, basis: { kind: 'measured', source: 'cloud_monitoring' } },
          },
        },
      ],
      notes: [],
    };
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(doc), { status: 200 }));
    const client = new HttpHubClient('/api/v1', fetchImpl as unknown as typeof fetch);
    const loaded = await client.getFleetMetrics({ range: '7d' });

    for (const metric of loaded.metrics) {
      expect(hasExplicitBasis(metric.basis), metric.id).toBe(true);
      const { container, unmount } = render(<MetricReadout metric={metric} range={loaded.range} />);
      const rootEl = container.querySelector<HTMLElement>('[data-acc-metric-readout]')!;
      expect(rootEl.getAttribute('data-basis-kind')).toBe(metric.basis.kind);
      expect(rootEl.getAttribute('data-basis-source')).toBe(metric.basis.source);
      expect(container.querySelector('[data-acc-readout-basis]')).toBeNull();
      fireEvent.pointerEnter(rootEl.querySelector<HTMLElement>('[data-acc-status-hover-trigger="figure"]')!, { pointerType: 'mouse' });
      const basisEl = document.querySelector('[data-acc-readout-hovercard] [data-acc-readout-basis]');
      expect(basisEl?.textContent?.trim().length, metric.id).toBeGreaterThan(0);
      unmount();
      resetAccHoverForTests();
    }
    for (const agent of loaded.agents) {
      for (const [id, entry] of Object.entries(agent.values)) {
        expect(hasExplicitBasis(entry.basis), `${agent.agent}:${id}`).toBe(true);
      }
    }

    // Hub mode must reject bare numbers without an explicit basis before they can reach MetricReadout.
    const bareFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            ...doc,
            metrics: [{ id: 'requests', label: 'Requests', unit: 'count', kind: 'count', value: 1200 }],
          }),
          { status: 200 },
        ),
    );
    const bareClient = new HttpHubClient('/api/v1', bareFetch as unknown as typeof fetch);
    await expect(bareClient.getFleetMetrics({ range: '7d' })).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('draws every <MetricReadout> through the owner, and fleet-metrics StatusCards attach hover provenance', () => {
    // Owner-based: a host that renders the owner needs no registration. A site is wrong only when the name
    // it renders is not the owner's (a local component of the same name, or an import from elsewhere).
    const OWNER_IMPORT = /import\s*\{[^}]*\bMetricReadout\b[^}]*\}\s*from\s*'[^']*platform\/metrics\/readout(?:\/index\.ts|\/MetricReadout\.tsx)?'|import\s*\{[^}]*\bMetricReadout\b[^}]*\}\s*from\s*'\.\.?\/(?:readout\/)?(?:index\.ts|MetricReadout\.tsx)'/;
    const sites = sourcePaths(SRC)
      .filter((f) => /\.tsx?$/.test(f))
      .filter((f) => !f.includes('__tests__') && !f.endsWith('MetricReadout.tsx'))
      .filter((f) => /<MetricReadout\b/.test(readSource(f)))
      .map((f) => [path.relative(SRC, f).split(path.sep).join('/'), readSource(f)] as const);
    const notOwner = sites.filter(([, code]) => !OWNER_IMPORT.test(code) || /(?:function|const)\s+MetricReadout\b/.test(code)).map(([f]) => f);
    expect(notOwner, 'render MetricReadout from platform/metrics/readout, the one owner (src/sdk/docs/patterns-metric-grid.md)').toEqual([]);
    expect(OWNER_IMPORT.test("import { MetricReadout } from '../../platform/metrics/readout/index.ts';")).toBe(true);
    expect(OWNER_IMPORT.test("import { MetricReadout } from './myReadout.tsx';")).toBe(false);

    // MetricReadout is an adapter onto the one status card: no card or hover card of its own.
    const readoutSrc = fs.readFileSync(path.join(SRC, 'platform/metrics/readout/MetricReadout.tsx'), 'utf8');
    // The hover card's facts come from the one provenance builder, which marks the basis.
    expect(readoutSrc).toContain('provenanceHoverOf(');
    expect(fs.readFileSync(path.join(SRC, 'platform/metrics/readout/provenanceHover.ts'), 'utf8')).toContain('data-acc-readout-basis');
    expect(readoutSrc).toContain('formatReadoutBasis(metric.basis)');
    expect(readoutSrc).toContain('<StatusCard');
    expect(readoutSrc).not.toMatch(/<HoverCard\b|\bACC_STATUS_CARD\b|\buseHoverCard\b/);

    const fleetKpisSrc = fs.readFileSync(path.join(SRC, 'platform/metrics/fleetKpis.ts'), 'utf8');
    expect(fleetKpisSrc).toContain('fleetMetricHoverOf(metric, doc.range');
  });

  it('keeps one status card anatomy: only StatusCard.tsx draws the status card frame', () => {
    const users = sourcePaths(SRC)
      .filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'))
      .filter((f) => /\bACC_STATUS_CARD\b/.test(readSource(f).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')))
      .map((f) => path.relative(SRC, f).split(path.sep).join('/'));
    expect(users).toEqual(['platform/shared/calm/StatusCard.tsx']);
  });
});

// ---- Merged from provenanceInHover.test.tsx: provenance stays out of Status.detail ----

const PROVENANCE_SOURCE =
  /\b(?:formatReadout(?:Basis|Coverage|Window|Prior|VsPrior)|accMr(?:BasisLine|Coverage|PriorFact)|accMmBasisCoverage\w*|\w*(?:Basis|Coverage|Window)(?:Text|Formatted)\b)/;

export function detailValuesIn(source: string): string[] {
  const values: string[] = [];
  for (const m of source.matchAll(/\bdetail\s*:/g)) {
    const start = m.index! + m[0].length;
    let depth = 0;
    let quote: string | null = null;
    let i = start;
    for (; i < source.length; i++) {
      const c = source[i];
      if (quote) {
        if (c === '\\') i++;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') {
        if (depth === 0) break;
        depth--;
      } else if ((c === ',' || c === ';') && depth === 0) break;
    }
    values.push(source.slice(start, i).trim());
  }
  return values;
}

export const provenanceDetailsIn = (source: string): string[] => detailValuesIn(source).filter((v) => PROVENANCE_SOURCE.test(v));

const COUNT_LINE = /\b\d[\d,]* of \d[\d,]* (?:agents?|turns?) (?:measured|covered|priced)\b/;

describe('provenance lives in the hover card, never in a status subtext (`[provenance in hover]`)', () => {
  const NOW = Date.now();
  let cards: ManagerDomainCardItem[] = [];
  let home: ManagerHomeData | null = null;

  const CardsProbe: React.FC = () => {
    const data = useBuildManagerHomeData({ openAgent: () => undefined, openAgentIn: () => undefined });
    const issues = useIssuesModel(data);
    const items = [...buildInventoryCardItems(data), ...buildCostModel(data).items, ...issues.items, ...buildGovernanceModel(data).items];
    useEffect(() => {
      cards = items;
      home = data;
    });
    return <ManagerHomeProvider value={data}>{null}</ManagerHomeProvider>;
  };

  beforeEach(() => {
    window.localStorage.clear();
    resetAccModeForTests();
    resetKeyMetricsForTests();
    setAccMode('manager');
  });

  afterEach(() => {
    cleanup();
    cards = [];
    home = null;
  });

  it('finds provenance in a detail the way models wrote it, and leaves a context line alone', () => {
    expect(provenanceDetailsIn(`{ detail: accMmBasisCoverageWindow(basis.text, cov, win), footerChart }`)).toHaveLength(1);
    expect(provenanceDetailsIn(`const s = { detail: covBasisText ?? undefined };`)).toHaveLength(1);
    expect(provenanceDetailsIn(`{ detail: ok ? formatReadoutCoverage(m.coverage) : undefined, value }`)).toHaveLength(1);
    expect(provenanceDetailsIn(`{ detail: spendBasisFormatted.text }`)).toHaveLength(1);
    expect(provenanceDetailsIn(`{ detail: accInAgents(n), hover: provenanceHoverOf({ basis: errBasisText }) }`)).toHaveLength(0);
    expect(provenanceDetailsIn(`{ detail: p95Text ? accMmP95(p95Text) : undefined }`)).toHaveLength(0);
    expect(provenanceDetailsIn(`interface S { detail?: string; basisText: string }`)).toHaveLength(0);
  });

  it('holds in every product source', () => {
    const found: string[] = [];
    let details = 0;
    for (const file of sourcePaths(PRODUCT_ROOTS)) {
      const source = readSource(file);
      details += detailValuesIn(source).length;
      for (const v of provenanceDetailsIn(source)) found.push(`${path.relative(SRC, file)}: detail: ${v.replace(/\s+/g, ' ').slice(0, 120)}`);
    }
    expect(details).toBeGreaterThan(100);
    expect(found, found.join('\n')).toEqual([]);
  });

  it('lets only the hover builders read the copy that says "sample data"', () => {
    const OWNERS = new Set(['platform/metrics/readout/provenanceHover.ts']);
    const copy = readSource(path.join(SRC, 'copy.ts'));
    const names = [...copy.matchAll(/export const (ADK_(?:METRICS|FLEET)_\w+) = '([^']*)'/g)].filter((m) => /sample data/i.test(m[2])).map((m) => m[1]);
    expect(names).toEqual(expect.arrayContaining(['ADK_METRICS_SAMPLE_DATA', 'ADK_METRICS_TOKENS_DETAIL', 'ADK_METRICS_SPEND_DETAIL']));
    const readers = new Map<string, string[]>();
    for (const file of sourcePaths(PRODUCT_ROOTS)) {
      if (file.includes('__tests__')) continue;
      const source = readSource(file);
      const read = names.filter((n) => new RegExp(`\\b${n}\\b`).test(source));
      if (read.length) readers.set(path.relative(SRC, file), read);
    }
    const strays = [...readers].filter(([file]) => !OWNERS.has(file)).map(([file, read]) => `${file} reads ${read.join(', ')}`);
    expect(strays, strays.join('\n')).toEqual([]);
    expect([...readers.keys()].sort()).toEqual([...OWNERS].sort());
  });

  it('holds on every Manager Home card, and the measured cards carry their basis in the hover card', async () => {
    const client = createFakeFleetHubClient({ scenario: 'enterprise', now: NOW });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter initialEntries={['/fleet']}>
            <CardsProbe />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    const MEASURED = ['spend', 'spend-mtd', 'eval-coverage', 'health'];
    await waitFor(
      () => {
        expect(home?.fleetMetrics?.metrics.length).toBeGreaterThan(0);
        for (const key of MEASURED) expect(cards.find((c) => c.key === key)?.status.value).not.toBe('\u2013');
      },
      { timeout: 15_000 },
    );

    const doc = home!.fleetMetrics!;
    const lines = new Set<string>([formatReadoutWindow(doc.range), ACC_MM_EVAL_COVERAGE_WINDOW]);
    for (const m of doc.metrics) {
      if (hasExplicitBasis(m.basis)) lines.add(formatReadoutBasis(m.basis).text);
      lines.add(formatReadoutCoverage(m.coverage));
    }
    const leaks = cards.flatMap(({ key, status }) => {
      const detail = status.detail ?? '';
      const hit = [...lines].find((l) => detail.includes(l)) ?? (COUNT_LINE.test(detail) ? detail : null);
      return hit ? [`${key}: "${detail}" holds "${hit}"`] : [];
    });
    expect(leaks, leaks.join('\n')).toEqual([]);

    for (const key of MEASURED) {
      const bullets = (cards.find((c) => c.key === key)?.status.hover?.bullets ?? []).map((b) => String(b.text));
      expect(bullets.some((b) => [...lines].includes(b)), `${key} hover bullets: ${bullets.join(' | ')}`).toBe(true);
    }
    expect(cards.length).toBeGreaterThanOrEqual(12);
  }, 30_000);
});

// ---- Merged from restTextNoProvenance.test.tsx: rendered pages keep provenance off rest text ----

interface CardFacts {
  title: string;
  rest: string[];
  hover: string[];
}

describe('a card says how its figure was measured in its hover card only (`[provenance in hover]`, rendered)', () => {
  const NOW = Date.now();

  function renderPage(mode: Mode, entry: string) {
    clearAgentsListCache();
    const client = createFakeFleetHubClient({ scenario: 'enterprise', now: NOW });
    setAccMode(mode);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter initialEntries={[entry]}>
            <Routes>
              <Route path="/*" element={<AppRoutes />} />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    return client;
  }

  function renderFixturePage(mode: Mode, entry: string) {
    clearAgentsListCache();
    const client = createFakeHubClient();
    setAccMode(mode);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter initialEntries={[entry]}>
            <Routes>
              <Route path="/*" element={<AppRoutes />} />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    return client;
  }

  const cardEls = () => [...document.querySelectorAll<HTMLElement>('[data-acc-status-item], [data-acc-status-tail]')];
  const titleOf = (card: HTMLElement) => (card.querySelector('.body-small.text-ui-on-surface-variant')?.textContent ?? '').trim();
  const restOf = (card: HTMLElement) =>
    [...card.querySelectorAll<HTMLElement>('[data-acc-status-sub], [data-acc-status-footer-chart] p')]
      .map((el) => (el.textContent ?? '').trim())
      .filter(Boolean);

  async function readCards(): Promise<CardFacts[]> {
    const out: CardFacts[] = [];
    for (const card of cardEls()) {
      const surface =
        card.querySelector<HTMLElement>('[data-acc-status-hover-trigger="figure"]') ??
        card.querySelector<HTMLElement>('[data-acc-status-hover-trigger="title"]') ??
        card.querySelector<HTMLElement>('[data-acc-status-size]') ??
        card;
      fireEvent.pointerEnter(surface, { pointerType: 'mouse' });
      const hoverEl = document.querySelector<HTMLElement>('[data-acc-status-hovercard]');
      const hover = hoverEl
        ? [...hoverEl.querySelectorAll<HTMLElement>('[data-acc-readout-window], [data-hover-bullet], [data-hover-line]')].map((el) => (el.textContent ?? '').trim()).filter(Boolean)
        : [];
      fireEvent.pointerLeave(surface, { pointerType: 'mouse' });
      resetAccHoverForTests();
      await waitFor(() => expect(document.querySelector('[data-acc-status-hovercard]')).toBeNull());
      out.push({ title: titleOf(card), rest: restOf(card), hover });
    }
    return out;
  }

  function provenanceLines(doc: FleetMetricsDoc): Set<string> {
    const lines = new Set<string>([formatReadoutWindow(doc.range), ACC_MM_EVAL_COVERAGE_WINDOW]);
    for (const m of doc.metrics) {
      if (hasExplicitBasis(m.basis)) lines.add(formatReadoutBasis(m.basis).text);
      lines.add(formatReadoutCoverage(m.coverage));
    }
    return lines;
  }

  function leaksIn(cards: CardFacts[], lines: Set<string>): string[] {
    return cards.flatMap(({ title, rest, hover }) =>
      rest.flatMap((text) => {
        const hit =
          [...lines].find((l) => text.includes(l)) ??
          hover.find((l) => text.includes(l)) ??
          (COUNT_LINE.test(text) ? text : undefined);
        return hit ? [`${title}: "${text}" holds "${hit}"`] : [];
      }),
    );
  }

  const cardTitled = (cards: CardFacts[], title: string) => cards.find((c) => c.title === title);

  const MEASURED_RE: readonly [string, RegExp][] = [
    ['window', /\blast (?:hour|\d+ (?:hours|days))\b/i],
    ['method', /median of buckets/i],
    ['price', /\$[\d.]+\/1M tokens/i],
    ['sample data', /sample data/i],
  ];
  const measuredIn = (text: string, skip: readonly string[] = []) => MEASURED_RE.find(([name, re]) => !skip.includes(name) && re.test(text))?.[0];

  const tileEls = () => [...document.querySelectorAll<HTMLElement>('[id^="adk-monitoring-summary-"]')].filter((el) => /-summary-[a-z]+$/.test(el.id));

  async function readTiles(): Promise<CardFacts[]> {
    const out: CardFacts[] = [];
    const run = (step: () => Promise<void>) => act(step);
    for (const tile of tileEls()) {
      const title = (tile.querySelector('h3')?.textContent ?? '').trim();
      const rest = [(tile.querySelector('[data-viz-readout-slot]')?.textContent ?? '').replace(/\u00a0/g, '').trim()].filter(Boolean);
      const trigger = tile.querySelector<HTMLElement>('[data-acc-summary-figure]');
      let hover: string[] = [];
      if (trigger) {
        await hoverOn(trigger, {}, run);
        const card = document.querySelector<HTMLElement>('[data-acc-summary-hovercard]');
        hover = card ? [...card.querySelectorAll<HTMLElement>('[data-hover-subtitle], [data-hover-bullet], [data-hover-line]')].map((el) => (el.textContent ?? '').trim()).filter(Boolean) : [];
        await leave(trigger, {}, run);
        resetHoverForTests();
        await waitFor(() => expect(document.querySelector('[data-acc-summary-hovercard]')).toBeNull());
      }
      out.push({ title, rest, hover });
    }
    return out;
  }

  beforeAll(() => {
    MotionGlobalConfig.skipAnimations = true;
  });
  afterAll(() => {
    MotionGlobalConfig.skipAnimations = false;
  });

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetAccModeForTests();
    resetKeyMetricsForTests();
    resetHomeGroupStores();
    resetAccHoverForTests();
    resetHoverForTests();
  });

  afterEach(() => {
    cleanup();
    resetAccModeForTests();
    resetHomeGroupStores();
  });

  it('holds on Manager Home, and Spend, Month to date and Eval coverage state their basis or window on hover', async () => {
    const client = renderPage('manager', '/fleet');
    const doc = await client.getFleetMetrics();
    await waitFor(
      () => {
        const spend = cardEls().find((c) => titleOf(c) === 'Spend');
        expect(spend && restOf(spend).length).toBeTruthy();
        expect(cardEls().find((c) => titleOf(c) === 'Eval coverage')?.querySelector('[data-acc-status-footer-chart] p')).toBeTruthy();
      },
      { timeout: 20_000 },
    );
    const cards = await readCards();
    const lines = provenanceLines(doc);
    const leaks = leaksIn(cards, lines);
    expect(leaks, leaks.join('\n')).toEqual([]);

    const spendBasis = doc.metrics.find((m) => m.id.startsWith('spend') && hasExplicitBasis(m.basis));
    expect(spendBasis).toBeTruthy();
    for (const title of ['Spend', 'Month to date']) {
      const hover = cardTitled(cards, title)?.hover ?? [];
      expect(hover.some((l) => l.startsWith('Estimated')), `${title} hover: ${hover.join(' | ')}`).toBe(true);
    }
    expect(cardTitled(cards, 'Eval coverage')?.hover).toContain(ACC_MM_EVAL_COVERAGE_WINDOW);
    expect(cards.length, cards.map((c) => c.title).join(' | ')).toBeGreaterThanOrEqual(10);
  }, 60_000);

  it('holds on Builder Home', async () => {
    const client = renderPage('builder', '/');
    const doc = await client.getFleetMetrics();
    await waitFor(() => expect(cardEls().length).toBeGreaterThanOrEqual(4), { timeout: 20_000 });
    await waitFor(() => expect(cardEls().some((c) => /\d/.test(c.querySelector('[data-acc-status-figure]')?.textContent ?? ''))).toBe(true), { timeout: 20_000 });
    const cards = await readCards();
    const leaks = leaksIn(cards, provenanceLines(doc));
    expect(leaks, leaks.join('\n')).toEqual([]);
  }, 60_000);

  it("holds on an agent's Overview, and p95 latency keeps its dash and reason with no basis at rest", async () => {
    // `coding_assistant` is a synthetic BigQuery agent whose trace source records no turn durations.
    const client = renderPage('builder', '/agents/coding_assistant');
    expect(client.fleet.agents.find((a) => a.name === 'coding_assistant')?.telemetry).toBe('bigquery');
    await waitFor(
      () => {
        const p95 = cardEls().find((c) => titleOf(c) === 'p95 latency');
        expect(p95?.querySelector('[data-acc-status-figure]')?.textContent?.trim()).toBeTruthy();
      },
      { timeout: 20_000 },
    );
    const cards = await readCards();
    const leaks = leaksIn(cards, new Set());
    expect(leaks, leaks.join('\n')).toEqual([]);

    const p95 = cardTitled(cards, 'p95 latency')!;
    expect(p95.rest).toEqual([ACC_KM_NO_LATENCY]);
    expect(p95.rest.join(' ')).not.toMatch(/median of buckets|last \d+ (?:hours|days)/);
    expect(cards.length).toBeGreaterThanOrEqual(4);
  }, 60_000);

  it("holds on Agent Monitoring: the summary tiles keep the figures, and the window, method, price and sample data sit in each tile's hover card", async () => {
    // Under FakeFleetHubClient (HTTP transport), only real deployment-metrics/v1 tiles appear (no seeded tokens/spend).
    renderPage('builder', '/agents/billing_assistant/monitoring');
    await waitFor(
      () => {
        const ids = tileEls().map((t) => t.id.replace(/.*-summary-/, ''));
        expect(ids).toEqual(expect.arrayContaining(['requests', 'errors', 'latency']));
      },
      { timeout: 20_000 },
    );
    const scenarioIds = tileEls().map((t) => t.id.replace(/.*-summary-/, ''));
    expect(scenarioIds).not.toContain('tokens');
    expect(scenarioIds).not.toContain('spend');
    expect(document.querySelector('[id$="-chart-token-volume"]')).toBeNull();
    const scenarioTiles = await readTiles();
    const scenarioLeaks = [
      ...leaksIn(scenarioTiles, new Set()),
      ...scenarioTiles.flatMap(({ title, rest }) => rest.flatMap((text) => (measuredIn(text) ? [`${title}: "${text}" names its ${measuredIn(text)}`] : []))),
    ];
    expect(scenarioLeaks, scenarioLeaks.join('\n')).toEqual([]);
    const scenarioTile = (title: string) => scenarioTiles.find((t) => t.title === title)!;
    expect(scenarioTile('Server errors').rest).toEqual([expect.stringMatching(/^\d+(?:\.\d)?% of requests$/)]);
    expect(scenarioTile('p95 latency').rest).toEqual([]);
    expect(scenarioTile('Server errors').hover).toEqual([expect.stringMatching(/^\d+(?:\.\d)?% of requests, last 24 hours$/)]);
    expect(scenarioTile('p95 latency').hover).toEqual(['median of buckets, last 24 hours']);
    const captions = [...document.querySelectorAll<HTMLElement>('[data-sdk-pattern="chart-card"]')].map((card) => ({
      id: card.id,
      text: (card.querySelector('[data-sdk-part="chart-card-caption"]')?.textContent ?? '').trim(),
    }));
    expect(captions.length).toBeGreaterThanOrEqual(4);
    const scenarioCaptionLeaks = captions.flatMap(({ id, text }) => {
      const hit = measuredIn(text);
      return hit ? [`${id}: "${text}" names its ${hit}`] : [];
    });
    expect(scenarioCaptionLeaks, scenarioCaptionLeaks.join('\n')).toEqual([]);

    cleanup();

    // Under fixture transport (the single sample-data gate), seeded Tokens, Estimated spend and Token volume keep provenance in hover.
    renderFixturePage('builder', '/agents/billing_assistant/monitoring');
    await waitFor(
      () => {
        const ids = tileEls().map((t) => t.id.replace(/.*-summary-/, ''));
        expect(ids).toEqual(expect.arrayContaining(['errors', 'latency', 'tokens', 'spend']));
      },
      { timeout: 20_000 },
    );
    const tiles = await readTiles();
    const leaks = [
      ...leaksIn(tiles, new Set()),
      ...tiles.flatMap(({ title, rest }) => rest.flatMap((text) => (measuredIn(text) ? [`${title}: "${text}" names its ${measuredIn(text)}`] : []))),
    ];
    expect(leaks, leaks.join('\n')).toEqual([]);

    const tile = (title: string) => tiles.find((t) => t.title === title)!;
    expect(tile('Server errors').rest).toEqual([expect.stringMatching(/^\d+(?:\.\d)?% of requests$/)]);
    expect(tile('Tokens').rest).toEqual([expect.stringMatching(/^[\d,.]+[KM]? per request$/)]);
    expect(tile('p95 latency').rest).toEqual([]);
    expect(tile('Estimated spend').rest).toEqual([]);
    expect(tile('Server errors').hover).toEqual([expect.stringMatching(/^\d+(?:\.\d)?% of requests, last 24 hours$/)]);
    expect(tile('p95 latency').hover).toEqual(['median of buckets, last 24 hours']);
    expect(tile('Tokens').hover).toEqual([expect.stringMatching(/ per request \(sample data\)$/)]);
    expect(tile('Estimated spend').hover).toEqual([expect.stringMatching(/\/1M tokens \(sample data\)$/)]);

    const fixtureCaptions = [...document.querySelectorAll<HTMLElement>('[data-sdk-pattern="chart-card"]')].map((card) => ({
      id: card.id,
      text: (card.querySelector('[data-sdk-part="chart-card-caption"]')?.textContent ?? '').trim(),
    }));
    expect(fixtureCaptions.length).toBeGreaterThanOrEqual(3);
    const captionLeaks = fixtureCaptions.flatMap(({ id, text }) => {
      const hit = measuredIn(text);
      return hit ? [`${id}: "${text}" names its ${hit}`] : [];
    });
    expect(captionLeaks, captionLeaks.join('\n')).toEqual([]);
    const tokenCard = document.querySelector<HTMLElement>('[id$="-chart-token-volume"]')!;
    expect(fixtureCaptions.find((c) => c.id === tokenCard.id)?.text).toMatch(/^[\d.]+[KM]? tokens over range$/);
    const captionTrigger = tokenCard.querySelector<HTMLElement>('[data-sdk-part="chart-card-caption-trigger"]')!;
    expect(captionTrigger).toBeTruthy();
    const run = (step: () => Promise<void>) => act(step);
    await hoverOn(captionTrigger, {}, run);
    const captionCard = document.querySelector<HTMLElement>('[data-acc-caption-hovercard]');
    const captionHover = captionCard ? [...captionCard.querySelectorAll<HTMLElement>('[data-hover-bullet], [data-hover-line]')].map((el) => (el.textContent ?? '').trim()) : [];
    expect(captionHover).toEqual(['Sample data']);
    await leave(captionTrigger, {}, run);
  }, 60_000);

  it("holds on an agent's Overview in Manager mode, and Spend keeps its price line in its hover card", async () => {
    renderPage('manager', '/agents/billing_assistant');
    await waitFor(
      () => {
        const spend = cardEls().find((c) => titleOf(c).startsWith('Spend'));
        expect(spend?.querySelector('[data-acc-status-figure]')?.textContent?.trim()).toMatch(/\$/);
      },
      { timeout: 20_000 },
    );
    const scenarioCards = await readCards();
    const scenarioLeaks = [
      ...leaksIn(scenarioCards, new Set()),
      ...scenarioCards.flatMap(({ title, rest }) => rest.flatMap((text) => (measuredIn(text) ? [`${title}: "${text}" names its ${measuredIn(text)}`] : []))),
    ];
    expect(scenarioLeaks, scenarioLeaks.join('\n')).toEqual([]);
    const scenarioSpend = scenarioCards.find((c) => c.title.startsWith('Spend'))!;
    expect(scenarioSpend.hover.some((l) => /\/1M tokens \(sample data\)/.test(l))).toBe(false);

    cleanup();

    renderFixturePage('manager', '/agents/billing_assistant');
    await waitFor(
      () => {
        const spend = cardEls().find((c) => titleOf(c).startsWith('Spend'));
        expect(spend?.querySelector('[data-acc-status-figure]')?.textContent?.trim()).toMatch(/\$/);
      },
      { timeout: 20_000 },
    );
    const cards = await readCards();
    const leaks = [
      ...leaksIn(cards, new Set()),
      ...cards.flatMap(({ title, rest }) => rest.flatMap((text) => (measuredIn(text) ? [`${title}: "${text}" names its ${measuredIn(text)}`] : []))),
    ];
    expect(leaks, leaks.join('\n')).toEqual([]);
    const spend = cards.find((c) => c.title.startsWith('Spend'))!;
    expect(spend.hover.some((l) => /\/1M tokens \(sample data\)/.test(l)), `Spend hover: ${spend.hover.join(' | ')}`).toBe(true);
  }, 60_000);
});
