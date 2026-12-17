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

// The scene registry (`shared/illustration/`): one owner for every picture, drawn in the house grammar
// (the agent face and kit shapes, UI kit roles only), decorative, settling once and then still, with no text; the
// page-scope empty state that draws the empty Builder Home; and the guard that nothing outside this folder draws a scene
// and only the named hosts show one.
import React from 'react';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { internalAllowlist } from '../../../../../test/internalConfig.ts';
import { ACC_SCENE_BOX, ACC_SCENE_NAMES, ACC_SCENES } from '../scenes.tsx';
import { Scene, ACC_SCENE_STEP } from '../Scene.tsx';
import { EmptyStateIllustration } from '../EmptyStateIllustration.tsx';
import { ACC_BUILD_HOME_EMPTY_BODY, ACC_SCENES_REPLAY, ACC_HOME_EMPTY_TITLE, ACC_SCENE_PLACES, ACC_SCENE_STORY } from '../../../../copy.ts';
import { SRC, readSource, sourcePaths } from '../../../../../test/sourceIndex.ts';

const motionFlags = vi.hoisted(() => ({ reduce: false }));
vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>();
  return { ...actual, useReducedMotion: () => motionFlags.reduce };
});

const DIR = path.resolve(__dirname, '..');
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

afterEach(() => {
  cleanup();
  motionFlags.reduce = false;
});

