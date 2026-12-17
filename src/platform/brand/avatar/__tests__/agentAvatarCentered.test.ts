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

// Guard (Nov 3 face centre): every face state turns the head about its centre (24,24 on the 48 grid) with no
// translate, so a fixed slot around the head keeps an even gap.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(path.resolve(__dirname, '../../../../features/fleet/avatar/agentAvatar.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const HEAD = { x: 10, y: 15.5, w: 28, h: 17 };
const STATES = ['thinking', 'needs', 'error', 'stopped', 'moving'];

const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
const originRule = rules.find((r) => /\.acc-av-hd-shape\b/.test(r.sel) && /\.acc-av-hd-loop\b/.test(r.sel) && /transform-origin/.test(r.body));

describe('agentAvatar.css: the head stays centred in every state', () => {
  it('turns the head shape and its loop about the head centre, 24px 24px', () => {
    expect(originRule, 'the shared hd-shape/hd-loop origin rule').toBeDefined();
    expect(originRule!.body).toMatch(/transform-origin:\s*24px\s+24px\s*;/);
  });

  const stateRules = rules.flatMap((r) => {
    const m = r.sel.match(/^\.acc-av\.s-([a-z]+)\s+\.acc-av-hd-shape$/);
    const t = r.body.match(/(?:^|;)\s*transform:\s*([^;]+)/);
    return m && t ? [{ state: m[1], transform: t[1].trim() }] : [];
  });

  it('gives at least thinking, needs, error, stopped and moving a head-shape transform', () => {
    expect(stateRules.map((r) => r.state)).toEqual(expect.arrayContaining(STATES));
  });

  it.each(STATES)('%s: scale only, within 10 percent, centre fixed at the head centre', (state) => {
    const rule = stateRules.find((r) => r.state === state)!;
    expect(rule.transform).not.toMatch(/translate/);
    const m = rule.transform.match(/^scale\(\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
    expect(m, `${state}: "${rule.transform}" is one scale()`).not.toBeNull();
    const [sx, sy] = [Number(m![1]), Number(m![2] ?? m![1])];
    for (const s of [sx, sy]) expect(Math.abs(s - 1)).toBeLessThanOrEqual(0.1 + 1e-9);
    const [ox, oy] = originRule!.body.match(/transform-origin:\s*([\d.]+)px\s+([\d.]+)px/)!.slice(1).map(Number);
    const cx = HEAD.x + HEAD.w / 2;
    const cy = HEAD.y + HEAD.h / 2;
    expect(ox + sx * (cx - ox)).toBeCloseTo(cx, 6);
    expect(oy + sy * (cy - oy)).toBeCloseTo(cy, 6);
  });
});
