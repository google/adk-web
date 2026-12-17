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

// UI SDK #1087 (ab6d721a): Chrome's autofill sends a field a keydown with no key (a plain Event, not a KeyboardEvent),
// which bubbles through every part around it. No SDK part may throw on it.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import SdkGalleryPage from '../SdkGalleryPage.tsx';

afterEach(cleanup);

describe('a keydown with no key (UI SDK #1087)', () => {
  // The whole gallery renders and every part takes two events: about 5 s on a CI runner, so the test names its budget.
  it('throws in no part of any gallery demo', async () => {
    render(
      <ThemeProvider>
        <SdkGalleryPage />
      </ThemeProvider>,
    );
    await act(async () => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    const errors: string[] = [];
    const onError = (event: ErrorEvent) => {
      event.preventDefault();
      errors.push(String(event.error));
    };
    window.addEventListener('error', onError);
    const targets = document.querySelectorAll<HTMLElement>('[data-sdk-part], [data-sdk-pattern], input, textarea, [tabindex], button');
    for (const el of targets) {
      el.focus();
      await act(async () => {
        for (const type of ['keydown', 'keyup']) {
          try {
            el.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
          } catch (error) {
            errors.push(String(error));
          }
        }
      });
    }
    window.removeEventListener('error', onError);
    expect(targets.length).toBeGreaterThan(50);
    expect([...new Set(errors)]).toEqual([]);
  }, 60_000);
});
