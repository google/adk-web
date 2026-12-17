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

import { describe, expect, it } from 'vitest';
import { projectLabel } from '../format.ts';

describe('projectLabel', () => {
  it.each([
    [{ projectId: 'my-proj', name: 'My Project' }, 'My Project (my-proj)'],
    [{ projectId: 'my-gcp-project-dev', name: 'my-gcp-project-dev' }, 'my-gcp-project-dev'],
    [{ projectId: 'my-proj', name: ' MY-PROJ ' }, 'my-proj'],
    [{ projectId: 'my-proj', name: '' }, 'my-proj'],
    [{ projectId: 'my-proj', name: null }, 'my-proj'],
    [{ projectId: 'my-proj' }, 'my-proj'],
  ])('labels %o as %s', (project, label) => {
    expect(projectLabel(project)).toBe(label);
  });
});
