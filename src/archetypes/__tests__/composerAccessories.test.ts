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

// The chat box's accessories come from every registered module, not from the agent's resolved modules: a live hub
// agent has no agents-cli facts, so a runtime-detected module still surfaces its composer accessory.
import type React from 'react';
import { describe, expect, it } from 'vitest';
import { archetypesFor, composerAccessories, registerArchetype } from '../registry.ts';

describe('composer accessories', () => {
  it('lists every registered module’s composer accessory whatever the agent resolves to', () => {
    const FakeAccessory: React.FC<{ app: string; envId?: string; probeEnabled?: boolean }> = () => null;
    const unregister = registerArchetype({
      id: 'fake-accessory-module',
      label: 'Fake Accessory Module',
      claims: (n) => n.kind === 'fake-accessory-module',
      playground: {
        composerAccessory: FakeAccessory,
      },
    });
    try {
      const live = 'some_live_agent_with_no_facts';
      expect(archetypesFor(live).modules.map((m) => m.id)).not.toContain('fake-accessory-module');
      expect(composerAccessories()).toContainEqual({
        id: 'fake-accessory-module',
        Component: FakeAccessory,
      });
    } finally {
      unregister();
    }
  });
});
