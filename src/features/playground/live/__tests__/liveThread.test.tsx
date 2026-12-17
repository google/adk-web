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

// A stored live session reads as turns, Live agents are learned per environment, and the chat box offers the live
// controls for a Live agent (and says where live chat works when it isn't offered).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ADK_LIVE_AGENT_RUNTIME, ADK_LIVE_CAMERA, ADK_LIVE_MIC, ADK_LIVE_START, ADK_LIVE_STOP } from '../../../../copy.ts';
import type { AdkEvent } from '../../../../platform/core/adkTypes.ts';
import { PlaygroundComposer, type LiveComposerControls } from '../../PlaygroundComposer.tsx';
import { buildTurns } from '../../../traces/thread.ts';
import { isLiveModelError, isNotLiveModelError, liveAgentKey, readLiveAgents, saveLiveAgents, withLiveAgent } from '../liveAgents.ts';
import { pcmToFloat } from '../liveAudio.ts';
import { threadEvents } from '../liveThread.ts';

afterEach(cleanup);

const transcript = (id: string, text: string) =>
  ({ id, invocationId: 'inv', author: 'bot', outputTranscription: { text, finished: true } }) as AdkEvent;

// What a live session's stored events look like (recorded from a Cloud Run agent on gemini-3.8-live).
const STORED: AdkEvent[] = [
  { id: 'e1', invocationId: 'inv', author: 'user', content: { role: 'user', parts: [{ text: 'One cup of sugar?' }] } },
  {
    id: 'e2',
    invocationId: 'inv',
    author: 'bot',
    content: { role: 'model', parts: [{ functionCall: { id: 'c1', name: 'cups_to_grams', args: {} } }] },
  },
  {
    id: 'e3',
    invocationId: 'inv',
    author: 'bot',
    content: { role: 'user', parts: [{ functionResponse: { id: 'c1', name: 'cups_to_grams', response: { grams: 200 } } }] },
  },
  { id: 'e4', invocationId: 'inv', author: 'bot', turnComplete: true },
  transcript('e5', 'Two hundred grams.'),
  { id: 'e6', invocationId: 'inv', author: 'user', content: { role: 'user', parts: [{ text: 'And rice?' }] } },
  transcript('e7', 'About 185 grams.'),
];

describe('threadEvents', () => {
  it('cuts a stored live session into one turn per message, with the spoken answers as text', () => {
    const turns = buildTurns(threadEvents(STORED), false);
    expect(turns.map((t) => [t.user?.text, t.units.filter((u) => u.kind === 'text').map((u) => (u as { text: string }).text)])).toEqual([
      ['One cup of sugar?', ['Two hundred grams.']],
      ['And rice?', ['About 185 grams.']],
    ]);
    expect(turns[0].units.some((u) => u.kind === 'tool' && u.status === 'done')).toBe(true);
  });

  it("keeps ADK's event ids and invocation, so each turn's run and reply can be found", () => {
    const events = threadEvents(STORED);
    expect(events.map((e) => e.id)).toEqual(['e1', 'e2', 'e3', 'e5', 'e6', 'e7']);
    const turns = buildTurns(events, false);
    expect(turns.map((t) => [t.invocationId, t.replyEventId])).toEqual([
      ['inv', 'e5'],
      ['inv', 'e7'],
    ]);
    // The two turns share the invocation, so they are told apart by their own key.
    expect(new Set(turns.map((t) => t.key)).size).toBe(2);
  });

  it('leaves a session without transcripts as it is', () => {
    const plain = STORED.filter((e) => !('outputTranscription' in e));
    expect(threadEvents(plain)).toBe(plain);
  });
});

describe('which agents run a Live model', () => {
  beforeEach(() => window.localStorage.clear());

  it('reads a Live model refusal of a run_sse turn, from Vertex AI or from the Gemini API for a Live model', () => {
    expect(isLiveModelError("400 INVALID_ARGUMENT. {'message': 'gemini-3.8-live is not supported in the generateContent API.'}")).toBe(true);
    expect(isLiveModelError('models/gemini-2.0-flash-live-001 is not found for API version v1beta, or is not supported for generateContent.')).toBe(
      true,
    );
    expect(
      isLiveModelError('models/gemini-2.5-flash-native-audio-preview is not found for API version v1beta, or is not supported for generateContent.'),
    ).toBe(true);
    // Any unknown model gets the Gemini API text: it alone says nothing about Live.
    expect(isLiveModelError('models/gemini-9-flash is not found for API version v1beta, or is not supported for generateContent.')).toBe(false);
    expect(isLiveModelError('quota exceeded')).toBe(false);
    // The Gemini API's current refusal, as the runtime's `run_sse` error event carries it.
    expect(
      isLiveModelError(
        "400 INVALID_ARGUMENT. {'error': {'code': 400, 'message': 'models/gemini-3.8-live only supports real-time bidirectional streaming via WebSocket (bidiGenerateContent). Please use the Gemini Live API (bidiGenerateContent via WebSocket) instead of generateContent.', 'status': 'INVALID_ARGUMENT'}}",
      ),
    ).toBe(true);
    expect(isLiveModelError('models/gemini-2.5-flash-native-audio-latest only supports real-time bidirectional streaming via WebSocket (bidiGenerateContent).')).toBe(true);
    expect(isLiveModelError('This model only supports text input.')).toBe(false);
  });

  it('reads a live session closed because the model has no Live support', () => {
    expect(isNotLiveModelError('1007 None. gemini-2.5-flash is not supported in the live api.')).toBe(true);
    expect(isNotLiveModelError('The agent closed the connection.')).toBe(false);
  });

  it('remembers an agent per environment, forgets it, and keeps the set in the browser', () => {
    const local = liveAgentKey('demo');
    const dev = liveAgentKey('demo', 'dev');
    expect([local, dev]).toEqual(['demo@local', 'demo@dev']);

    const learned = withLiveAgent(readLiveAgents(), dev, true);
    saveLiveAgents(learned);
    expect([...readLiveAgents()]).toEqual([dev]);
    expect(readLiveAgents().has(local)).toBe(false);
    // Nothing changes: the same set, so the Playground doesn't re-render for it.
    expect(withLiveAgent(learned, dev, true)).toBe(learned);

    saveLiveAgents(withLiveAgent(readLiveAgents(), dev, false));
    expect(readLiveAgents().size).toBe(0);
  });

  it('reads a broken stored entry as nothing remembered', () => {
    window.localStorage.setItem('acc.adk.liveAgents.v2', '{not json');
    expect(readLiveAgents().size).toBe(0);
  });
});

