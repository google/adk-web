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

// "A hook reads its options at mount only" checked on usePreference:
// a new source after mount is read at once, and only the new source wakes the component.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { usePreference } from '../../../react/usePreference.ts';
import { createPreference } from '../preference.ts';
import { createMemoryStorage } from '../storage.ts';

afterEach(cleanup);

const Value: React.FC<{ source: Parameters<typeof usePreference<{ value: string }>>[0] }> = ({ source }) => <output>{usePreference(source).value}</output>;

describe('usePreference reads its source when it renders (wave 3)', () => {
  it('a new source after mount shows its value and follows its changes; the old one no longer wakes it', () => {
    const first = createPreference({ values: ['a', 'b'], defaultValue: 'a', storage: createMemoryStorage('acc.live.one') });
    const second = createPreference({ values: ['x', 'y'], defaultValue: 'x', storage: createMemoryStorage('acc.live.two') });
    const view = render(<Value source={first} />);
    expect(screen.getByRole('status').textContent).toBe('a');
    view.rerender(<Value source={second} />);
    expect(screen.getByRole('status').textContent).toBe('x');
    act(() => second.set('y'));
    expect(screen.getByRole('status').textContent).toBe('y');
    act(() => first.set('b'));
    expect(screen.getByRole('status').textContent).toBe('y');
  });
});
