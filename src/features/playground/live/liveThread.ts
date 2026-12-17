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

// Turns the frames of ADK's `/run_live` socket into the Playground's thread events. A live session is one ADK
// invocation for its whole length, so the thread's turns are cut here instead (`turnKey`): a typed message or the
// start of the person's speech opens a turn, and everything the agent says until then belongs to it. Events keep
// their own ids and invocation, so trace links and "Open run" still find them. Transcripts become text (the
// person's as a user message, the agent's as a streamed reply), audio goes to the player, and tool calls pass through.
import type { AdkEvent, AdkPart } from '../../../platform/core/adkTypes.ts';

/** A chunk of the agent's speech: base64 16-bit little-endian mono PCM at `rate` Hz. */
interface LiveAudioChunk {
  data: string;
  rate: number;
}

/** What one socket frame means for the Playground. */
export interface LiveFrame {
  events: AdkEvent[];
  audio: LiveAudioChunk[];
  /** Base64 MP4 chunks of the agent's avatar reply (a `modalities=VIDEO` session), in order. */
  video: string[];
  /** The person spoke over the agent: drop the speech still queued. */
  interrupted: boolean;
}

interface Transcription {
  text?: string;
  finished?: boolean;
}

/** An event as `/run_live` sends it: transcripts and interruptions sit beside the usual fields. */
type LiveEvent = AdkEvent & { inputTranscription?: Transcription; outputTranscription?: Transcription; interrupted?: boolean };

type Phase = 'idle' | 'typed' | 'spoken' | 'agent';

const DEFAULT_OUTPUT_RATE = 24000;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isAudio = (part: AdkPart) => !!part.inlineData?.mimeType?.startsWith('audio/');
const isVideo = (part: AdkPart) => !!part.inlineData?.mimeType?.startsWith('video/');
/** Sound and avatar video are played, never drawn in the thread. */
const isMedia = (part: AdkPart) => isAudio(part) || isVideo(part);

/** The sample rate an `audio/pcm;rate=24000` mime type names. */
function pcmRate(mimeType: string | undefined, fallback = DEFAULT_OUTPUT_RATE): number {
  const rate = Number(/rate=(\d+)/.exec(mimeType ?? '')?.[1]);
  return Number.isFinite(rate) && rate > 0 ? rate : fallback;
}

export class LiveThread {
  private turn = 0;
  private phase: Phase = 'idle';
  private userText = '';
  /** The id of the event that opened the spoken turn: its user message grows under it. */
  private userId = '';
  /** The session's ADK invocation, once a frame has named it. */
  private invocationId: string | undefined;
  private typedSeq = 0;

  /** `prefix` keeps the turn keys of two sessions apart. */
  constructor(private readonly prefix: string) {}

  /**
   * The person typed `text`: it opens a turn, and this is its user event. It has no server id yet; the stored session
   * gives it one when the conversation settles.
   */
  typed(text: string, stored?: AdkEvent): AdkEvent {
    this.open('typed');
    return {
      ...stored,
      id: stored?.id ?? `${this.prefix}-typed-${++this.typedSeq}`,
      invocationId: stored?.invocationId ?? this.invocationId,
      turnKey: this.turnKey(),
      author: 'user',
      timestamp: stored?.timestamp ?? Date.now() / 1000,
      content: { role: 'user', parts: [{ text }] },
    };
  }

  frame(raw: unknown): LiveFrame {
    const result: LiveFrame = { events: [], audio: [], video: [], interrupted: false };
    if (!isRecord(raw)) return result;
    const event = raw as unknown as LiveEvent;
    result.interrupted = event.interrupted === true;
    if (event.invocationId) this.invocationId = event.invocationId;

    const parts = event.content?.parts ?? [];
    for (const part of parts.filter(isAudio)) {
      if (part.inlineData?.data) result.audio.push({ data: part.inlineData.data, rate: pcmRate(part.inlineData.mimeType) });
    }
    for (const part of parts.filter(isVideo)) {
      if (part.inlineData?.data) result.video.push(part.inlineData.data);
    }

    const heard = event.inputTranscription;
    if (heard?.text) {
      if (this.phase !== 'spoken') {
        this.open('spoken');
        this.userText = '';
        this.userId = event.id;
      }
      this.userText = heard.finished ? heard.text : this.userText + heard.text;
      result.events.push({
        id: this.userId,
        invocationId: event.invocationId,
        turnKey: this.turnKey(),
        author: 'user',
        timestamp: event.timestamp,
        content: { role: 'user', parts: [{ text: this.userText }] },
      });
    }

    const spoken = event.outputTranscription;
    if (spoken?.text) {
      this.agentSpeaks();
      result.events.push({
        id: event.id,
        invocationId: event.invocationId,
        turnKey: this.turnKey(),
        author: event.author || 'model',
        timestamp: event.timestamp,
        // A finished transcript replaces the streamed chunks before it.
        partial: !spoken.finished,
        content: { role: 'model', parts: [{ text: spoken.text }] },
      });
    }

    const kept = parts.filter((part) => !isMedia(part));
    if (kept.length > 0 && event.author !== 'user') {
      this.agentSpeaks();
      result.events.push({ ...event, turnKey: this.turnKey(), content: { ...event.content, parts: kept } });
    }

    if (event.turnComplete) this.phase = 'idle';
    return result;
  }

  private open(phase: Phase) {
    this.turn += 1;
    this.phase = phase;
  }

  // The agent's answer stays in the person's turn, even past a `turnComplete` (a tool's answer comes in a turn of its own).
  private agentSpeaks() {
    if (this.turn === 0) this.turn = 1;
    this.phase = 'agent';
  }

  private turnKey() {
    return `${this.prefix}-turn-${this.turn}`;
  }
}

/**
 * A stored session's events as the thread shows them. A session a live socket wrote keeps its transcripts outside
 * `content`, all under one invocation; this cuts them into turns the way `LiveThread` does while it streams, keeping
 * every event's own id and invocation. Any other session comes back unchanged.
 */
export function threadEvents(events: AdkEvent[]): AdkEvent[] {
  const live = events.some((e) => 'inputTranscription' in e || 'outputTranscription' in e);
  if (!live) return events;
  const thread = new LiveThread('stored');
  const out: AdkEvent[] = [];
  for (const event of events) {
    const text = event.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (event.author === 'user' && text) out.push(thread.typed(text, event));
    else out.push(...thread.frame(event).events);
  }
  return out;
}
