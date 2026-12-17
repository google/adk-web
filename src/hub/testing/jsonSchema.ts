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

// The subset of JSON Schema the contracts in contracts/ use, as a validator for their tests: `$ref` into
// `$defs`, `type`, `const`, `enum`, `required`, `properties`, `additionalProperties` (false or a schema),
// `propertyNames`, `items`, `minItems`, `minLength`, `maxLength`, `pattern`, `minimum`, `anyOf` and `oneOf`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type Schema = {
  $ref?: string;
  $defs?: Record<string, Schema>;
  type?: string;
  const?: unknown;
  enum?: unknown[];
  required?: string[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
  propertyNames?: Schema;
  items?: Schema;
  minItems?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  anyOf?: Schema[];
  oneOf?: Schema[];
};

/** The UI package root (`ui/`), so `readJson('schemas/...')` reads vendored schemas. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export const readJson = (file: string) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

const kindOf = (value: unknown) =>
  Array.isArray(value) ? 'array' : value === null ? 'null' : Number.isInteger(value) ? 'integer' : typeof value;
const isKind = (value: unknown, type: string) => {
  const kind = kindOf(value);
  return kind === type || (type === 'number' && kind === 'integer');
};

/** `value`'s violations of `schema` (a `$ref` resolves against `root`), each as `path: why`; empty when it's valid. */
export function validate(value: unknown, schema: Schema, root: Schema = schema, at = '$'): string[] {
  if (schema.$ref) return validate(value, root.$defs?.[schema.$ref.replace('#/$defs/', '')] ?? {}, root, at);
  if (schema.type && !isKind(value, schema.type)) return [`${at}: expected ${schema.type}, got ${kindOf(value)}`];
  const errors: string[] = [];
  if ('const' in schema && value !== schema.const) errors.push(`${at}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${at}: must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}`);
  if (schema.anyOf && !schema.anyOf.some((s) => validate(value, s, root, at).length === 0)) errors.push(`${at}: matches none of anyOf`);
  if (schema.oneOf) {
    const matching = schema.oneOf.filter((s) => validate(value, s, root, at).length === 0).length;
    if (matching !== 1) errors.push(`${at}: must match exactly one of oneOf (matches ${matching})`);
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${at}: too short`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${at}: too long`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${at}: ${JSON.stringify(value)} does not match ${schema.pattern}`);
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) errors.push(`${at}: below ${schema.minimum}`);
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${at}: needs at least ${schema.minItems} items`);
    if (schema.items) errors.push(...value.flatMap((v, i) => validate(v, schema.items!, root, `${at}[${i}]`)));
    return errors;
  }
  if (kindOf(value) !== 'object') return errors;
  const obj = value as Record<string, unknown>;
  errors.push(...(schema.required ?? []).filter((k) => !(k in obj)).map((k) => `${at}: missing ${k}`));
  for (const [k, v] of Object.entries(obj)) {
    if (schema.propertyNames) errors.push(...validate(k, schema.propertyNames, root, `${at}.${k} (key)`));
    const prop = schema.properties?.[k];
    if (prop) errors.push(...validate(v, prop, root, `${at}.${k}`));
    else if (schema.additionalProperties === false) errors.push(`${at}: unknown key ${k}`);
    else if (typeof schema.additionalProperties === 'object') errors.push(...validate(v, schema.additionalProperties, root, `${at}.${k}`));
  }
  return errors;
}
