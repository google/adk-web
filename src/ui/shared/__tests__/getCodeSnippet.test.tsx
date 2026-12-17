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
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { GetCodeSnippet } from '../GetCodeSnippet.tsx';
import { ADK_DEPLOY_DIALOG_CLI_LABEL } from '../../../copy.ts';

afterEach(cleanup);

const CMD = 'agents-cli deploy --yes --deployment-target agent_runtime --project p --region us-central1';

describe('GetCodeSnippet wrap prop', () => {
  it('defaults to horizontal scroll and wraps when wrap is true', () => {
    const { container, rerender } = render(<GetCodeSnippet language="shell" label={ADK_DEPLOY_DIALOG_CLI_LABEL} code={CMD} />);
    const pre = () => container.querySelector('pre')!;
    expect(pre().className.split(/\s+/)).toContain('overflow-x-auto');
    expect(pre().className.split(/\s+/)).not.toContain('whitespace-pre-wrap');

    rerender(<GetCodeSnippet language="shell" label={ADK_DEPLOY_DIALOG_CLI_LABEL} code={CMD} wrap />);
    expect(pre().className.split(/\s+/)).toContain('overflow-x-hidden');
    expect(pre().className.split(/\s+/)).toContain('whitespace-pre-wrap');
    expect(pre().className.split(/\s+/)).toContain('break-words');
    expect(pre().className.split(/\s+/)).not.toContain('[overflow-wrap:anywhere]');
    expect(pre().textContent).toBe(CMD);
  });
});