describe('the scene registry', () => {
  it('names the twenty-one scenes of the registry, each with a story line, its places and two drawings', () => {
    expect([...ACC_SCENE_NAMES].sort()).toEqual(
      [
        'agents',
        'search',
        'evals',
        'datasets',
        'deployments',
        'traces',
        'logs',
        'learnings',
        'clear',
        'extensions',
        'unavailable',
        'connect',
        'unreachable',
        'canvas',
        'events',
        'manifest',
        'monitoring',
        'graph',
        'event',
        'registry',
        'improve',
      ].sort(),
    );
    expect(Object.keys(ACC_SCENE_STORY).sort()).toEqual([...ACC_SCENE_NAMES].sort());
    expect(Object.keys(ACC_SCENE_PLACES).sort()).toEqual([...ACC_SCENE_NAMES].sort());
    for (const name of ACC_SCENE_NAMES) {
      expect(ACC_SCENE_STORY[name], name).toMatch(/Next:/);
      expect(ACC_SCENES[name].page().length, name).toBeGreaterThan(1);
      expect(ACC_SCENES[name].section().length, name).toBeGreaterThan(1);
      // The section drawing is a simpler composition, never more parts than the page one.
      expect(ACC_SCENES[name].section().length, name).toBeLessThanOrEqual(ACC_SCENES[name].page().length);
    }
  });

  it.each(ACC_SCENE_NAMES)('draws %s at both sizes as a decorative picture with one face, no text and UI kit roles only', (name) => {
    for (const size of ['page', 'section'] as const) {
      const { container } = render(<Scene name={name} size={size} />);
      const svg = container.querySelector('svg')!;
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('focusable')).toBe('false');
      expect([Number(svg.getAttribute('width')), Number(svg.getAttribute('height'))]).toEqual([ACC_SCENE_BOX[size].width, ACC_SCENE_BOX[size].height]);
      expect(svg.getAttribute('viewBox')).toBe('0 0 200 160');
      // No words and no control inside a picture.
      expect(svg.textContent).toBe('');
      expect(svg.querySelectorAll('a, button, [tabindex], text, title, foreignObject')).toHaveLength(0);
      // The cast: exactly one agent face, the brand stadium.
      expect(svg.querySelectorAll('[data-scene-face]'), `${name} ${size}`).toHaveLength(1);
      // Every paint is a UI kit role or the scene's own role variable (black and white paint only the face's eye mask).
      for (const el of svg.querySelectorAll<SVGElement>('[style]')) {
        for (const m of (el.getAttribute('style') ?? '').matchAll(/(?:^|;)\s*(?:fill|stroke):\s*([^;]+)/g)) {
          const paint = m[1].trim();
          if (paint === 'none' || (paint === 'black' && el.closest('mask'))) continue;
          expect(paint, `${name} ${size}`).toMatch(/^var\(--(sys-color-|acc-scene-)/);
        }
      }
      for (const el of svg.querySelectorAll('[fill]')) if (!el.closest('mask')) expect(el.getAttribute('fill'), `${name} ${size}`).toMatch(/^var\(--/);
      cleanup();
    }
  });

  it('smiles only in the one good-news scene and shows the Error eyes and the error role only where the service is unreachable', () => {
    for (const name of ACC_SCENE_NAMES) {
      const { container } = render(<Scene name={name} size="page" />);
      const eyes = container.querySelector('[data-scene-face]')!.getAttribute('data-scene-face');
      expect(eyes, name).toBe(name === 'clear' ? 'smile' : name === 'unreachable' ? 'error' : 'dots');
      expect(!!ACC_SCENES[name].good, name).toBe(name === 'clear');
      expect(/--sys-color-error/.test(container.innerHTML), name).toBe(name === 'unreachable');
      // No other status hue: positive and warning never paint a picture.
      expect(container.innerHTML, name).not.toMatch(/--sys-color-(positive|warning)/);
      cleanup();
    }
  });

  it('draws connect with calm eyes and an empty socket, and unavailable as a board of empty sockets the face fits none of', () => {
    for (const size of ['page', 'section'] as const) {
      const connect = render(<Scene name="connect" size={size} still />).container;
      expect(connect.querySelector('[data-scene-face]')!.getAttribute('data-scene-face')).toBe('dots');
      expect(connect.querySelectorAll('[data-scene-empty]').length, size).toBeGreaterThanOrEqual(1);
      cleanup();
      const board = render(<Scene name="unavailable" size={size} still />).container;
      expect(board.querySelectorAll('[data-scene-empty]').length, size).toBeGreaterThanOrEqual(2);
      expect(board.querySelectorAll('[data-scene-slot]'), size).toHaveLength(0);
      cleanup();
    }
  });

  it('draws evals with its scale ticks inside the dial arc, a tapered needle clear of the zero tick, and the face across the bottom border (`[evals scene]`)', () => {
    for (const size of ['page', 'section'] as const) {
      const evals = render(<Scene name="evals" size={size} still />).container;
      const hub = evals.querySelector<SVGCircleElement>('[data-scene-prop="dial-needle"] circle')!;
      const [cx, cy] = [Number(hub.getAttribute('cx')), Number(hub.getAttribute('cy'))];
      const arc = evals.querySelector<SVGPathElement>('[data-scene-prop="dial-arc"]')!;
      const arcR = Number(arc.getAttribute('d')!.match(/A([\d.]+)/)![1]);
      const arcSw = Number(arc.style.strokeWidth);
      const arcInner = arcR - arcSw / 2;
      const tickPaths = [...evals.querySelectorAll<SVGPathElement>('[data-scene-prop="dial-ticks"] path')];
      expect(tickPaths.length, size).toBe(size === 'page' ? 5 : 3);
      const lengths: number[] = [];
      for (const tick of tickPaths) {
        const [, x0, y0, x1, y1] = tick.getAttribute('d')!.match(/^M([\d.]+) ([\d.]+)L([\d.]+) ([\d.]+)$/)!.map(Number);
        const sw = Number(tick.style.strokeWidth);
        const r0 = Math.hypot(x0 - cx, y0 - cy);
        const r1 = Math.hypot(x1 - cx, y1 - cy);
        expect(r1 + sw / 2, size).toBeLessThan(arcInner - 3);
        expect(Math.min(x0, x1), size).toBeGreaterThan(45);
        expect(Math.max(x0, x1), size).toBeLessThan(155);
        lengths.push(+(r1 - r0).toFixed(1));
      }
      if (size === 'page') expect(lengths).toEqual([5.5, 3, 5.5, 3, 5.5]);
      const groundYs = [...evals.querySelector('[data-scene-shape="cookie-4"]')!.getAttribute('d')!.matchAll(/[-+]?\d+(?:\.\d+)?\s+([-+]?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
      const groundBottom = Math.max(...groundYs);
      const faceRect = evals.querySelector<SVGRectElement>('[data-scene-face] > rect')!;
      const faceTop = Number(faceRect.getAttribute('y'));
      const faceBottom = faceTop + Number(faceRect.getAttribute('height'));
      expect(groundBottom - faceTop, size).toBeGreaterThan(15);
      expect(faceBottom - groundBottom, size).toBeGreaterThan(9);
      cleanup();
    }
  });

  // Each scene must be nameable without its caption: `agents` carries an open box the face peeks out of, `extensions` a
  // jigsaw piece beside the empty slot of its shape, `canvas` an empty dashed frame on a dotted canvas (never a pointer,
  // which made the picture look pressable), and `events` an empty list of rows on one start edge beside a speech bubble.
  it('gives agents its box, extensions its jigsaw piece, canvas its empty frame and events its empty list, and draws no cursor', () => {
    for (const size of ['page', 'section'] as const) {
      const agents = render(<Scene name="agents" size={size} still />).container;
      expect(agents.querySelectorAll('[data-scene-prop="box"], [data-scene-prop="box-flaps"]'), size).toHaveLength(2);
      // The face peeks out: drawn before the box's front, so the front covers its lower half.
      const face = agents.querySelector('[data-scene-face]')!;
      expect(face.compareDocumentPosition(agents.querySelector('[data-scene-prop="box"]')!) & Node.DOCUMENT_POSITION_FOLLOWING, size).toBeTruthy();
      cleanup();
      const ext = render(<Scene name="extensions" size={size} still />).container;
      expect(ext.querySelectorAll('[data-scene-prop="jigsaw"]'), size).toHaveLength(1);
      const slot = ext.querySelector('[data-scene-empty]')!.getAttribute('d')!;
      expect(slot.match(/C/g)!.length, size).toBe(ext.querySelector('[data-scene-prop="jigsaw"]')!.getAttribute('d')!.match(/C/g)!.length);
      cleanup();
      const canvas = render(<Scene name="canvas" size={size} still />).container;
      expect(canvas.querySelectorAll('[data-scene-prop="empty-frame"][data-scene-empty]'), size).toHaveLength(1);
      // The dots only at page size: at 120 by 96 they read as noise.
      if (size === 'page') expect(canvas.querySelector('[data-scene-prop="dot-grid"]')!.querySelectorAll('circle').length, size).toBeGreaterThan(12);
      else expect(canvas.querySelector('[data-scene-prop="dot-grid"]'), size).toBeNull();
      cleanup();
      const events = render(<Scene name="events" size={size} still />).container;
      const places = [...events.querySelector('[data-scene-prop="event-rows"]')!.querySelectorAll('[data-scene-empty]')];
      // Two or three rows, each a mark's place then a bar's place, every bar starting on one x: a list, not a waterfall.
      const bars = places.filter((_, i) => i % 2 === 1);
      expect(bars.length, size).toBeGreaterThanOrEqual(2);
      expect(new Set(bars.map((b) => b.getAttribute('d')!.match(/^M([\d.]+)/)![1])).size, size).toBe(1);
      expect(events.querySelectorAll('[data-scene-prop="speech"]').length, size).toBe(size === 'page' ? 1 : 0);
      cleanup();
      const manifest = render(<Scene name="manifest" size={size} still />).container;
      expect(manifest.querySelectorAll('[data-scene-prop="manifest-sheet"]'), size).toHaveLength(1);
      expect(manifest.querySelectorAll('[data-scene-prop="manifest-fold"]'), size).toHaveLength(1);
      expect(manifest.querySelectorAll('[data-scene-slot]'), size).toHaveLength(1);
      cleanup();
      const monitoring = render(<Scene name="monitoring" size={size} still />).container;
      expect(monitoring.querySelectorAll('[data-scene-prop="chart-grid"]'), size).toHaveLength(1);
      expect(monitoring.querySelectorAll('[data-scene-prop="chart-zero"]'), size).toHaveLength(1);
      expect(monitoring.querySelectorAll('[data-scene-empty]'), size).toHaveLength(1);
      cleanup();
      const graph = render(<Scene name="graph" size={size} still />).container;
      expect(graph.querySelectorAll('[data-scene-prop="graph-root"]'), size).toHaveLength(1);
      expect(graph.querySelectorAll('[data-scene-prop="graph-edges"] path').length, size).toBe(size === 'page' ? 3 : 2);
      expect(graph.querySelectorAll('[data-scene-prop="graph-nodes"] [data-scene-empty]').length, size).toBe(size === 'page' ? 3 : 2);
      cleanup();
      const event = render(<Scene name="event" size={size} still />).container;
      expect(event.querySelectorAll('[data-scene-prop="event-braces"] path'), size).toHaveLength(2);
      expect(event.querySelectorAll('[data-scene-prop="event-payload"] [data-scene-empty]').length, size).toBe(size === 'page' ? 2 : 1);
      cleanup();
      const registry = render(<Scene name="registry" size={size} still />).container;
      expect(registry.querySelectorAll('[data-scene-prop="registry-rows"]'), size).toHaveLength(1);
      expect(registry.querySelectorAll('[data-scene-prop="registry-slot"] [data-scene-slot]'), size).toHaveLength(1);
      cleanup();
      const improve = render(<Scene name="improve" size={size} still />).container;
      expect(improve.querySelectorAll('[data-scene-prop="improve-steps"]'), size).toHaveLength(1);
      expect(improve.querySelectorAll('[data-scene-empty]'), size).toHaveLength(1);
      cleanup();
    }
    expect(stripComments(readFileSync(path.join(DIR, 'scenes.tsx'), 'utf8'))).not.toMatch(/pointer\(|cursor/i);
  });

  it('paints with UI kit roles only: no raw color, no gradient, no shadow, no filter in the illustration files', () => {
    for (const file of readdirSync(DIR).filter((f) => /\.(tsx?|css)$/.test(f))) {
      const src = stripComments(readFileSync(path.join(DIR, file), 'utf8'));
      expect(src, file).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
      expect(src, file).not.toMatch(/gradient|drop-shadow|box-shadow|feGaussianBlur|filter:/i);
      for (const m of src.matchAll(/var\((--[\w-]+)/g)) expect(m[1], file).toMatch(/^--(sys-color-|acc-scene-)/);
    }
  });

  it('settles once on entrance, 40ms apart, and is still under reduced motion', () => {
    expect(ACC_SCENE_STEP).toBe(0.04);
    const { container } = render(<Scene name="evals" size="page" />);
    // Parts start transparent at 96% (framer writes the initial state: opacity as an SVG attribute, scale as a style).
    const first = container.querySelector<SVGGElement>('[data-scene-part="0"]')!;
    const opacity = (el: SVGGElement) => el.getAttribute('opacity') ?? el.style.opacity;
    expect(opacity(first)).toBe('0');
    expect(first.style.transform).toMatch(/scale\(0\.96\)/);
    cleanup();
    motionFlags.reduce = true;
    const still = render(<Scene name="evals" size="page" />).container;
    for (const part of still.querySelectorAll<SVGGElement>('[data-scene-part]')) {
      expect(['', null, '1']).toContain(part.getAttribute('opacity') ?? part.style.opacity);
      expect(part.style.transform === '' || part.style.transform === 'none').toBe(true);
    }
  });

  it('runs no loop at rest: no CSS animation and no repeating transition in the illustration files', () => {
    for (const file of readdirSync(DIR).filter((f) => /\.(tsx?|css)$/.test(f))) {
      expect(readFileSync(path.join(DIR, file), 'utf8'), file).not.toMatch(/repeat:\s*Infinity|infinite|@keyframes/);
    }
  });
});

describe('AccEmptyState', () => {
  it('page scope: the 200 by 160 scene, the title in Headline S, one Body M muted line, then the action, centred, in that order', () => {
    const onClick = vi.fn();
    render(<EmptyStateIllustration id="t" scope="page" scene="agents" title={ACC_HOME_EMPTY_TITLE} body={ACC_BUILD_HOME_EMPTY_BODY} action={{ label: ACC_SCENES_REPLAY, onClick }} commit />);
    const root = document.getElementById('t')!;
    const kids = [...root.children];
    expect(kids.map((k) => k.tagName.toLowerCase())).toEqual(['svg', 'p', 'p', 'div']);
    expect(kids[0].getAttribute('width')).toBe('200');
    expect(kids[0].getAttribute('aria-hidden')).toBe('true');
    expect(kids[1].textContent).toBe(ACC_HOME_EMPTY_TITLE);
    expect(kids[1].className).toMatch(/\bheadline-small\b/);
    expect(kids[2].className).toMatch(/\bbody-medium\b/);
    expect(kids[2].className).toMatch(/text-ui-on-surface-variant/);
    // The page's one committing action: the accent button, once, and the only control.
    const button = screen.getByRole('button', { name: ACC_SCENES_REPLAY });
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(button.className).toMatch(/\bbg-ui-accent\b/);
    expect(document.querySelectorAll('#t [data-acc-empty-commit]')).toHaveLength(1);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(root.className).toMatch(/\bitems-center\b/);
    expect(root.className).toMatch(/\btext-center\b/);
    // No container of its own: no fill, edge, corner or shadow on the root.
    expect(root.className).not.toMatch(/\b(bg-|ring-|border|rounded-|shadow)/);
  });

  it('draws a tonal action without `commit`, and at section scope always', () => {
    render(<EmptyStateIllustration id="d" scope="page" scene="agents" title={ACC_HOME_EMPTY_TITLE} body={ACC_BUILD_HOME_EMPTY_BODY} action={{ label: ACC_SCENES_REPLAY, onClick: () => {} }} />);
    expect(document.querySelector('#d button')!.className).toMatch(/!bg-ui-on-surface-low/);
    expect(document.querySelector('#d [data-acc-empty-commit]')).toBeNull();
    cleanup();
    render(<EmptyStateIllustration id="s" scope="section" scene="agents" title={ACC_HOME_EMPTY_TITLE} body={ACC_BUILD_HOME_EMPTY_BODY} action={{ label: ACC_SCENES_REPLAY, onClick: () => {} }} commit />);
    expect(document.querySelector('#s button')!.className).toMatch(/!bg-ui-on-surface-low/);
    expect(document.querySelector('#s [data-acc-empty-commit]')).toBeNull();
  });

  it('section scope: the 120 by 96 scene, Emphasized Body M, one Body S muted line, then the action', () => {
    render(<EmptyStateIllustration id="s" scope="section" scene="events" title={ACC_HOME_EMPTY_TITLE} body={ACC_BUILD_HOME_EMPTY_BODY} action={{ label: ACC_SCENES_REPLAY, onClick: () => {} }} />);
    const [svg, title, line, actions] = [...document.getElementById('s')!.children];
    expect([svg.getAttribute('width'), svg.getAttribute('height')]).toEqual(['120', '96']);
    expect(title.className).toMatch(/\bbody-medium-emphasized\b/);
    expect(line.className).toMatch(/\bbody-small\b/);
    expect(actions.hasAttribute('data-acc-empty-actions')).toBe(true);
  });

  it('puts a slot in the action’s place', () => {
    render(<EmptyStateIllustration id="c" scope="page" scene="deployments" title={ACC_HOME_EMPTY_TITLE} body={ACC_BUILD_HOME_EMPTY_BODY} slot={<code id="c-cmd" />} />);
    expect(document.querySelector('#c [data-acc-empty-actions] #c-cmd')).not.toBeNull();
  });

  it('banner variant: horizontal surface-dim inline banner with 80 by 64 mini spot, title, body, and one CTA', () => {
    const onClick = vi.fn();
    render(
      <EmptyStateIllustration
        id="b"
        scope="section"
        variant="banner"
        scene="traces"
        title={ACC_HOME_EMPTY_TITLE}
        body={ACC_BUILD_HOME_EMPTY_BODY}
        part="empty-state"
        action={{ label: ACC_SCENES_REPLAY, onClick }}
      />,
    );
    const root = document.getElementById('b')!;
    expect(root.getAttribute('data-acc-empty')).toBe('banner');
    expect(root.className).toContain('bg-ui-surface-dim');
    expect(root.className).toContain('rounded-card');
    expect(root.className).toContain('p-4');
    const svg = root.querySelector('svg')!;
    expect(svg.getAttribute('data-acc-scene-size')).toBe('spot');
    expect([Number(svg.getAttribute('width')), Number(svg.getAttribute('height'))]).toEqual([ACC_SCENE_BOX.spot.width, ACC_SCENE_BOX.spot.height]);
    const title = root.querySelector('[data-sdk-part="empty-state-title"]')!;
    const body = root.querySelector('[data-sdk-part="empty-state-body"]')!;
    const actions = root.querySelector('[data-sdk-part="empty-state-actions"]')!;
    expect(title.className).toMatch(/\bbody-medium-emphasized\b/);
    expect(body.className).toMatch(/\bbody-small\b/);
    expect(actions.querySelectorAll('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: ACC_SCENES_REPLAY }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

// Only `shared/illustration/` draws a picture: nothing else imports the parts or the drawings, or paints a scene's face
// or parts of its own. And only the named hosts show one: an empty-state card (`AdkEmptyState`, behind the gear option, or
// the page's own state), the Playground empty-session splash, the Playground canvas's empty tabs, and the review page.
// Never beside a title, in a table, a cell, a hover card, a dialog or the welcome modal.
describe('the one owner of pictures', () => {
  const outside = sourcePaths(SRC, { ext: /\.(tsx?|css)$/ }).filter((f) => !f.startsWith(DIR + path.sep));
  const rel = (f: string) => path.relative(SRC, f).split(path.sep).join('/');

  it('keeps the drawings and their parts inside the folder', () => {
    expect(outside.length).toBeGreaterThan(100);
    const draws = /illustration\/accSceneParts\.tsx'|\b(SceneFace|SceneShape|SceneEmpty|ACC_SCENES)\b|data-acc-scene=|data-scene-part/;
    const offenders = outside.filter((f) => draws.test(stripComments(readSource(f)).replace(/import type [^;]+;/g, '')));
    expect(offenders.map(rel)).toEqual([]);
  });

  it('shows a picture only in the named hosts', () => {
    const hosts = outside.filter((f) => /<Scene\b|<EmptyStateIllustration\b/.test(stripComments(readSource(f)))).map(rel).sort();
    expect(hosts).toEqual(
      [
        'features/playground/PlaygroundSplash.tsx',
        'features/playground/canvas/CanvasEmpty.tsx',
        'sdk/patterns/empty-state/EmptyState.tsx',
        ...internalAllowlist<string[]>('scenes', 'EXTRA_HOSTS', []),
      ].sort(),
    );
  });
});