it('decodes the agent PCM in the URL-safe base64 ADK sends', () => {
  // 0x7fff, -0x8000 and -1025 as 16-bit little-endian, URL-safe; and one sample left unpadded.
  expect(Array.from(pcmToFloat('_38AgP_7'))).toEqual([0x7fff / 0x8000, -1, -1025 / 0x8000]);
  expect(Array.from(pcmToFloat('_38'))).toEqual([0x7fff / 0x8000]);
});

describe('an avatar reply', () => {
  it('reads ADK\'s URL-safe base64 chunks, padded or not', async () => {
    const { avatarChunkBytes } = await import('../liveAvatar.ts');
    // 0xfb 0xff 0xbf: "+/+/" in standard base64, "-_-_" URL-safe.
    expect([...avatarChunkBytes('-_-_')]).toEqual([0xfb, 0xff, 0xbf]);
    expect([...avatarChunkBytes('+/+/')]).toEqual([0xfb, 0xff, 0xbf]);
    expect([...avatarChunkBytes('AAAAHGZ0eXA')]).toEqual([0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70]);
  });

  it('goes to the player, never into the thread', async () => {
    const { LiveThread } = await import('../liveThread.ts');
    const thread = new LiveThread('t');
    const frame = thread.frame({ id: 'v1', author: 'bot', content: { parts: [{ inlineData: { mimeType: 'video/mp4', data: 'AAAA' } }] } });
    expect(frame.video).toEqual(['AAAA']);
    expect(frame.events).toEqual([]);
  });
});

describe('the chat box of a Live agent', () => {
  const renderComposer = (props: { live?: LiveComposerControls; liveUnsupported?: boolean }) =>
    render(
      <ThemeProvider>
        <MemoryRouter>
          <PlaygroundComposer
            app="demo"
            source={{ kind: 'local' }}
            draft=""
            onDraftChange={() => {}}
            onSend={() => {}}
            running={false}
            onStop={() => {}}
            starters={[]}
            showStarters={false}
            composerRef={{ current: null }}
            onLeaveTry={() => {}}
            {...props}
          />
        </MemoryRouter>
      </ThemeProvider>,
    );
  const controls = (status: LiveComposerControls['status'], micOn = false): LiveComposerControls => ({
    status,
    micOn,
    micStarting: false,
    onStart: vi.fn(),
    onStop: vi.fn(),
    onToggleMic: vi.fn(),
  });

  it('offers to start a session and a working microphone, with its state announced', () => {
    const live = controls('idle');
    renderComposer({ live });
    fireEvent.click(screen.getByRole('button', { name: ADK_LIVE_START }));
    const mic = screen.getByRole('button', { name: ADK_LIVE_MIC });
    expect(mic.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(mic);
    expect(live.onStart).toHaveBeenCalledTimes(1);
    expect(live.onToggleMic).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).not.toBe('');
  });

  it('shows the microphone as on while it streams, and ends an open session', () => {
    const live = controls('open', true);
    renderComposer({ live });
    expect(screen.getByRole('button', { name: ADK_LIVE_MIC }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: ADK_LIVE_STOP }));
    expect(live.onStop).toHaveBeenCalledTimes(1);
  });

  it('holds the microphone while the browser asks for it', () => {
    renderComposer({ live: { ...controls('open'), micStarting: true } });
    expect((screen.getByRole('button', { name: ADK_LIVE_MIC }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers a camera beside the microphone, and the self-view while it is on', () => {
    const onToggle = vi.fn();
    const stream = {} as MediaStream;
    renderComposer({ live: { ...controls('open'), camera: { on: false, starting: false, stream: null, onToggle } } });
    const camera = screen.getByRole('button', { name: ADK_LIVE_CAMERA });
    expect(camera.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(camera);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(document.getElementById('adk-live-self-view')).toBeNull();
    cleanup();
    renderComposer({ live: { ...controls('open'), camera: { on: true, starting: false, stream, onToggle } } });
    expect(screen.getByRole('button', { name: ADK_LIVE_CAMERA }).getAttribute('aria-pressed')).toBe('true');
    expect(document.getElementById('adk-live-self-view')).not.toBeNull();
  });

  it('on Agent Runtime offers no live session and says where live chat works', () => {
    renderComposer({ liveUnsupported: true });
    expect(screen.getByRole('status').textContent).toBe(ADK_LIVE_AGENT_RUNTIME);
    expect(screen.queryByRole('button', { name: ADK_LIVE_START })).toBeNull();
    // Only the greyed microphone, which says why on hover: never the working one.
    const mic = screen.getByRole('button', { name: ADK_LIVE_MIC });
    expect(mic.getAttribute('aria-disabled')).toBe('true');
    expect(mic.hasAttribute('aria-pressed')).toBe(false);
  });
});
