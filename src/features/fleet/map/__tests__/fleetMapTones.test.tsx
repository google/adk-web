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

// Guards the map stage tones (`ui/index.css` `--acc-map-stage-1..4`, `--acc-map-stage-3-ink`, `--acc-map-stage-4-ink`,
// `--acc-map-unlisted`; no reds), the flywheel's blues in light (nothing darker than accent-fixed), dark
// neighbours at least 14 L* apart, and light/dark eye ink (`--acc-av-eye`) on morphed `<AgentAvatar>` faces inside
// `AdkFleetMap`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import type { AgentRow } from '../../../../hub/types.ts';
import { remoteEvalFact } from '../../../../platform/fleet/fleetModel.ts';
import { FleetMap } from '../FleetMap.tsx';
import { ADLC_STAGE_ORDER, MAP_TONE_VAR, STAGE_TONE, type MapTone } from '../../../../platform/fleet/fleetMapModel.ts';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const CSS = fs.readFileSync(path.join(ROOT, 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const rules = (css: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1].split(',').map((s) => s.trim()),
    decls: [...m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)].map((d) => ({ name: d[1], value: d[2].trim() })),
  }));
const STAGES = ['--acc-map-stage-1', '--acc-map-stage-2', '--acc-map-stage-3', '--acc-map-stage-4'];
const INK = '--acc-map-stage-4-ink';
const SHIP_INK = '--acc-map-stage-3-ink';
const declsIn = (selector: string) => rules(CSS).filter((r) => r.selectors.includes(selector)).flatMap((r) => r.decls);

