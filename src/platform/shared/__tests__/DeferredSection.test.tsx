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

import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeferredSection } from '../DeferredSection.tsx';

describe('DeferredSection', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defers child evaluation until IntersectionObserver reports intersection, then latches mounted', () => {
    let cb: IntersectionObserverCallback | null = null;
    const disconnect = vi.fn();
    class FakeObserver {
      constructor(callback: IntersectionObserverCallback) {
        cb = callback;
      }
      observe = vi.fn();
      disconnect = disconnect;
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver);

    const childFn = vi.fn(() => <span data-testid="heavy" />);
    render(
      <DeferredSection minHeight={120}>
        {childFn}
      </DeferredSection>,
    );

    expect(childFn).not.toHaveBeenCalled();
    expect(screen.queryByTestId('heavy')).toBeNull();

    act(() => {
      cb?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });

    expect(childFn).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('heavy')).toBeTruthy();
    expect(disconnect).toHaveBeenCalled();
  });

  it('renders immediately when eager or when IntersectionObserver is unavailable', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(
      <DeferredSection>
        <span data-testid="immediate" />
      </DeferredSection>,
    );
    expect(screen.getByTestId('immediate')).toBeTruthy();
  });
});
