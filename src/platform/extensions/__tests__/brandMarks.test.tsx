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

import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, useTheme } from '../../../contexts/ThemeContext.tsx';
import { ExtensionMark, isSafeExtensionMark } from '../brandMarks.tsx';

afterEach(cleanup);

const ThemeToggleMark: React.FC<{ icon: string }> = ({ icon }) => {
  const { setMode, mode } = useTheme();
  return (
    <div>
      <button type="button" data-testid="toggle-theme" onClick={() => setMode(mode === 'dark' ? 'light' : 'dark')} />
      <ExtensionMark icon={icon} size={20} />
    </div>
  );
};

describe('ExtensionMark and isSafeExtensionMark', () => {
  it('validates same-origin extension icon URLs and bundled Material symbols', () => {
    expect(isSafeExtensionMark('/brand/extensions/my-ext/icons/slack?v=deadbeef')).toBe(true);
    expect(isSafeExtensionMark('/brand/extensions/my-ext/icons/slack?v=deadbeef&dark=cafebabe')).toBe(true);
    expect(isSafeExtensionMark('symbol:chat_bubble')).toBe(true);
    expect(isSafeExtensionMark('symbol:insights')).toBe(true);

    expect(isSafeExtensionMark('/brand/extensions/my-ext/icons/slack-dark?v=deadbeef')).toBe(false);
    expect(isSafeExtensionMark('https://evil.example/icon.svg')).toBe(false);
    expect(isSafeExtensionMark('javascript:alert(1)')).toBe(false);
    expect(isSafeExtensionMark('symbol:')).toBe(false);
    expect(isSafeExtensionMark('symbol:Chat_Bubble')).toBe(false);
    expect(isSafeExtensionMark('symbol:a__b')).toBe(false);
    expect(isSafeExtensionMark('symbol:not_in_subset_xyz')).toBe(false);
  });

  it('swaps to -dark asset URL when dark theme is active', () => {
    render(
      <ThemeProvider>
        <ThemeToggleMark icon="/brand/extensions/my-ext/icons/zendesk?v=1111aaaa&dark=2222bbbb" />
      </ThemeProvider>,
    );

    const img = document.querySelector('img[data-extension-mark="zendesk"]');
    expect(img?.getAttribute('src')).toBe('/brand/extensions/my-ext/icons/zendesk-dark?v=2222bbbb');

    fireEvent.click(screen.getByTestId('toggle-theme'));
    expect(img?.getAttribute('src')).toBe('/brand/extensions/my-ext/icons/zendesk?v=1111aaaa');
  });

  it('renders bundled Material symbols without throwing outside ThemeProvider', () => {
    const { container } = render(<ExtensionMark icon="symbol:chat_bubble" size={16} />);
    const el = container.querySelector('[data-extension-mark="chat_bubble"]');
    expect(el?.textContent).toBe('chat_bubble');
  });
});
