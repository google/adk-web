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

// The browser's side of a live session's sound: the microphone as 16 kHz PCM chunks (an AudioWorklet resamples
// whatever rate the device runs at) and the agent's PCM played back in order. Tests hand `useAdkLiveSession` a fake.

/** What ADK's Live models take: 16-bit mono PCM at 16 kHz. */
const CAPTURE_RATE = 16000;
export const CAPTURE_MIME = `audio/pcm;rate=${CAPTURE_RATE}`;

export interface LiveAudio {
  /** Starts the microphone; `onChunk` gets base64 PCM about every 100 ms. Resolves to the function that stops it. */
  startCapture(onChunk: (base64: string) => void): Promise<() => void>;
  /** Queues base64 16-bit mono PCM at `rate` Hz after what is already playing. */
  play(base64: string, rate: number): void;
  /** Drops what is queued: the person spoke over the agent. */
  interrupt(): void;
  /** Stops everything and frees the audio device. */
  close(): void;
}

// Averages the device's samples down to 16 kHz and posts 100 ms of 16-bit PCM at a time.
const CAPTURE_WORKLET = `
class AccPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / ${CAPTURE_RATE};
    this.sum = 0;
    this.count = 0;
    this.pos = 0;
    this.out = new Int16Array(${CAPTURE_RATE / 10});
    this.n = 0;
  }
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input) return true;
    for (let i = 0; i < input.length; i++) {
      this.sum += input[i];
      this.count += 1;
      this.pos += 1;
      if (this.pos >= this.step) {
        this.pos -= this.step;
        const v = Math.max(-1, Math.min(1, this.sum / this.count));
        this.out[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
        this.sum = 0;
        this.count = 0;
        if (this.n === this.out.length) {
          this.port.postMessage(this.out.buffer, [this.out.buffer]);
          this.out = new Int16Array(${CAPTURE_RATE / 10});
          this.n = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('acc-pcm-capture', AccPcmCapture);
`;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Decodes 16-bit little-endian PCM. ADK encodes bytes as URL-safe base64 (pydantic), so both alphabets are read. */
export function pcmToFloat(base64: string): Float32Array<ArrayBuffer> {
  const standard = base64.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(standard.padEnd(Math.ceil(standard.length / 4) * 4, '='));
  const samples = new Float32Array(Math.floor(binary.length / 2));
  for (let i = 0; i < samples.length; i++) {
    const v = binary.charCodeAt(2 * i) | (binary.charCodeAt(2 * i + 1) << 8);
    samples[i] = (v >= 0x8000 ? v - 0x10000 : v) / 0x8000;
  }
  return samples;
}

/** The real thing: one AudioContext, made at once so it starts inside the click that opened the session (autoplay rules). */
export function browserLiveAudio(): LiveAudio {
  let context: AudioContext | null = new AudioContext();
  let workletUrl: string | null = null;
  let playAt = 0;
  const playing = new Set<AudioBufferSourceNode>();
  const ctx = () => {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    return context;
  };
  const interrupt = () => {
    playing.forEach((node) => node.stop());
    playing.clear();
    playAt = 0;
  };

  return {
    async startCapture(onChunk) {
      const audio = ctx();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const stopTracks = () => stream.getTracks().forEach((track) => track.stop());
      try {
        if (!workletUrl) {
          const url = URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: 'text/javascript' }));
          try {
            await audio.audioWorklet.addModule(url);
          } catch (error) {
            URL.revokeObjectURL(url);
            throw error;
          }
          // Only a loaded module counts: a failed load is tried again next time.
          workletUrl = url;
        }
        const source = audio.createMediaStreamSource(stream);
        // No outputs: the node is still rendered, and nothing of the microphone reaches the speakers.
        const node = new AudioWorkletNode(audio, 'acc-pcm-capture', { numberOfOutputs: 0 });
        node.port.onmessage = (event: MessageEvent<ArrayBuffer>) => onChunk(toBase64(new Uint8Array(event.data)));
        source.connect(node);
        return () => {
          node.port.onmessage = null;
          source.disconnect();
          node.disconnect();
          stopTracks();
        };
      } catch (error) {
        // The browser keeps showing the microphone as in use until its tracks stop.
        stopTracks();
        throw error;
      }
    },
    play(base64, rate) {
      const samples = pcmToFloat(base64);
      if (samples.length === 0) return;
      const audio = ctx();
      const buffer = audio.createBuffer(1, samples.length, rate);
      buffer.copyToChannel(samples, 0);
      const node = audio.createBufferSource();
      node.buffer = buffer;
      node.connect(audio.destination);
      playAt = Math.max(playAt, audio.currentTime);
      node.start(playAt);
      playAt += buffer.duration;
      playing.add(node);
      node.onended = () => playing.delete(node);
    },
    interrupt,
    close() {
      interrupt();
      void context?.close();
      context = null;
      if (workletUrl) URL.revokeObjectURL(workletUrl);
      workletUrl = null;
    },
  };
}
