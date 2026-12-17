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

// The ATIF reader version rule: the analyzer reads ATIF-v1.0 to v1.8
// alike, reads a newer v1 minor and a versionless file with a note, rejects anything else, and
// reads content parts (v1.6 images, v1.8 audio, unknown types) as labelled placeholders, never JSON.
// One fixture per shape: v1.6 (session-id-only subagent ref), v1.7 (a Harbor trial with
// llm_call_count, copied from cli/extensions/substrate/tests/fixtures/harbor/pack7-2), v1.8 (audio).
import { describe, expect, it } from 'vitest';
import { analyze, atifVersionStatus, parseAtif } from '../analyze.ts';
import harborV17 from './versions/harbor_trial_v1_7.atif.json?raw';
import subagentV16 from './versions/subagent_ref_v1_6.atif.json?raw';
import voiceV18 from './versions/voice_audio_v1_8.atif.json?raw';

const model = (text: string) => {
  const r = analyze(text);
  if (r.ok === false) throw new Error(r.error);
  return r.model;
};

describe('atifVersionStatus', () => {
  it.each([
    ['ATIF-v1.0', 'current'],
    ['ATIF-v1.6', 'current'],
    ['ATIF-v1.7', 'current'],
    ['ATIF-v1.8', 'current'],
    ['ATIF-v1.9', 'newer_minor'],
    ['ATIF-v1.12', 'newer_minor'],
    ['ATIF-v2.0', 'current'],
    ['ATIF-v2.1', 'newer_minor'],
    ['', 'legacy'],
    [undefined, 'legacy'],
  ])('%s reads as %s', (version, status) => {
    expect(atifVersionStatus(version)).toBe(status);
  });

  it.each(['ATIF-v3.0', 'ATIF-v9', 'atif-foo', 'ATIF-v1.8-rc1', 'ATIF-1.8'])('rejects %s', (version) => {
    expect(atifVersionStatus(version)).toBeNull();
  });
});

describe('parseAtif applies the reader rule', () => {
  const doc = (schema_version?: string) => ({ ...(schema_version ? { schema_version } : {}), steps: [{ source: 'user', message: 'hi' }] });

  it('rejects another major or a malformed ATIF version, naming it', () => {
    for (const v of ['ATIF-v3.0', 'atif-foo']) {
      const r = parseAtif(doc(v));
      expect(r.ok).toBe(false);
      if (r.ok === false) expect(r.error).toContain(v);
    }
  });

  it('reads a newer minor and a versionless file, with the status on the model', () => {
    const newer = analyze(doc('ATIF-v1.9'));
    const legacy = analyze(doc());
    expect(newer.ok && newer.model.version).toBe('newer_minor');
    expect(legacy.ok && legacy.model.version).toBe('legacy');
  });
});

describe('one fixture per accepted shape', () => {
  it('v1.6: a session-id-only subagent ref reads, the ref ignored', () => {
    const m = model(subagentV16);
    expect(m.version).toBe('current');
    expect(m.summary.schema).toBe('ATIF-v1.6');
    expect(m.steps[1].calls[0].result).toContain('declined twice');
    expect(m.turns[0].ask).toBe('Why did checkout fail for order A1007?');
  });

  it('v1.7: a Harbor trial with llm_call_count reads like v1.8', () => {
    const m = model(harborV17);
    expect(m.version).toBe('current');
    expect(m.summary.schema).toBe('ATIF-v1.7');
    expect(m.steps).toHaveLength(6);
    expect(m.summary.tokens).toBeGreaterThan(0);
  });

  it('v1.8: audio, image and unknown parts read as placeholders, never JSON', () => {
    const m = model(voiceV18);
    expect(m.version).toBe('current');
    const [user, tool, reply] = m.steps;
    expect(user.message).toContain('Book a table for two at 7 tonight.');
    expect(user.message).toContain('[Audio clip: audio/turn-1-user.wav (audio/wav, 3.2 s). Not played in this viewer.]');
    expect(m.turns[0].prompt).not.toContain('"type"');
    expect(tool.calls[0].result).toContain('"slot": "19:15"');
    expect(tool.calls[0].result).toContain('[Image: images/floorplan.png (image/png)');
    expect(reply.kind).toBe('agent');
    expect(reply.message).toContain('Unsupported "video" part: video/unsupported.mp4');
    expect(reply.message).not.toMatch(/"media_type"|"source"/);
    expect(user.media).toEqual([{ type: 'audio', mediaType: 'audio/wav', path: 'audio/turn-1-user.wav', durationSec: 3.24, in: 'message' }]);
    expect(tool.media?.map((p) => [p.type, p.in])).toEqual([['image', 'result']]);
    expect(reply.media?.map((p) => p.type)).toEqual(['audio', 'video']);
  });

  it('a plain JSON array is still JSON, not content parts', () => {
    const m = model(JSON.stringify({ schema_version: 'ATIF-v1.8', steps: [{ source: 'agent', message: [1, 2] }] }));
    expect(m.steps[0].message).toContain('1');
    expect(m.steps[0].media).toBeUndefined();
  });
});
