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

// "Replay from here" in the Playground: offered on a user message, and what it re-sends. A model call replays the
// same turn as the message that began it, so only the message offers it.
import type { Row } from './model.ts';

/** A user message with text: the step a conversation can be replayed from. */
export const canReplayRow = (row: Row): boolean => row.kind === 'user' && !!row.step?.message.trim();

export const replayPromptOf = (row: Row): string => row.step?.message.trim() ?? '';