describe('the map stage tones in index.css (the guard)', () => {
  it('builds Build (and light Evaluate) from accent-fixed alone, never mixes a light tone toward black, and takes dark Operate toward white, with no raw color', () => {
    const noRaw = (d: { name: string; value: string }) => expect(d.value, d.name).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(/i);
    const roles = (v: string) => new Set([...v.matchAll(/--sys-color-[\w-]+/g)].map((m) => m[0]));
    const build = rules(CSS).flatMap((r) => r.decls.filter((d) => d.name === '--acc-map-stage-1'));
    expect(build.length).toBeGreaterThanOrEqual(2);
    for (const d of [...build, declsIn(':root').find((x) => x.name === '--acc-map-stage-2')!]) {
      expect(roles(d.value), d.name).toEqual(new Set(['--sys-color-accent-fixed']));
      noRaw(d);
    }
    for (const d of declsIn(':root').filter((x) => STAGES.includes(x.name))) {
      expect(d.value, `:root ${d.name}`).not.toMatch(/--sys-color-black/);
      noRaw(d);
    }
    const darkOperate = declsIn(':root.dark').find((x) => x.name === '--acc-map-stage-4')!;
    expect(roles(darkOperate.value)).toEqual(new Set(['--sys-color-accent-fixed', '--sys-color-white']));
    noRaw(darkOperate);
  });

  it('declares the four stage tones and the Ship and Operate inks in light (:root) and in dark (:root.dark)', () => {
    for (const sel of [':root', ':root.dark']) {
      const names = declsIn(sel).map((d) => d.name);
      for (const t of [...STAGES, SHIP_INK, INK]) expect(names, `${sel} ${t}`).toContain(t);
    }
  });

  it('paints two stages with the lifecycle ring tiers (the flywheel and the map share one blue): Ship and Operate in light, Evaluate and Ship in dark', () => {
    const val = (sel: string, n: string) => declsIn(sel).find((x) => x.name === n)!.value;
    // Light: Operate is the flywheel's lit blue and Ship its finished blue, so the map is never darker than the ring.
    expect(val(':root', '--acc-map-stage-3')).toBe('var(--acc-ring-tier-2)');
    expect(val(':root', '--acc-map-stage-4')).toBe('var(--acc-ring-tier-3)');
    expect(val(':root', SHIP_INK)).toBe('var(--sys-color-on-surface)');
    expect(val(':root', INK)).toBe('var(--acc-ring-tier-3-ink)');
    // Dark: Evaluate and Ship are the tiers, Operate one step past them.
    expect(val(':root.dark', '--acc-map-stage-2')).toBe('var(--acc-ring-tier-2)');
    expect(val(':root.dark', '--acc-map-stage-3')).toBe('var(--acc-ring-tier-3)');
    expect(val(':root.dark', SHIP_INK)).toBe('var(--acc-ring-tier-3-ink)');
  });

  // System token values the tones resolve against: accent-fixed (#1B89E4), and the page under the map (surface
  // #FCFBFA in light, the rail layout's container surface-dim #191919 in dark).
  const AF = [27, 137, 228];
  const PAGE = { ':root': [249, 251, 253], ':root.dark': [24, 27, 30] } as const;
  const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const unlin = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(0, c) ** (1 / 2.4) - 0.055);
  const toOklab = (rgb: number[]) => {
    const [r, g, b] = rgb.map(lin);
    const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const fromOklab = ([L, a, b]: number[]) => {
    const [l, m, s] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map((x) => x ** 3);
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(unlin);
  };
  const lstar = (rgb: number[]) => {
    const y = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
    return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
  };
  /** A tone as painted on the page: the forms index.css uses (a ring tier, accent-fixed at a strength, or mixed toward black or white in OKLab). */
  const painted = (sel: ':root' | ':root.dark', value: string): number[] => {
    const tier = value.match(/^var\((--acc-ring-tier-\d)\)$/);
    if (tier) return painted(sel, declsIn(sel).find((x) => x.name === tier[1])!.value);
    if (value === 'var(--sys-color-accent-fixed)') return AF;
    const alpha = value.match(/^color-mix\(in srgb, var\(--sys-color-accent-fixed\) (\d+)%, transparent\)$/);
    if (alpha) return AF.map((c, i) => (Number(alpha[1]) / 100) * c + (1 - Number(alpha[1]) / 100) * PAGE[sel][i]);
    const toward = value.match(/^color-mix\(in oklab, var\(--sys-color-accent-fixed\), var\(--sys-color-(black|white)\) (\d+)%\)$/);
    if (toward) {
      const t = Number(toward[2]) / 100;
      const end = toOklab(toward[1] === 'black' ? [0, 0, 0] : [255, 255, 255]);
      return fromOklab(toOklab(AF).map((v, i) => v * (1 - t) + end[i] * t));
    }
    throw new Error(`${sel}: a stage tone in a form the guard cannot measure: ${value}`);
  };

  // Light runs from accent-fixed (L* 57) up to a tint that still reads off the page, so its four blues fit about 10 L*
  // apart; dark has the room for 14.
  const MIN_STEP = { ':root': 9.5, ':root.dark': 14 } as const;

  it('keeps neighbouring stage blues apart on the page (light 9.5 L*, dark 14 L*), lightest first in light and darkest first in dark', () => {
    for (const sel of [':root', ':root.dark'] as const) {
      const L = STAGES.map((n) => lstar(painted(sel, declsIn(sel).find((x) => x.name === n)!.value)));
      for (let i = 1; i < L.length; i++) {
        const step = sel === ':root' ? L[i - 1] - L[i] : L[i] - L[i - 1];
        expect(step, `${sel} ${STAGES[i - 1]} → ${STAGES[i]} (L* ${L.map((v) => v.toFixed(1)).join(', ')})`).toBeGreaterThanOrEqual(MIN_STEP[sel]);
      }
    }
  });

  it('keeps every light blue between accent-fixed and a tint that still reads off the page (Phil: the darkest was "too dark in light mode")', () => {
    const L = STAGES.map((n) => lstar(painted(':root', declsIn(':root').find((x) => x.name === n)!.value)));
    const page = lstar([...PAGE[':root']]);
    for (const [i, v] of L.entries()) {
      expect(v, `${STAGES[i]} L* ${v.toFixed(1)}`).toBeGreaterThanOrEqual(lstar(AF) - 0.05);
      expect(page - v, `${STAGES[i]} L* ${v.toFixed(1)} against the page's ${page.toFixed(1)}`).toBeGreaterThanOrEqual(7);
    }
  });

  it('paints no square red: no map red token, and no tone reads the error role', () => {
    expect(CSS).not.toMatch(/--acc-map-red/);
    for (const v of Object.values(MAP_TONE_VAR)) expect(v).not.toMatch(/error/);
    for (const sel of [':root', ':root.dark']) {
      const d = declsIn(sel).find((x) => x.name === '--acc-map-unlisted');
      expect(d?.value, sel).toBe('var(--sys-color-on-surface-low)');
    }
  });

  it('gives every ADLC stage one stage tone var, lightest first in lifecycle order', () => {
    const varOf = (stage: (typeof ADLC_STAGE_ORDER)[number]) => MAP_TONE_VAR[STAGE_TONE[stage]];
    expect(ADLC_STAGE_ORDER.map(varOf)).toEqual([
      'var(--acc-map-stage-1)',
      'var(--acc-map-stage-2)',
      'var(--acc-map-stage-3)',
      'var(--acc-map-stage-4)',
    ]);
  });
});

