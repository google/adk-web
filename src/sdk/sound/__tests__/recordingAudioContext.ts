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

// A fake AudioContext that writes every Web Audio call, in order, as one line of text. Two engines that write the
// same lines for the same plays schedule the same sound, sample for sample. The buffer lines carry an FNV-1a hash of
// each buffer's 32-bit samples, so a changed grain shape shows too.

export interface RecordingAudioContext {
  ctx: {
    readonly state: AudioContextState;
    sampleRate: number;
    currentTime: number;
    destination: AudioDestinationNode;
    resume(): Promise<void>;
    close(): Promise<void>;
    createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
    createBufferSource(): AudioBufferSourceNode;
    createOscillator(): OscillatorNode;
    createBiquadFilter(): BiquadFilterNode;
    createGain(): GainNode;
  };
  /** Every call so far, one line each. */
  log: string[];
  /** Nodes not yet disconnected. */
  live(): number;
  /** Fires every source's `onended`, as the audio clock would after the grains finish. */
  endAll(): void;
  resumes(): number;
  closes(): number;
  oscillators(): number;
}

/** FNV-1a over the bytes of a Float32Array: equal hashes mean equal samples. */
export function hashSamples(data: Float32Array): string {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * `resumeSync`: `resume()` flips the state before it returns, as the old fake did. Otherwise the state changes on a
 * microtask, so a play right after a resume still sees `suspended`.
 */
export function createRecordingAudioContext(
  options: { state?: AudioContextState; sampleRate?: number; currentTime?: number; resumeSync?: boolean } = {},
): RecordingAudioContext {
  let state: AudioContextState = options.state ?? 'running';
  const log: string[] = [];
  const nodes = new Set<string>();
  const sources: { onended: (() => void) | null }[] = [];
  let ids = 0;
  let resumes = 0;
  let closes = 0;
  let oscillators = 0;
  const add = (kind: string) => {
    const id = `${kind}${++ids}`;
    nodes.add(id);
    return id;
  };
  const param = (id: string, name: string) => ({
    setValueAtTime: (value: number, time: number) => void log.push(`${id}.${name} set ${value} @${time}`),
    linearRampToValueAtTime: (value: number, time: number) => void log.push(`${id}.${name} lin ${value} @${time}`),
    exponentialRampToValueAtTime: (value: number, time: number) => void log.push(`${id}.${name} exp ${value} @${time}`),
  });
  const wiring = (id: string) => ({
    connect: (target: { id?: string }) => {
      log.push(`${id} -> ${target?.id ?? 'out'}`);
      return target;
    },
    disconnect: () => {
      nodes.delete(id);
    },
  });

  const ctx: RecordingAudioContext['ctx'] = {
    get state() {
      return state;
    },
    sampleRate: options.sampleRate ?? 48000,
    currentTime: options.currentTime ?? 1,
    destination: { id: 'out' } as unknown as AudioDestinationNode,
    resume: () => {
      resumes += 1;
      log.push('resume');
      if (options.resumeSync) {
        state = 'running';
        return Promise.resolve();
      }
      return Promise.resolve().then(() => {
        state = 'running';
      });
    },
    close: () => {
      closes += 1;
      state = 'closed';
      return Promise.resolve();
    },
    createBuffer: (_channels, length, sampleRate) => {
      const data = new Float32Array(length);
      const id = `buf${++ids}`;
      const record = () => log.push(`${id} ${length}@${sampleRate} #${hashSamples(data)}`);
      return {
        id,
        length,
        sampleRate,
        duration: length / sampleRate,
        numberOfChannels: 1,
        getChannelData: () => data,
        copyToChannel: (src: Float32Array) => {
          data.set(src);
          record();
        },
        copyFromChannel: () => {},
      } as unknown as AudioBuffer;
    },
    createBufferSource: () => {
      const id = add('src');
      log.push(`new ${id}`);
      const source = {
        id,
        set buffer(buffer: AudioBuffer | null) {
          log.push(`${id}.buffer ${(buffer as unknown as { id: string } | null)?.id ?? 'none'}`);
        },
        playbackRate: param(id, 'rate'),
        ...wiring(id),
        start: (when = 0, offset?: number, duration?: number) => void log.push(`${id} start @${when} +${offset} for ${duration}`),
        stop: (when = 0) => void log.push(`${id} stop @${when}`),
        onended: null as (() => void) | null,
      };
      sources.push(source);
      return source as unknown as AudioBufferSourceNode;
    },
    createOscillator: () => {
      oscillators += 1;
      throw new Error('paper foley never uses an oscillator');
    },
    createBiquadFilter: () => {
      const id = add('f');
      log.push(`new ${id}`);
      return {
        id,
        set type(type: BiquadFilterType) {
          log.push(`${id}.type ${type}`);
        },
        frequency: param(id, 'freq'),
        Q: param(id, 'q'),
        gain: param(id, 'gain'),
        ...wiring(id),
      } as unknown as BiquadFilterNode;
    },
    createGain: () => {
      const id = add('g');
      log.push(`new ${id}`);
      return { id, gain: param(id, 'gain'), ...wiring(id) } as unknown as GainNode;
    },
  };

  return {
    ctx,
    log,
    live: () => nodes.size,
    endAll: () => sources.forEach((source) => source.onended?.()),
    resumes: () => resumes,
    closes: () => closes,
    oscillators: () => oscillators,
  };
}
