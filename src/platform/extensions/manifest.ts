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

/**
 * The extension manifest as ACC reads it: agents-cli's `agents-cli-extension/v1alpha1` plus the draft `acc:` block
 * (schemas/extensions/agents-cli-extension.acc.schema.json). The JSON Schema is
 * the contract; these types mirror it by hand (no generator is installed), and `__tests__/manifestTypes.test.ts`
 * checks that the key lists below match the schema's properties and required keys, so the two can't drift.
 */

export type TabGroup = 'build' | 'evaluate' | 'ship' | 'operate';
export type CommandEffects = 'read' | 'write';
export type CommandInputType = 'string' | 'number' | 'boolean' | 'select' | 'agent' | 'environment' | 'dataset';

/** One choice of a `select` input. */
export interface InputOption {
  value: string;
  label: string;
  /** A Material Symbols Rounded ligature. */
  icon?: string;
}

/** Proposed. Passed as `--<name>` (snake_case as kebab-case): a true boolean as the bare flag, else `--<name>=<value>`. */
export interface CommandInput {
  type: CommandInputType;
  /** The form label; ACC adds the flag. */
  title?: string;
  required?: boolean;
  default?: unknown;
  /** Help under the field. */
  description?: string;
  /** The choices of a `select` input. */
  options?: InputOption[];
}

export interface CommandEntry {
  run: string[];
  description?: string;
  /** Proposed: `read`, or `write` (the default: ask first; off when ACC is deployed). */
  effects?: CommandEffects;
  /** Proposed: seconds. */
  timeout?: number;
  /** Proposed: ACC fills `agent` and `environment` inputs from the page. */
  inputs?: Record<string, CommandInput>;
}

interface ExtensionCommands {
  override?: Record<string, CommandEntry>;
  add?: Record<string, CommandEntry>;
}

interface ExtensionRequires {
  agents_cli?: string | number;
  on_incompatible?: 'warn' | 'error';
  /** Proposed: the ACC versions the `acc:` block is written for. */
  acc?: string;
}

export interface TabView {
  command?: string;
  surface?: string;
  data?: string;
  /** A2UI action name → a declared command. */
  actions?: Record<string, string>;
}

export interface TabLink {
  url?: string;
  command?: string;
}

export interface Tab {
  title: string;
  description?: string;
  group: TabGroup;
  icon?: string;
  view?: TabView;
  link?: TabLink;
}

/** What the extension reports per agent for the fleet view: facts only (thresholds are the admin's, `acc-policy.yaml`). */
export interface Fleet {
  /** A declared command, optionally followed by subcommand argv (`channels facts`), printing one agent's facts as JSON. */
  facts: string;
}

/** Where a platform's runs come from (its actor store, its telemetry): the source's name and the command listing them. */
interface ExtensionTraceSource {
  title: string;
  /** Prints the agent's runs for an environment: `{"runs": [{"run_id", "started_at", "env", "format", "attrs"}]}`. */
  command: string;
}

/** A list column, list filter or header action an extension adds to Traces; `run_facts` gives its value per run. */
interface TraceItem {
  id: string;
  /** A filter's title has `{count}`. */
  title: string;
  /** A Material Symbols Rounded ligature (an action's). */
  icon?: string;
}

/**
 * What the extension adds to Traces, for any kind of agent: data slots, each filled by a declared command (then
 * optional subcommand argv, as `acc.fleet.facts`) that ACC runs with `--agent=<app>` and, per run, `--runs=<JSON>`.
 * ACC draws the answers; nothing here is code.
 */
export interface Traces {
  source?: ExtensionTraceSource;
  /** Per run: `{"runs": {<run id>: {"facts": [...], "cells": {...}, "filters": [...], "links": {...}}}}`. */
  run_facts?: string;
  /** Per run: `{"runs": {<run id>: {"marks": [...]}}}`. */
  timeline_marks?: string;
  /** Across runs: `{"patterns": [{"id", "label", "count", "run_ids", "detail"}]}`. */
  patterns?: string;
  list_columns?: TraceItem[];
  list_filters?: TraceItem[];
  actions?: TraceItem[];
}

/** `acc.serves` (agreed manifest schema): the catalog targets and drivers whose agents the extension serves. */
export interface Serves {
  targets?: string[];
  drivers?: string[];
}

/** Where an `acc.entries` entry sits: a group of its mode's nav, after one of the group's core entries. */
export interface EntryPlacement {
  group: string;
  after?: string;
}

/** `acc.entries`: the extension's Builder or Manager nav entry (at most one per mode), drawn from the hub's session. */
export interface Entry {
  mode: 'builder' | 'manager';
  placement: EntryPlacement;
}

