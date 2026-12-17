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

// Clicking the nav rail item for the page you're on starts a new session: the page
// mounts afresh with every default, and other pages' reselects leave it alone.
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RemountOnNavReselect } from '../RemountOnNavReselect.tsx';
import { announceNavReselect } from '../navRailReselect.ts';

const Page: React.FC = () => {
  const [count, setCount] = useState(0);
  return (
    <button type="button" data-testid="page" onClick={() => setCount((c) => c + 1)}>
      {count}
    </button>
  );
};

afterEach(cleanup);

describe('RemountOnNavReselect', () => {
  it('remounts its page when its route is reselected, and only then', () => {
    render(
      <RemountOnNavReselect route="/models">
        <Page />
      </RemountOnNavReselect>,
    );
    const page = screen.getByTestId('page');
    fireEvent.click(page);
    fireEvent.click(page);
    expect(page.textContent).toBe('2');

    act(() => announceNavReselect('/agents'));
    expect(screen.getByTestId('page').textContent).toBe('2');

    act(() => announceNavReselect('/models'));
    expect(screen.getByTestId('page').textContent).toBe('0');
    expect(screen.getByTestId('page')).not.toBe(page);
  });
});
