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

/**
 * Guards the Playground composer's microphone: greyed with a tooltip that says why for an agent with no live chat,
 * and the working live microphone for an agent on a Live model.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { PlaygroundComposer } from '../PlaygroundComposer.tsx';
import { ADK_LIVE_AGENT_RUNTIME, ADK_LIVE_MIC, ADK_LIVE_MIC_NOT_LIVE, ARIA_USE_MICROPHONE } from '../../../copy.ts';

afterEach(cleanup);

type Props = React.ComponentProps<typeof PlaygroundComposer>;

const composer = (props: Partial<Props> = {}) =>
  render(
    <MemoryRouter>
      <ThemeProvider>
        <PlaygroundComposer
          app="docs_qa_bot"
          source={{ kind: 'local' }}
          draft=""
          onDraftChange={vi.fn()}
          onSend={vi.fn()}
          running={false}
          onStop={vi.fn()}
          starters={[]}
          showStarters={false}
          composerRef={{ current: null }}
          onLeaveTry={vi.fn()}
          {...props}
        />
      </ThemeProvider>
    </MemoryRouter>,
  );

const live: NonNullable<Props['live']> = {
  status: 'idle',
  micOn: false,
  micStarting: false,
  onStart: vi.fn(),
  onStop: vi.fn(),
  onToggleMic: vi.fn(),
};

describe('the composer microphone', () => {
  it('is greyed for an agent not on a Live model, and its tooltip says why', () => {
    composer();
    const mic = screen.getByRole('button', { name: ADK_LIVE_MIC });
    expect(mic).toHaveAttribute('aria-disabled', 'true');
    expect(mic.id).toBe('adk-live-mic-off');
    // The kit's own microphone, which did nothing, is gone.
    expect(screen.queryByRole('button', { name: ARIA_USE_MICROPHONE })).toBeNull();
    fireEvent.mouseEnter(mic);
    expect(screen.getByRole('tooltip')).toHaveTextContent(ADK_LIVE_MIC_NOT_LIVE);
  });

  it('says Agent Runtime is why for a Live model deployed there', () => {
    composer({ liveUnsupported: true });
    fireEvent.mouseEnter(screen.getByRole('button', { name: ADK_LIVE_MIC }));
    expect(screen.getByRole('tooltip')).toHaveTextContent(ADK_LIVE_AGENT_RUNTIME);
  });

  it('hides while a reply is on its way and nothing is typed, as the kit microphone did', () => {
    composer({ running: true });
    expect(screen.queryByRole('button', { name: ADK_LIVE_MIC })).toBeNull();
  });

  it('is the working live microphone for an agent on a Live model', () => {
    composer({ live });
    const mic = screen.getByRole('button', { name: ADK_LIVE_MIC });
    expect(mic.id).toBe('adk-live-mic');
    expect(mic).not.toHaveAttribute('aria-disabled');
    fireEvent.click(mic);
    expect(live.onToggleMic).toHaveBeenCalled();
  });
});
