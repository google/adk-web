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

// The YAML subset reader and writer (yaml.ts): what the extension files use reads as YAML does, anything that
// PyYAML (agents-cli's reader) would read differently is refused, and what the writer emits reads back unchanged.
import { describe, expect, it } from 'vitest';
import { parseYaml, YamlError } from '../../../platform/extensions/yaml.ts';

describe('parseYaml', () => {
  it('reads block mappings and sequences, flow collections, quoting and comments', () => {
    const doc = parseYaml(
      [
        '# a comment',
        'schema: agents-cli-extension/v1alpha1',
        'name: example-ext   # trailing comment',
        'requires:',
        '  agents_cli: ">=1.12"',
        '  version: 1.10',
        'commands:',
        '  add:',
        '    example-insights:',
        '      run: [uv, run, --project, ./, "a b", \'it\'\'s\']',
        '      inputs:',
        '        agent: { type: agent, required: true }',
        '        empty: {}',
        'list:',
        '  - name: one',
        '    ref: v0.4.2',
        '  - name: two',
      ].join('\n'),
    );
    expect(doc).toEqual({
      schema: 'agents-cli-extension/v1alpha1',
      name: 'example-ext',
      requires: { agents_cli: '>=1.12', version: 1.1 },
      commands: {
        add: {
          'example-insights': {
            run: ['uv', 'run', '--project', './', 'a b', "it's"],
            inputs: { agent: { type: 'agent', required: true }, empty: {} },
          },
        },
      },
      list: [
        { name: 'one', ref: 'v0.4.2' },
        { name: 'two' },
      ],
    });
  });

  it('allows a sequence at its key’s indent, as PyYAML does', () => {
    expect(parseYaml('extensions:\n- name: a\n- name: b\n')).toEqual({ extensions: [{ name: 'a' }, { name: 'b' }] });
  });

  it.each([
    ['name: @example/gate', 'starts with a YAML indicator'],
    ['agents_cli: >=1.10', 'starts with a YAML indicator'],
    ['enabled: yes', 'YAML 1.1 reads it as a boolean'],
    ['mode: off', 'YAML 1.1 reads it as a boolean'],
    ['ref: 0777', 'YAML 1.1 reads it as a number'],
    ['when: 2026-11-01', 'a date'],
    ['description: Per-agent facts: quality_score', '": " and " #" end a plain scalar'],
    ['a: &anchor x', 'starts with a YAML indicator'],
    ['a: |\n  block', 'starts with a YAML indicator'],
    ['a: 1\na: 2', 'duplicate key'],
    ['---\na: 1', 'one document per file'],
    ['a:\n\tb: 1', 'tabs'],
  ])('refuses %j (%s)', (src, why) => {
    expect(() => parseYaml(src)).toThrow(YamlError);
    expect(() => parseYaml(src)).toThrow(why);
  });
});
