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

// Every `agents-cli ...` command in UI copy is validated against the CLI Click
// tree exported to `schemas/cli-commands.json` (synced via `npm run sync:schemas`),
// so `ui` tests run standalone with no Python.
import fs from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { saveExperimentCliCommand } from '../features/evals/experiments/savedExperiments.ts';
import { annotateLabelCliCommand } from '../features/evals/labels/evalLabels.ts';
import { buildDeployCommand } from '../platform/core/deployCommands.ts';

interface CliCommandEntry {
  deprecated: boolean;
  invocable: boolean;
  options: readonly string[];
}

interface CliCommandsContract {
  schema: string;
  generated_by: string;
  commands: Readonly<Record<string, CliCommandEntry>>;
}

interface ExtractedCommand {
  file: string;
  line: number;
  cmd: string;
}

const SRC = path.resolve(__dirname, '..');
const CONTRACT_PATH = path.resolve(__dirname, '../../schemas/cli-commands.json');
const CONTRACT = JSON.parse(fs.readFileSync(CONTRACT_PATH, 'utf8')) as CliCommandsContract;
const COMMANDS = CONTRACT.commands;

// Plain English words that follow the tool name "agents-cli" in prose ("read by agents-cli and ...",
// "Copy agents-cli command", "agents-cli runs one override", "check that agents-cli lists it").
const PROSE_FOLLOW_WORDS = new Set(['and', 'command', 'commands', 'lists', 'runs', 'to']);

// Explicit noun phrases where the word after "agents-cli" is a component or skill name rather than
// a CLI invocation. Each pattern is tightly anchored so command typos (like `agents-cli hub bogus`)
// are still validated and fail.
const PROSE_NOUN_PHRASES: readonly RegExp[] = [
  /\bthe(?:\s+local)?\s+agents-cli\s+hub(?=[.,;:]|$)/gi,
  /\bthe\s+agents-cli\s+publish\s+skill\b/gi,
  /\bthe\s+agents-cli\s+write-back\s+contract\b/gi,
];

const EXPR_SENTINEL = '<EXPR>';

function readStringLiterals(filePath: string, content: string): { line: number; text: string }[] {
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true);
  const out: { line: number; text: string }[] = [];

  function templateText(node: ts.TemplateExpression): string {
    let text = node.head.text;
    for (const span of node.templateSpans) {
      text += EXPR_SENTINEL + span.literal.text;
    }
    return text;
  }

  function literalText(node: ts.Node): string | null {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (ts.isTemplateExpression(node)) return templateText(node);
    return null;
  }

  function collectStrings(node: ts.Node, parts: string[]): void {
    const lit = literalText(node);
    if (lit !== null) {
      if (lit.trim()) parts.push(lit.trim());
      return;
    }
    ts.forEachChild(node, (child) => collectStrings(child, parts));
  }

  function visit(node: ts.Node): void {
    // Array-assembled commands such as `['agents-cli eval run', opt ? '--dataset ...' : ''].join(' ')`.
    if (ts.isArrayLiteralExpression(node) && node.elements.length > 0) {
      const firstLit = literalText(node.elements[0]);
      if (firstLit !== null && /^(?:\$\s+)?agents-cli\s+/.test(firstLit.trim())) {
        const { line } = sf.getLineAndCharacterOfPosition(node.elements[0].getStart(sf));
        const parts: string[] = [];
        for (const el of node.elements) collectStrings(el, parts);
        out.push({ line: line + 1, text: parts.join(' ') });
        return;
      }
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      out.push({ line: line + 1, text: node.text });
      return;
    }
    if (ts.isTemplateExpression(node)) {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      out.push({ line: line + 1, text: templateText(node) });
      // Also visit expressions inside `${...}` in case they hold nested string literals.
      for (const span of node.templateSpans) visit(span.expression);
      return;
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return out;
}

function splitShellClauses(raw: string): string[] {
  return raw
    .split(/\s*(?:&&|\|\||;|\r?\n)\s*/)
    .map((part) => part.replace(/^\$\s+/, '').trim())
    .filter(Boolean);
}

function hasSubcommands(
  command: string,
  commands: Readonly<Record<string, CliCommandEntry>>,
): boolean {
  const prefix = `${command} `;
  return Object.keys(commands).some((key) => key.startsWith(prefix));
}

function longestKnownCommand(tokens: readonly string[], commands: Readonly<Record<string, CliCommandEntry>>): string | null {
  let matched: string | null = null;
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.startsWith('-') || tok.startsWith('{') || tok.startsWith('<')) break;
    const candidate = tokens.slice(0, i + 1).join(' ');
    if (!(candidate in commands)) break;
    matched = candidate;
  }
  return matched;
}

