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
import { ADK_REGION_INVALID } from '../../copy.ts';
import { FormTextField } from './fields.tsx';

/** Suggestions only: any region the CLI accepts can be typed. */
export const KNOWN_REGIONS = [
  'us-central1',
  'us-east1',
  'us-east4',
  'us-west1',
  'europe-west1',
  'europe-west4',
  'asia-northeast1',
  'asia-southeast1',
];

/** What `agents-cli deploy` accepts (`validate_deployment_region`): one regional location, such as `us-east1`. */
const REGION_PATTERN = /^[a-z]+-[a-z]+\d+$/;

export const isValidRegion = (value: string): boolean => REGION_PATTERN.test(value.trim().toLowerCase());

/** A free-text region field with the known regions as suggestions; flags a value the CLI would refuse. */
export const RegionField: React.FC<{ id: string; label: string; value: string; onChange: (value: string) => void }> = ({
  id,
  label,
  value,
  onChange,
}) => (
  <>
    <FormTextField
      id={id}
      label={label}
      value={value}
      list={`${id}-suggestions`}
      autoComplete="off"
      spellCheck={false}
      error={value.trim() && !isValidRegion(value) ? ADK_REGION_INVALID : ''}
      onChange={(e) => onChange(e.target.value)}
    />
    <datalist id={`${id}-suggestions`}>
      {KNOWN_REGIONS.map((r) => (
        <option key={r} value={r} />
      ))}
    </datalist>
  </>
);
