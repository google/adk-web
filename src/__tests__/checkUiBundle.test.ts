// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkTarget } from '../../scripts/check-ui-bundle.mjs';

const temps: string[] = [];
afterEach(() => temps.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function makeTempBundle(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-check-bundle-'));
  temps.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }
  return dir;
}

const VALID_MANIFEST = JSON.stringify({
  ui_contract_version: '1.0',
  requires_hub_contract: '>=1.0,<2.0',
});

describe('check-ui-bundle', () => {
  it('accepts a valid index.html and bundle-manifest.json under --require', () => {
    const dir = makeTempBundle({
      'index.html': '<!doctype html><html></html>',
      'bundle-manifest.json': `${VALID_MANIFEST}\n`,
    });

    expect(checkTarget(dir, { requireIndex: true })).toEqual([]);
  });

  it('continues scanning bundle files after a valid manifest passes --require', () => {
    const dir = makeTempBundle({
      'index.html': '<!doctype html><html></html>',
      'bundle-manifest.json': `${VALID_MANIFEST}\n`,
      'assets/bad,name.js': 'console.log("ok");',
    });

    expect(checkTarget(dir, { requireIndex: true })).toEqual([
      expect.stringMatching(/filename contains ','/),
    ]);
  });

  it('fails under --require when index.html is missing even if bundle-manifest.json is valid', () => {
    const dir = makeTempBundle({
      'bundle-manifest.json': `${VALID_MANIFEST}\n`,
    });

    expect(checkTarget(dir, { requireIndex: true })).toEqual([
      expect.stringMatching(/missing index\.html/),
    ]);
  });

  it('fails under --require when bundle-manifest.json is missing, but skips it without --require', () => {
    const dir = makeTempBundle({
      'index.html': '<!doctype html><html></html>',
    });

    expect(checkTarget(dir, { requireIndex: true })).toEqual([
      expect.stringMatching(/missing bundle-manifest\.json/),
    ]);
    expect(checkTarget(dir, { requireIndex: false })).toEqual([]);
  });

  it.each([
    ['malformed JSON', '{not json', /invalid bundle-manifest\.json/],
    ['non-object JSON (array)', '[]', /must be a JSON object/],
    ['non-object JSON (null)', 'null', /must be a JSON object/],
    [
      'missing ui_contract_version',
      JSON.stringify({ requires_hub_contract: '>=1.0,<2.0' }),
      /invalid ui_contract_version/,
    ],
    [
      '3-part semver ui_contract_version',
      JSON.stringify({ ui_contract_version: '1.0.0', requires_hub_contract: '>=1.0,<2.0' }),
      /invalid ui_contract_version/,
    ],
    [
      'prefixed ui_contract_version',
      JSON.stringify({ ui_contract_version: 'v1.0', requires_hub_contract: '>=1.0,<2.0' }),
      /invalid ui_contract_version/,
    ],
    [
      'missing requires_hub_contract',
      JSON.stringify({ ui_contract_version: '1.0' }),
      /invalid requires_hub_contract/,
    ],
    [
      'malformed requires_hub_contract',
      JSON.stringify({ ui_contract_version: '1.0', requires_hub_contract: '>=1.0' }),
      /invalid requires_hub_contract/,
    ],
  ])('rejects %s', (_label, content, expectedError) => {
    const dir = makeTempBundle({
      'index.html': '<!doctype html><html></html>',
      'bundle-manifest.json': content,
    });

    expect(checkTarget(dir, { requireIndex: true })).toEqual([
      expect.stringMatching(expectedError),
    ]);
  });

  it('rejects unknown flags when no optional checker is provided', () => {
    const dir = makeTempBundle({
      'index.html': '<!doctype html><html></html>',
      'bundle-manifest.json': `${VALID_MANIFEST}\n`,
    });

    expect(checkTarget(dir, { requireIndex: true, extraArgs: ['--custom-flag'] })).toEqual([
      'Unknown option: --custom-flag',
    ]);
  });

  it('delegates extra flags and merges optional checker patterns and file checks with public checks', () => {
    const dir = makeTempBundle({
      'index.html': '<!doctype html><html></html>',
      'bundle-manifest.json': `${VALID_MANIFEST}\n`,
      'assets/app.js': 'const cdn = "https://fonts.googleapis.com"; const marker = "forbidden";',
    });

    const optionalChecker = {
      resolveBundleChecks: (args: string[]) => {
        const unknown = args.filter((a) => a !== '--strict').map((a) => `Unknown option: ${a}`);
        if (unknown.length > 0) return { errors: unknown };
        return {
          errors: [],
          denyPatterns: args.includes('--strict') ? ([['forbidden', /forbidden/]] as Array<[string, RegExp]>) : [],
          checkFiles: args.includes('--strict')
            ? (files: Array<{ rel: string; text: string }>) =>
                files.filter((f) => f.text.includes('forbidden')).map((f) => `${f.rel}: extra file check`)
            : undefined,
        };
      },
    };

    expect(checkTarget(dir, { requireIndex: true, extraArgs: ['--strict'] }, optionalChecker)).toEqual([
      'assets/app.js: 1 line(s) match "fonts.googleapis.com"',
      'assets/app.js: 1 line(s) match "forbidden"',
      'assets/app.js: extra file check',
    ]);
    expect(checkTarget(dir, { requireIndex: true, extraArgs: ['--bogus'] }, optionalChecker)).toEqual([
      'Unknown option: --bogus',
    ]);
  });
});