function extractFromClause(clause: string, allowProseSkip: boolean): string[] {
  const found: string[] = [];
  // Match every `agents-cli <rest>` up to sentence-ending punctuation (keeping URLs like `gs://` and paths like `smoke.json`).
  const pattern = /(?<![A-Za-z0-9_-])agents-cli\s+((?:[^.;,\n`:]|(?:\.(?!\s|$))|(?::(?!\s|$)))+)/g;
  for (const match of clause.matchAll(pattern)) {
    const rest = match[1].trim().replace(/[.)]+$/, '');
    const first = rest.split(/\s+/)[0] ?? '';
    if (!first || first.startsWith(EXPR_SENTINEL) || first.startsWith('{') || first.startsWith('<')) {
      continue;
    }
    if (allowProseSkip && PROSE_FOLLOW_WORDS.has(first.toLowerCase())) {
      continue;
    }
    found.push(rest);
  }
  return found;
}

/** Extract every `agents-cli ...` invocation from a single copy string literal (fail-closed on prose). */
function extractCommandsFromLiteral(text: string): string[] {
  const found: string[] = [];

  // 1. Backticked inline commands are always strict command invocations.
  for (const match of text.matchAll(/`([^`]*agents-cli\s+[^`]+)`/g)) {
    for (const clause of splitShellClauses(match[1])) {
      found.push(...extractFromClause(clause, false));
    }
  }

  // 2. Strip already-checked backticks and explicit noun phrases, then validate every remaining `agents-cli <word>`.
  let remainder = text.replace(/`[^`]*`/g, ' ');
  for (const nounPhrase of PROSE_NOUN_PHRASES) {
    remainder = remainder.replace(nounPhrase, ' ');
  }

  const wholeCommand = /^(?:\$\s+)?agents-cli\s+/.test(text.trim());
  for (const clause of splitShellClauses(remainder)) {
    const clauseStartsCommand = /^agents-cli\s+/.test(clause);
    found.push(...extractFromClause(clause, !(wholeCommand || clauseStartsCommand)));
  }

  return found;
}

/** Validate a single `agents-cli <rest>` invocation against the exported Click tree. */
function validateCliCommand(
  rest: string,
  commands: Readonly<Record<string, CliCommandEntry>> = COMMANDS,
): string | null {
  const tokens = rest.trim().split(/\s+/).filter(Boolean);
  const matched = longestKnownCommand(tokens, commands);
  if (matched === null) {
    return `agents-cli ${rest} is not a built-in CLI command`;
  }
  const entry = commands[matched];
  if (!entry.invocable) {
    return `agents-cli ${rest} is not a valid invocable subcommand of 'agents-cli ${matched}'`;
  }
  if (entry.deprecated) {
    return `agents-cli ${matched} is deprecated or removed`;
  }
  const tail = tokens.slice(matched.split(' ').length);
  const nextTok = tail[0];
  if (
    nextTok !== undefined &&
    /^[a-z][a-z0-9-]*$/.test(nextTok) &&
    hasSubcommands(matched, commands)
  ) {
    return `agents-cli ${rest} is not a valid invocable subcommand of 'agents-cli ${matched}'`;
  }
  for (const tok of tail) {
    if (tok === '--') break;
    if (!tok.startsWith('-')) continue;
    const flag = tok.split('=')[0].replace(/[.,:;)]+$/, '');
    if (!entry.options.includes(flag)) {
      return `agents-cli ${matched} has no option '${flag}'`;
    }
  }
  return null;
}

const archetypeCopySources = fs
  .readdirSync(path.join(SRC, 'archetypes'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(SRC, 'archetypes', d.name, 'copy.ts')))
  .map((d) => `archetypes/${d.name}/copy.ts`)
  .sort();

const sources = [
  'copy.ts',
  ...fs
    .readdirSync(path.join(SRC, 'copy'))
    .filter((f) => f.endsWith('.ts'))
    .sort()
    .map((f) => `copy/${f}`),
  ...archetypeCopySources,
  'platform/fleet/managerPages.ts',
  'platform/lifecycle/CliStepDialog.tsx',
  'features/ask/askResolver.ts',
  'features/evals/dialogs/NewEvalRunDialog.tsx',
];

describe('agents-cli commands in copy', () => {
  const found: ExtractedCommand[] = sources.flatMap((file) => {
    const fullPath = path.join(SRC, file);
    const content = fs.readFileSync(fullPath, 'utf8');
    return readStringLiterals(fullPath, content).flatMap(({ line, text }) =>
      extractCommandsFromLiteral(text).map((cmd) => ({ file, line, cmd })),
    );
  });

  it('loads the exported CLI command contract and finds copy commands to check', () => {
    expect(CONTRACT.schema).toBe('cli-commands/v1');
    expect(Object.keys(COMMANDS).length).toBeGreaterThanOrEqual(80);
    expect(found.length).toBeGreaterThanOrEqual(60);
    const evalDialogCmd = found.find((f) => f.file === 'features/evals/dialogs/NewEvalRunDialog.tsx')?.cmd ?? '';
    for (const flag of ['--dataset', '--config', '--metrics', '--trials', '--experiment', '--case']) {
      expect(evalDialogCmd).toContain(flag);
    }
  });

  it.each(found)('$file:$line: agents-cli $cmd', ({ cmd }) => {
    const error = validateCliCommand(cmd);
    expect(error, error ?? undefined).toBeNull();
  });

  describe('validator unit checks', () => {
    it('rejects unknown or extension-only commands', () => {
      expect(validateCliCommand('substrate status')).toMatch(/not a built-in CLI command/);
      expect(validateCliCommand('hub nonexistent')).toMatch(/not a valid invocable subcommand/);
      expect(validateCliCommand('hub signals show --agent a', COMMANDS)).toBeNull();
      expect(validateCliCommand('hub signals bogus --agent a', COMMANDS)).toMatch(/not a valid invocable subcommand/);
    });

    it('rejects options missing from the named command', () => {
      expect(validateCliCommand('hub serve --eval-source foo=harbor:gs://b')).toMatch(/has no option '--eval-source'/);
      expect(validateCliCommand('hub add --agent bot --local --eval-source harbor=gs://b')).toBeNull();
    });

    it('rejects deprecated and removed commands', () => {
      expect(validateCliCommand('playground')).toMatch(/deprecated or removed/);
      expect(validateCliCommand('data-ingestion')).toMatch(/deprecated or removed/);
      expect(validateCliCommand('ui')).toBeNull();
    });

    it('fails closed on prose, shell chains, prompts, and newlines while skipping explicit noun uses', () => {
      expect(extractCommandsFromLiteral('agents-cli extension add foo && agents-cli install')).toEqual([
        'extension add foo',
        'install',
      ]);
      expect(extractCommandsFromLiteral('cd repo && agents-cli hub nonexistent')).toEqual(['hub nonexistent']);
      expect(extractCommandsFromLiteral('cd repo\nagents-cli hub bogus')).toEqual(['hub bogus']);
      expect(extractCommandsFromLiteral('$ agents-cli playground')).toEqual(['playground']);
      expect(extractCommandsFromLiteral('Check agents-cli hub bogus for details.')).toEqual(['hub bogus for details']);
      expect(validateCliCommand('hub bogus for details')).toMatch(/not a valid invocable subcommand/);
      expect(extractCommandsFromLiteral('See agents-cli nonexistent-cmd for details.')).toEqual(['nonexistent-cmd for details']);
      expect(validateCliCommand('nonexistent-cmd for details')).toMatch(/not a built-in CLI command/);
      expect(extractCommandsFromLiteral('Open ACC with `agents-cli hub serve`.')).toEqual(['hub serve']);

      // Explicit prose noun skips.
      expect(extractCommandsFromLiteral('Shared manifest read by agents-cli and Agent Command Center.')).toEqual([]);
      expect(extractCommandsFromLiteral('Live sessions need the agents-cli hub.')).toEqual([]);
      expect(extractCommandsFromLiteral('Runs through the local agents-cli hub, or run this command:')).toEqual([]);
      expect(extractCommandsFromLiteral('the agents-cli publish skill registers any agent.')).toEqual([]);
      expect(extractCommandsFromLiteral('waits for the agents-cli write-back contract.')).toEqual([]);
      expect(extractCommandsFromLiteral(`agents-cli ${EXPR_SENTINEL} --help`)).toEqual([]);
    });
  });

  it('saveExperimentCliCommand emits valid eval experiment save flags and POSIX shell quoting', () => {
    const cmd = saveExperimentCliCommand({
      agent: 'hub_agent',
      name: "Bob's Prompt v2 vs v1",
      runIds: ['run-1', 'run-2'],
      baselineRunId: 'run-1',
    });
    expect(cmd).toBe(
      "agents-cli eval experiment save --agent hub_agent --name 'Bob'\\''s Prompt v2 vs v1' --run run-1 --run run-2 --baseline run-1",
    );
    const flags = cmd.match(/(?:^|\s)(--[a-z-]+)(?=\s|$)/g)?.map((f) => f.trim()) ?? [];
    const save = CONTRACT.commands['eval experiment save'];
    expect(save?.invocable).toBe(true);
    for (const flag of flags) expect(save?.options).toContain(flag);
  });

  it('annotateLabelCliCommand emits valid eval annotate flags and POSIX shell quoting', () => {
    const cmd = annotateLabelCliCommand({
      agent: 'hub_agent',
      runId: 'run-1',
      case_id: 'case_1',
      trial_index: 1,
      metric: 'tool_trajectory',
      verdict: 'NEGATIVE',
      score: -0.5,
      reason: "Skipped the user's check\non step 2",
      tags: ['wrong_tool', 'retry'],
      step_number: 2,
      step_number_end: 3,
      action_id: 'call_1',
      supersedes: '01J00000000000000000000001',
      role: 'ADJUDICATOR',
      blind: true,
    });
    expect(cmd).toContain("agents-cli eval annotate run-1 --agent hub_agent --case case_1 --trial 1");
    expect(cmd).toContain('--metric tool_trajectory');
    expect(cmd).toContain('--verdict NEGATIVE');
    expect(cmd).toContain('--score=-0.5');
    expect(cmd).toContain("--reason 'Skipped the user'\\''s check on step 2'");
    expect(cmd).toContain('--step 2 --step-end 3 --action call_1');
    expect(cmd).toContain('--supersedes 01J00000000000000000000001');
    expect(cmd).toContain('--role ADJUDICATOR --blind');
    const flags = cmd.match(/(?:^|\s)(--[a-z-]+)(?==|\s|$)/g)?.map((f) => f.trim()) ?? [];
    const annotate = CONTRACT.commands['eval annotate'];
    expect(annotate?.invocable).toBe(true);
    for (const flag of flags) expect(annotate?.options).toContain(flag);
  });

  it('buildDeployCommand emits only valid built-in agents-cli deploy flags (#1983)', () => {
    const deploy = CONTRACT.commands['deploy'];
    expect(deploy?.invocable).toBe(true);
    const cmds = [
      buildDeployCommand('billing_assistant', 'agent_runtime', {
        env: 'dev',
        project: 'p',
        region: 'us-central1',
        displayName: 'billing-custom',
        agentIdentity: true,
        updateExisting: true,
      }),
      buildDeployCommand('billing_assistant', 'agent_runtime', {
        env: 'staging',
        project: 'p',
        region: 'us-east1',
        agentIdentity: false,
      }),
      buildDeployCommand('billing_assistant', 'cloud_run', {
        env: 'prod',
        project: 'p',
        region: 'us-central1',
        serviceName: 'billing-svc',
        iap: true,
      }),
      buildDeployCommand('billing_assistant', 'gke', {
        env: 'dev',
        project: 'p',
        region: 'us-central1',
        clusterName: 'adk-cluster',
      }),
    ];
    for (const cmd of cmds) {
      const rest = cmd.replace(/^agents-cli\s+/, '');
      expect(validateCliCommand(rest)).toBeNull();
    }
  });
});
