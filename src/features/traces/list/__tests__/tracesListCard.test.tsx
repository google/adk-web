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

// The Traces list's "What went wrong" body sits in the section card, its rows' fills 8px past the
// card's content edge.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import React from 'react';
import { TracesPatterns } from '../TracesListParts.tsx';

afterEach(cleanup);

describe('Traces list: What went wrong in its section card', () => {
  it('draws the pattern rows inside the card, bleeding 8px past its content edge', () => {
    render(
      <TracesPatterns
        id="p"
        patterns={[
          { id: 'tool-error', label: 'Tool error', count: 2, runIds: ['a', 'b'] },
          { id: 'timeout', label: 'Timed out', count: 1, runIds: ['c'], detail: 'Hit the run cap' },
        ]}
        active={null}
        onToggle={() => {}}
      />,
    );
    const card = document.getElementById('p-card')!;
    expect(card.hasAttribute('data-section-card')).toBe(true);
    expect(card.firstElementChild!.classList.contains('p-2')).toBe(true);
    const list = document.getElementById('p')!;
    expect(card.contains(list)).toBe(true);
    expect(list.classList.contains('-mx-2')).toBe(true);
    expect(list.querySelectorAll('button')).toHaveLength(2);
    expect(list.querySelector('button')!.classList.contains('px-2')).toBe(true);
  });
});
