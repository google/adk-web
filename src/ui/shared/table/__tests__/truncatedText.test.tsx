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

// Guards the kit's truncation tooltip (`../TruncatedText.tsx`) and its first table use, the GCP project after each
// environment pill in the Fleet matrix: the text shows whole when it fits;
// cut, it ends in an ellipsis, becomes a Tab stop and the kit Tooltip holds it whole. No native `title`.
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TruncatedText } from '../TruncatedText.tsx';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { settle } from '../../../../sdk/testing/input.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MATRIX = fs.readFileSync(path.resolve(HERE, '../../../../features/fleet/FleetMatrix.tsx'), 'utf8');
const TRACES = fs.readFileSync(path.resolve(HERE, '../../../../features/traces/TracesTable.tsx'), 'utf8');
const PROJECT = 'trailhead-sandbox';

afterEach(cleanup);

/** jsdom has no layout: give the span the widths a browser would measure. */
function sized(scroll: number, client: number) {
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => scroll });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => client });
}

describe('TruncatedText', () => {
  it('is plain text when it fits: no Tab stop, no title', () => {
    sized(100, 100);
    render(<TruncatedText id="p" text={PROJECT} />);
    const el = document.getElementById('p')!;
    expect(el.textContent).toBe(PROJECT);
    expect(el.hasAttribute('tabindex')).toBe(false);
    expect(el.hasAttribute('data-truncated')).toBe(false);
    expect(el.hasAttribute('title')).toBe(false);
    expect(el.className).toContain('truncate');
  });

  it('cut, it is a Tab stop so the keyboard reaches its tooltip, still with no title', async () => {
    sized(180, 90);
    render(
      <ThemeProvider>
        <TruncatedText id="p" text={PROJECT} tip={`${PROJECT} (us-central1)`} />
      </ThemeProvider>,
    );
    const el = document.getElementById('p')!;
    expect(el.getAttribute('tabindex')).toBe('0');
    expect(el.hasAttribute('data-truncated')).toBe(true);
    expect(el.hasAttribute('title')).toBe(false);
    act(() => el.focus());
    expect(document.activeElement).toBe(el);
    await settle((step) => act(step));
    expect(document.body.textContent).toContain(`${PROJECT} (us-central1)`);
  });
});

describe('TruncatedText in a row that is itself a Tab stop (F3c request 5: one truncation owner)', () => {
  it('with focusable={false} stays out of the Tab order when cut, and `open` shows its tooltip while cut', async () => {
    sized(180, 90);
    const { rerender } = render(
      <ThemeProvider>
        <TruncatedText id="t" text="What is the refund window for a gift card?" focusable={false} />
      </ThemeProvider>,
    );
    const el = document.getElementById('t')!;
    expect(el.hasAttribute('data-truncated')).toBe(true);
    expect(el.hasAttribute('tabindex')).toBe(false);
    rerender(
      <ThemeProvider>
        <TruncatedText id="t" text="What is the refund window for a gift card?" focusable={false} open />
      </ThemeProvider>,
    );
    await settle((step) => act(step));
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain('What is the refund window for a gift card?');
  });

  it('the Traces table draws its cut cells with the kit owner, not a copy of its own', () => {
    expect(TRACES).not.toMatch(/const TruncatedText\b/);
    expect(TRACES).toMatch(/import \{ TruncatedText \} from '..\/..\/sdk\/patterns\/truncated-text\/TruncatedText\.tsx';/);
  });
});

describe('Fleet matrix: the GCP project is text after the environment pill (FT-05)', () => {
  const pill = MATRIX.slice(MATRIX.indexOf('const EnvironmentPill'), MATRIX.indexOf('export interface FleetMatrixFilters'));
  it('draws the project with the truncation tooltip in Body M muted ink', () => {
    expect(pill).toMatch(/<TruncatedText[\s\S]*?text=\{env\.gcpProjectId\}/);
    expect(pill).toContain("className=\"body-medium text-ui-on-surface-variant\"");
  });
  it('keeps no native title on the pill or the project', () => {
    expect(pill).not.toMatch(/\btitle=\{/);
  });
  it('stops the Environments column at the baseline width, so the matrix never grows past it (review wave3-sweep S3-03)', () => {
    // :3055 draws the column 235px wide; with 12px cell padding its content takes at most 211px.
    expect(MATRIX).toMatch(/export const ENV_COLUMN_CAP = 211;/);
    expect(MATRIX).toMatch(/\{ key: 'envs', label: ADK_FLEET_COL_ENVIRONMENTS, shrink: true, cap: ENV_COLUMN_CAP \}/);
  });
  it('gives each row its own project id (one id per page)', () => {
    expect(pill).toMatch(/id=\{`\$\{ID\}-row-\$\{app\}-env-\$\{env\.id\}-project`\}/);
  });
});
