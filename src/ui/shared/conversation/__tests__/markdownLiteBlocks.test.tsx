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

// MarkdownLite draws fenced code blocks as the product's code snippet and GFM tables as a table, and the Playground's
// heading pass leaves a code block's "# comment" lines alone (agents' replies rendered code as bold paragraphs).
import { cleanup, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { MARKDOWN_CODE_LABEL } from '../../../../copy.ts';
import { readableMarkdown } from '../../../../features/playground/Thread.tsx';
import { MarkdownLite } from '../MarkdownLite.tsx';

const REPLY = [
  'Here is the runner:',
  '',
  '```python',
  'async def main():',
  '    # Prompt user',
  '    print("hi")',
  '```',
  '',
  'Then run it:',
  '',
  '```',
  'python main.py',
  '```',
].join('\n');

afterEach(cleanup);

describe('MarkdownLite code blocks', () => {
  it('draws a fenced block as a code snippet, labeled by its language, the code as written', () => {
    const { container } = render(<MarkdownLite text={REPLY} />);
    const blocks = container.querySelectorAll('[data-markdown-code]');
    expect(blocks).toHaveLength(2);
    const python = within(blocks[0] as HTMLElement).getByRole('group', { name: 'python' });
    expect(python.textContent).toContain('async def main():');
    expect(python.textContent).toContain('# Prompt user');
    expect(python.querySelector('strong')).toBeNull();
    // A fence with no language gets the generic label.
    expect(within(blocks[1] as HTMLElement).getByRole('group', { name: MARKDOWN_CODE_LABEL }).textContent).toContain(
      'python main.py',
    );
    // The prose around the blocks stays paragraphs.
    expect(screen.getByText('Here is the runner:').tagName).toBe('P');
    expect(screen.getByText('Then run it:').tagName).toBe('P');
  });

  it('holds back code lines that have not streamed in yet, and keeps an unclosed fence as code', () => {
    const cut = REPLY.indexOf('    print("hi")');
    const { container } = render(<MarkdownLite text={REPLY.slice(0, cut + 4)} cursor={cut} />);
    const block = container.querySelector('[data-markdown-code="python"]')!;
    expect(block.textContent).toContain('# Prompt user');
    expect(block.textContent).not.toContain('print');
  });

  it('keeps a fenced block inside a list item as code', () => {
    const { container } = render(<MarkdownLite text={'1. Install it:\n   ```bash\n   pip install google-adk\n   ```\n2. Run it.'} />);
    expect(container.querySelector('[data-markdown-code="bash"]')?.textContent).toContain('pip install google-adk');
  });
});

describe('MarkdownLite tables', () => {
  it('draws a GFM table with its header and rows, inline markdown in cells', () => {
    const text = ['| Tool | Effect |', '| --- | :---: |', '| `read` | Reads |', '| **bash** | Runs commands |'].join('\n');
    const { container } = render(<MarkdownLite text={text} />);
    const table = container.querySelector('[data-markdown-table] table')!;
    expect([...table.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['Tool', 'Effect']);
    const rows = [...table.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
    expect(rows).toEqual([
      ['read', 'Reads'],
      ['bash', 'Runs commands'],
    ]);
    expect(table.querySelector('td code')?.textContent).toBe('read');
    expect(table.querySelector('td strong')?.textContent).toBe('bash');
  });

  it('leaves a line with a pipe but no divider row as a paragraph', () => {
    const { container } = render(<MarkdownLite text={'Use a | b to pipe.'} />);
    expect(container.querySelector('[data-markdown-table]')).toBeNull();
    expect(screen.getByText('Use a | b to pipe.').tagName).toBe('P');
  });
});

describe('readableMarkdown', () => {
  it('turns headings bold and drops rules outside code, and leaves code lines as written', () => {
    expect(readableMarkdown('### Packing list\n---\n```python\n# Prompt user\n---\n```\n## Done')).toBe(
      '**Packing list**\n\n```python\n# Prompt user\n---\n```\n**Done**',
    );
  });
});
