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

// The open tooltip joins the anchor's own description instead of replacing it (WAI-ARIA tooltip pattern), so a
// control's hint still reaches assistive tech while its tooltip shows.
import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { Tooltip } from '../Tooltip.tsx';

const HINT = 'Press the arrow keys to move';
const TIP = 'Reorder';

const Harness: React.FC<{ describedBy?: string }> = ({ describedBy }) => (
  <ThemeProvider>
    <span id="hint">{HINT}</span>
    <Tooltip content={TIP}>
      <button type="button" aria-describedby={describedBy}>
        grip
      </button>
    </Tooltip>
  </ThemeProvider>
);

describe('Tooltip aria-describedby', () => {
  it("keeps the anchor's own description while closed and adds the open tip to it", async () => {
    render(<Harness describedBy="hint" />);
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-describedby', 'hint');
    fireEvent.mouseEnter(button);
    const tip = screen.getByRole('tooltip');
    expect(button).toHaveAttribute('aria-describedby', `hint ${tip.id}`);
    expect(button).toHaveAccessibleDescription(`${HINT} ${TIP}`);
    fireEvent.mouseLeave(button);
    await waitFor(() => expect(button).toHaveAttribute('aria-describedby', 'hint'));
  });

  it('describes a plain anchor by the open tip only, and by nothing while closed', () => {
    render(<Harness />);
    const button = screen.getByRole('button');
    expect(button).not.toHaveAttribute('aria-describedby');
    fireEvent.mouseEnter(button);
    expect(button).toHaveAttribute('aria-describedby', screen.getByRole('tooltip').id);
  });
});
