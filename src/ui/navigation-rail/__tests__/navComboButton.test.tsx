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

// NavComboButton's secondary button waits 100ms into the rail's expand before it shows, and goes the moment the rail
// collapses.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { NavComboButton } from '../NavComboButton.tsx';

afterEach(cleanup);

const noop = () => {};
const combo = (isExpanded: boolean) => <NavComboButton isExpanded={isExpanded} selected={false} icon={null} onClick={noop} onSecondaryClick={noop} />;
const buttons = (container: HTMLElement) => container.querySelectorAll('button').length;

describe('NavComboButton secondary button', () => {
  it('shows at once in a rail mounted expanded, and not in one mounted collapsed', () => {
    expect(buttons(render(combo(true)).container)).toBe(2);
    cleanup();
    expect(buttons(render(combo(false)).container)).toBe(1);
  });

  it('shows a moment after the rail expands', async () => {
    const { container, rerender } = render(combo(false));
    rerender(combo(true));
    expect(buttons(container)).toBe(1);
    await waitFor(() => expect(buttons(container)).toBe(2));
  });

  it('goes the moment the rail collapses, and waits again on the next expand', async () => {
    const { container, rerender } = render(combo(true));
    rerender(combo(false));
    expect(buttons(container)).toBe(1);
    rerender(combo(true));
    expect(buttons(container)).toBe(1);
    await waitFor(() => expect(buttons(container)).toBe(2));
  });
});
