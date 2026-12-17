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

// The fixed run behind `gestureSound.golden.json`: every preset, phase and target, the 35ms nudge throttle, a
// suspended context, priming and the three previews, all on a recording context. The golden file was written by the
// kit engine before the move (baseline 50eaf0a9, src/ui/shared/gestureSound.ts); the SDK engine must write the same
// lines, which is what "zero audible change" means here.
import { createRecordingAudioContext, type RecordingAudioContext } from './recordingAudioContext.ts';

type Preset = 'crisp-card' | 'paper-sheet' | 'paper-flick';
type Phase = 'trigger' | 'nudge' | 'rest';
type Target = 'card' | 'section';

export interface EngineUnderTest {
  setFactory(factory: (() => RecordingAudioContext['ctx']) | null): void;
  prime(preset: Preset): void;
  play(preset: Preset, phase: Phase, target: Target): boolean;
  preview(preset: Preset): boolean;
}

export const GOLDEN_PRESETS: readonly Preset[] = ['crisp-card', 'paper-sheet', 'paper-flick'];

/** Runs the fixed scenario and returns its log: the Web Audio calls plus each play's result. */
export function runGoldenScenario(engine: EngineUnderTest): string[] {
  const out: string[] = [];

  // 1. A suspended context: each play asks to resume and leads by 5ms.
  const asleep = createRecordingAudioContext({ state: 'suspended' });
  engine.setFactory(() => asleep.ctx);
  out.push(`play crisp-card trigger card ${engine.play('crisp-card', 'trigger', 'card')}`);
  asleep.ctx.currentTime += 0.2;
  out.push(`play crisp-card rest card ${engine.play('crisp-card', 'rest', 'card')}`);
  out.push(...asleep.log);

  // 2. A running context: prime, then every preset and target through a whole drag.
  const awake = createRecordingAudioContext({ state: 'running', currentTime: 2 });
  engine.setFactory(() => awake.ctx);
  engine.prime('crisp-card');
  const step = (preset: Preset, phase: Phase, target: Target, advance: number) => {
    awake.ctx.currentTime += advance;
    awake.log.push(`play ${preset} ${phase} ${target} ${engine.play(preset, phase, target)}`);
  };
  for (const target of ['card', 'section'] as const) {
    for (const preset of GOLDEN_PRESETS) {
      step(preset, 'trigger', target, 0.5);
      step(preset, 'nudge', target, 0.08);
      step(preset, 'nudge', target, 0.015); // under 35ms: dropped
      step(preset, 'nudge', target, 0.08);
      step(preset, 'rest', target, 0.08);
      step(preset, 'nudge', target, 0.01); // after rest the clock is clear: plays
    }
  }
  for (const preset of GOLDEN_PRESETS) {
    awake.ctx.currentTime += 0.5;
    awake.log.push(`preview ${preset} ${engine.preview(preset)}`);
  }
  out.push(...awake.log);
  engine.setFactory(null);
  return out;
}