const lc = (stage: 'Build' | 'Evaluate' | 'Ship' | 'Operate') => ({
  stage,
  gates: [],
  blockers: [],
  next_action: null,
  loop: { closes: { done: false }, lap: 0 },
});

const row = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  target: 'cloud_run',
  env: 'prod',
  where: 'proj / us-central1',
  state: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Prod',
  lifecycle: lc('Operate'),
  ...over,
});

const ROWS: AgentRow[] = [
  row('a_local', { target: 'local', env: undefined, state: 'linked', stage: 'Build', lifecycle: lc('Build') }),
  row('b_deployed'),
  row('c_full'),
  row('y_warn', { attention: 'Latency warning', lifecycle: lc('Operate') }),
  row('z_crit', { state: 'failed', lifecycle: lc('Ship') }),
];

const EVALS = {
  c_full: remoteEvalFact({ remoteEvalPassRate: 0.96, remoteEval: { dataset: 'smoke', cases: 10 } }),
};

// Taken before any hover: a picked face covers its neighbours' marks, and Build sits beside Operate in the order.
const squaresByTone = () =>
  new Map(
    [...document.querySelectorAll<HTMLElement>('#acc-home-fleet-body [data-map-tone]')].map(
      (el) => [el.getAttribute('data-map-tone') as MapTone, el.closest<HTMLButtonElement>('[data-agent-id]')!] as const,
    ),
  );

const eyesOf = (btn: HTMLButtonElement) => {
  act(() => {
    fireEvent.pointerOver(btn.querySelector('[data-fleet-mark]')!);
  });
  const face = btn.querySelector<SVGElement>('[data-fleet-face] [data-agent-avatar]')!;
  expect(document.querySelectorAll('[data-fleet-hovercard] [data-agent-avatar]')).toHaveLength(0);
  return face.style.getPropertyValue('--acc-av-eye');
};

const asTheme = (dark: boolean) =>
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (q: string) =>
      ({
        matches: dark && q.includes('dark'),
        media: q,
        onchange: null,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
      }) as MediaQueryList,
  );

describe('the inks on the stage tones (the rendered map)', () => {
  afterEach(() => {
    cleanup();
    testHubClient = undefined;
    vi.restoreAllMocks();
  });

  for (const dark of [false, true]) {
    it(`gives an Operate face the Operate ink and the other stages on-surface (${dark ? 'dark' : 'light'})`, async () => {
      if (typeof window.matchMedia !== 'function') window.matchMedia = (() => ({})) as unknown as typeof window.matchMedia;
      asTheme(dark);
      const base = createFakeHubClient({ transport: 'http' });
      testHubClient = { ...base, listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS }) };
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <ThemeProvider>
          <PlatformQueryProvider client={testHubClient} queryClient={qc}>
            <MemoryRouter initialEntries={['/fleet']}>
              <FleetMap evals={EVALS} />
            </MemoryRouter>
          </PlatformQueryProvider>
        </ThemeProvider>,
      );
      await waitFor(() => expect(document.querySelectorAll('#acc-home-fleet-body [data-fleet-item]')).toHaveLength(ROWS.length));
      expect(document.documentElement.classList.contains('dark')).toBe(dark);
      const by = squaresByTone();
      // An agent with an issue keeps its stage's blue (y_warn, z_crit): the hover card says the issue.
      expect([...by.keys()].every((t) => t !== ('warning' as MapTone) && t !== ('critical' as MapTone))).toBe(true);
      for (const id of ['y_warn', 'z_crit']) {
        const tone = document.querySelector(`#acc-home-fleet-body [data-agent-id="${id}"] [data-map-tone]`)?.getAttribute('data-map-tone');
        expect(['build', 'evaluate', 'ship', 'operate'], id).toContain(tone);
      }
      expect(eyesOf(by.get('operate')!)).toBe('var(--acc-map-stage-4-ink)');
      expect(eyesOf(by.get('build')!)).toBe('var(--sys-color-on-surface)');
    });
  }
});
