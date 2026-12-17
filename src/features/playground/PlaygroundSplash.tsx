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

import React from 'react';
import { Scene } from '../../ui/shared/illustration/Scene.tsx';
import { ADK_PLAYGROUND_SPLASH_TITLE } from '../../copy.ts';

/**
 * Bare empty-session splash for the Playground: centered page-scope `events`
 * illustration and concise, actionable heading alone. No subtext, no card wrapper, and no CTA button (the composer
 * below is the primary action).
 */
export const PlaygroundSplash: React.FC = () => (
  <div id="adk-playground-splash" className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
    <Scene name="events" size="page" />
    <h2 className="mt-6 max-w-[640px] headline-small text-ui-on-surface [text-wrap:balance]">
      {ADK_PLAYGROUND_SPLASH_TITLE}
    </h2>
  </div>
);
