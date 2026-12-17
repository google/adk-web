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
 * The ask layer's one filter grammar (Oct 22, problem 7; research/oct22/ask-without-chatbot.md §3: "one resolver …
 * returns a URL"). A filter is a list of chips; the same chips are the URL's `ask` parameter and the field's editable
 * chips, so a person, a link and a coding agent read one syntax:
 *
 *   spend>10000,evals:none,owner:me,"refund loop"
 *
 * `field:value` is, `field!:value` is not, `field>value`, `field<value`, `field~value` contains, and a quoted run of
 * words is a text chip (the words the resolver kept but could not read).
 */
import {
  accAskChipAdkBelow,
  accAskChipCheckIn,
  accAskChipField,
  accAskChipPassUnder,
  accAskChipSpendOver,
  accAskChipSpendUnder,
  accAskChipText,
  ACC_ASK_CHIP_CVES,
  ACC_ASK_CHIP_ENV_NONE,
  ACC_ASK_CHIP_ENV_PROD,
  ACC_ASK_CHIP_ENV_STAGING,
  ACC_ASK_CHIP_EVALS_NONE,
  ACC_ASK_CHIP_EVALS_SOME,
  ACC_ASK_CHIP_GUARDRAILS_OFF,
  ACC_ASK_CHIP_IDENTITY_NONE,
  ACC_ASK_CHIP_MINE,
  ACC_ASK_CHIP_OUTCOME_ERROR,
  ACC_ASK_CHIP_OUTCOME_NO_REPLY,
  ACC_ASK_CHIP_OUTCOME_REPLIED,
  ACC_ASK_CHIP_POLICY_BAD,
  ACC_ASK_CHIP_POLICY_OK,
  ACC_ASK_F_AGENT,
  ACC_ASK_F_OWNER,
  ACC_ASK_F_RUNTIME,
  ACC_ASK_F_TEAM,
  ACC_ASK_F_UNIT,
  ACC_ASK_F_USER,
  ACC_ASK_TIME_1H,
  ACC_ASK_TIME_24H,
  ACC_ASK_TIME_30D,
  ACC_ASK_TIME_7D,
  ACC_ASK_TIME_TODAY,
  ACC_ASK_TIME_YESTERDAY,
  ACC_ASK_RUNTIME_AGENT_RUNTIME,
  ACC_ASK_RUNTIME_CLOUD_RUN,
  ACC_ASK_RUNTIME_GKE,
  ACC_ASK_RUNTIME_LOCAL,
} from '../../copy.ts';

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

export type AskOp = 'is' | 'is not' | '>' | '<' | 'contains';

export type AskChip =
  | { kind: 'text'; value: string }
  | {
      kind: 'field';
      field: string;
      op: AskOp;
      value: string;
      label: string;
      guessed?: boolean;
    };

export type AskFieldChip = Extract<AskChip, { kind: 'field' }>;

/** Which list a field filters. `agents` is Builder Home (the person's agents). */
export type AskSurface = 'fleet' | 'sessions' | 'agents';

/** The URL parameter that carries a page's chips. */
export const ACC_ASK_PARAM = 'ask';

/** The fields each surface understands, so a chip from another surface never lands where it means nothing. */
const ACC_ASK_FIELDS: Record<AskSurface, readonly string[]> = {
  fleet: [
    'agent',
    'owner',
    'unit',
    'team',
    'runtime',
    'env',
    'spend',
    'evals',
    'pass',
    'policy',
    'cves',
    'identity',
    'guardrails',
    'adk',
    'checkin',
  ],
  agents: ['agent', 'runtime', 'env', 'spend', 'evals', 'pass', 'policy', 'cves', 'identity', 'guardrails', 'adk', 'checkin'],
  sessions: ['outcome', 'time', 'user'],
};

type AccAskTime = '1h' | 'today' | 'yesterday' | '24h' | '7d' | '30d';

const TIME_LABEL: Record<AccAskTime, string> = {
  '1h': ACC_ASK_TIME_1H,
  today: ACC_ASK_TIME_TODAY,
  yesterday: ACC_ASK_TIME_YESTERDAY,
  '24h': ACC_ASK_TIME_24H,
  '7d': ACC_ASK_TIME_7D,
  '30d': ACC_ASK_TIME_30D,
};

const ACC_ASK_RUNTIME_LABEL: Record<string, string> = {
  'agent-runtime': ACC_ASK_RUNTIME_AGENT_RUNTIME,
  'cloud-run': ACC_ASK_RUNTIME_CLOUD_RUN,
  gke: ACC_ASK_RUNTIME_GKE,
  local: ACC_ASK_RUNTIME_LOCAL,
};

