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

// The error-state pattern: the lockup with one centered Refresh for a failed
// page, tab or section, the inline card for a failed part, both read by their treatment contracts; and the source
// guard that keeps product code on the owner.
import path from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readSource, sourcePaths, PRODUCT_ROOTS, SRC } from '../../../../../test/sourceIndex.ts';
import { ACC_ERROR_TITLE } from '../../../../copy/foundations.ts';
import { ADK_PAGE_RETRY } from '../../../../copy.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { press } from '../../../testing/input.ts';
import { emptyStateTreatment } from '../../empty-state/treatment.ts';
import { ErrorState } from '../ErrorState.tsx';
import { errorInlineTreatment, errorStateTreatment } from '../treatment.ts';

// Test fixture, not product copy.
const MESSAGE = 'The hub did not answer.';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const failures = (report: ReturnType<typeof checkTreatment>) => report.failures.map((f) => `${f.id}: ${f.message}`);

describe('the error-state pattern', () => {
  for (const scope of ['page', 'section'] as const)
    it(`${scope}: the empty-state lockup with the unreachable scene and one centered Refresh, on both contracts`, async () => {
      const onRetry = vi.fn();
      const { container } = render(<ErrorState id="err" message={MESSAGE} onRetry={onRetry} scope={scope} />);
      expect(failures(checkTreatment(container, errorStateTreatment))).toEqual([]);
      expect(failures(checkTreatment(container, emptyStateTreatment))).toEqual([]);
      const alert = screen.getByRole('alert');
      expect(alert.id).toBe('err');
      expect(alert.querySelector('[data-acc-scene]')?.getAttribute('data-acc-scene')).toBe('unreachable');
      expect(alert.querySelector('[data-sdk-part="empty-state-title"]')!.textContent).toBe(ACC_ERROR_TITLE);
      expect(alert.querySelector('[data-sdk-part="empty-state-body"]')!.textContent).toBe(MESSAGE);
      expect(alert.querySelector('.text-ui-error')).toBeNull();
      const buttons = screen.getAllByRole('button');
      expect(buttons.map((b) => b.textContent)).toEqual([ADK_PAGE_RETRY]);
      expect(buttons[0].parentElement!.className).toMatch(/\bjustify-center\b/);
      buttons[0].focus();
      await press(document, 'Enter');
      expect(onRetry).toHaveBeenCalledTimes(1);
    });

  it('inline: one card with the error glyph, the message and Refresh at the end, no lockup', async () => {
    const onRetry = vi.fn();
    const { container } = render(<ErrorState id="err" message={MESSAGE} onRetry={onRetry} scope="inline" />);
    expect(failures(checkTreatment(container, errorInlineTreatment))).toEqual([]);
    const alert = screen.getByRole('alert');
    expect(alert.querySelector('[data-acc-empty]')).toBeNull();
    expect(alert.textContent).not.toContain(ACC_ERROR_TITLE);
    const retry = screen.getByRole('button', { name: ADK_PAGE_RETRY });
    retry.focus();
    await press(document, ' ');
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('a lockup fails the inline contract and the inline card fails the lockup contract (the contracts are live)', () => {
    const { container, rerender } = render(<ErrorState id="err" message={MESSAGE} />);
    expect(checkTreatment(container, errorInlineTreatment).passed).toBe(false);
    rerender(<ErrorState id="err" message={MESSAGE} scope="inline" />);
    expect(checkTreatment(container, errorStateTreatment).passed).toBe(false);
  });
});

/**
 * Hand-built error states from before the owner: product files that draw "Refresh" themselves, by mentions of
 * `ADK_PAGE_RETRY`. May only fall: move a site onto `ErrorState` when its pixels may change (design review), then lower its line.
 */
const RETRY_DEBT: Readonly<Record<string, number>> = {
  'features/inspector/graph/GraphTab.tsx': 4, // the import and three hand-built Refresh buttons
};

describe('product code draws an error state through the owner', () => {
  const product = sourcePaths(PRODUCT_ROOTS, { ext: /\.tsx?$/ })
    .filter((file) => !file.includes('__tests__'))
    .map((file) => [path.relative(SRC, file).split(path.sep).join('/'), readSource(file)] as const);
  const count = (text: string, name: string) => text.match(new RegExp(`\\b${name}\\b`, 'g'))?.length ?? 0;

  it('reads the product tree', () => {
    expect(product.length).toBeGreaterThan(100);
  });

  it('only the pattern says "Something went wrong" (`ACC_ERROR_TITLE`)', () => {
    expect(product.filter(([, text]) => count(text, 'ACC_ERROR_TITLE') > 0).map(([file]) => file)).toEqual([]);
  });

  it('no file draws its own Refresh (`ADK_PAGE_RETRY`) beyond its debt', () => {
    const over = product
      .filter(([file]) => file !== 'copy.ts')
      .filter(([file, text]) => count(text, 'ADK_PAGE_RETRY') > (RETRY_DEBT[file] ?? 0))
      .map(([file, text]) => `${file}: ${count(text, 'ADK_PAGE_RETRY')} (debt ${RETRY_DEBT[file] ?? 0})`);
    expect(over).toEqual([]);
  });

  it('the platform `ErrorState` is the adapter of the pattern', () => {
    expect(readSource(path.join(SRC, 'platform/shared/ErrorState.tsx'))).toContain("from '../../sdk/patterns/error-state/ErrorState.tsx'");
  });
});
