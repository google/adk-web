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

import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { useRealMotionInSuite } from '../../../../test/motion.ts';
import { ADK_COLUMN_VAR, ADK_RESERVE_VAR, useColumnMotion } from '../useColumnMotion.ts';

afterEach(cleanup);

/** The Playground's root as the view renders it: `layout` stands in for the sidebar ↔ rail switch, which re-parents (replaces) it. */
const Harness: React.FC<{ layout: string; rootWidth: number; reserve: number }> = ({ layout, rootWidth, reserve }) => {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  useColumnMotion({
    rootWidth,
    chatWidth: 480,
    showCanvas: false,
    reserve,
    panelResizing: false,
    canvasResizing: false,
    reduceMotion: true,
    root,
  });
  return <div key={layout} ref={setRoot} data-testid="root" data-layout={layout} />;
};

const vars = () => {
  const root = screen.getByTestId('root');
  return { col: root.style.getPropertyValue(ADK_COLUMN_VAR), reserve: root.style.getPropertyValue(ADK_RESERVE_VAR) };
};

/** With motion on: `showCanvas` opens the canvas, `layoutKey` says a session switch swapped the view. */
const Switcher: React.FC<{ showCanvas: boolean; layoutKey: number }> = ({ showCanvas, layoutKey }) => {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  useColumnMotion({
    rootWidth: 1071,
    chatWidth: 569,
    showCanvas,
    reserve: showCanvas ? 0 : 432,
    panelResizing: false,
    canvasResizing: false,
    layoutKey,
    reduceMotion: false,
    root,
  });
  return <div ref={setRoot} data-testid="root" />;
};

describe('useAdkColumnMotion', () => {
  useRealMotionInSuite();
  it('lands a session switch to another view at once, so no canvas slides in with the column (user call 2026-10-13)', () => {
    // New session (panel) → a session that opens on its canvas: the canvas rode in from the window's edge with the
    // column's narrowing. The swap happens while the page is faded out, so the geometry must not travel.
    const { rerender } = render(<Switcher showCanvas={false} layoutKey={0} />);
    expect(vars()).toEqual({ col: '1071px', reserve: '432px' });
    rerender(<Switcher showCanvas layoutKey={1} />);
    expect(vars()).toEqual({ col: '569px', reserve: '0px' });
    rerender(<Switcher showCanvas={false} layoutKey={2} />);
    expect(vars()).toEqual({ col: '1071px', reserve: '432px' });
  });

  it('still morphs when the user opens the canvas in place', () => {
    const { rerender } = render(<Switcher showCanvas={false} layoutKey={0} />);
    rerender(<Switcher showCanvas layoutKey={0} />);
    // The morph starts on the next frame: the column is still at its full width.
    expect(vars().col).toBe('1071px');
  });

  it('writes the column width and the panel reservation on the root', () => {
    render(<Harness layout="sidebar" rootWidth={1224} reserve={436} />);
    expect(vars()).toEqual({ col: '1224px', reserve: '436px' });
  });

  it('moves them to a new root when a layout switch replaces it (user call 2026-10-09)', () => {
    // Switching back from the rail to the sidebar left the new root without the properties: the column fell to its
    // content width and the header and the chat box squeezed into it.
    const { rerender } = render(<Harness layout="rail" rootWidth={1136} reserve={432} />);
    const railRoot = screen.getByTestId('root');
    rerender(<Harness layout="sidebar" rootWidth={1224} reserve={436} />);
    const sidebarRoot = screen.getByTestId('root');
    expect(sidebarRoot).not.toBe(railRoot);
    expect(sidebarRoot.dataset.layout).toBe('sidebar');
    expect(vars()).toEqual({ col: '1224px', reserve: '436px' });
  });

  it('keeps them through rail → sidebar → rail, a new root after each switch (retro 2026-10-12)', () => {
    // The header and the chat box size from these properties, so each new root must carry them in both directions.
    const { rerender } = render(<Harness layout="rail" rootWidth={1136} reserve={432} />);
    const roots = [screen.getByTestId('root')];
    expect(vars()).toEqual({ col: '1136px', reserve: '432px' });
    rerender(<Harness layout="sidebar" rootWidth={1224} reserve={436} />);
    roots.push(screen.getByTestId('root'));
    expect(vars()).toEqual({ col: '1224px', reserve: '436px' });
    rerender(<Harness layout="rail" rootWidth={1136} reserve={432} />);
    roots.push(screen.getByTestId('root'));
    expect(new Set(roots).size).toBe(3);
    expect(vars()).toEqual({ col: '1136px', reserve: '432px' });
  });
});
