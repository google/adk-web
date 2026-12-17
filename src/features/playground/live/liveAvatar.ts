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

// Plays an agent's avatar reply: a live session opened with `modalities=VIDEO` gets fragmented MP4 (video and the
// voice muxed together) from Vertex AI's Live Avatar, a chunk at a time. A plain `src` can't take a stream, so the
// chunks go through MediaSource, as adk web's video-playing service does: one SourceBuffer, appends queued while it
// is busy, the played part evicted, and a jump to the live edge when playback falls behind (late lips read as a
// slow agent). Tests hand `useAdkLiveSession` a fake.

/** What Live Avatar sends first; the rest are fallbacks should the encoder profile change. */
const AVATAR_MIME_CANDIDATES = ['video/mp4; codecs="avc1.42c020, mp4a.40.2"', 'video/mp4; codecs="avc1.42E01F, mp4a.40.2"', 'video/mp4'];
/** Seconds of played video kept before eviction. */
const BUFFER_BEHIND_SECONDS = 10;
/** Seconds the playhead may trail the newest chunk before it skips ahead. */
const MAX_LAG_SECONDS = 2;

export interface LiveAvatar {
  /** Shows the avatar in `video`; null detaches it. */
  attach(video: HTMLVideoElement | null): void;
  /** Queues one base64 MP4 chunk. */
  append(base64: string): void;
  /** Stops playback and frees the stream. */
  close(): void;
}

/** The MediaSource mime type this browser plays, or null when it can't play the avatar at all. */
export function avatarMimeType(): string | null {
  if (typeof MediaSource === 'undefined') return null;
  return AVATAR_MIME_CANDIDATES.find((candidate) => MediaSource.isTypeSupported(candidate)) ?? null;
}

/** A chunk's bytes. ADK encodes bytes as URL-safe base64 (pydantic), so both alphabets are read, padding or not. */
export function avatarChunkBytes(base64: string): Uint8Array {
  const standard = base64.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(standard + '='.repeat((4 - (standard.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function browserLiveAvatar(): LiveAvatar {
  const mimeType = avatarMimeType();
  let video: HTMLVideoElement | null = null;
  let source: MediaSource | null = null;
  let buffer: SourceBuffer | null = null;
  let url: string | null = null;
  let pending: Uint8Array[] = [];

  const evict = (force: boolean) => {
    if (!buffer || !video || buffer.updating || !buffer.buffered.length) return;
    const start = buffer.buffered.start(0);
    const cutoff = video.currentTime - BUFFER_BEHIND_SECONDS;
    if (!force && start >= cutoff) return;
    const end = force ? Math.max(start, video.currentTime - 1) : cutoff;
    if (end > start) {
      try {
        buffer.remove(start, end);
      } catch {
        /* the buffer went away with the element */
      }
    }
  };

  const catchUp = () => {
    if (!buffer || !video || !buffer.buffered.length) return;
    const liveEdge = buffer.buffered.end(buffer.buffered.length - 1);
    if (liveEdge - video.currentTime > MAX_LAG_SECONDS) video.currentTime = liveEdge - 0.3;
    // The call started from a click, so it may play with sound; a refusal is still handled.
    if (video.paused) void video.play()?.catch(() => {});
  };

  const drain = () => {
    if (!buffer || buffer.updating || !pending.length || source?.readyState !== 'open') return;
    const chunk = pending.shift()!;
    try {
      buffer.appendBuffer(chunk as BufferSource);
    } catch (error) {
      if ((error as DOMException)?.name === 'QuotaExceededError') {
        // Full: drop what has played and try the chunk again.
        pending.unshift(chunk);
        evict(true);
      }
      return;
    }
    evict(false);
    catchUp();
  };

  const detach = () => {
    pending = [];
    buffer = null;
    if (source?.readyState === 'open') {
      try {
        source.endOfStream();
      } catch {
        /* already ended by the element */
      }
    }
    source = null;
    if (url) URL.revokeObjectURL(url);
    url = null;
    if (video) {
      video.removeAttribute('src');
      video.load();
    }
  };

  return {
    attach(el) {
      detach();
      video = el;
      if (!el || !mimeType) return;
      const media = (source = new MediaSource());
      url = URL.createObjectURL(media);
      el.src = url;
      media.addEventListener(
        'sourceopen',
        () => {
          if (source !== media || media.readyState !== 'open') return;
          try {
            buffer = media.addSourceBuffer(mimeType);
            buffer.addEventListener('updateend', drain);
            drain();
          } catch {
            buffer = null;
          }
        },
        { once: true },
      );
    },
    append(base64) {
      if (!mimeType || !base64) return;
      try {
        pending.push(avatarChunkBytes(base64));
      } catch {
        // A chunk that isn't base64 is dropped, never thrown into the socket's message handler.
        return;
      }
      drain();
    },
    close() {
      detach();
      video = null;
    },
  };
}
