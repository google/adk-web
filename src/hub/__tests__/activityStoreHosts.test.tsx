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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { setActivityFeed, useActivityFeed } from '../activityStore.ts';

const addMeta = (name: string, content: string) => {
  const meta = document.createElement('meta');
  meta.name = name;
  meta.content = content;
  document.head.append(meta);
};

afterEach(() => {
  document.head.querySelectorAll('meta').forEach((m) => m.remove());
  setActivityFeed(undefined);
  vi.unstubAllGlobals();
});

describe('useActivityFeed by host', () => {
  it('opens no stream on the team instance, whose page marks itself remote', () => {
    const fetchSpy = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal('fetch', fetchSpy);
    addMeta('agents-cli-hub', '/api/v1');
    addMeta('agents-cli-hub-host', 'remote');
    const { result } = renderHook(() => useActivityFeed());
    expect(result.current.state).toBe('none');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('opens the stream on a local hub page', () => {
    const fetchSpy = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal('fetch', fetchSpy);
    addMeta('agents-cli-hub', '/api/v1');
    renderHook(() => useActivityFeed());
    expect(fetchSpy).toHaveBeenCalledWith('/api/v1/stream?offset=0', expect.anything());
  });
});
