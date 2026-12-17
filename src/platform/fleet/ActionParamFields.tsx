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
 * The fields an extension action asks for (route 17's `params`), as every dialog that runs one draws them: the action
 * dialog and the New agent modal's fallback. A `text` param is the filled text field, with the hook's `max_length`,
 * `placeholder` and `hint` (one line under it); a pick is the filled pick with its label inside, whatever its number of
 * choices (never a native select or a label outside the box); a multi-choice param is a list of
 * checks. One stack of rows, 12px apart.
 */
import React, { useState } from 'react';
import type { AgentActionParam, AgentActionSpec } from '../../hub/index.ts';
import { Checkbox } from '../../ui/switches-controls/Checkbox.tsx';
import { FormSelectField, FormTextField, Rows, type FieldOption } from '../shared/fields.tsx';
import {
  MAX_TEXT_LENGTH,
  choiceLabel,
  dialogParams,
  hintLine,
  initialParamValues,
  isMultiChoice,
  isParamEnabled,
  missingParams,
  paramBody,
  paramLabel,
  paramWarnings,
  textProblem,
} from './agentActionsModel.ts';
import { ADK_FLEET_ACTION_PICK_DEFAULT, ADK_FLEET_ACTION_PICK_PLACEHOLDER } from '../../copy.ts';

export interface ActionParams {
  values: Readonly<Record<string, string>>;
  set: (name: string, value: string) => void;
  /** A required value is missing, or a text value misses its rule: the run waits. */
  blocked: boolean;
  /** What the run sends: the enabled params that hold a value. */
  body: Record<string, string>;
}

/** The values an action's fields hold, opened with `preset` over the hook's defaults. */
export function useActionParams(action: AgentActionSpec, preset?: Readonly<Record<string, string>>): ActionParams {
  const [values, setValues] = useState<Record<string, string>>(() => initialParamValues(action, preset));
  const enabled = (p: AgentActionParam) => isParamEnabled(p, values);
  const params = dialogParams(action);
  const blocked = missingParams(action, values).length > 0 || params.some((p) => enabled(p) && textProblem(p, values[p.name] ?? '') !== null);
  const body = paramBody(Object.fromEntries(params.filter(enabled).map((p) => [p.name, values[p.name] ?? ''])));
  return { values, set: (name, value) => setValues((cur) => ({ ...cur, [name]: value })), blocked, body };
}

const Warnings: React.FC<{ id: string; lines: readonly string[] }> = ({ id, lines }) => (
  <>
    {lines.map((w, wi) => (
      <p key={wi} id={`${id}-warning-${wi}`} role="status" className="pt-1 body-small text-ui-warning">
        {w}
      </p>
    ))}
  </>
);

export const ActionParamFields: React.FC<{ id: string; action: AgentActionSpec; params: ActionParams; disabled?: boolean }> = ({
  id,
  action,
  params: { values, set },
  disabled,
}) => (
  <Rows id={`${id}-params`}>
    {dialogParams(action).map((p) => {
      const fieldId = `${id}-param-${p.name}`;
      const label = paramLabel(p);
      const on = isParamEnabled(p, values) && !disabled;
      const value = values[p.name] ?? '';
      if (!Array.isArray(p.choices))
        return (
          <FormTextField
            key={p.name}
            id={fieldId}
            label={label}
            value={value}
            onChange={(e) => set(p.name, e.target.value)}
            maxLength={p.max_length ?? MAX_TEXT_LENGTH}
            placeholder={p.placeholder}
            help={on ? hintLine(p.hint) : (hintLine(p.disabled_hint) ?? hintLine(p.hint))}
            error={on ? (textProblem(p, value) ?? undefined) : undefined}
            disabled={!on}
            required={on && p.required}
            autoComplete="off"
            spellCheck={false}
          />
        );
      const choices = p.choices;
      const warnings = on ? paramWarnings(p, value) : [];
      if (isMultiChoice(p)) {
        const selected = new Set(value.split(',').filter(Boolean));
        const toggle = (choice: string, checked: boolean) => {
          const next = new Set(selected);
          if (checked) next.add(choice);
          else next.delete(choice);
          set(p.name, choices.filter((c) => next.has(c)).join(','));
        };
        const groupLabelId = `${fieldId}-label`;
        return (
          <div key={p.name} data-adk-row="" className="col-span-full flex min-w-0 flex-col">
            <span id={groupLabelId} className="px-3 pb-2 body-small text-ui-on-surface-variant">
              {label}
            </span>
            <div id={fieldId} role="group" aria-labelledby={groupLabelId} className="flex flex-col gap-1 px-3">
              {choices.map((c) => (
                <label key={c} htmlFor={`${fieldId}-${c}`} className="flex cursor-pointer items-center gap-2 body-medium text-ui-on-surface">
                  <Checkbox id={`${fieldId}-${c}`} size="s" checked={selected.has(c)} disabled={!on} onChange={(checked) => toggle(c, checked)} />
                  <span>{choiceLabel(action, p.name, c)}</span>
                </label>
              ))}
            </div>
            <div className="px-3">
              <Warnings id={fieldId} lines={warnings} />
            </div>
          </div>
        );
      }
      // No default of the hook's own: a required pick waits for one, an optional one offers the hook's default.
      const hasDefault = typeof p.default === 'string' && choices.includes(p.default);
      const options: FieldOption[] = [
        ...(hasDefault || p.required ? [] : [{ value: '', label: ADK_FLEET_ACTION_PICK_DEFAULT }]),
        ...choices.map((c) => ({ value: c, label: choiceLabel(action, p.name, c) })),
      ];
      const disabledHint = on ? undefined : hintLine(p.disabled_hint);
      return (
        <FormSelectField
          key={p.name}
          id={fieldId}
          label={label}
          value={value || hasDefault || !p.required ? value : null}
          placeholder={ADK_FLEET_ACTION_PICK_PLACEHOLDER}
          onChange={(next) => set(p.name, next)}
          options={options}
          help={disabledHint}
          disabled={!on}
        >
          {warnings.length > 0 && <Warnings id={fieldId} lines={warnings} />}
        </FormSelectField>
      );
    })}
  </Rows>
);
