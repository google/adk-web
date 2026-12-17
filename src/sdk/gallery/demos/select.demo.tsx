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

import React, { useState } from 'react';
import {
  SDK_DEMO_SELECT_ENV_LABEL,
  SDK_DEMO_SELECT_ENVS,
  SDK_DEMO_SELECT_RANGE_LABEL,
  SDK_DEMO_SELECT_RANGES,
  SDK_DEMO_SELECT_REGION_LABEL,
  SDK_DEMO_SELECT_REGION_PLACEHOLDER,
  SDK_DEMO_SELECT_REGIONS,
  SDK_DEMO_SELECT_TITLE,
  sdkDemoSelectSaid,
} from '../../../copy/sdkSelect.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { ACC_QUIET_BUTTON } from '../../../ui/shared/calm/calm.ts';
import { FieldButton } from '../../../ui/shared/SettingsFields.tsx';
import { Select, SELECT_ALIGN_END } from '../../patterns/select/Select.tsx';
import type { SdkDemo } from '../registry.ts';

const cn = (...classes: (string | undefined | false)[]) => classes.filter(Boolean).join(' ');
const READOUT = 'body-small text-ui-on-surface-variant';

/**
 * Three value pickers on the one select owner: a header's environment and time range (the quiet pill, opening from its
 * end edge), and a form field that picks several regions (the kit's filled field). Each trigger is the kit piece the
 * screen uses; the select adds the combobox, the listbox and the keys.
 */
const SelectDemo: React.FC = () => {
  const [env, setEnv] = useState<string>('production');
  const [range, setRange] = useState<string>('7d');
  const [regions, setRegions] = useState<readonly string[]>(['us']);
  const [said, setSaid] = useState('');
  const regionText = SDK_DEMO_SELECT_REGIONS.filter((r) => regions.includes(r.value)).map((r) => r.label).join(', ');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Select
          id="sdk-demo-select-env"
          label={SDK_DEMO_SELECT_ENV_LABEL}
          value={env}
          options={SDK_DEMO_SELECT_ENVS}
          placement={SELECT_ALIGN_END}
          onValueChange={(value) => {
            setEnv(value);
            setSaid(sdkDemoSelectSaid(SDK_DEMO_SELECT_ENV_LABEL, SDK_DEMO_SELECT_ENVS.find((e) => e.value === value)?.label ?? value));
          }}
          renderTrigger={(trigger) => (
            <button {...trigger.props({ className: cn(ACC_QUIET_BUTTON, 'shrink-0', trigger.open && 'after:bg-ui-state-pressed') })}>
              <Icon size={16} aria-hidden className="me-1.5 shrink-0 text-ui-on-surface-variant">
                {trigger.selected[0]?.icon ?? 'cloud'}
              </Icon>
              <span className="min-w-0 truncate">{trigger.valueText}</span>
              <Icon size={20} aria-hidden className="shrink-0 text-ui-on-surface-variant">
                arrow_drop_down
              </Icon>
            </button>
          )}
        />
        <Select
          id="sdk-demo-select-range"
          label={SDK_DEMO_SELECT_RANGE_LABEL}
          value={range}
          options={SDK_DEMO_SELECT_RANGES}
          rowInset={4}
          hideSelectedBackground
          onValueChange={(value) => {
            setRange(value);
            setSaid(sdkDemoSelectSaid(SDK_DEMO_SELECT_RANGE_LABEL, SDK_DEMO_SELECT_RANGES.find((r) => r.value === value)?.label ?? value));
          }}
          renderTrigger={(trigger) => (
            <button {...trigger.props({ className: cn(ACC_QUIET_BUTTON, 'shrink-0', trigger.open && 'after:bg-ui-state-pressed') })}>
              <span className="min-w-0 truncate">{trigger.valueText}</span>
              <Icon size={20} aria-hidden className="shrink-0 text-ui-on-surface-variant">
                arrow_drop_down
              </Icon>
            </button>
          )}
        />
      </div>
      <div className="w-[320px]">
        <Select
          id="sdk-demo-select-regions"
          label={SDK_DEMO_SELECT_REGION_LABEL}
          multiple
          value={regions}
          options={SDK_DEMO_SELECT_REGIONS}
          matchWidth
          name="regions"
          onValueChange={setRegions}
          renderTrigger={(trigger) => (
            <FieldButton
              {...(trigger.props({ 'aria-labelledby': 'sdk-demo-select-regions-label sdk-demo-select-regions-value' }) as Record<string, never>)}
              id="sdk-demo-select-regions"
              label={SDK_DEMO_SELECT_REGION_LABEL}
              value={regionText || SDK_DEMO_SELECT_REGION_PLACEHOLDER}
              placeholder={!regionText}
              open={trigger.open}
            />
          )}
        />
      </div>
      <p className={READOUT} aria-live="polite">
        {said}
      </p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'select',
  kind: 'pattern',
  family: 'select',
  title: SDK_DEMO_SELECT_TITLE,
  helpers: ['Select', 'useSelect', 'SelectPopup', 'selectTriggerTreatment', 'selectPopupTreatment'],
  Component: SelectDemo,
};
