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

// Guards the floating Menu's open / close motion (menu/menuMotion.tsx):
// a closing menu animates out in place, but stops being a menu at once, so code that looks for
// an open menu (`[role="menu"]`) and assistive tech skip it, and it unmounts once it has faded.
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { Menu } from '../Menu.tsx';
import { MenuItem } from '../MenuItem.tsx';
import { useMenuMotion } from '../menuMotion.tsx';
import { TOOLTIP_MORE_OPTIONS } from '../../../copy.ts';

afterEach(cleanup);

const OPTION = 'Medium';

const Harness: React.FC<{ open: boolean }> = ({ open }) => {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <button ref={setAnchor} type="button">
        {TOOLTIP_MORE_OPTIONS}
      </button>
      <Menu anchorEl={anchor} open={open && anchor !== null}>
        <MenuItem headline={OPTION} />
      </Menu>
    </>
  );
};

describe('Menu motion', () => {
  it('stops being a menu the moment it closes, and unmounts once it has animated out', async () => {
    const { rerender } = render(<Harness open />);
    expect(await screen.findByRole('menu')).toBeTruthy();

    rerender(<Harness open={false} />);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.querySelector('[role="menu"]')).toBeNull();

    await waitFor(() => expect(screen.queryByText(OPTION)).toBeNull());
  });

  it('clears the identity transform once open so open menus and selectors keep crisp subpixel text', () => {
    const { result: normal } = renderHook(() => useMenuMotion(false));
    const { result: instant } = renderHook(() => useMenuMotion(true));
    expect(normal.current.animate).toMatchObject({ opacity: 1, transitionEnd: { transform: 'none' } });
    expect(instant.current.animate).toMatchObject({ opacity: 1, transform: 'none' });
  });
});
