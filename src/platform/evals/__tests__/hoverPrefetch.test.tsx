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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRowOpen } from '../runsShared.tsx';

const ProbeRow: React.FC<{ onOpen?: () => void; onPrefetch?: () => void }> = ({
  onOpen = () => {},
  onPrefetch,
}) => {
  const row = useRowOpen(onOpen, onPrefetch);
  return (
    <table>
      <tbody>
        <tr data-testid="row" onClick={row.onClick} {...row.props}>
          <td>
            <button data-testid="child" type="button" />
          </td>
        </tr>
      </tbody>
    </table>
  );
};

describe('useHoverPrefetch and useRowOpen', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('cancels prefetch when pointer leaves before the 80 ms dwell window', () => {
    const onPrefetch = vi.fn();
    render(<ProbeRow onPrefetch={onPrefetch} />);
    const row = screen.getByTestId('row');

    fireEvent.pointerEnter(row);
    act(() => {
      vi.advanceTimersByTime(40);
    });
    expect(onPrefetch).not.toHaveBeenCalled();

    fireEvent.pointerLeave(row);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(onPrefetch).not.toHaveBeenCalled();
  });

  it('invokes prefetch once after dwelling >= 80 ms', () => {
    const onPrefetch = vi.fn();
    render(<ProbeRow onPrefetch={onPrefetch} />);
    const row = screen.getByTestId('row');

    fireEvent.pointerEnter(row);
    act(() => {
      vi.advanceTimersByTime(79);
    });
    expect(onPrefetch).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onPrefetch).toHaveBeenCalledTimes(1);
  });

  it('cancels pending dwell timer cleanly on unmount', () => {
    const onPrefetch = vi.fn();
    const { unmount } = render(<ProbeRow onPrefetch={onPrefetch} />);

    fireEvent.pointerEnter(screen.getByTestId('row'));
    unmount();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(onPrefetch).not.toHaveBeenCalled();
  });

  it('prefetches immediately on row focus while ignoring focus on nested controls', () => {
    const onPrefetch = vi.fn();
    render(<ProbeRow onPrefetch={onPrefetch} />);

    fireEvent.focus(screen.getByTestId('child'));
    expect(onPrefetch).not.toHaveBeenCalled();

    fireEvent.focus(screen.getByTestId('row'));
    expect(onPrefetch).toHaveBeenCalledTimes(1);
  });
});
