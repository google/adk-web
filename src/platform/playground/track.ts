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

export type PlaygroundOpenSource = 'nav' | 'link' | 'handoff';

/** `follow_undo`: "Back to X" after an auto-switch. `follow_implicit_pin`: a hand pick or a `ui` deep link pinned the tab (#897). */
export type PlaygroundTrackEvent =
  | { type: 'playground_open'; source: PlaygroundOpenSource }
  | { type: 'follow_undo' }
  | { type: 'follow_implicit_pin'; source: 'pick' | 'deep_link' };

export type PlaygroundTrackListener = (event: PlaygroundTrackEvent) => void;

let listener: PlaygroundTrackListener | null = null;

/** Installs or clears a telemetry listener (used by tests). */
export function setPlaygroundTrackListener(next: PlaygroundTrackListener | null): () => void {
  const prev = listener;
  listener = next;
  return () => {
    listener = prev;
  };
}

/** No-op telemetry hook (`playground_open`). */
export function track(event: PlaygroundTrackEvent): void {
  listener?.(event);
}

/** Resolves how the Playground was entered from the initial URL parameters. */
export function playgroundOpenSource(params: URLSearchParams): PlaygroundOpenSource {
  const explicit = params.get('source') ?? params.get('from');
  if (explicit === 'handoff' || params.has('handoff') || params.get('entry') === 'adk-web') {
    return 'handoff';
  }
  if (
    explicit === 'link' ||
    params.has('session') ||
    params.has('try') ||
    params.has('tab') ||
    params.has('prompt')
  ) {
    return 'link';
  }
  return 'nav';
}
