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

// The truncated-text pattern: cut text ends in an ellipsis, shows whole in
// the kit tooltip only while cut, reaches that tip by Tab, and never carries a native `title`; the tip breaks an
// unbroken run inside its frame. Plus the source guard: product code takes `TruncatedText` from the SDK owner.
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readSource, sourcePaths, PRODUCT_ROOTS, SRC } from '../../../../../test/sourceIndex.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { resetHoverQuietForTests } from '../../../../ui/tooltip/hoverQuiet.ts';
import { coolTooltip } from '../../../../ui/tooltip/tooltipWarmth.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { hover, press } from '../../../testing/input.ts';
import { TOOLTIP_TEXT_WRAP, TRUNCATED_TEXT_PATTERN, TruncatedText } from '../TruncatedText.tsx';
import { truncatedTextFaults, truncatedTextTreatment } from '../treatment.ts';

// Test fixture, not product copy: a path, then a digest with no break opportunity.
const IMAGE = 'us-central1-docker.pkg.dev/example/run/invoice-triage@sha256:4f1c0a9e7b2d58c6e3a1f0b9d8c7e6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9';

/** jsdom has no layout: give every element the widths a browser would measure. */
const sized = (scroll: number, client: number) => {
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => scroll });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => client });
};

beforeEach(() => {
  resetHoverQuietForTests();
  coolTooltip();
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollWidth');
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
});

const classFailures = (root: Element) =>
  checkTreatment(root, truncatedTextTreatment)
    .failures.filter((f) => !/css/i.test(f.message))
    .map((f) => `${f.id}: ${f.message}`);

describe('the truncated-text pattern', () => {
  it('whole: plain text on its root, no tooltip, no Tab stop, no title', async () => {
    sized(100, 100);
    render(
      <ThemeProvider>
        <TruncatedText id="img" text={IMAGE} />
      </ThemeProvider>,
    );
    const span = document.getElementById('img')!;
    expect(span.getAttribute('data-sdk-pattern')).toBe(TRUNCATED_TEXT_PATTERN);
    expect(classFailures(span)).toEqual([]);
    expect(span.hasAttribute('tabindex')).toBe(false);
    await hover(span);
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(truncatedTextFaults(span, null)).toEqual([]);
  });

  it('cut: Tab reaches it, the kit tooltip holds the whole value inside its frame, and nothing carries a title', async () => {
    sized(1134, 587);
    render(
      <ThemeProvider>
        <button type="button">before</button>
        <TruncatedText id="img" text={IMAGE} />
      </ThemeProvider>,
    );
    const span = document.getElementById('img')!;
    expect(span.getAttribute('tabindex')).toBe('0');
    screen.getByRole('button', { name: 'before' }).focus();
    await press(document, 'Tab');
    expect(document.activeElement).toBe(span);
    const tip = await screen.findByRole('tooltip');
    expect(tip.textContent).toBe(IMAGE);
    expect(tip.className.split(/\s+/)).toContain(TOOLTIP_TEXT_WRAP);
    // The tip's frame holds its text (the widths a browser measures once the run wraps); one that spills fails.
    sized(240, 240);
    expect(truncatedTextFaults(span, tip)).toEqual([]);
    sized(536, 240);
    expect(truncatedTextFaults(span, tip)).toHaveLength(1);
  });

  it('the faults are live: a title or a tip with no wrap fails', () => {
    const span = document.createElement('span');
    span.title = IMAGE;
    const tip = document.createElement('div');
    expect(truncatedTextFaults(span, tip)).toHaveLength(2);
  });
});

describe('product code takes cut text from the SDK owner', () => {
  const product = sourcePaths(PRODUCT_ROOTS, { ext: /\.tsx?$/ })
    .filter((file) => !file.includes('__tests__'))
    .map((file) => [path.relative(SRC, file).split(path.sep).join('/'), readSource(file)] as const);

  it('reads the product tree', () => {
    expect(product.length).toBeGreaterThan(100);
  });

  it('no screen imports the kit file: the SDK pattern is the door (`sdk/patterns/truncated-text/TruncatedText.tsx`)', () => {
    const kit = product
      .filter(([file]) => !file.startsWith('ui/') && !file.startsWith('sdk/'))
      .filter(([, text]) => /from '[./]+\/ui\/shared\/table\/TruncatedText\.tsx'/.test(text))
      .map(([file]) => file);
    expect(kit).toEqual([]);
  });

  it('no file defines a cut-text component of its own beside the owner', () => {
    const copies = product
      .filter(([file]) => file !== 'ui/shared/table/TruncatedText.tsx' && file !== 'sdk/patterns/truncated-text/TruncatedText.tsx')
      .filter(([, text]) => /\b(const|function) (Truncated\w*|Truncating\w*|CutText\w*)\b/.test(text))
      .map(([file]) => file);
    expect(copies).toEqual([]);
  });
});
