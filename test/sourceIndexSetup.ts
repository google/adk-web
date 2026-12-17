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

// Global setup: builds the run's source index once and hands its file to every test worker (`test/sourceIndex.ts`).
// Each run writes its own temp file, so two vitest runs at once never share one; watch mode
// rebuilds it before every rerun, so a guard never reads an edit-stale tree.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestProject } from 'vitest/node';
import { writeSourceIndex } from './sourceIndex.ts';

export default function setup(project: TestProject) {
  const file = path.join(os.tmpdir(), `acc-source-index-${process.pid}-${Date.now()}.txt`);
  const build = () => {
    writeSourceIndex(file);
    project.provide('accSourceIndex', file);
  };
  build();
  project.onTestsRerun(build);
  return () => fs.rmSync(file, { force: true });
}
