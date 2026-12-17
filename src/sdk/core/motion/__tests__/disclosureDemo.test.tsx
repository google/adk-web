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

// The disclosure demo's reduced-motion toggle forces reduced motion on and never off, so the OS
// setting still wins while the toggle is off (consumers copy demos).
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { DisclosureDemo } from '../../../gallery/demos/disclosure.demo.tsx';
import { pointer } from '../../../testing/input.ts';
import { installMatchMedia, type FakeMedia } from '../../preferences/__tests__/mediaHarness.ts';

let media: FakeMedia | null = null;
afterEach(() => {
  cleanup();
  media?.restore();
  media = null;
  document.body.innerHTML = '';
});

describe('the disclosure demo and reduced motion (m8)', () => {
  it('m8: with the toggle off, the OS reduce setting closes the panel at once (no closing phase)', async () => {
    media = installMatchMedia({ '(prefers-reduced-motion: reduce)': true });
    render(<DisclosureDemo />);
    const single = document.querySelector('[data-sdk-part="disclosure-demo-single"]') as HTMLElement;
    const trigger = single.querySelector('button') as HTMLButtonElement;
    const panel = single.querySelector('[data-state]') as HTMLElement;
    await pointer(trigger, {}, (step) => act(step)); // open
    expect(panel.getAttribute('data-state')).toBe('open');
    const phases: (string | null)[] = [];
    const observer = new MutationObserver((records) => records.forEach((record) => phases.push((record.target as Element).getAttribute('data-state'))));
    observer.observe(panel, { attributes: true, attributeFilter: ['data-state'] });
    await pointer(trigger, {}, (step) => act(step)); // close
    await act(async () => {});
    observer.disconnect();
    expect(panel.getAttribute('data-state')).toBe('closed');
    // Before the fix the demo's `reducedMotion: () => false` beat the OS setting and the exit played.
    expect(phases).not.toContain('closing');
  });
});