/** The words a chip shows, from its field, operator and value (one owner, so a chip from a URL reads the same). */
export function askChipLabel(field: string, op: AskOp, value: string): string {
  switch (field) {
    case 'spend':
      return op === '<' ? accAskChipSpendUnder(usd(Number(value))) : accAskChipSpendOver(usd(Number(value)));
    case 'evals':
      return value === 'none' ? ACC_ASK_CHIP_EVALS_NONE : ACC_ASK_CHIP_EVALS_SOME;
    case 'pass':
      return accAskChipPassUnder(`${Math.round(Number(value) * 100)}%`);
    case 'policy':
      return (op === 'is not') === (value === 'ok') ? ACC_ASK_CHIP_POLICY_BAD : ACC_ASK_CHIP_POLICY_OK;
    case 'cves':
      return ACC_ASK_CHIP_CVES;
    case 'identity':
      return ACC_ASK_CHIP_IDENTITY_NONE;
    case 'guardrails':
      return ACC_ASK_CHIP_GUARDRAILS_OFF;
    case 'adk':
      return accAskChipAdkBelow(value);
    case 'checkin':
      return accAskChipCheckIn(Number(value));
    case 'runtime':
      return accAskChipField(ACC_ASK_F_RUNTIME, ACC_ASK_RUNTIME_LABEL[value] ?? value);
    case 'env':
      return value === 'prod' ? ACC_ASK_CHIP_ENV_PROD : value === 'staging' ? ACC_ASK_CHIP_ENV_STAGING : ACC_ASK_CHIP_ENV_NONE;
    case 'owner':
      return value === 'me' ? ACC_ASK_CHIP_MINE : accAskChipField(ACC_ASK_F_OWNER, value);
    case 'unit':
      return accAskChipField(ACC_ASK_F_UNIT, value);
    case 'team':
      return accAskChipField(ACC_ASK_F_TEAM, value);
    case 'agent':
      return accAskChipField(ACC_ASK_F_AGENT, value);
    case 'outcome':
      return value === 'error' ? ACC_ASK_CHIP_OUTCOME_ERROR : value === 'no-reply' ? ACC_ASK_CHIP_OUTCOME_NO_REPLY : ACC_ASK_CHIP_OUTCOME_REPLIED;
    case 'time':
      return TIME_LABEL[value as AccAskTime] ?? value;
    case 'user':
      return accAskChipField(ACC_ASK_F_USER, value);
    default:
      return `${field} ${op} ${value}`;
  }
}

/** A field chip with its label. */
export const askChip = (field: string, op: AskOp, value: string, guessed?: boolean): AskFieldChip => ({
  kind: 'field',
  field,
  op,
  value,
  label: askChipLabel(field, op, value),
  ...(guessed ? { guessed: true } : {}),
});

/** The words a chip shows, for either kind. */
export const askChipText = (c: AskChip) => (c.kind === 'text' ? accAskChipText(c.value) : c.label);

/** One key per chip: two chips with the same key say the same thing. */
const askChipKey = (c: AskChip) => (c.kind === 'text' ? `text~${c.value.toLowerCase()}` : `${c.field}${c.op}${c.value}`);

/** Adds chips, a later chip on the same single-value field replacing the earlier one (one time range, one owner). */
export function askMergeChips(base: readonly AskChip[], add: readonly AskChip[]): AskChip[] {
  const SINGLE = new Set(['time', 'owner', 'outcome', 'evals', 'policy', 'runtime', 'env', 'unit', 'team', 'agent', 'user']);
  let out = [...base];
  for (const c of add) {
    if (c.kind === 'field' && SINGLE.has(c.field)) out = out.filter((o) => !(o.kind === 'field' && o.field === c.field));
    if (c.kind === 'field' && c.field === 'spend') out = out.filter((o) => !(o.kind === 'field' && o.field === 'spend' && o.op === c.op));
    if (!out.some((o) => askChipKey(o) === askChipKey(c))) out.push(c);
  }
  return out;
}

/**
 * One chip per meaning: drops repeats and keeps the last chip of a single-value field.
 */
export const askNormalizeChips = (chips: readonly AskChip[]): AskChip[] => askMergeChips([], chips);

const OP_CODE: Record<AskOp, string> = {
  is: ':',
  'is not': '!:',
  '>': '>',
  '<': '<',
  contains: '~',
};

const escapeValue = (v: string) => v.replace(/[,"]/g, (m) => encodeURIComponent(m));

/** Chips → `spend>10000,evals:none,"refund loop"`. */
export function encodeAskChips(chips: readonly AskChip[]): string {
  return chips.map((c) => (c.kind === 'text' ? `"${escapeValue(c.value)}"` : `${c.field}${OP_CODE[c.op]}${escapeValue(c.value)}`)).join(',');
}

/** `spend>10000,evals:none,"refund loop"` → chips; anything it can't read becomes a text chip, never dropped. */
export function decodeAskChips(raw: string | null | undefined): AskChip[] {
  if (!raw) return [];
  const out: AskChip[] = [];
  for (const part of raw.split(',')) {
    const item = part.trim();
    if (!item) continue;
    const quoted = /^"(.*)"$/.exec(item);
    if (quoted) {
      out.push({ kind: 'text', value: decodeURIComponent(quoted[1]) });
      continue;
    }
    const m = /^([a-z]+)(!:|:|>|<|~)(.+)$/.exec(item);
    if (!m) {
      out.push({ kind: 'text', value: decodeURIComponent(item) });
      continue;
    }
    const op = Object.entries(OP_CODE).find(([, code]) => code === m[2])![0] as AskOp;
    out.push(askChip(m[1], op, decodeURIComponent(m[3])));
  }
  return out;
}

/** Keeps the chips a surface understands; text chips always stay. */
export const askChipsFor = (surface: AskSurface, chips: readonly AskChip[]) =>
  chips.filter((c) => c.kind === 'text' || ACC_ASK_FIELDS[surface].includes(c.field));

/** The start of a time range, epoch ms (`yesterday` also has an end). */
export function askTimeWindow(time: string, now: number): { from: number; to: number } {
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  const H = 3_600_000;
  switch (time) {
    case '1h':
      return { from: now - H, to: now };
    case 'today':
      return { from: startOfDay.getTime(), to: now };
    case 'yesterday':
      return { from: startOfDay.getTime() - 24 * H, to: startOfDay.getTime() };
    case '7d':
      return { from: now - 7 * 24 * H, to: now };
    case '30d':
      return { from: now - 30 * 24 * H, to: now };
    case '24h':
    default:
      return { from: now - 24 * H, to: now };
  }
}
