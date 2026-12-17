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

export {
  GESTURE_NUDGE_GAP_S,
  GESTURE_SOUND_CHOICES,
  GESTURE_SOUND_DEFAULT,
  GESTURE_SOUND_PRESETS,
  GESTURE_SOUND_RECIPES,
  gestureSoundLabel,
  isGestureSoundChoice,
  playGestureSound,
  previewGestureSound,
  primeGestureSound,
  releaseGestureSound,
  setGestureAudioContextFactory,
  subscribeGestureSoundEvents,
  type GestureAudioContext,
  type GestureAudioContextFactory,
  type GestureSoundChoice,
  type GestureSoundEvent,
  type GestureSoundPhase,
  type GestureSoundPlayOptions,
  type GestureSoundPreset,
  type GestureSoundTarget,
} from './gestureSound.ts';
export {
  GESTURE_SILENT_SOURCES,
  GESTURE_SOUND_PHASES,
  bindGestureSoundPrime,
  createGestureFeedback,
  gestureSoundTargetOf,
  type GestureFeedback,
  type GestureFeedbackOptions,
} from './gestureFeedback.ts';