export interface Block {
  display_name?: string;
  serves?: Serves;
  entries?: Entry[];
  /** Keyed by tab id; routed at `/ext/<name>/<id>`. */
  tabs?: Record<string, Tab>;
  fleet?: Fleet;
  traces?: Traces;
}

/** `agents-cli-extension.yaml`. */
export interface ExtensionManifest {
  schema: 'agents-cli-extension/v1alpha1';
  name: string;
  description?: string;
  requires?: ExtensionRequires;
  commands?: ExtensionCommands;
  skills?: Record<string, { path: string }>;
  acc?: Block;
}

/** One entry of agents-cli's install record (`agents-cli-extensions.yaml`, `ExtensionEntry` in agents-cli). */
export interface InstallRecordEntry {
  name: string;
  source: string;
  ref: string;
  sha: string;
  scope: 'user' | 'project';
}

// ─── Key lists the schema test compares (`satisfies` keeps each list to keys the type has) ──────────────────────

type Keys<T> = readonly (keyof T)[];

export const MANIFEST_KEYS = ['schema', 'name', 'description', 'requires', 'commands', 'skills', 'acc'] as const satisfies Keys<ExtensionManifest>;
export const MANIFEST_REQUIRED = ['schema', 'name'] as const satisfies Keys<ExtensionManifest>;
export const REQUIRES_KEYS = ['agents_cli', 'on_incompatible', 'acc'] as const satisfies Keys<ExtensionRequires>;
export const COMMAND_KEYS = ['run', 'description', 'effects', 'timeout', 'inputs'] as const satisfies Keys<CommandEntry>;
export const COMMAND_REQUIRED = ['run'] as const satisfies Keys<CommandEntry>;
export const INPUT_KEYS = ['type', 'title', 'required', 'default', 'description', 'options'] as const satisfies Keys<CommandInput>;
export const INPUT_OPTION_KEYS = ['value', 'label', 'icon'] as const satisfies Keys<InputOption>;
export const INPUT_OPTION_REQUIRED = ['value', 'label'] as const satisfies Keys<InputOption>;
export const ACC_KEYS = ['display_name', 'serves', 'entries', 'tabs', 'fleet', 'traces'] as const satisfies Keys<Block>;
export const ENTRY_KEYS = ['mode', 'placement'] as const satisfies Keys<Entry>;
export const ENTRY_PLACEMENT_KEYS = ['group', 'after'] as const satisfies Keys<EntryPlacement>;
export const SERVES_KEYS = ['targets', 'drivers'] as const satisfies Keys<Serves>;
export const FLEET_KEYS = ['facts'] as const satisfies Keys<Fleet>;
export const TAB_KEYS = ['title', 'description', 'group', 'icon', 'view', 'link'] as const satisfies Keys<Tab>;
export const TAB_REQUIRED = ['title', 'group'] as const satisfies Keys<Tab>;
export const VIEW_KEYS = ['command', 'surface', 'data', 'actions'] as const satisfies Keys<TabView>;
export const LINK_KEYS = ['url', 'command'] as const satisfies Keys<TabLink>;
export const TAB_GROUPS = ['build', 'evaluate', 'ship', 'operate'] as const satisfies readonly TabGroup[];
export const COMMAND_EFFECTS = ['read', 'write'] as const satisfies readonly CommandEffects[];
export const INPUT_TYPES = ['string', 'number', 'boolean', 'select', 'agent', 'environment', 'dataset'] as const satisfies readonly CommandInputType[];

// Compile-time: each list names every key of its type.

/** A command's effects: `write` unless it says `read`, so an undeclared command asks first. */
export const effectsOf = (command: CommandEntry | undefined): CommandEffects => command?.effects ?? 'write';

/** The fleet facts command's name (`acc.fleet.facts` without its subcommand argv). */
export const fleetFactsCommandOf = (manifest: ExtensionManifest): string | undefined => manifest.acc?.fleet?.facts.split(' ')[0];

/** A slot's command and its subcommand argv: `channels run-facts` → `{ command: 'channels', args: ['run-facts'] }`. */
export function commandLine(slot: string): { command: string; args: string[] } {
  const [command, ...args] = slot.split(' ');
  return { command, args };
}

/** The commands the `acc.traces` slots run (without argv), in slot order. */
export const traceCommandsOf = (manifest: ExtensionManifest): string[] => {
  const t = manifest.acc?.traces;
  return [t?.source?.command, t?.run_facts, t?.timeline_marks, t?.patterns].filter((c): c is string => !!c).map((c) => commandLine(c).command);
};

/** An input's CLI flag: `dry_run` → `--dry-run`. */
export const inputFlag = (name: string): string => `--${name.replace(/_/g, '-')}`;
